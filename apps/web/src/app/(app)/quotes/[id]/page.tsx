"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, CardHeader, Confirm, DL, ErrorState, Field, PageHeader, Spinner, StatusBadge, Textarea } from "@/components/ui";
import { api, newKey } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date, label, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type Q = { id: string; number: string; status: string; ruleVersion: string; netPremium: string; tax: string; grossPremium: string; sumInsured: string; deductible: string; riskScore: number | null;
  decisionNote: string | null; breakdown: { step: string; detail: string; amount: string }[]; inputs: Record<string, unknown>; product: { name: string }; customer: { fullName: string }; policy: { id: string; number: string } | null };

export default function QuoteDetail() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const router = useRouter();
  const [note, setNote] = useState("");
  const [confirmIssue, setConfirmIssue] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["quote", id], queryFn: () => api<{ data: Q }>(`/quotes/${id}`) });
  const inv = ["quote", "quotes", "dashboard"];
  const submit = useAction(() => api(`/quotes/${id}/submit`, { method: "POST" }), { success: "Sent to underwriting", invalidate: inv });
  const decide = useAction((decision: string) => api(`/quotes/${id}/decision`, { method: "POST", json: { decision, note } }), { success: "Decision recorded", invalidate: inv });
  const issue = useAction(() => api<{ data: { id: string } }>(`/quotes/${id}/issue`, { method: "POST", json: {}, idempotencyKey: newKey() }),
    { success: "Policy issued", invalidate: [...inv, "policies"], onDone: (r) => router.push(`/policies/${r.data.id}`) });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorState error={error} retry={refetch} />;
  const q = data.data;

  return (
    <div className="space-y-6">
      <PageHeader title={`Quote ${q.number}`} subtitle={`${q.product.name} · ${q.customer.fullName}`} action={<StatusBadge status={q.status} />} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Premium calculation" subtitle={`Rule version ${q.ruleVersion} — reproducible from the stored inputs`} />
          <table className="w-full text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900/60"><tr><th className="px-5 py-2 text-left">Step</th><th className="px-5 py-2 text-left">Detail</th><th className="px-5 py-2 text-right">Running amount</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{q.breakdown.map((s, i) => <tr key={i}><td className="px-5 py-2">{label(s.step.replace("factor:", "factor: "))}</td><td className="px-5 py-2 font-mono text-xs text-slate-500">{s.detail}</td><td className="px-5 py-2 text-right tabular-nums">{money(s.amount)}</td></tr>)}</tbody>
            <tfoot className="text-sm"><tr><td colSpan={2} className="px-5 py-2 text-slate-500">Net premium</td><td className="px-5 py-2 text-right tabular-nums">{money(q.netPremium)}</td></tr>
              <tr><td colSpan={2} className="px-5 py-2 text-slate-500">GST (18%)</td><td className="px-5 py-2 text-right tabular-nums">{money(q.tax)}</td></tr>
              <tr className="font-semibold"><td colSpan={2} className="px-5 py-3">Gross premium</td><td className="px-5 py-3 text-right tabular-nums">{money(q.grossPremium)}</td></tr></tfoot>
          </table>
        </Card>
        <div className="space-y-6">
          <Card><CardHeader title="Cover" /><DL items={[["Sum insured", money(q.sumInsured)], ["Deductible", money(q.deductible)], ["Term", `${q.inputs.term_days} days`], ["Applicant age", String(q.inputs.driver_age)], ["Risk score", q.riskScore ?? "—"]]} /></Card>
          <Card><CardHeader title="Actions" />
            <div className="space-y-3 p-5">
              {q.status === "DRAFT" && can("quote:create") && <Button className="w-full" loading={submit.isPending} onClick={() => submit.mutate(undefined)}>Submit for underwriting</Button>}
              {q.status === "SUBMITTED" && can("quote:decide") && <>
                <Field label="Underwriting note" htmlFor="note" hint="Required; stored in the audit trail"><Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <div className="flex gap-2"><Button className="flex-1" disabled={note.length < 3} loading={decide.isPending} onClick={() => decide.mutate("APPROVED")}>Approve</Button>
                  <Button variant="danger" className="flex-1" disabled={note.length < 3} loading={decide.isPending} onClick={() => decide.mutate("REJECTED")}>Reject</Button></div>
              </>}
              {q.status === "APPROVED" && can("policy:issue") && <Button className="w-full" onClick={() => setConfirmIssue(true)}>Issue policy</Button>}
              {q.policy && <Link href={`/policies/${q.policy.id}`} className="block text-sm text-brand-600 hover:underline">View policy {q.policy.number} →</Link>}
              {q.decisionNote && <p className="text-xs text-slate-500">Underwriter: {q.decisionNote}</p>}
              {["REJECTED", "ISSUED"].includes(q.status) && !q.policy && <p className="text-xs text-slate-500">No further actions.</p>}
            </div>
          </Card>
        </div>
      </div>
      <Confirm open={confirmIssue} onClose={() => setConfirmIssue(false)} loading={issue.isPending} onConfirm={() => issue.mutate(undefined)} title="Issue policy?"
        body={<>A policy will be issued effective {date(new Date().toISOString())} for {money(q.grossPremium)}. This cannot be undone.</>} />
    </div>
  );
}

"use client";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Button, Card, CardHeader, Confirm, DL, ErrorState, Field, Input, PageHeader, Select, Spinner, StatusBadge, Textarea } from "@/components/ui";
import { DocumentList, UploadDocument } from "@/components/upload";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date, dateTime, label, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type El = { eligible: boolean; reasons: string[]; payable_amount: string; remaining_limit: string; rule_version: string };
type C = { id: string; number: string; status: string; cause: string; incidentDate: string; description: string; claimedAmount: string; approvedAmount: string | null; eligibility: El | null;
  policy: { id: string; number: string; effectiveDate: string; expiryDate: string; sumInsured: string; deductible: string; status: string; product: { name: string } }; customer: { fullName: string };
  assignee: { id: string; fullName: string } | null; events: { id: string; fromStatus: string | null; toStatus: string; note: string | null; createdAt: string }[];
  documents: { id: string; kind: string; originalName: string; createdAt: string }[]; assessments: { id: string; recommendation: string; notes: string; payableAmount: string; createdAt: string; eligibility: El }[];
  appeals: { id: string; reason: string; status: string; decision: string | null; createdAt: string }[]; settlement: { id: string; amount: string; status: string; payments: { id: string; status: string; providerRef: string | null; lastError: string | null }[] } | null };

export default function ClaimDetail() {
  const { id } = useParams<{ id: string }>();
  const { user, can } = useAuth();
  const [notes, setNotes] = useState("");
  const [rec, setRec] = useState<"APPROVE" | "REJECT">("APPROVE");
  const [amount, setAmount] = useState("");
  const [appeal, setAppeal] = useState("");
  const [confirm, setConfirm] = useState<null | "APPROVED" | "REJECTED">(null);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["claim", id], queryFn: () => api<{ data: C }>(`/claims/${id}`) });
  const inv = ["claim", "claims", "dashboard"];
  const post = (path: string, json: object = {}) => api(`/claims/${id}${path}`, { method: "POST", json });
  const assign = useAction(() => post("/assign"), { success: "Assigned to you", invalidate: inv });
  const reqDocs = useAction(() => post("/request-documents", { note: notes }), { success: "Customer asked for documents", invalidate: inv, onDone: () => setNotes("") });
  const assess = useAction(() => post("/assessment", { recommendation: rec, notes }), { success: "Assessment recorded", invalidate: inv, onDone: () => setNotes("") });
  const decide = useAction((decision: string) => post("/decision", { decision, reason: notes, ...(amount ? { approvedAmount: Number(amount) } : {}) }), { success: "Decision recorded", invalidate: inv, onDone: () => { setConfirm(null); setNotes(""); } });
  const fileAppeal = useAction(() => post("/appeals", { reason: appeal }), { success: "Appeal filed", invalidate: inv, onDone: () => setAppeal("") });
  const close = useAction(() => post("/close"), { success: "Claim closed", invalidate: inv });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorState error={error} retry={refetch} />;
  const c = data.data;
  const mine = c.assignee?.id === user!.id || user!.role === "ADMIN";
  const el = c.assessments[0]?.eligibility ?? c.eligibility;

  return (
    <div className="space-y-6">
      <PageHeader title={`Claim ${c.number}`} subtitle={`${c.policy.product.name} · ${c.customer.fullName}`} action={<StatusBadge status={c.status} />} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card><CardHeader title="Claim details" />
            <DL items={[["Cause", label(c.cause)], ["Incident date", date(c.incidentDate)], ["Claimed", money(c.claimedAmount)], ["Approved", money(c.approvedAmount)],
              ["Policy", <Link key="p" className="text-brand-600 hover:underline" href={`/policies/${c.policy.id}`}>{c.policy.number}</Link>], ["Policy period", `${date(c.policy.effectiveDate)} – ${date(c.policy.expiryDate)}`],
              ["Sum insured", money(c.policy.sumInsured)], ["Deductible", money(c.policy.deductible)], ["Assignee", c.assignee?.fullName ?? "Unassigned"]]} />
            <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300">{c.description}</p>
          </Card>
          {el && <Card><CardHeader title="Coverage & eligibility check" subtitle={`Python engine · rule version ${el.rule_version}`} />
            <div className="flex items-start gap-3 p-5">{el.eligible ? <CheckCircle2 className="size-6 shrink-0 text-emerald-600" /> : <XCircle className="size-6 shrink-0 text-red-600" />}
              <div className="text-sm"><p className="font-medium">{el.eligible ? "Within coverage" : "Outside coverage"} · payable {money(el.payable_amount)} · remaining limit {money(el.remaining_limit)}</p>
                {el.reasons.length > 0 && <ul className="mt-2 list-disc pl-5 text-slate-600 dark:text-slate-400">{el.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}</div></div></Card>}
          <Card><CardHeader title="Evidence & documents" action={can("document:upload") && !["CLOSED", "SETTLED"].includes(c.status) &&
            <UploadDocument endpoint={`/claims/${id}/documents`} kinds={user!.role === "CLAIMS_OFFICER" ? ["ASSESSMENT_REPORT", "SUPPORTING"] : ["CLAIM_EVIDENCE", "SUPPORTING"]} invalidate={inv} />} />
            {c.status === "DOCUMENTS_REQUIRED" && <p className="mx-5 mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">Evidence is required before this claim can be reviewed.</p>}
            <DocumentList docs={c.documents} /></Card>
          {c.assessments.length > 0 && <Card><CardHeader title="Assessment records" /><ul className="divide-y divide-slate-100 dark:divide-slate-800">{c.assessments.map((a) =>
            <li key={a.id} className="px-5 py-3 text-sm"><p className="font-medium">{label(a.recommendation)} · payable {money(a.payableAmount)}<span className="ml-2 text-xs font-normal text-slate-500">{dateTime(a.createdAt)}</span></p><p className="mt-1 text-slate-600 dark:text-slate-400">{a.notes}</p></li>)}</ul></Card>}
        </div>
        <div className="space-y-6">
          <Card><CardHeader title="Actions" />
            <div className="space-y-3 p-5">
              {c.status === "SUBMITTED" && can("claim:assign") && <Button className="w-full" loading={assign.isPending} onClick={() => assign.mutate(undefined)}>Assign to me & start review</Button>}
              {c.status === "UNDER_REVIEW" && can("claim:assess") && mine && <>
                <Field label="Recommendation" htmlFor="rec"><Select id="rec" value={rec} onChange={(e) => setRec(e.target.value as typeof rec)}><option value="APPROVE">Approve</option><option value="REJECT">Reject</option></Select></Field>
                <Field label="Investigation notes" htmlFor="notes" hint="Min 10 characters"><Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
                <Button className="w-full" disabled={notes.length < 10} loading={assess.isPending} onClick={() => assess.mutate(undefined)}>Record assessment</Button>
                <Button variant="secondary" className="w-full" disabled={notes.length < 5} loading={reqDocs.isPending} onClick={() => reqDocs.mutate(undefined)}>Request more documents</Button>
              </>}
              {c.status === "ASSESSMENT_IN_PROGRESS" && can("claim:decide") && mine && <>
                <Field label="Decision reason" htmlFor="reason"><Textarea id="reason" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
                <Field label="Approved amount (₹)" htmlFor="amt" hint={`Max payable ${money(c.assessments[0]?.payableAmount)}`}><Input id="amt" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={c.assessments[0]?.payableAmount} /></Field>
                <div className="flex gap-2"><Button className="flex-1" disabled={notes.length < 5} onClick={() => setConfirm("APPROVED")}>Approve</Button><Button variant="danger" className="flex-1" disabled={notes.length < 5} onClick={() => setConfirm("REJECTED")}>Reject</Button></div>
              </>}
              {c.status === "REJECTED" && can("appeal:file") && c.appeals.length === 0 && <>
                <Field label="Grounds for appeal" htmlFor="appeal" hint="Min 20 characters; one appeal per claim, within 30 days"><Textarea id="appeal" value={appeal} onChange={(e) => setAppeal(e.target.value)} /></Field>
                <Button className="w-full" disabled={appeal.length < 20} loading={fileAppeal.isPending} onClick={() => fileAppeal.mutate(undefined)}>File appeal</Button></>}
              {["SETTLED", "REJECTED"].includes(c.status) && can("claim:decide") && <Button variant="secondary" className="w-full" loading={close.isPending} onClick={() => close.mutate(undefined)}>Close claim</Button>}
              {c.settlement && <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/60"><p className="font-medium">Settlement {money(c.settlement.amount)} <StatusBadge status={c.settlement.status} /></p>
                {c.settlement.payments.map((p) => <p key={p.id} className="mt-1 text-xs text-slate-500">Sandbox payment {label(p.status)} {p.providerRef ?? ""} {p.lastError ?? ""}</p>)}</div>}
              {c.appeals.map((a) => <div key={a.id} className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/60"><p className="font-medium">Appeal <StatusBadge status={a.status} /></p><p className="mt-1 text-xs text-slate-500">{a.reason}</p>{a.decision && <p className="mt-1 text-xs">Decision: {a.decision}</p>}</div>)}
            </div>
          </Card>
          <Card><CardHeader title="Workflow history" subtitle="Immutable state transitions" />
            <ol className="space-y-0 p-5">{c.events.map((e, i) => <li key={e.id} className="relative flex gap-3 pb-4">
              {i < c.events.length - 1 && <span className="absolute left-[7px] top-4 h-full w-px bg-slate-200 dark:bg-slate-700" aria-hidden />}
              <Circle className="relative z-10 size-4 shrink-0 fill-brand-500 text-brand-500" aria-hidden />
              <div className="text-sm"><p className="font-medium">{label(e.toStatus)}</p><p className="text-xs text-slate-500">{dateTime(e.createdAt)}</p>{e.note && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{e.note}</p>}</div></li>)}</ol>
          </Card>
        </div>
      </div>
      <Confirm open={!!confirm} onClose={() => setConfirm(null)} danger={confirm === "REJECTED"} loading={decide.isPending} onConfirm={() => decide.mutate(confirm!)} title={confirm === "APPROVED" ? "Approve claim?" : "Reject claim?"}
        body={confirm === "APPROVED" ? `A settlement of ${money(amount || c.assessments[0]?.payableAmount)} will be created for finance to process.` : "The customer will be notified and may appeal within 30 days."} />
    </div>
  );
}

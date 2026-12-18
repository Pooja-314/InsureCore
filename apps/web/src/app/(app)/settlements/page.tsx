"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/data-table";
import { Button, Card, CardHeader, Confirm, PageHeader, Spinner, StatusBadge } from "@/components/ui";
import { api, newKey } from "@/lib/api";
import { date, label, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type S = { id: string; amount: string; status: string; createdAt: string; completedAt: string | null; claim: { id: string; number: string; customer: { fullName: string } }; payments: { status: string; lastError: string | null; providerRef: string | null }[] };
type Recon = { ok: boolean; completedWithoutPayment: unknown[]; stuckProcessing: unknown[]; totals: { status: string; _count: number; _sum: { amount: string | null } }[] };

export default function Settlements() {
  const [target, setTarget] = useState<S | null>(null);
  const [key, setKey] = useState(newKey);
  const recon = useQuery({ queryKey: ["recon"], queryFn: () => api<{ data: Recon }>("/finance/reconciliation") });
  const process = useAction((s: S) => api(`/settlements/${s.id}/process`, { method: "POST", idempotencyKey: key }),
    { success: "Payout submitted to the payment sandbox", invalidate: ["settlements", "recon", "dashboard"], onDone: () => { setTarget(null); setKey(newKey()); } });
  return (
    <>
      <PageHeader title="Settlements" subtitle="Approved claims awaiting payout · payments run against a SANDBOX provider (no real money moves)" />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {recon.isLoading ? <Spinner /> : recon.data?.data.totals.map((t) => <Card key={t.status} className="p-4"><p className="text-xs uppercase text-slate-500">{label(t.status)}</p><p className="mt-1 text-xl font-semibold">{t._count}</p><p className="text-xs text-slate-500">{money(t._sum.amount)}</p></Card>)}
      </div>
      <Card className="mb-6"><CardHeader title="Reconciliation" subtitle="Completed settlements must have a succeeded payment; processing must not stall" />
        <p className="px-5 py-4 text-sm">{recon.data?.data.ok ? "✅ Ledger consistent: every completed settlement has a succeeded payment." : `⚠️ ${recon.data?.data.completedWithoutPayment.length ?? 0} completed without payment`} · {recon.data?.data.stuckProcessing.length ?? 0} stuck in processing &gt; 15 min</p></Card>
      <Card>
        <DataTable<S> queryKey="settlements" endpoint="/settlements" statuses={["PENDING", "PROCESSING", "COMPLETED", "FAILED"]} searchPlaceholder="Search claim number" columns={[
          { header: "Claim", cell: (s) => <Link className="font-medium text-brand-600 hover:underline" href={`/claims/${s.claim.id}`}>{s.claim.number}</Link> }, { header: "Payee", cell: (s) => s.claim.customer.fullName },
          { header: "Amount", cell: (s) => money(s.amount), className: "text-right tabular-nums" }, { header: "Status", cell: (s) => <StatusBadge status={s.status} /> },
          { header: "Last attempt", cell: (s) => <span className="text-xs text-slate-500">{s.payments[0] ? `${label(s.payments[0].status)} ${s.payments[0].lastError ?? s.payments[0].providerRef ?? ""}` : "—"}</span> },
          { header: "Created", cell: (s) => date(s.createdAt) },
          { header: "", cell: (s) => ["PENDING", "FAILED"].includes(s.status) && <Button size="sm" onClick={() => setTarget(s)}>{s.status === "FAILED" ? "Retry payout" : "Process payout"}</Button> },
        ]} />
      </Card>
      <Confirm open={!!target} onClose={() => setTarget(null)} loading={process.isPending} onConfirm={() => target && process.mutate(target)} title="Process payout?"
        body={target && <>Send {money(target.amount)} to {target.claim.customer.fullName} via the payment sandbox. Repeated clicks are safe: the request carries an idempotency key.</>} />
    </>
  );
}

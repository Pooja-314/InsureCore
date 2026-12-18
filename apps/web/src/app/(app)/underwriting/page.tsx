"use client";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/data-table";
import { Button, Card, CardHeader, PageHeader, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { date, label, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type Q = { id: string; number: string; status: string; grossPremium: string; ruleVersion: string; createdAt: string; product: { name: string }; customer: { fullName: string } };
type E = { id: string; type: string; status: string; premiumDelta: string; changes: Record<string, string>; createdAt: string; policy: { number: string } };
type R = { id: string; status: string; quotedPremium: string; ruleVersion: string; createdAt: string; policy: { number: string; expiryDate: string; customer: { fullName: string } } };

export default function Underwriting() {
  const [tab, setTab] = useState<"quotes" | "endorsements" | "renewals">("quotes");
  const decideE = useAction(({ id, decision }: { id: string; decision: string }) => api(`/endorsements/${id}/decision`, { method: "POST", json: { decision, note: `${label(decision)} by underwriting review` } }), { success: "Endorsement decided", invalidate: ["endorsements", "dashboard"] });
  const decideR = useAction(({ id, decision }: { id: string; decision: string }) => api(`/renewals/${id}/decision`, { method: "POST", json: { decision } }), { success: "Renewal decided", invalidate: ["renewals", "dashboard"] });
  const tabs = [["quotes", "Applications"], ["endorsements", "Endorsements"], ["renewals", "Renewals"]] as const;
  return (
    <>
      <PageHeader title="Underwriting workbench" subtitle="Risk assessment, eligibility and approval decisions — every decision is audited" />
      <div role="tablist" className="mb-4 flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === k ? "bg-white shadow-sm dark:bg-slate-900" : "text-slate-600 dark:text-slate-400"}`}>{l}</button>)}
      </div>
      <Card>
        {tab === "quotes" && <><CardHeader title="Pending applications" subtitle="Open a quote to review the rating breakdown and decide" />
          <DataTable<Q> queryKey="quotes" endpoint="/quotes" params={{ status: "SUBMITTED" }} columns={[
            { header: "Quote", cell: (q) => <Link className="font-medium text-brand-600 hover:underline" href={`/quotes/${q.id}`}>{q.number}</Link> }, { header: "Applicant", cell: (q) => q.customer.fullName },
            { header: "Product", cell: (q) => q.product.name }, { header: "Rule", cell: (q) => <code className="text-xs">{q.ruleVersion}</code> },
            { header: "Premium", cell: (q) => money(q.grossPremium), className: "text-right" }, { header: "Received", cell: (q) => date(q.createdAt) }]} empty="No applications waiting" /></>}
        {tab === "endorsements" && <DataTable<E> queryKey="endorsements" endpoint="/endorsements" statuses={["PENDING", "APPROVED", "REJECTED"]} columns={[
          { header: "Policy", cell: (e) => e.policy.number }, { header: "Change", cell: (e) => <span>{label(e.type)}<span className="block text-xs text-slate-500">{Object.entries(e.changes).map(([k, v]) => `${k}: ${v}`).join(", ")}</span></span> },
          { header: "Δ premium", cell: (e) => money(e.premiumDelta), className: "text-right" }, { header: "Status", cell: (e) => <StatusBadge status={e.status} /> },
          { header: "", cell: (e) => e.status === "PENDING" && <div className="flex gap-1"><Button size="sm" onClick={() => decideE.mutate({ id: e.id, decision: "APPROVED" })}>Approve</Button><Button size="sm" variant="danger" onClick={() => decideE.mutate({ id: e.id, decision: "REJECTED" })}>Reject</Button></div> }]} />}
        {tab === "renewals" && <DataTable<R> queryKey="renewals" endpoint="/renewals" statuses={["PENDING", "APPROVED", "REJECTED"]} columns={[
          { header: "Policy", cell: (r) => r.policy.number }, { header: "Holder", cell: (r) => r.policy.customer.fullName }, { header: "Expires", cell: (r) => date(r.policy.expiryDate) },
          { header: "Renewal premium", cell: (r) => <span>{money(r.quotedPremium)}<span className="block text-xs text-slate-500">rule {r.ruleVersion}</span></span> }, { header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
          { header: "", cell: (r) => r.status === "PENDING" && <div className="flex gap-1"><Button size="sm" onClick={() => decideR.mutate({ id: r.id, decision: "APPROVED" })}>Approve</Button><Button size="sm" variant="danger" onClick={() => decideR.mutate({ id: r.id, decision: "REJECTED" })}>Decline</Button></div> }]} />}
      </Card>
    </>
  );
}

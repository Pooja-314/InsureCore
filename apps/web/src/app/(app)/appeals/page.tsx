"use client";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/data-table";
import { Button, Card, Field, Modal, PageHeader, StatusBadge, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { date, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type A = { id: string; status: string; reason: string; createdAt: string; claim: { id: string; number: string; claimedAmount: string; customer: { fullName: string } } };

export default function Appeals() {
  const [target, setTarget] = useState<A | null>(null);
  const [note, setNote] = useState("");
  const decide = useAction((decision: string) => api(`/appeals/${target!.id}/decision`, { method: "POST", json: { decision, note } }), { success: "Appeal decided", invalidate: ["appeals", "dashboard"], onDone: () => { setTarget(null); setNote(""); } });
  return (
    <>
      <PageHeader title="Appeals" subtitle="Four-eyes review: the officer who rejected a claim cannot decide its appeal" />
      <Card><DataTable<A> queryKey="appeals" endpoint="/appeals" statuses={["PENDING", "APPROVED", "REJECTED"]} columns={[
        { header: "Claim", cell: (a) => <Link className="font-medium text-brand-600 hover:underline" href={`/claims/${a.claim.id}`}>{a.claim.number}</Link> }, { header: "Customer", cell: (a) => a.claim.customer.fullName },
        { header: "Amount", cell: (a) => money(a.claim.claimedAmount) }, { header: "Grounds", cell: (a) => <span className="line-clamp-2 max-w-md text-xs">{a.reason}</span> },
        { header: "Status", cell: (a) => <StatusBadge status={a.status} /> }, { header: "Filed", cell: (a) => date(a.createdAt) },
        { header: "", cell: (a) => a.status === "PENDING" && <Button size="sm" onClick={() => setTarget(a)}>Review</Button> }]} /></Card>
      <Modal open={!!target} onClose={() => setTarget(null)} title={`Appeal on ${target?.claim.number ?? ""}`}>
        <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{target?.reason}</p>
        <Field label="Decision note" htmlFor="anote"><Textarea id="anote" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="mt-4 flex justify-end gap-2"><Button variant="danger" disabled={note.length < 5} loading={decide.isPending} onClick={() => decide.mutate("DISMISSED")}>Dismiss</Button><Button disabled={note.length < 5} loading={decide.isPending} onClick={() => decide.mutate("UPHELD")}>Uphold & reopen</Button></div>
      </Modal>
    </>
  );
}

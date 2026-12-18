"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, Card, CardHeader, Confirm, DL, ErrorState, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge } from "@/components/ui";
import { DocumentList, UploadDocument } from "@/components/upload";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date, label, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type P = { id: string; number: string; status: string; effectiveDate: string; expiryDate: string; sumInsured: string; deductible: string; premium: string; ruleVersion: string; exclusions: string[];
  product: { name: string; coverages: { id: string; name: string; limitAmount: string; deductible: string }[] }; customer: { fullName: string; phone: string; nationalId: string; kycStatus: string };
  insuredParties: { id: string; fullName: string; relationship: string }[]; endorsements: { id: string; type: string; status: string; premiumDelta: string; createdAt: string }[];
  renewals: { id: string; status: string; quotedPremium: string; createdAt: string }[]; claims: { id: string; number: string; status: string; claimedAmount: string }[];
  documents: { id: string; kind: string; originalName: string; createdAt: string }[] };

const endorsement = z.object({ type: z.enum(["SUM_INSURED_CHANGE", "CONTACT_CHANGE"]), value: z.string().min(1, "Required") })
  .superRefine((v, ctx) => {
    if (v.type === "SUM_INSURED_CHANGE" && !(Number(v.value) > 0)) ctx.addIssue({ code: "custom", path: ["value"], message: "Enter a positive amount" });
    if (v.type === "CONTACT_CHANGE" && !/^\+?\d{10,15}$/.test(v.value)) ctx.addIssue({ code: "custom", path: ["value"], message: "Enter 10–15 digits" });
  });

export default function PolicyDetail() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [endorse, setEndorse] = useState(false);
  const [renew, setRenew] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["policy", id], queryFn: () => api<{ data: P }>(`/policies/${id}`) });
  const form = useForm<z.infer<typeof endorsement>>({ resolver: zodResolver(endorsement), defaultValues: { type: "SUM_INSURED_CHANGE", value: "" } });
  const reqEndorse = useAction((v: z.infer<typeof endorsement>) => api(`/policies/${id}/endorsements`, { method: "POST", json: { type: v.type, changes: v.type === "SUM_INSURED_CHANGE" ? { sumInsured: Number(v.value) } : { phone: v.value } } }),
    { success: "Endorsement requested", invalidate: ["policy"], onDone: () => { setEndorse(false); form.reset(); } });
  const reqRenew = useAction(() => api(`/policies/${id}/renewals`, { method: "POST" }), { success: "Renewal requested", invalidate: ["policy"], onDone: () => setRenew(false) });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorState error={error} retry={refetch} />;
  const p = data.data;

  return (
    <div className="space-y-6">
      <PageHeader title={`Policy ${p.number}`} subtitle={`${p.product.name} · ${p.customer.fullName}`} action={<div className="flex items-center gap-2"><StatusBadge status={p.status} />
        {can("endorsement:request") && p.status === "ACTIVE" && <Button variant="secondary" onClick={() => setEndorse(true)}>Request endorsement</Button>}
        {can("renewal:request") && <Button onClick={() => setRenew(true)}>Request renewal</Button>}
        {can("claim:submit") && p.status === "ACTIVE" && <Link href={`/claims?new=${p.id}`}><Button variant="secondary">File a claim</Button></Link>}</div>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader title="Schedule" subtitle={`Rated with rule version ${p.ruleVersion}`} />
          <DL items={[["Effective", date(p.effectiveDate)], ["Expiry", date(p.expiryDate)], ["Sum insured", money(p.sumInsured)], ["Deductible", money(p.deductible)], ["Annual premium", money(p.premium)],
            ["Exclusions", p.exclusions.length ? p.exclusions.map(label).join(", ") : "None"], ["Phone", p.customer.phone], ["National ID", p.customer.nationalId], ["KYC", <StatusBadge key="k" status={p.customer.kycStatus} />]]} />
          <div className="border-t border-slate-100 px-5 py-4 dark:border-slate-800"><p className="mb-2 text-xs font-medium text-slate-500">Coverages</p>
            <ul className="grid gap-2 sm:grid-cols-2">{p.product.coverages.map((c) => <li key={c.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">{c.name}<span className="block text-xs text-slate-500">Limit {money(c.limitAmount)} · deductible {money(c.deductible)}</span></li>)}</ul></div>
        </Card>
        <Card><CardHeader title="Insured parties" />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{[{ id: "h", fullName: p.customer.fullName, relationship: "POLICYHOLDER" }, ...p.insuredParties].map((i) => <li key={i.id} className="px-5 py-3 text-sm">{i.fullName}<span className="ml-2 text-xs text-slate-500">{label(i.relationship)}</span></li>)}</ul>
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card><CardHeader title="Endorsements" />{p.endorsements.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{p.endorsements.map((e) => <li key={e.id} className="flex items-center justify-between px-5 py-3 text-sm"><span>{label(e.type)}<span className="block text-xs text-slate-500">Δ premium {money(e.premiumDelta)} · {date(e.createdAt)}</span></span><StatusBadge status={e.status} /></li>)}</ul> : <p className="px-5 py-4 text-sm text-slate-500">None</p>}</Card>
        <Card><CardHeader title="Renewals" />{p.renewals.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{p.renewals.map((r) => <li key={r.id} className="flex items-center justify-between px-5 py-3 text-sm"><span>{money(r.quotedPremium)}<span className="block text-xs text-slate-500">{date(r.createdAt)}</span></span><StatusBadge status={r.status} /></li>)}</ul> : <p className="px-5 py-4 text-sm text-slate-500">None</p>}</Card>
        <Card><CardHeader title="Claims" />{p.claims.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{p.claims.map((c) => <li key={c.id} className="flex items-center justify-between px-5 py-3 text-sm"><Link className="text-brand-600 hover:underline" href={`/claims/${c.id}`}>{c.number}<span className="block text-xs text-slate-500">{money(c.claimedAmount)}</span></Link><StatusBadge status={c.status} /></li>)}</ul> : <p className="px-5 py-4 text-sm text-slate-500">None</p>}</Card>
      </div>
      <Card><CardHeader title="Policy documents" action={can("document:upload") && <UploadDocument endpoint={`/policies/${id}/documents`} kinds={["POLICY_DOCUMENT", "IDENTITY", "SUPPORTING"]} invalidate={["policy"]} />} />
        <DocumentList docs={p.documents} /><p className="px-5 pb-4 text-xs text-slate-500">Identity documents are checked by a MOCK verifier (format only) — not a real KYC provider.</p></Card>
      <Modal open={endorse} onClose={() => setEndorse(false)} title="Request endorsement">
        <form onSubmit={form.handleSubmit((v) => reqEndorse.mutate(v))} className="space-y-4" noValidate>
          <Field label="Change type" htmlFor="etype"><Select id="etype" {...form.register("type")}><option value="SUM_INSURED_CHANGE">Sum insured change</option><option value="CONTACT_CHANGE">Contact phone change</option></Select></Field>
          <Field label={form.watch("type") === "SUM_INSURED_CHANGE" ? "New sum insured (₹)" : "New phone"} htmlFor="evalue" error={form.formState.errors.value?.message}><Input id="evalue" {...form.register("value")} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setEndorse(false)}>Cancel</Button><Button type="submit" loading={reqEndorse.isPending}>Submit for review</Button></div>
        </form>
      </Modal>
      <Confirm open={renew} onClose={() => setRenew(false)} onConfirm={() => reqRenew.mutate(undefined)} loading={reqRenew.isPending} title="Request renewal?" body="The renewal is re-rated with the currently active rule version and sent to underwriting. Allowed from 60 days before to 30 days after expiry." />
    </div>
  );
}

"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DataTable } from "@/components/data-table";
import { Button, Card, Field, Input, Modal, PageHeader, Select, StatusBadge, Textarea } from "@/components/ui";
import { api, newKey, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type C = { id: string; number: string; status: string; claimedAmount: string; submittedAt: string; cause: string; customer: { fullName: string }; policy: { number: string; product: { code: string } }; assignee: { fullName: string } | null; _count: { documents: number } };
const STATUSES = ["SUBMITTED", "DOCUMENTS_REQUIRED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS", "APPROVED", "REJECTED", "APPEALED", "SETTLEMENT_PENDING", "SETTLEMENT_PROCESSING", "SETTLED", "CLOSED"];
const CAUSES = ["COLLISION", "THEFT", "FIRE", "FLOOD", "WATER_DAMAGE", "BURGLARY", "HOSPITALISATION", "ILLNESS", "BAGGAGE_LOSS", "TRIP_CANCELLATION", "STORM"];
const today = () => new Date().toISOString().slice(0, 10);
const schema = z.object({
  policyId: z.string().min(1, "Choose a policy"), cause: z.string().min(1), incidentDate: z.string().min(1, "Required").refine((d) => d <= today(), "Cannot be in the future"),
  claimedAmount: z.coerce.number({ error: "Required" }).positive("Must be positive"), description: z.string().min(10, "At least 10 characters").max(2000),
});

function NewClaim({ onClose, defaultPolicy }: { onClose: () => void; defaultPolicy?: string }) {
  const router = useRouter();
  const [key] = useState(newKey); // one key per form instance: double-submit is deduplicated server-side
  const policies = useQuery({ queryKey: ["policies", "active"], queryFn: () => api<Paged<{ id: string; number: string; product: { name: string }; customer: { fullName: string } }>>("/policies?status=ACTIVE&pageSize=100") });
  const { register, handleSubmit, formState: { errors } } = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { policyId: defaultPolicy ?? "", cause: "COLLISION", incidentDate: today() } });
  const submit = useAction((v: z.output<typeof schema>) => api<{ data: { id: string } }>("/claims", { method: "POST", json: v, idempotencyKey: key }),
    { success: "Claim submitted — please upload evidence", invalidate: ["claims", "dashboard"], onDone: (r) => router.push(`/claims/${r.data.id}`) });
  return (
    <form onSubmit={handleSubmit((v) => submit.mutate(v))} className="space-y-4" noValidate>
      <Field label="Policy" htmlFor="policyId" error={errors.policyId?.message}><Select id="policyId" {...register("policyId")}><option value="">Select…</option>
        {policies.data?.data.map((p) => <option key={p.id} value={p.id}>{p.number} — {p.product.name} ({p.customer.fullName})</option>)}</Select></Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Cause" htmlFor="cause"><Select id="cause" {...register("cause")}>{CAUSES.map((c) => <option key={c} value={c}>{c.replace(/_/g, " ").toLowerCase()}</option>)}</Select></Field>
        <Field label="Incident date" htmlFor="incidentDate" error={errors.incidentDate?.message}><Input id="incidentDate" type="date" max={today()} {...register("incidentDate")} /></Field>
      </div>
      <Field label="Claimed amount (₹)" htmlFor="claimedAmount" error={errors.claimedAmount?.message}><Input id="claimedAmount" type="number" {...register("claimedAmount")} /></Field>
      <Field label="What happened?" htmlFor="description" error={errors.description?.message}><Textarea id="description" {...register("description")} /></Field>
      <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={submit.isPending}>Submit claim</Button></div>
    </form>
  );
}

function ClaimsInner() {
  const { can, user } = useAuth();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (params.get("new")) setOpen(true); }, [params]);
  const [scope, setScope] = useState<"" | "me" | "unassigned">("");
  return (
    <>
      <PageHeader title="Claims" subtitle={user!.role === "CLAIMS_OFFICER" ? "Claim queues and investigations" : "Submit and track claims"}
        action={<div className="flex gap-2">
          {user!.role === "CLAIMS_OFFICER" && <Select aria-label="Queue" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="w-44"><option value="">All claims</option><option value="unassigned">Unassigned</option><option value="me">Assigned to me</option></Select>}
          {can("claim:submit") && <Button onClick={() => setOpen(true)}><Plus className="size-4" />New claim</Button>}</div>} />
      <Card>
        <DataTable<C> queryKey="claims" endpoint="/claims" statuses={STATUSES} params={scope ? { assigned: scope } : {}} searchPlaceholder="Search claim number or customer" columns={[
          { header: "Claim", cell: (c) => <Link className="font-medium text-brand-600 hover:underline" href={`/claims/${c.id}`}>{c.number}</Link> },
          { header: "Customer", cell: (c) => c.customer.fullName }, { header: "Policy", cell: (c) => <span className="text-xs">{c.policy.number}<br /><span className="text-slate-500">{c.policy.product.code} · {c.cause.replace(/_/g, " ").toLowerCase()}</span></span> },
          { header: "Amount", cell: (c) => money(c.claimedAmount), className: "text-right tabular-nums" }, { header: "Docs", cell: (c) => c._count.documents, className: "text-center" },
          { header: "Assignee", cell: (c) => c.assignee?.fullName ?? <span className="text-slate-400">—</span> },
          { header: "Status", cell: (c) => <StatusBadge status={c.status} /> }, { header: "Submitted", cell: (c) => date(c.submittedAt) },
        ]} />
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Submit a claim"><NewClaim onClose={() => setOpen(false)} defaultPolicy={params.get("new") ?? undefined} /></Modal>
    </>
  );
}
export default function ClaimsPage() { return <Suspense><ClaimsInner /></Suspense>; }

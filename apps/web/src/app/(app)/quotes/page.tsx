"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DataTable } from "@/components/data-table";
import { Button, Card, Field, Input, Modal, PageHeader, Select, StatusBadge } from "@/components/ui";
import { api, newKey, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type Quote = { id: string; number: string; status: string; grossPremium: string; ruleVersion: string; createdAt: string; product: { code: string; name: string }; customer: { fullName: string } };
const schema = z.object({
  customerId: z.string().optional(), productCode: z.enum(["MOTOR", "HEALTH", "HOME", "TRAVEL"]),
  sumInsured: z.coerce.number({ error: "Required" }).positive("Must be positive"), deductible: z.coerce.number().min(0, "Cannot be negative"),
  assetAge: z.coerce.number().int().min(0), priorClaims: z.coerce.number().int().min(0).max(99), termDays: z.coerce.number().int().min(1).max(366),
}).refine((v) => v.deductible < v.sumInsured, { path: ["deductible"], message: "Deductible must be below sum insured" });

function NewQuote({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const isAgent = user!.role === "AGENT";
  const customers = useQuery({ queryKey: ["customers", "all"], enabled: isAgent, queryFn: () => api<Paged<{ id: string; fullName: string }>>("/customers?pageSize=100") });
  const { register, handleSubmit, setError, formState: { errors } } = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { productCode: "MOTOR", deductible: 5000, assetAge: 2, priorClaims: 0, termDays: 365 } });
  const create = useAction((v: z.output<typeof schema>) => api<{ data: { id: string } }>("/quotes", { method: "POST", json: v, idempotencyKey: newKey() }),
    { success: "Quote calculated", invalidate: ["quotes"], onDone: (r) => router.push(`/quotes/${r.data.id}`) });
  return (
    <form onSubmit={handleSubmit((v) => (isAgent && !v.customerId ? setError("customerId", { message: "Choose a customer" }) : create.mutate(v)))} className="grid grid-cols-2 gap-4" noValidate>
      {isAgent && <div className="col-span-2"><Field label="Customer" htmlFor="customerId" error={errors.customerId?.message}>
        <Select id="customerId" {...register("customerId")}><option value="">Select customer…</option>{customers.data?.data.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}</Select></Field></div>}
      <Field label="Product" htmlFor="productCode"><Select id="productCode" {...register("productCode")}>{["MOTOR", "HEALTH", "HOME", "TRAVEL"].map((p) => <option key={p}>{p}</option>)}</Select></Field>
      <Field label="Sum insured (₹)" htmlFor="sumInsured" error={errors.sumInsured?.message}><Input id="sumInsured" type="number" inputMode="decimal" {...register("sumInsured")} /></Field>
      <Field label="Deductible (₹)" htmlFor="deductible" error={errors.deductible?.message}><Input id="deductible" type="number" {...register("deductible")} /></Field>
      <Field label="Asset / vehicle age (yrs)" htmlFor="assetAge" error={errors.assetAge?.message}><Input id="assetAge" type="number" {...register("assetAge")} /></Field>
      <Field label="Prior claims (3 yrs)" htmlFor="priorClaims" error={errors.priorClaims?.message}><Input id="priorClaims" type="number" {...register("priorClaims")} /></Field>
      <Field label="Term (days)" htmlFor="termDays" error={errors.termDays?.message}><Input id="termDays" type="number" {...register("termDays")} /></Field>
      <div className="col-span-2 flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={create.isPending}>Calculate premium</Button></div>
    </form>
  );
}

export default function QuotesPage() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader title="Quotes" subtitle="Premiums are computed by the rating engine with an explicit rule version" action={can("quote:create") && <Button onClick={() => setOpen(true)}><Plus className="size-4" />New quote</Button>} />
      <Card>
        <DataTable<Quote> queryKey="quotes" endpoint="/quotes" statuses={["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "ISSUED"]} searchPlaceholder="Search quote number" columns={[
          { header: "Quote", cell: (q) => <Link className="font-medium text-brand-600 hover:underline" href={`/quotes/${q.id}`}>{q.number}</Link> },
          { header: "Customer", cell: (q) => q.customer.fullName }, { header: "Product", cell: (q) => q.product.name },
          { header: "Rule version", cell: (q) => <code className="text-xs">{q.ruleVersion}</code> },
          { header: "Gross premium", cell: (q) => money(q.grossPremium), className: "text-right tabular-nums" },
          { header: "Status", cell: (q) => <StatusBadge status={q.status} /> }, { header: "Created", cell: (q) => date(q.createdAt) },
        ]} />
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="New quote"><NewQuote onClose={() => setOpen(false)} /></Modal>
    </>
  );
}

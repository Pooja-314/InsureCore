"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DataTable } from "@/components/data-table";
import { Button, Card, Field, Input, Modal, PageHeader, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type C = { id: string; fullName: string; email: string; phone: string; nationalId: string; kycStatus: string; createdAt: string; _count: { policies: number; claims: number; quotes: number } };
const schema = z.object({ fullName: z.string().min(2), email: z.string().email(), phone: z.string().regex(/^\+?\d{10,15}$/, "10–15 digits"), dateOfBirth: z.string().min(1, "Required"),
  nationalId: z.string().regex(/^[A-Z0-9]{8,16}$/, "8–16 uppercase letters/digits (synthetic only)") });

export default function Customers() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const create = useAction((v: z.infer<typeof schema>) => api("/customers", { method: "POST", json: v }), { success: "Customer created", invalidate: ["customers"], onDone: () => { setOpen(false); reset(); } });
  return (
    <>
      <PageHeader title="Customers" subtitle="Your book of business — national IDs are encrypted at rest and always masked" action={can("customer:manage") && <Button onClick={() => setOpen(true)}><Plus className="size-4" />Add customer</Button>} />
      <Card><DataTable<C> queryKey="customers" endpoint="/customers" searchPlaceholder="Search name or email" columns={[
        { header: "Name", cell: (c) => <span className="font-medium">{c.fullName}<span className="block text-xs font-normal text-slate-500">{c.email}</span></span> },
        { header: "Phone", cell: (c) => c.phone }, { header: "National ID", cell: (c) => <code className="text-xs">{c.nationalId}</code> }, { header: "KYC", cell: (c) => <StatusBadge status={c.kycStatus} /> },
        { header: "Quotes", cell: (c) => c._count.quotes, className: "text-center" }, { header: "Policies", cell: (c) => c._count.policies, className: "text-center" }, { header: "Claims", cell: (c) => c._count.claims, className: "text-center" },
        { header: "Since", cell: (c) => date(c.createdAt) }]} /></Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Add customer">
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="grid grid-cols-2 gap-4" noValidate>
          <div className="col-span-2"><Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}><Input id="fullName" {...register("fullName")} /></Field></div>
          <Field label="Email" htmlFor="email" error={errors.email?.message}><Input id="email" type="email" {...register("email")} /></Field>
          <Field label="Phone" htmlFor="phone" error={errors.phone?.message}><Input id="phone" {...register("phone")} /></Field>
          <Field label="Date of birth" htmlFor="dob" error={errors.dateOfBirth?.message}><Input id="dob" type="date" {...register("dateOfBirth")} /></Field>
          <Field label="National ID (synthetic)" htmlFor="nid" error={errors.nationalId?.message}><Input id="nid" {...register("nationalId")} /></Field>
          <div className="col-span-2 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={create.isPending}>Create</Button></div>
        </form>
      </Modal>
    </>
  );
}

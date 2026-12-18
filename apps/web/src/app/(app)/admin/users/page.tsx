"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DataTable } from "@/components/data-table";
import { Button, Card, CardHeader, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { date, label } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type U = { id: string; email: string; fullName: string; isActive: boolean; lockedUntil: string | null; createdAt: string; role: { name: string } };
type Roles = { roles: { name: string; description: string; permissions: string[] }[]; permissions: string[] };
const ROLES = ["POLICYHOLDER", "AGENT", "UNDERWRITER", "CLAIMS_OFFICER", "FINANCE_OFFICER", "ADMIN"];
const schema = z.object({ fullName: z.string().min(2), email: z.string().email(), role: z.enum(ROLES as [string, ...string[]]),
  password: z.string().min(12, "Min 12 characters").regex(/[A-Z]/, "Needs an uppercase letter").regex(/[a-z]/, "Needs a lowercase letter").regex(/\d/, "Needs a digit") });

export default function Users() {
  const [open, setOpen] = useState(false);
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<{ data: Roles }>("/admin/roles") });
  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { role: "AGENT" } });
  const create = useAction((v: z.infer<typeof schema>) => api("/admin/users", { method: "POST", json: v }), { success: "User created", invalidate: ["users"], onDone: () => { setOpen(false); reset(); } });
  const update = useAction(({ id, body }: { id: string; body: object }) => api(`/admin/users/${id}`, { method: "PATCH", json: body }), { success: "User updated", invalidate: ["users"] });
  const toggle = useAction(({ role, perms }: { role: string; perms: string[] }) => api(`/admin/roles/${role}/permissions`, { method: "PUT", json: { permissions: perms } }), { success: "Permissions saved", invalidate: ["roles"] });
  return (
    <div className="space-y-6">
      <PageHeader title="Users & roles" subtitle="Changes revoke the user's sessions and are written to the audit trail" action={<Button onClick={() => setOpen(true)}><Plus className="size-4" />Add user</Button>} />
      <Card><DataTable<U> queryKey="users" endpoint="/admin/users" statuses={ROLES} searchPlaceholder="Search name or email" columns={[
        { header: "User", cell: (u) => <span className="font-medium">{u.fullName}<span className="block text-xs font-normal text-slate-500">{u.email}</span></span> }, { header: "Role", cell: (u) => label(u.role.name) },
        { header: "Status", cell: (u) => <StatusBadge status={u.isActive ? (u.lockedUntil && new Date(u.lockedUntil) > new Date() ? "LOCKED" : "ACTIVE") : "CANCELLED"} /> }, { header: "Created", cell: (u) => date(u.createdAt) },
        { header: "", cell: (u) => <div className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => update.mutate({ id: u.id, body: { isActive: !u.isActive } })}>{u.isActive ? "Deactivate" : "Activate"}</Button>
          {u.lockedUntil && <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: u.id, body: { unlock: true } })}>Unlock</Button>}</div> }]} /></Card>
      <Card><CardHeader title="Role → permission matrix" subtitle="Enforced server-side on every request (cached ≤30 s)" />
        {roles.isLoading ? <Spinner /> : roles.data && <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th className="sticky left-0 bg-white px-3 py-2 text-left dark:bg-slate-900">Permission</th>{roles.data.data.roles.map((r) => <th key={r.name} className="px-2 py-2">{label(r.name)}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{roles.data.data.permissions.map((p) => <tr key={p}><td className="sticky left-0 bg-white px-3 py-1.5 font-mono dark:bg-slate-900">{p}</td>
            {roles.data.data.roles.map((r) => { const on = r.permissions.includes(p); return <td key={r.name} className="text-center"><input type="checkbox" aria-label={`${p} for ${r.name}`} checked={on}
              onChange={() => toggle.mutate({ role: r.name, perms: on ? r.permissions.filter((x) => x !== p) : [...r.permissions, p] })} /></td>; })}</tr>)}</tbody></table></div>}</Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Add user">
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4" noValidate>
          <Field label="Full name" htmlFor="fn" error={errors.fullName?.message}><Input id="fn" {...register("fullName")} /></Field>
          <Field label="Email" htmlFor="em" error={errors.email?.message}><Input id="em" type="email" {...register("email")} /></Field>
          <Field label="Role" htmlFor="rl"><Select id="rl" {...register("role")}>{ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}</Select></Field>
          <Field label="Initial password" htmlFor="pw" error={errors.password?.message}><Input id="pw" type="password" autoComplete="new-password" {...register("password")} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={create.isPending}>Create</Button></div>
        </form>
      </Modal>
    </div>
  );
}

"use client";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CalendarClock, FileText, Gavel, Inbox, ShieldCheck, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DataTable } from "@/components/data-table";
import { Card, CardHeader, ErrorState, PageHeader, Spinner, Stat, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date, label, money } from "@/lib/format";

type D = Record<string, unknown> & { claimsByStatus?: { status: string; _count: number }[]; settlementsByStatus?: { status: string; _count: number; _sum: { amount: string | null } }[]; decidedQuotes?: { status: string; _count: number }[] };
type Claim = { id: string; number: string; status: string; claimedAmount: string; submittedAt: string; customer: { fullName: string }; policy: { product: { code: string } } };

function StatusChart({ title, rows }: { title: string; rows: { name: string; value: number }[] }) {
  return (
    <Card><CardHeader title={title} />
      <div className="h-64 p-4" role="img" aria-label={`${title}: ${rows.map((r) => `${r.name} ${r.value}`).join(", ")}`}>
        <ResponsiveContainer><BarChart data={rows} margin={{ left: -20 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-25} textAnchor="end" height={60} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip /><Bar dataKey="value" fill="#3b6cf6" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
      </div>
    </Card>
  );
}

const claimCols = [
  { header: "Claim", cell: (c: Claim) => <Link className="font-medium text-brand-600 hover:underline" href={`/claims/${c.id}`}>{c.number}</Link> },
  { header: "Customer", cell: (c: Claim) => c.customer.fullName },
  { header: "Product", cell: (c: Claim) => c.policy.product.code },
  { header: "Amount", cell: (c: Claim) => money(c.claimedAmount), className: "text-right tabular-nums" },
  { header: "Status", cell: (c: Claim) => <StatusBadge status={c.status} /> },
  { header: "Submitted", cell: (c: Claim) => date(c.submittedAt) },
];

export default function Dashboard() {
  const { user } = useAuth();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["dashboard"], queryFn: () => api<{ data: D }>("/dashboard") });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorState error={error} retry={refetch} />;
  const d = data.data;
  const n = (k: string) => (d[k] as number | undefined) ?? 0;
  const role = user!.role;

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome back, ${user!.fullName?.split(" ")[0]}`} subtitle={`${label(role)} overview · live data`} />
      {role === "POLICYHOLDER" && <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Active policies" value={n("activePolicies")} icon={<ShieldCheck className="size-5" />} />
          <Stat label="Expiring in 45 days" value={n("expiringPolicies")} icon={<CalendarClock className="size-5" />} hint="Request a renewal from the policy page" />
          <Stat label="Annual premium" value={money(d.annualPremium as string)} icon={<Wallet className="size-5" />} />
          <Stat label="Claims needing documents" value={n("documentsRequired")} icon={<AlertCircle className="size-5" />} />
        </div>
        <Card><CardHeader title="My claims" subtitle="Track status and upload evidence" /><DataTable<Claim> queryKey="claims" endpoint="/claims" columns={claimCols} empty="No claims yet" /></Card>
      </>}
      {role === "AGENT" && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Customers" value={n("customers")} icon={<Users className="size-5" />} />
        <Stat label="Applications in underwriting" value={n("pendingApplications")} icon={<FileText className="size-5" />} />
        <Stat label="Renewals due (45d)" value={n("renewalsDue")} icon={<CalendarClock className="size-5" />} />
        <Stat label="Commission (10% demo rate)" value={money(d.commission as string)} icon={<Wallet className="size-5" />} />
      </div>}
      {(role === "UNDERWRITER" || role === "ADMIN") && <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Quotes awaiting decision" value={n("pendingQuotes")} icon={<Inbox className="size-5" />} />
        <Stat label="Pending endorsements" value={n("pendingEndorsements")} icon={<FileText className="size-5" />} />
        <Stat label="Pending renewals" value={n("pendingRenewals")} icon={<CalendarClock className="size-5" />} />
      </div>}
      {role === "UNDERWRITER" && d.decidedQuotes && <StatusChart title="Decision history" rows={d.decidedQuotes.map((r) => ({ name: label(r.status), value: r._count }))} />}
      {(role === "CLAIMS_OFFICER" || role === "ADMIN") && <>
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Unassigned claims" value={n("unassigned")} icon={<Inbox className="size-5" />} />
          <Stat label="My review queue" value={n("myQueue")} icon={<ShieldCheck className="size-5" />} />
          <Stat label="Pending appeals" value={n("pendingAppeals")} icon={<Gavel className="size-5" />} />
        </div>
        {d.claimsByStatus && <StatusChart title="Claims by status" rows={d.claimsByStatus.map((r) => ({ name: label(r.status), value: r._count }))} />}
      </>}
      {role === "CLAIMS_OFFICER" && <Card><CardHeader title="Claim queue" subtitle="Newest first" /><DataTable<Claim> queryKey="claims" endpoint="/claims" columns={claimCols} params={{ status: "SUBMITTED,UNDER_REVIEW,ASSESSMENT_IN_PROGRESS" }} /></Card>}
      {(role === "FINANCE_OFFICER" || role === "ADMIN") && d.settlementsByStatus && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {d.settlementsByStatus.map((s) => <Stat key={s.status} label={`${label(s.status)} settlements`} value={s._count} hint={money(s._sum.amount)} icon={<Wallet className="size-5" />} />)}
      </div>}
      {role === "ADMIN" && <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Users" value={n("users")} icon={<Users className="size-5" />} />
        <Stat label="Failed background jobs" value={n("failedJobs")} icon={<AlertCircle className="size-5" />} hint="Retry from Audit & jobs" />
        <Stat label="Audit events (24h)" value={n("auditEvents24h")} icon={<FileText className="size-5" />} />
      </div>}
      {role !== "POLICYHOLDER" && role !== "AGENT" && <p className="text-xs text-slate-500">Portfolio: {n("activePolicies")} active policies · {n("openClaims")} open claims · {n("quotes")} quotes</p>}
    </div>
  );
}

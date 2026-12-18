"use client";
import { DataTable } from "@/components/data-table";
import { Button, Card, CardHeader, PageHeader, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, label } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type A = { id: string; action: string; entity: string; entityId: string; actorRole: string | null; requestId: string | null; ip: string | null; createdAt: string; data: unknown };
type J = { id: string; queue: string; jobKey: string; status: string; attempts: number; lastError: string | null; updatedAt: string };

export default function Audit() {
  const retry = useAction((id: string) => api(`/admin/jobs/${id}/retry`, { method: "POST" }), { success: "Job re-queued", invalidate: ["jobs"] });
  return (
    <div className="space-y-6">
      <PageHeader title="Audit trail & background jobs" subtitle="Audit rows are append-only (a database trigger blocks UPDATE/DELETE)" />
      <Card><CardHeader title="Background jobs" subtitle="Failed jobs can be re-queued; all handlers are idempotent" />
        <DataTable<J> queryKey="jobs" endpoint="/admin/jobs" statuses={["QUEUED", "RUNNING", "COMPLETED", "FAILED"]} columns={[
          { header: "Queue", cell: (j) => j.queue }, { header: "Key", cell: (j) => <code className="text-xs">{j.jobKey}</code> }, { header: "Status", cell: (j) => <StatusBadge status={j.status} /> },
          { header: "Attempts", cell: (j) => j.attempts }, { header: "Last error", cell: (j) => <span className="text-xs text-red-600">{j.lastError}</span> }, { header: "Updated", cell: (j) => dateTime(j.updatedAt) },
          { header: "", cell: (j) => j.status === "FAILED" && <Button size="sm" variant="secondary" onClick={() => retry.mutate(j.id)}>Retry</Button> }]} /></Card>
      <Card><CardHeader title="Audit events" />
        <DataTable<A> queryKey="audit" endpoint="/admin/audit" searchPlaceholder="Filter by action, e.g. claim.approved" columns={[
          { header: "When", cell: (a) => dateTime(a.createdAt) }, { header: "Action", cell: (a) => <code className="text-xs">{a.action}</code> },
          { header: "Entity", cell: (a) => <span className="text-xs">{a.entity}<span className="block text-slate-500">{a.entityId.slice(-10)}</span></span> },
          { header: "Actor", cell: (a) => a.actorRole ? label(a.actorRole) : "system" }, { header: "Request", cell: (a) => <code className="text-[10px] text-slate-500">{a.requestId?.slice(0, 8) ?? "—"}</code> },
          { header: "Details", cell: (a) => <code className="line-clamp-2 max-w-xs text-[10px] text-slate-500">{a.data ? JSON.stringify(a.data) : ""}</code> }]} /></Card>
    </div>
  );
}

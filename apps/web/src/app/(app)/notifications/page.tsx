"use client";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner } from "@/components/ui";
import { api, type Paged } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type N = { id: string; subject: string; body: string; readAt: string | null; createdAt: string };
export default function Notifications() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["notifications"], queryFn: () => api<Paged<N>>("/notifications?pageSize=50") });
  const read = useAction((id: string) => api(`/notifications/${id}/read`, { method: "POST" }), { success: "Marked as read", invalidate: ["notifications"] });
  return (
    <>
      <PageHeader title="Notifications" subtitle="In-app notifications. Email/SMS copies go to the sandbox outbox (not delivered)." />
      <Card>{isLoading ? <Spinner /> : error ? <ErrorState error={error} retry={refetch} /> : !data?.data.length ? <EmptyState title="You're all caught up" /> :
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">{data.data.map((n) => <li key={n.id} className="flex items-start justify-between gap-4 px-5 py-4">
          <div><p className={`text-sm ${n.readAt ? "" : "font-semibold"}`}>{n.subject}</p><p className="text-sm text-slate-600 dark:text-slate-400">{n.body}</p><p className="mt-1 text-xs text-slate-500">{dateTime(n.createdAt)}</p></div>
          {!n.readAt && <Button size="sm" variant="secondary" onClick={() => read.mutate(n.id)}>Mark read</Button>}</li>)}</ul>}</Card>
    </>
  );
}

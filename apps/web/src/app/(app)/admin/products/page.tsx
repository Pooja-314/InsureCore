"use client";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, CardHeader, ErrorState, PageHeader, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { date, label, money } from "@/lib/format";
import { useAction } from "@/lib/hooks";

type P = { id: string; code: string; name: string; description: string; isActive: boolean; coverages: { id: string; name: string; limitAmount: string; deductible: string; exclusions: string[] }[];
  ruleVersions: { id: string; version: string; isActive: boolean; changeRef: string; approvedBy: string; createdAt: string }[] };

export default function Products() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["products"], queryFn: () => api<{ data: P[] }>("/products") });
  const activate = useAction(({ id, v }: { id: string; v: string }) => api(`/products/${id}/rule-versions/${v}/activate`, { method: "POST" }), { success: "Rule version activated", invalidate: ["products"] });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorState error={error} retry={refetch} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Products, coverage & rating rules" subtitle="Rule versions are immutable code in the engine; activating one changes which version new quotes use" />
      {data.data.map((p) => (
        <Card key={p.id}><CardHeader title={<>{p.name} <code className="ml-2 text-xs text-slate-500">{p.code}</code></>} subtitle={p.description} action={<StatusBadge status={p.isActive ? "ACTIVE" : "CANCELLED"} />} />
          <div className="grid gap-6 p-5 lg:grid-cols-2">
            <div><p className="mb-2 text-xs font-medium uppercase text-slate-500">Coverages</p><ul className="space-y-2">{p.coverages.map((c) => <li key={c.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
              <span className="font-medium">{c.name}</span> · limit {money(c.limitAmount)} · deductible {money(c.deductible)}{c.exclusions.length > 0 && <span className="block text-xs text-slate-500">Excludes {c.exclusions.map(label).join(", ")}</span>}</li>)}</ul></div>
            <div><p className="mb-2 text-xs font-medium uppercase text-slate-500">Rating rule versions</p><ul className="space-y-2">{p.ruleVersions.map((r) => <li key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700">
              <span><code>{r.version}</code><span className="block text-xs text-slate-500">{r.changeRef} · approved by {r.approvedBy} · {date(r.createdAt)}</span></span>
              {r.isActive ? <StatusBadge status="ACTIVE" /> : <Button size="sm" variant="secondary" loading={activate.isPending} onClick={() => activate.mutate({ id: p.id, v: r.version })}>Activate</Button>}</li>)}</ul></div>
          </div>
        </Card>
      ))}
    </div>
  );
}

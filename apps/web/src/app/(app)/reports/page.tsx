"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardHeader, ErrorState, Field, Input, PageHeader, Select, Spinner, Stat } from "@/components/ui";
import { api, qs } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { label, money } from "@/lib/format";

type Summary = { total_claims: number; by_status: Record<string, number>; by_product: Record<string, number>; avg_processing_hours: number | null; approval_ratio: number | null; rejection_ratio: number | null; settlement_total: string; outstanding_claims: number; workload: Record<string, number> };
const COLORS = ["#3b6cf6", "#14b8a6", "#f59e0b", "#ef4444", "#8b5cf6", "#64748b"];

export default function Reports() {
  const { can } = useAuth();
  const [f, setF] = useState({ date_from: "", date_to: "", product: "" });
  const q = qs(f);
  const summary = useQuery({ queryKey: ["an-summary", q], queryFn: () => api<{ data: Summary }>(`/analytics/summary?${q}`) });
  const volumes = useQuery({ queryKey: ["an-vol", q], queryFn: () => api<{ data: { date: string; count: number }[] }>(`/analytics/volumes?${q}`) });
  const anomalies = useQuery({ queryKey: ["an-anom", q], queryFn: () => api<{ data: { note: string; items: { claim_id: string; indicator: string; detail: string }[] } }>(`/analytics/anomalies?${q}`) });
  const risk = useQuery({ queryKey: ["an-risk", q], queryFn: () => api<{ data: { product: string; claims: number; claimed_total: string; settled_total: string; flagged: number }[] }>(`/analytics/risk?${q}`) });
  const fin = useQuery({ queryKey: ["fin-report"], enabled: can("settlement:read"), queryFn: () => api<{ data: { writtenPremium: string; policies: number; settlements: { month: string; product: string; count: number; total: string }[] } }>("/finance/report") });
  const s = summary.data?.data;

  return (
    <div className="space-y-6">
      <PageHeader title="Reports & claims analytics" subtitle="Computed by the FastAPI analytics service from the system of record (synthetic data)" />
      <Card className="grid gap-4 p-4 sm:grid-cols-4">
        <Field label="From" htmlFor="df"><Input id="df" type="date" value={f.date_from} onChange={(e) => setF({ ...f, date_from: e.target.value })} /></Field>
        <Field label="To" htmlFor="dt"><Input id="dt" type="date" value={f.date_to} onChange={(e) => setF({ ...f, date_to: e.target.value })} /></Field>
        <Field label="Product" htmlFor="pr"><Select id="pr" value={f.product} onChange={(e) => setF({ ...f, product: e.target.value })}><option value="">All products</option>{["MOTOR", "HEALTH", "HOME", "TRAVEL"].map((p) => <option key={p}>{p}</option>)}</Select></Field>
      </Card>
      {summary.isLoading ? <Spinner /> : summary.error ? <ErrorState error={summary.error} retry={summary.refetch} /> : s && <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <Stat label="Claims" value={s.total_claims} /><Stat label="Outstanding" value={s.outstanding_claims} />
          <Stat label="Avg processing" value={s.avg_processing_hours === null ? "—" : `${Math.round(s.avg_processing_hours / 24)} d`} hint="submission → decision" />
          <Stat label="Approval ratio" value={s.approval_ratio === null ? "—" : `${Math.round(s.approval_ratio * 100)}%`} /><Stat label="Settled total" value={money(s.settlement_total)} />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card><CardHeader title="Claim volume by submission date" /><div className="h-64 p-4"><ResponsiveContainer><LineChart data={volumes.data?.data ?? []} margin={{ left: -20 }}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="date" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Line dataKey="count" stroke="#3b6cf6" strokeWidth={2} dot /></LineChart></ResponsiveContainer></div></Card>
          <Card><CardHeader title="Claims by product" /><div className="h-64 p-4"><ResponsiveContainer><PieChart><Pie data={Object.entries(s.by_product).map(([name, value]) => ({ name, value }))} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} label>{Object.keys(s.by_product).map((k, i) => <Cell key={k} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div></Card>
          <Card><CardHeader title="Claims by status" /><div className="h-64 p-4"><ResponsiveContainer><BarChart data={Object.entries(s.by_status).map(([k, v]) => ({ name: label(k), value: v }))} margin={{ left: -20 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" /><XAxis dataKey="name" tick={{ fontSize: 9 }} interval={0} angle={-25} textAnchor="end" height={60} /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value" fill="#14b8a6" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></Card>
          <Card><CardHeader title="Officer workload (open claims)" /><ul className="divide-y divide-slate-100 dark:divide-slate-800">{Object.entries(s.workload).map(([k, v]) => <li key={k} className="flex justify-between px-5 py-3 text-sm"><span>{k}</span><span className="font-semibold">{v}</span></li>)}</ul></Card>
        </div>
      </>}
      <Card><CardHeader title="Risk report by product" />
        <table className="w-full text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900/60"><tr>{["Product", "Claims", "Claimed", "Settled", "Flagged for review"].map((h) => <th key={h} className="px-5 py-2 text-left">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{risk.data?.data.map((r) => <tr key={r.product}><td className="px-5 py-2 font-medium">{r.product}</td><td className="px-5 py-2">{r.claims}</td><td className="px-5 py-2">{money(r.claimed_total)}</td><td className="px-5 py-2">{money(r.settled_total)}</td><td className="px-5 py-2">{r.flagged}</td></tr>)}</tbody></table></Card>
      <Card><CardHeader title="Anomaly indicators" subtitle={anomalies.data?.data.note} />
        {anomalies.data?.data.items.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{anomalies.data.data.items.map((a, i) => <li key={i} className="flex justify-between gap-4 px-5 py-3 text-sm"><span><span className="font-medium">{label(a.indicator)}</span><span className="block text-xs text-slate-500">{a.detail}</span></span><code className="text-xs text-slate-500">{a.claim_id.slice(-8)}</code></li>)}</ul> : <p className="px-5 py-4 text-sm text-slate-500">No indicators for this filter.</p>}</Card>
      {fin.data && <Card><CardHeader title="Financial report" subtitle={`Written premium ${money(fin.data.data.writtenPremium)} across ${fin.data.data.policies} policies`} />
        <table className="w-full text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900/60"><tr>{["Month", "Product", "Settlements", "Paid"].map((h) => <th key={h} className="px-5 py-2 text-left">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{fin.data.data.settlements.map((r) => <tr key={r.month + r.product}><td className="px-5 py-2">{r.month}</td><td className="px-5 py-2">{r.product}</td><td className="px-5 py-2">{r.count}</td><td className="px-5 py-2">{money(r.total)}</td></tr>)}</tbody></table></Card>}
    </div>
  );
}

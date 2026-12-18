"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api, qs, type Paged } from "@/lib/api";
import { label } from "@/lib/format";
import { Button, EmptyState, ErrorState, Input, Select, Spinner } from "./ui";

export interface Column<T> { header: string; cell: (row: T) => ReactNode; className?: string }

/** Server-driven table: search, status filter, sort and pagination are all API query params. */
export function DataTable<T extends { id: string }>({ endpoint, columns, statuses, params = {}, searchPlaceholder = "Search…", queryKey, empty = "Nothing here yet", rowHref }:
  { endpoint: string; columns: Column<T>[]; statuses?: string[]; params?: Record<string, string>; searchPlaceholder?: string; queryKey: string; empty?: string; rowHref?: (r: T) => string }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<"desc" | "asc">("desc");
  const query = qs({ page, pageSize: 10, q, status, sort, ...params });
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: [queryKey, query], queryFn: () => api<Paged<T>>(`${endpoint}?${query}`), placeholderData: (p) => p });

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3 dark:border-slate-800">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <Input aria-label="Search" placeholder={searchPlaceholder} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="pl-9" />
        </div>
        {statuses && (
          <Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-52">
            <option value="">All statuses</option>{statuses.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </Select>
        )}
        <Button variant="secondary" aria-label={`Sort ${sort === "desc" ? "oldest first" : "newest first"}`} onClick={() => setSort(sort === "desc" ? "asc" : "desc")}>
          {sort === "desc" ? <ArrowDownWideNarrow className="size-4" /> : <ArrowUpNarrowWide className="size-4" />}{sort === "desc" ? "Newest" : "Oldest"}
        </Button>
      </div>
      {isLoading ? <Spinner /> : error ? <ErrorState error={error} retry={refetch} /> : !data?.data.length ? <EmptyState title={empty} hint={q || status ? "Try clearing the filters" : undefined} /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900/60">
              <tr>{columns.map((c) => <th key={c.header} scope="col" className={`px-4 py-2.5 font-medium ${c.className ?? ""}`}>{c.header}</th>)}</tr>
            </thead>
            <tbody className={`divide-y divide-slate-100 dark:divide-slate-800 ${isFetching ? "opacity-60" : ""}`}>
              {data.data.map((row) => (
                <tr key={row.id} className={rowHref ? "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50" : ""} onClick={rowHref ? () => { window.location.href = rowHref(row); } : undefined}>
                  {columns.map((c) => <td key={c.header} className={`px-4 py-3 ${c.className ?? ""}`}>{c.cell(row)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.meta.total > 0 && (
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800">
          <span>{data.meta.total} records · page {data.meta.page} of {Math.max(1, data.meta.totalPages)}</span>
          <div className="flex gap-1">
            <Button size="sm" variant="secondary" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button>
            <Button size="sm" variant="secondary" aria-label="Next page" disabled={page >= data.meta.totalPages} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button>
          </div>
        </div>
      )}
    </div>
  );
}

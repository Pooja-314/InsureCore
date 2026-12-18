"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { api, ApiError, refresh } from "@/lib/api";
import { date } from "@/lib/format";
import { Button, Select, StatusBadge, useToast } from "./ui";

const MAX = 5 * 1024 * 1024;
const TYPES = ["application/pdf", "image/png", "image/jpeg"];

export function UploadDocument({ endpoint, kinds, invalidate }: { endpoint: string; kinds: string[]; invalidate: string[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState(kinds[0]);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  async function onFile(f: File | undefined) {
    if (!f) return;
    // Client checks are for fast feedback only; the API re-validates size and magic bytes.
    if (!TYPES.includes(f.type)) return toast("error", "Only PDF, PNG or JPEG files are accepted");
    if (f.size > MAX) return toast("error", "File exceeds 5 MB");
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", f);
    setBusy(true);
    try {
      await api(endpoint, { method: "POST", body: fd });
      toast("success", "Document uploaded");
      invalidate.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e) { toast("error", (e as ApiError).message); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {kinds.length > 1 && <Select aria-label="Document type" value={kind} onChange={(e) => setKind(e.target.value)} className="w-48">{kinds.map((k) => <option key={k} value={k}>{k.replace(/_/g, " ").toLowerCase()}</option>)}</Select>}
      <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" id={`file-${endpoint}`} onChange={(e) => onFile(e.target.files?.[0])} />
      <Button variant="secondary" loading={busy} onClick={() => input.current?.click()}><Upload className="size-4" />Upload file</Button>
      <span className="text-xs text-slate-500">PDF/PNG/JPEG · max 5 MB</span>
    </div>
  );
}

export function DocumentList({ docs }: { docs: { id: string; kind: string; originalName: string; createdAt: string; verification?: string }[] }) {
  const toast = useToast();
  async function download(id: string) {
    try {
      await refresh().catch(() => undefined);
      const r = await api<{ data: { url: string } }>(`/documents/${id}/url`);
      window.location.href = r.data.url; // short-lived signed URL issued after server-side authorization
    } catch (e) { toast("error", (e as Error).message); }
  }
  if (!docs.length) return <p className="px-5 py-4 text-sm text-slate-500">No documents uploaded.</p>;
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
          <div className="min-w-0"><p className="truncate font-medium">{d.originalName}</p><p className="text-xs text-slate-500">{d.kind.replace(/_/g, " ").toLowerCase()} · {date(d.createdAt)}</p></div>
          <div className="flex items-center gap-2">{d.verification && d.verification !== "NOT_APPLICABLE" && <StatusBadge status={d.verification} />}
            <Button size="sm" variant="ghost" onClick={() => download(d.id)} aria-label={`Download ${d.originalName}`}><Download className="size-4" /></Button></div>
        </li>
      ))}
    </ul>
  );
}

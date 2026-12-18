"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui";

/** Mutation + success/error toast + cache invalidation, the pattern every action button uses. */
export function useAction<V, R = unknown>(fn: (v: V) => Promise<R>, { success, invalidate = [] as string[], onDone }: { success: string; invalidate?: string[]; onDone?: (r: R) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => { toast("success", success); invalidate.forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onDone?.(r); },
    onError: (e: Error) => toast("error", e.message),
  });
}

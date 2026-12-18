import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "@/components/data-table";
import { StatusBadge, ToastProvider } from "@/components/ui";
import { api, ApiError, qs } from "@/lib/api";
import { money, toneOf } from "@/lib/format";

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
afterEach(() => vi.restoreAllMocks());

describe("format helpers", () => {
  it("formats INR and maps statuses to tones", () => {
    expect(money("1234.5")).toMatch(/1,234\.5/);
    expect(money(null)).toBe("—");
    expect(toneOf("REJECTED")).toBe("red");
    expect(toneOf("SETTLED")).toBe("green");
    expect(qs({ a: 1, b: "", c: undefined, d: "x" })).toBe("a=1&d=x");
  });
  it("StatusBadge renders a human label", () => {
    render(<StatusBadge status="DOCUMENTS_REQUIRED" />);
    expect(screen.getByText("Documents required")).toBeInTheDocument();
  });
});

describe("api client", () => {
  it("throws ApiError with server code and message", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json({ error: { code: "DUPLICATE_CLAIM", message: "already exists" } }, 409));
    await expect(api("/claims", { method: "POST", json: {} })).rejects.toMatchObject({ status: 409, code: "DUPLICATE_CLAIM" });
  });
  it("refreshes once on 401 and retries the request", async () => {
    const f = vi.spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => json({ error: { code: "TOKEN_INVALID" } }, 401))
      .mockImplementationOnce(() => json({ data: { accessToken: "new" } }))
      .mockImplementationOnce(() => json({ data: [1] }));
    expect(await api("/policies")).toEqual({ data: [1] });
    expect(f).toHaveBeenCalledTimes(3);
    expect(new Headers(f.mock.calls[2][1]!.headers).get("authorization")).toBe("Bearer new");
  });
  it("sends Idempotency-Key header", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(() => json({ data: {} }));
    await api("/settlements/1/process", { method: "POST", idempotencyKey: "abc-12345" });
    expect(new Headers(f.mock.calls[0][1]!.headers).get("Idempotency-Key")).toBe("abc-12345");
    expect(new ApiError(400, "X", "m")).toBeInstanceOf(Error);
  });
});

describe("DataTable", () => {
  const cols = [{ header: "Number", cell: (r: { id: string; number: string }) => r.number }];
  it("loads rows, paginates and filters via query params", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(() => json({ data: [{ id: "1", number: "CLM-1" }], meta: { page: 1, pageSize: 10, total: 25, totalPages: 3 } }));
    wrap(<DataTable queryKey="t" endpoint="/claims" columns={cols} statuses={["SUBMITTED"]} />);
    expect(await screen.findByText("CLM-1")).toBeInTheDocument();
    expect(screen.getByText(/25 records/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Next page"));
    await waitFor(() => expect(String(f.mock.calls.at(-1)![0])).toContain("page=2"));
    fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "SUBMITTED" } });
    await waitFor(() => expect(String(f.mock.calls.at(-1)![0])).toMatch(/status=SUBMITTED.*|page=1/));
  });
  it("shows empty and error states", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => json({ data: [], meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 } }));
    wrap(<DataTable queryKey="e" endpoint="/x" columns={cols} empty="No claims yet" />);
    expect(await screen.findByText("No claims yet")).toBeInTheDocument();
    vi.spyOn(globalThis, "fetch").mockImplementation(() => json({ error: { code: "FORBIDDEN", message: "Missing permission" } }, 403));
    wrap(<DataTable queryKey="f" endpoint="/y" columns={cols} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Missing permission");
  });
});

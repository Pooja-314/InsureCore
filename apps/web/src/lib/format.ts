const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
export const money = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "—" : inr.format(Number(v)));
export const date = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const dateTime = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
export const label = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

type Tone = "gray" | "blue" | "amber" | "green" | "red" | "violet";
const TONES: Record<string, Tone> = {
  ACTIVE: "green", APPROVED: "green", SETTLED: "green", COMPLETED: "green", ISSUED: "green", SUCCEEDED: "green", MOCK_VERIFIED: "green", DELIVERED: "green", SENT: "green",
  SUBMITTED: "blue", UNDER_REVIEW: "blue", ASSESSMENT_IN_PROGRESS: "violet", PROCESSING: "violet", SETTLEMENT_PROCESSING: "violet", RUNNING: "violet",
  DOCUMENTS_REQUIRED: "amber", PENDING: "amber", SETTLEMENT_PENDING: "amber", APPEALED: "amber", DRAFT: "gray", QUEUED: "gray",
  REJECTED: "red", FAILED: "red", EXPIRED: "gray", CANCELLED: "red", CLOSED: "gray", LAPSED: "red", MOCK_REJECTED: "red", LOCKED: "red",
};
export const toneOf = (s: string): Tone => TONES[s] ?? "gray";

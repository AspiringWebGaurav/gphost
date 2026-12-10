export type TestState = "untested" | "testing" | "active" | "expired" | "invalid" | "error";

export interface SavedVerificationData {
  status: "connected" | "invalid_key" | "not_configured" | "cooldown" | "network_error" | "expired";
  valid: boolean;
  plan?: "premium_permanent" | "unlimited_api" | "free" | "pro";
  httpStatus?: number;
  maskedKey?: string;
  message: string;
  intervalDays: number;
  testedAt: string;
  nextCheckDueAt: string;
  isDue: boolean;
}

export interface CandidateTestResult {
  valid: boolean;
  status: string;
  plan?: string;
  message?: string;
}

export const INTERVAL_OPTIONS = [
  { value: 7, label: "1 Week (7 Days)" },
  { value: 10, label: "10 Days" },
  { value: 14, label: "2 Weeks (14 Days)" },
  { value: 30, label: "1 Month (30 Days)" },
];

export function formatRelativeDueDate(isoStr: string): string {
  const diffMs = new Date(isoStr).getTime() - Date.now();
  if (diffMs <= 0) return "Due now";
  const days = Math.ceil(diffMs / 86400000);
  if (days <= 0) return "Due today";
  if (days === 1) return "In 1 day";
  return `In ${days} days`;
}

export function formatDateTime(isoStr: string): string {
  try {
    const d = new Date(isoStr);
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return isoStr;
  }
}

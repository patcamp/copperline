const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const money = (n: number | string) => usd.format(Number(n));

export const shortDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";

export function daysOverdue(dueDate: string | null | undefined): number {
  if (!dueDate) return 0;
  const diff = Date.now() - new Date(dueDate + "T00:00:00").getTime();
  return Math.max(0, Math.floor(diff / 86_400_000));
}

export type AgingBucket = "current" | "d1_30" | "d31_60" | "d61_90" | "d90_plus";

export function agingBucket(dueDate: string | null | undefined): AgingBucket {
  const od = daysOverdue(dueDate);
  if (od <= 0) return "current";
  if (od <= 30) return "d1_30";
  if (od <= 60) return "d31_60";
  if (od <= 90) return "d61_90";
  return "d90_plus";
}

export const BUCKET_LABEL: Record<AgingBucket, string> = {
  current: "Current",
  d1_30: "1–30 days",
  d31_60: "31–60 days",
  d61_90: "61–90 days",
  d90_plus: "90+ days",
};

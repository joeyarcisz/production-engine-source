export function dollarsToCents(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Amount must be a non-negative number");
  return Math.round((amount + Number.EPSILON) * 100);
}

export function centsToDollars(value: number | null | undefined) {
  return value == null ? "" : (value / 100).toFixed(2);
}

export function gearMoney(value: number | null | undefined) {
  if (value == null) return "Not set";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value / 100);
}

export function stringList(value: unknown): string[] | null {
  if (value == null || value === "") return null;
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  if (typeof value === "string") return value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
  throw new Error("List value must be text or an array");
}

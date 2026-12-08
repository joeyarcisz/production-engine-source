import { qbRequest } from "@/lib/quickbooks";

export interface PnlComputed {
  netIncomeCents: number;
  totalIncomeCents: number;
  totalExpensesCents: number;
  grossProfitCents: number;
  currency: string;
  startPeriod: string;
  endPeriod: string;
}

export interface AgingComputed {
  totalCents: number;
  buckets: {
    current: number;
    days1to30: number;
    days31to60: number;
    days61to90: number;
    days91plus: number;
  };
  bucket61PlusCents: number;
  asOf: string;
  currency: string;
}

export interface CashPositionComputed {
  cashOnHandCents: number;
  bankAccountCount: number;
  bankAccounts: Array<{ name: string; balanceCents: number }>;
  asOf: string;
  currency: string;
}

export interface BalanceSheetComputed {
  cashOnHandCents: number;
  bankAccounts: Array<{ name: string; balanceCents: number }>;
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
  totalEquityCents: number;
  currency: string;
  asOf: string;
}
export async function queryQuickBooksReport(report: string, start?: Date, end?: Date) {
  const params = new URLSearchParams(); if (start) params.set("start_date", start.toISOString().slice(0, 10)); if (end) params.set("end_date", end.toISOString().slice(0, 10));
  const response = await qbRequest(`/reports/${report}?${params}`); if (!response.ok) throw new Error(`QuickBooks ${report} report failed`); return response.json();
}
export const getProfitAndLoss = (start?: Date, end?: Date) => queryQuickBooksReport("ProfitAndLoss", start, end);
export const getBalanceSheet = (end?: Date) => queryQuickBooksReport("BalanceSheet", undefined, end);
export const getAgedReceivables = () => queryQuickBooksReport("AgedReceivables");
export const getAgedPayables = () => queryQuickBooksReport("AgedPayables");
export function deriveCashPosition() { return { source: "quickbooks" }; }

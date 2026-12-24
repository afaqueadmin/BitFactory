/**
 * Client-side totals for the customer's Invoices page. Same rules as the
 * admin cards (api/accounting/invoices/summary.ts): issued, overdue and
 * processing invoices are owed, less the payments already recorded.
 */

export type InvoiceFilter = "all" | "open" | "overdue" | "paid";

export interface SummaryInvoice {
  status: string;
  dueDate: string | Date;
  totalAmount: unknown;
  costPayments?: { amount: number }[];
}

const OWED = ["ISSUED", "OVERDUE", "PROCESSING"];

export const isOwed = (invoice: SummaryInvoice) =>
  OWED.includes(invoice.status);

/** Marked overdue, or still owed with a due date before today. */
export function isOverdue(invoice: SummaryInvoice, now = new Date()) {
  if (!isOwed(invoice)) return false;
  if (invoice.status === "OVERDUE") return true;
  // PROCESSING means the customer has already paid.
  if (invoice.status === "PROCESSING") return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return new Date(invoice.dueDate) < today;
}

export function matchesFilter(invoice: SummaryInvoice, filter: InvoiceFilter) {
  if (filter === "open") return isOwed(invoice);
  if (filter === "overdue") return isOverdue(invoice);
  if (filter === "paid") return invoice.status === "PAID";
  return true;
}

export function summarizeInvoices(invoices: SummaryInvoice[]) {
  const owed = invoices.filter(isOwed);
  const outstanding = owed.reduce((sum, invoice) => {
    const paid = (invoice.costPayments ?? []).reduce(
      (total, payment) => total + Number(payment.amount),
      0,
    );
    return sum + Math.max(0, Number(invoice.totalAmount) - paid);
  }, 0);
  return {
    openAmount: Math.round(outstanding * 100) / 100,
    openCount: owed.length,
    overdueCount: owed.filter((i) => isOverdue(i)).length,
    paidCount: invoices.filter((i) => i.status === "PAID").length,
  };
}

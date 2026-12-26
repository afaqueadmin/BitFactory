import type { InvoiceStatus } from "@prisma/client";
import type { PillTone } from "@/components/portal/ui";

export function invoiceTone(status: InvoiceStatus): PillTone {
  switch (status) {
    case "PAID":
      return "success";
    case "OVERDUE":
      return "danger";
    case "PROCESSING":
      return "warning";
    case "ISSUED":
      return "accent";
    default:
      return "neutral";
  }
}

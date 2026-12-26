import { NextRequest, NextResponse } from "next/server";
import { authorizeStaff } from "@/lib/auth/authorization";
import { prisma } from "@/lib/prisma";
import { deleteObject } from "@/lib/storage/r2";

// DELETE /api/admin/payment-documents/[id] - Remove a payment PDF
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await authorizeStaff(request, ["invoice_pdf_settings.edit"]);
    if ("response" in auth) return auth.response;
    const { id } = await params;

    const document = await prisma.paymentDocument.findUnique({
      where: { id },
      select: { pdfKey: true },
    });
    if (!document) {
      return NextResponse.json(
        { error: "Payment document not found" },
        { status: 404 },
      );
    }

    await prisma.paymentDocument.delete({ where: { id } });
    await deleteObject(document.pdfKey);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting payment document:", error);
    return NextResponse.json(
      { error: "Failed to delete the payment document" },
      { status: 500 },
    );
  }
}

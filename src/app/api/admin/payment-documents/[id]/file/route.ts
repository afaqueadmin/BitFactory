import { NextRequest, NextResponse } from "next/server";
import { authorizeStaff } from "@/lib/auth/authorization";
import { prisma } from "@/lib/prisma";
import { presignDownload } from "@/lib/storage/r2";

// GET /api/admin/payment-documents/[id]/file - Open a payment PDF
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await authorizeStaff(request, ["invoice_pdf_settings.view"]);
    if ("response" in auth) return auth.response;
    const { id } = await params;

    const document = await prisma.paymentDocument.findUnique({
      where: { id },
      select: { pdfKey: true, pdfName: true },
    });
    if (!document) {
      return NextResponse.json({ error: "No PDF on file" }, { status: 404 });
    }

    return NextResponse.redirect(
      await presignDownload(document.pdfKey, { fileName: document.pdfName }),
      302,
    );
  } catch (error) {
    console.error("Error opening payment document:", error);
    return NextResponse.json(
      { error: "Failed to open the PDF" },
      { status: 500 },
    );
  }
}

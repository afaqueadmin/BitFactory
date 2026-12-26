import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { presignDownload } from "@/lib/storage/r2";

/**
 * GET /api/admin/payment-documents/[id]/file - Open a payment PDF.
 *
 * Deliberately public (no staff auth): this link is meant to be pasted into
 * payment option details and opened by customers reading an invoice, not
 * just staff. The id is an unguessable cuid, and it only ever exposes the
 * one PDF the admin chose to publish here, never a listing.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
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

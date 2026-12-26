import { NextRequest, NextResponse } from "next/server";
import { authorizeStaff } from "@/lib/auth/authorization";
import { prisma } from "@/lib/prisma";
import { cleanFileName, verifyUploadedPdf } from "@/lib/storage/r2";

const MAX_TITLE_LENGTH = 200;

// GET /api/admin/payment-documents - List payment PDFs, newest first
export async function GET(request: NextRequest) {
  try {
    const auth = await authorizeStaff(request, ["invoice_pdf_settings.view"]);
    if ("response" in auth) return auth.response;

    const documents = await prisma.paymentDocument.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, pdfName: true, createdAt: true },
    });

    return NextResponse.json({ success: true, data: documents });
  } catch (error) {
    console.error("Error fetching payment documents:", error);
    return NextResponse.json(
      { error: "Failed to fetch payment documents" },
      { status: 500 },
    );
  }
}

// POST /api/admin/payment-documents - Save a newly uploaded payment PDF
export async function POST(request: NextRequest) {
  try {
    const auth = await authorizeStaff(request, ["invoice_pdf_settings.edit"]);
    if ("response" in auth) return auth.response;
    const userId = auth.userId;

    const body: { title?: unknown; key?: unknown; fileName?: unknown } =
      await request.json();

    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }
    if (title.length > MAX_TITLE_LENGTH) {
      return NextResponse.json(
        { error: `Title must be at most ${MAX_TITLE_LENGTH} characters` },
        { status: 400 },
      );
    }

    const verified = await verifyUploadedPdf(body.key, "payment-document");
    if (!verified.ok) {
      return NextResponse.json({ error: verified.error }, { status: 400 });
    }

    const document = await prisma.paymentDocument.create({
      data: {
        title,
        pdfKey: verified.key,
        pdfName: cleanFileName(body.fileName) || "document.pdf",
        createdBy: userId,
      },
      select: { id: true, title: true, pdfName: true, createdAt: true },
    });

    return NextResponse.json({ success: true, data: document });
  } catch (error) {
    console.error("Error saving payment document:", error);
    return NextResponse.json(
      { error: "Failed to save the payment document" },
      { status: 500 },
    );
  }
}

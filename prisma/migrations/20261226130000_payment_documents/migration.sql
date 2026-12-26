-- CreateTable
CREATE TABLE "payment_documents" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "pdfKey" TEXT NOT NULL,
    "pdfName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,

    CONSTRAINT "payment_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_documents_createdBy_idx" ON "payment_documents"("createdBy");

-- AddForeignKey
ALTER TABLE "payment_documents" ADD CONSTRAINT "payment_documents_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

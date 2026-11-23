-- DropIndex
DROP INDEX "Photo_ownerId_createdAt_idx";

-- DropIndex
DROP INDEX "Photo_status_createdAt_idx";

-- AlterTable
ALTER TABLE "Photo" ADD COLUMN     "seq" SERIAL NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Photo_seq_key" ON "Photo"("seq");

-- CreateIndex
CREATE INDEX "Photo_status_createdAt_seq_idx" ON "Photo"("status", "createdAt", "seq");

-- CreateIndex
CREATE INDEX "Photo_ownerId_createdAt_seq_idx" ON "Photo"("ownerId", "createdAt", "seq");

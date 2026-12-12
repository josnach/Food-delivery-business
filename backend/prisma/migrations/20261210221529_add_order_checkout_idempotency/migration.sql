/*
  Warnings:

  - A unique constraint covering the columns `[checkoutRequestKey]` on the table `Order` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "checkoutRequestHash" TEXT,
ADD COLUMN     "checkoutRequestKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Order_checkoutRequestKey_key" ON "Order"("checkoutRequestKey");

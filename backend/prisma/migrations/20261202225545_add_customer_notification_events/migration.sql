-- CreateEnum
CREATE TYPE "CustomerNotificationEventType" AS ENUM ('ORDER_PLACED', 'PAYMENT_CONFIRMED', 'ORDER_PREPARING', 'ORDER_READY', 'ORDER_DISPATCHED', 'ORDER_DELIVERED');

-- CreateEnum
CREATE TYPE "CustomerNotificationEventStatus" AS ENUM ('NOT_CONFIGURED', 'QUEUED', 'SENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "CustomerNotificationEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "eventType" "CustomerNotificationEventType" NOT NULL,
    "status" "CustomerNotificationEventStatus" NOT NULL DEFAULT 'NOT_CONFIGURED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerNotificationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerNotificationEvent_status_createdAt_idx" ON "CustomerNotificationEvent"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerNotificationEvent_orderId_createdAt_idx" ON "CustomerNotificationEvent"("orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationEvent_orderId_eventType_key" ON "CustomerNotificationEvent"("orderId", "eventType");

-- AddForeignKey
ALTER TABLE "CustomerNotificationEvent" ADD CONSTRAINT "CustomerNotificationEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

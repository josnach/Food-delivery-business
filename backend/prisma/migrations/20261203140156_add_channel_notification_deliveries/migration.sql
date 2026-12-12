-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('WHATSAPP', 'EMAIL', 'SMS');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'FAILED', 'SKIPPED', 'NOT_CONFIGURED');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "notifyEmail" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notifySms" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notifyWhatsApp" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CustomerNotificationDelivery" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "providerMessageId" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerNotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerNotificationDelivery_status_nextAttemptAt_idx" ON "CustomerNotificationDelivery"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "CustomerNotificationDelivery_eventId_idx" ON "CustomerNotificationDelivery"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotificationDelivery_eventId_channel_key" ON "CustomerNotificationDelivery"("eventId", "channel");

-- AddForeignKey
ALTER TABLE "CustomerNotificationDelivery" ADD CONSTRAINT "CustomerNotificationDelivery_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CustomerNotificationEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

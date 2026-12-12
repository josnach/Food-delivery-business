import "dotenv/config";

import { prisma } from "../src/lib/prisma";
import {
  processNotificationQueue,
  recordCustomerNotificationEvent,
} from "../src/lib/notifications";

async function createStaleTestDelivery(
  orderNumber: string,
  attempts: number,
) {
  const order = await prisma.order.create({
    data: {
      orderNumber,
      customerName: "Notification Recovery Test",
      customerEmail: "notification-test@example.com",
      customerPhone: "08000000000",
      subtotalKobo: 100000,
      totalKobo: 100000,
      deliveryMethod: "PICKUP",
      notifyEmail: true,
    },
  });

  await prisma.$transaction(
    async (tx) => {
      await recordCustomerNotificationEvent(
        tx,
        order.id,
        "ORDER_PLACED",
      );
    },
    {
      maxWait: 15000,
      timeout: 30000,
    },
  );

  const event = await prisma.customerNotificationEvent.findFirst({
    where: {
      orderId: order.id,
      eventType: "ORDER_PLACED",
    },
    include: { deliveries: true },
  });

  if (!event) {
    throw new Error(`Event not created for ${orderNumber}`);
  }

  const delivery = event.deliveries.find(
    (item) => item.channel === "EMAIL",
  );

  if (!delivery) {
    throw new Error(`Email delivery not created for ${orderNumber}`);
  }

  const staleDate = new Date(Date.now() - 11 * 60 * 1000);

  await prisma.customerNotificationDelivery.update({
    where: { id: delivery.id },
    data: {
      status: "SENDING",
      attempts,
      maxAttempts: 5,
      updatedAt: staleDate,
      lastError: null,
    },
  });

  await prisma.customerNotificationEvent.update({
    where: { id: event.id },
    data: { status: "SENDING" },
  });

  return {
    orderId: order.id,
    eventId: event.id,
    deliveryId: delivery.id,
  };
}

async function main() {
  // Prevent any provider from sending a real notification.
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.WHATSAPP_TEMPLATE_NAME;
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;
  delete process.env.TERMII_API_KEY;
  delete process.env.TERMII_SENDER_ID;

  const createdOrderIds: string[] = [];

  try {
    console.log("\n===== CREATE STALE TEST DELIVERIES =====");

    const recoverable = await createStaleTestDelivery(
      `NOTIFY-RECOVERY-${Date.now()}-A`,
      2,
    );

    createdOrderIds.push(recoverable.orderId);

    const exhausted = await createStaleTestDelivery(
      `NOTIFY-RECOVERY-${Date.now()}-B`,
      5,
    );

    createdOrderIds.push(exhausted.orderId);

    console.log("Recoverable delivery:", recoverable.deliveryId);
    console.log("Exhausted delivery:", exhausted.deliveryId);

    console.log("\n===== RECOVER DELIVERY WITH ATTEMPTS REMAINING =====");

    await processNotificationQueue(recoverable.deliveryId);

    const recovered =
      await prisma.customerNotificationDelivery.findUnique({
        where: { id: recoverable.deliveryId },
        include: { event: true },
      });

    if (!recovered) {
      throw new Error("Recoverable delivery was not found.");
    }

    const delayMinutes =
      (recovered.nextAttemptAt.getTime() - Date.now()) / 60000;

    console.log("Status:", recovered.status);
    console.log("Attempts:", recovered.attempts);
    console.log("Scheduled delay (minutes):", delayMinutes.toFixed(2));
    console.log("Parent event:", recovered.event.status);

   const recoveryPassed =
  recovered.status === "QUEUED" &&
  recovered.attempts === 2 &&
  delayMinutes >= 1.8 &&
  delayMinutes <= 2.2;

    console.log("\n===== RECOVER EXHAUSTED DELIVERY =====");

    await processNotificationQueue(exhausted.deliveryId);

    const failed =
      await prisma.customerNotificationDelivery.findUnique({
        where: { id: exhausted.deliveryId },
        include: { event: true },
      });

    if (!failed) {
      throw new Error("Exhausted delivery was not found.");
    }

    console.log("Status:", failed.status);
    console.log("Attempts:", failed.attempts);
    console.log("Last error:", failed.lastError);
    console.log("Parent event:", failed.event.status);

    const exhaustedPassed =
      failed.status === "FAILED" &&
      failed.attempts === 5 &&
      failed.event.status === "FAILED";

    console.log("\n===== ASSERTIONS =====");
    console.log("Stale delivery recovered:", recoveryPassed);
    console.log("Exhausted delivery failed:", exhaustedPassed);
    console.log("PASSED:", recoveryPassed && exhaustedPassed);

    if (!recoveryPassed || !exhaustedPassed) {
      throw new Error("One or more recovery assertions failed.");
    }
  } finally {
    console.log("\n===== CLEANUP =====");

    for (const orderId of createdOrderIds) {
      await prisma.customerNotificationEvent.deleteMany({
        where: { orderId },
      });

      await prisma.order.deleteMany({
        where: { id: orderId },
      });
    }

    console.log("Temporary test records deleted.");
  }
}

main()
  .catch((error) => {
    console.error("\nRECOVERY TEST FAILED:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

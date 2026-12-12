import "dotenv/config";

import { prisma } from "../src/lib/prisma";
import {
  processNotificationQueue,
  recordCustomerNotificationEvent,
} from "../src/lib/notifications";

async function main() {
  // Remove provider credentials so this test cannot send real messages.
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.WHATSAPP_TEMPLATE_NAME;
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;
  delete process.env.TERMII_API_KEY;
  delete process.env.TERMII_SENDER_ID;

  const orderNumber = `NOTIFY-WORKER-TEST-${Date.now()}`;
  let orderId: string | undefined;

  try {
    console.log("\n===== CREATE TEMPORARY TEST ORDER =====");

    const order = await prisma.order.create({
      data: {
        orderNumber,
        customerName: "Notification Worker Test",
        customerEmail: "notification-test@example.com",
        customerPhone: "08000000000",
        subtotalKobo: 100000,
        totalKobo: 100000,
        deliveryMethod: "PICKUP",
        notifyWhatsApp: false,
        notifyEmail: true,
        notifySms: false,
      },
    });

    orderId = order.id;
    console.log("Temporary order created:", order.orderNumber);

    console.log("\n===== RECORD TEST NOTIFICATION EVENT =====");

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
      include: {
        deliveries: true,
      },
    });

    if (!event) {
      throw new Error("Test notification event was not created.");
    }

    const emailDelivery = event.deliveries.find(
      (delivery) => delivery.channel === "EMAIL",
    );

    if (!emailDelivery) {
      throw new Error("Test email delivery was not created.");
    }

    console.log("Initial email delivery status:", emailDelivery.status);

    console.log("\n===== QUEUE ONLY THE TEST EMAIL DELIVERY =====");

    await prisma.customerNotificationDelivery.update({
      where: { id: emailDelivery.id },
      data: {
        status: "QUEUED",
        attempts: 0,
        nextAttemptAt: new Date(),
        lastError: null,
        providerMessageId: null,
        sentAt: null,
      },
    });

    await prisma.customerNotificationEvent.update({
      where: { id: event.id },
      data: { status: "QUEUED" },
    });

    console.log("Test delivery ID:", emailDelivery.id);

    console.log("\n===== PROCESS ONLY THE TEST DELIVERY =====");

    await processNotificationQueue(emailDelivery.id);

    const finalDelivery =
      await prisma.customerNotificationDelivery.findUnique({
        where: { id: emailDelivery.id },
        include: { event: true },
      });

    if (!finalDelivery) {
      throw new Error("Test delivery disappeared during processing.");
    }

    console.log("\n===== WORKER TEST RESULT =====");
    console.log("Delivery status:", finalDelivery.status);
    console.log("Attempts:", finalDelivery.attempts);
    console.log("Parent event status:", finalDelivery.event.status);
    console.log("Last error:", finalDelivery.lastError);

    const passed =
      finalDelivery.status === "NOT_CONFIGURED" &&
      finalDelivery.attempts === 0 &&
      finalDelivery.event.status === "NOT_CONFIGURED";

    console.log("\n===== ASSERTIONS =====");
    console.log("Unconfigured provider handled:", finalDelivery.status === "NOT_CONFIGURED");
    console.log("Attempt count restored:", finalDelivery.attempts === 0);
    console.log("Parent event refreshed:", finalDelivery.event.status === "NOT_CONFIGURED");
    console.log("PASSED:", passed);

    if (!passed) {
      throw new Error("Notification worker test assertions failed.");
    }
  } finally {
    console.log("\n===== CLEANUP =====");

    if (orderId) {
      await prisma.customerNotificationEvent.deleteMany({
        where: { orderId },
      });

      await prisma.order.deleteMany({
        where: { id: orderId },
      });

      console.log("Temporary test records deleted.");
    }
  }
}

main()
  .catch((error) => {
    console.error("\nNOTIFICATION WORKER TEST FAILED:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

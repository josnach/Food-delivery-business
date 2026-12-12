import "dotenv/config";

const providerVariables = [
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_TEMPLATE_NAME",
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
  "TERMII_API_KEY",
  "TERMII_SENDER_ID",
];

for (const variable of providerVariables) {
  delete process.env[variable];
}

import { prisma } from "../src/lib/prisma";
import { recordCustomerNotificationEvent } from "../src/lib/notifications";

const ROLLBACK_MARKER = "NOTIFICATION_TEST_ROLLBACK";

async function main() {
  try {
    await prisma.$transaction(
      async (tx) => {
        const testOrderNumber = `TEST-NOTIFY-${Date.now()}`;

        // Case 1: Customer opted out of every channel.
        const optedOutOrder = await tx.order.create({
          data: {
            orderNumber: `${testOrderNumber}-OPT-OUT`,
            customerName: "Notification Test Customer",
            customerPhone: "08000000000",
            subtotalKobo: 100000,
            totalKobo: 100000,
            deliveryMethod: "PICKUP",
            notifyWhatsApp: false,
            notifyEmail: false,
            notifySms: false,
          },
        });

        const optedOutEvent =
          await recordCustomerNotificationEvent(
            tx,
            optedOutOrder.id,
            "ORDER_PLACED",
          );

        const optedOutDeliveries =
          await tx.customerNotificationDelivery.findMany({
            where: { eventId: optedOutEvent.id },
            orderBy: { channel: "asc" },
            select: { channel: true, status: true, attempts: true },
          });

        // Case 2: Customer opted into email but has no email address.
        const missingEmailOrder = await tx.order.create({
          data: {
            orderNumber: `${testOrderNumber}-NO-EMAIL`,
            customerName: "Notification Test Customer",
            customerPhone: "08000000000",
            customerEmail: null,
            subtotalKobo: 100000,
            totalKobo: 100000,
            deliveryMethod: "PICKUP",
            notifyWhatsApp: false,
            notifyEmail: true,
            notifySms: false,
          },
        });

        const missingEmailEvent =
          await recordCustomerNotificationEvent(
            tx,
            missingEmailOrder.id,
            "ORDER_PLACED",
          );

        const missingEmailDeliveries =
          await tx.customerNotificationDelivery.findMany({
            where: { eventId: missingEmailEvent.id },
            orderBy: { channel: "asc" },
            select: { channel: true, status: true, attempts: true },
          });

        // Case 3: Email consent and recipient exist, but no provider is configured.
        const unconfiguredOrder = await tx.order.create({
          data: {
            orderNumber: `${testOrderNumber}-NO-PROVIDER`,
            customerName: "Notification Test Customer",
            customerPhone: "08000000000",
            customerEmail: "notification-test@example.com",
            subtotalKobo: 100000,
            totalKobo: 100000,
            deliveryMethod: "PICKUP",
            notifyWhatsApp: false,
            notifyEmail: true,
            notifySms: false,
          },
        });

        const unconfiguredEvent =
          await recordCustomerNotificationEvent(
            tx,
            unconfiguredOrder.id,
            "ORDER_PLACED",
          );

        const unconfiguredDeliveries =
          await tx.customerNotificationDelivery.findMany({
            where: { eventId: unconfiguredEvent.id },
            orderBy: { channel: "asc" },
            select: { channel: true, status: true, attempts: true },
          });

        console.log("\n===== OPTED-OUT CUSTOMER =====");
        console.log({
          parentStatus: optedOutEvent.status,
          deliveries: optedOutDeliveries,
        });

        console.log("\n===== MISSING EMAIL RECIPIENT =====");
        console.log({
          parentStatus: missingEmailEvent.status,
          deliveries: missingEmailDeliveries,
        });

        console.log("\n===== PROVIDER NOT CONFIGURED =====");
        console.log({
          parentStatus: unconfiguredEvent.status,
          deliveries: unconfiguredDeliveries,
        });

        const allOptedOutSkipped =
          optedOutEvent.status === "SKIPPED" &&
          optedOutDeliveries.length === 3 &&
          optedOutDeliveries.every(
            (item) => item.status === "SKIPPED" && item.attempts === 0,
          );

        const missingEmailSkipped =
          missingEmailDeliveries.find(
            (item) => item.channel === "EMAIL",
          )?.status === "SKIPPED";

        const providerNotConfigured =
          unconfiguredEvent.status === "NOT_CONFIGURED" &&
          unconfiguredDeliveries.find(
            (item) => item.channel === "EMAIL",
          )?.status === "NOT_CONFIGURED";

        console.log("\n===== TEST ASSERTIONS =====");
        console.log({
          allOptedOutSkipped,
          missingEmailSkipped,
          providerNotConfigured,
          passed:
            allOptedOutSkipped &&
            missingEmailSkipped &&
            providerNotConfigured,
        });

        throw new Error(ROLLBACK_MARKER);
      },
      { maxWait: 10000, timeout: 30000 },
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === ROLLBACK_MARKER
    ) {
      console.log(
        "\nTest transaction rolled back successfully. No test records were retained.",
      );
      return;
    }

    throw error;
  }
}

main()
  .catch((error) => {
    console.error("\nNotification test failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

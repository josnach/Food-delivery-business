import "dotenv/config";

import { prisma } from "../src/lib/prisma";
import {
  processNotificationQueue,
  recordCustomerNotificationEvent,
} from "../src/lib/notifications";

async function main() {
  const originalFetch = globalThis.fetch;

  const originalEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL,
    WHATSAPP_ACCESS_TOKEN: process.env.WHATSAPP_ACCESS_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
    WHATSAPP_TEMPLATE_NAME: process.env.WHATSAPP_TEMPLATE_NAME,
    TERMII_API_KEY: process.env.TERMII_API_KEY,
    TERMII_SENDER_ID: process.env.TERMII_SENDER_ID,
  };

  let mockedRequestCount = 0;
  let orderId: string | undefined;

  try {
    console.log("\n===== CONFIGURE MOCK PROVIDER =====");

    // Fake credentials make the email channel appear configured.
    // These credentials are never sent to an external service.
    process.env.RESEND_API_KEY = "test-only-fake-resend-key";
    process.env.RESEND_FROM_EMAIL =
      "VEE'S TASTE <onboarding@resend.dev>";

    // Keep other channels disabled.
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_TEMPLATE_NAME;
    delete process.env.TERMII_API_KEY;
    delete process.env.TERMII_SENDER_ID;

    // Intercept every fetch request. Only the expected Resend URL
    // is accepted, and it receives a simulated HTTP 503 response.
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      _init?: RequestInit,
    ): Promise<Response> => {
      const url = String(input);

      mockedRequestCount += 1;

      console.log("Intercepted provider request:", url);

      if (url !== "https://api.resend.com/emails") {
        throw new Error(
          `Unexpected external request blocked by test: ${url}`,
        );
      }

      return new Response(
        JSON.stringify({
          message: "Simulated Resend service outage for testing.",
        }),
        {
          status: 503,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }) as typeof fetch;

    console.log("Mock provider installed.");
    console.log("Real external requests are intercepted.");

    console.log("\n===== CREATE TEMPORARY TEST ORDER =====");

    const order = await prisma.order.create({
      data: {
        orderNumber: `NOTIFY-FAILURE-TEST-${Date.now()}`,
        customerName: "Notification Failure Test",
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

    console.log("\n===== RECORD NOTIFICATION EVENT =====");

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

    console.log("Initial delivery status:", emailDelivery.status);

    if (emailDelivery.status !== "QUEUED") {
      throw new Error(
        `Expected QUEUED delivery, received ${emailDelivery.status}.`,
      );
    }

    console.log("\n===== SIMULATE PROVIDER FAILURE =====");

    await processNotificationQueue(emailDelivery.id);

    const finalDelivery =
      await prisma.customerNotificationDelivery.findUnique({
        where: { id: emailDelivery.id },
        include: { event: true },
      });

    if (!finalDelivery) {
      throw new Error("Test delivery disappeared during processing.");
    }

    const delayMinutes =
      (finalDelivery.nextAttemptAt.getTime() - Date.now()) / 60000;

    console.log("\n===== PROVIDER FAILURE RESULT =====");
    console.log("Delivery status:", finalDelivery.status);
    console.log("Attempts:", finalDelivery.attempts);
    console.log("Parent event status:", finalDelivery.event.status);
    console.log("Last error:", finalDelivery.lastError);
    console.log("Retry delay (minutes):", delayMinutes.toFixed(2));
    console.log("Mocked provider requests:", mockedRequestCount);

    const statusPassed = finalDelivery.status === "QUEUED";
    const attemptsPassed = finalDelivery.attempts === 1;
    const parentPassed = finalDelivery.event.status === "QUEUED";
    const errorPassed =
      finalDelivery.lastError ===
      "Simulated Resend service outage for testing.";
    const retryPassed =
      delayMinutes >= 0.9 && delayMinutes <= 1.2;
    const mockPassed = mockedRequestCount === 1;

    const passed =
      statusPassed &&
      attemptsPassed &&
      parentPassed &&
      errorPassed &&
      retryPassed &&
      mockPassed;

    console.log("\n===== ASSERTIONS =====");
    console.log("Failed request returned to queue:", statusPassed);
    console.log("Attempt count incremented:", attemptsPassed);
    console.log("Parent event refreshed:", parentPassed);
    console.log("Provider error recorded:", errorPassed);
    console.log("One-minute retry scheduled:", retryPassed);
    console.log("Exactly one mocked request:", mockPassed);
    console.log("PASSED:", passed);

    if (!passed) {
      throw new Error(
        "Provider failure test assertions failed.",
      );
    }
  } finally {
    console.log("\n===== CLEANUP =====");

    // Restore the real fetch implementation before finishing.
    globalThis.fetch = originalFetch;

    // Restore the environment variables as they were before testing.
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }

    if (orderId) {
      await prisma.customerNotificationEvent.deleteMany({
        where: { orderId },
      });

      await prisma.order.deleteMany({
        where: { id: orderId },
      });

      console.log("Temporary test records deleted.");
    }

    console.log("Original fetch and environment restored.");
  }
}

main()
  .catch((error) => {
    console.error("\nPROVIDER FAILURE TEST FAILED:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

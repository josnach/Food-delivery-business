
import type {
  CustomerNotificationEventType,
  NotificationChannel,
  NotificationDeliveryStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from './prisma';
import nodemailer from 'nodemailer';

type ChannelPreference = {
  channel: NotificationChannel;
  optedIn: boolean;
  configured: boolean;
  recipientAvailable: boolean;
};

type ProviderResult = {
  messageId: string | null;
};

type DeliveryContext = {
  id: string;
  channel: NotificationChannel;
  attempts: number;
  maxAttempts: number;
  event: {
    id: string;
    eventType: CustomerNotificationEventType;
    order: {
      orderNumber: string;
      customerName: string;
      customerEmail: string | null;
        customerPhone: string;
        notifyWhatsApp: boolean;
        notifyEmail: boolean;
         notifySms: boolean;
    };
  };
};

const WORKER_INTERVAL_MS = 5_000;
const MAX_BATCH_SIZE = 10;
const REQUEST_TIMEOUT_MS = 15_000;

export function isNotificationChannelConfigured(
  channel: NotificationChannel,
): boolean {
  switch (channel) {
    case 'WHATSAPP':
      return Boolean(
        process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
          process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() &&
          process.env.WHATSAPP_TEMPLATE_NAME?.trim(),
      );

        case 'EMAIL':
      return Boolean(
        process.env.SMTP_HOST?.trim() &&
          process.env.SMTP_USER?.trim() &&
          process.env.SMTP_PASS?.trim() &&
          process.env.SMTP_FROM_EMAIL?.trim(),
      );

    case 'SMS':
      return Boolean(
        process.env.TERMII_API_KEY?.trim() &&
          process.env.TERMII_SENDER_ID?.trim(),
      );

    default:
      return false;
  }
}
function isDeliveryOptedIn(delivery: DeliveryContext): boolean {
  return delivery.channel === 'EMAIL' &&
    delivery.event.order.notifyEmail;
}

export async function recordCustomerNotificationEvent(
  tx: Prisma.TransactionClient,
  orderId: string,
  eventType: CustomerNotificationEventType,
) {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      customerEmail: true,
      customerPhone: true,
      notifyWhatsApp: true,
      notifyEmail: true,
      notifySms: true,
    },
  });

  if (!order) {
    throw new Error(
      `Cannot record notification: order ${orderId} was not found.`,
    );
  }

  const event = await tx.customerNotificationEvent.upsert({
    where: {
      orderId_eventType: {
        orderId,
        eventType,
      },
    },
    create: {
      orderId,
      eventType,
      status: 'NOT_CONFIGURED',
    },
    update: {},
  });

  const preferences: ChannelPreference[] = [
    {
      channel: 'EMAIL',
      optedIn: order.notifyEmail,
      configured: isNotificationChannelConfigured('EMAIL'),
      recipientAvailable: Boolean(order.customerEmail?.trim()),
    },
  ];

  const deliveries = preferences.map((preference) => {
    let status: NotificationDeliveryStatus;
    let lastError: string | null = null;

    if (!preference.optedIn) {
      status = 'SKIPPED';
      lastError = 'Customer did not opt in to this channel.';
    } else if (!preference.recipientAvailable) {
      status = 'SKIPPED';
      lastError = 'No recipient contact information is available.';
    } else if (!preference.configured) {
      status = 'NOT_CONFIGURED';
      lastError = 'The notification provider is not configured.';
    } else {
      status = 'QUEUED';
    }

    return {
      eventId: event.id,
      channel: preference.channel,
      status,
      lastError,
    };
  });

  await tx.customerNotificationDelivery.createMany({
    data: deliveries,
    skipDuplicates: true,
  });

  await refreshParentEventStatus(tx, event.id);
}

async function refreshParentEventStatus(
  db: typeof prisma | Prisma.TransactionClient,
  eventId: string,
) {
  const deliveries = await db.customerNotificationDelivery.findMany({
    where: { eventId },
    select: { status: true },
  });

  const statuses = deliveries.map((delivery) => delivery.status);

  let status:
    | 'NOT_CONFIGURED'
    | 'QUEUED'
    | 'SENDING'
    | 'SENT'
    | 'FAILED'
    | 'SKIPPED'
    | 'UNKNOWN' = 'NOT_CONFIGURED';

  if (statuses.includes('SENDING')) {
    status = 'SENDING';
  } else if (statuses.includes('QUEUED')) {
    status = 'QUEUED';
  } else if (statuses.includes('UNKNOWN')) {
    status = 'UNKNOWN';
  } else if (statuses.includes('FAILED')) {
    status = 'FAILED';
  } else if (statuses.includes('SENT')) {
    status = 'SENT';
  } else if (
    statuses.length > 0 &&
    statuses.every((item) => item === 'SKIPPED')
  ) {
    status = 'SKIPPED';
  }

  await db.customerNotificationEvent.update({
    where: { id: eventId },
    data: {
      status,
      sentAt: status === 'SENT' ? new Date() : null,
    },
  });
}

function normalizePhoneNumber(value: string): string {
  let phone = value.replace(/[^\d+]/g, '');

  if (phone.startsWith('+')) {
    phone = phone.slice(1);
  }

  if (phone.startsWith('0')) {
    phone = `234${phone.slice(1)}`;
  } else if (phone.startsWith('234')) {
    // Already in Nigerian international format.
  } else if (phone.length === 10) {
    phone = `234${phone}`;
  }

  if (!/^\d{10,15}$/.test(phone)) {
    throw new Error('The customer phone number is not valid for messaging.');
  }

  return phone;
}

function eventMessage(eventType: CustomerNotificationEventType): string {
  switch (eventType) {
    case 'ORDER_PLACED':
      return 'We have received your order and will keep you updated.';
    case 'PAYMENT_CONFIRMED':
      return 'Your payment has been confirmed.';
    case 'ORDER_PREPARING':
      return 'Your order is now being prepared.';
    case 'ORDER_READY':
      return 'Your order is ready.';
    case 'ORDER_DISPATCHED':
      return 'Your order is on its way.';
    case 'ORDER_DELIVERED':
      return "Your order has been marked as delivered. Thank you for choosing VEE'S TASTE.";
    default:
      return 'There is an update regarding your order.';
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

class ProviderResponseError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'ProviderResponseError';
  }
}

async function readProviderResponse(response: Response): Promise<Record<string, unknown>> {
  const body = await response.text();

  let parsed: Record<string, unknown> = {};

  try {
    parsed = body ? JSON.parse(body) as Record<string, unknown> : {};
  } catch {
    parsed = {};
  }

  if (!response.ok) {
    const message =
      typeof parsed.message === 'string'
        ? parsed.message
        : typeof parsed.error === 'string'
          ? parsed.error
          : `Provider request failed with HTTP ${response.status}.`;

    throw new ProviderResponseError(message.slice(0, 500), response.status);
  }

  return parsed;
}

async function sendWhatsApp(
  delivery: DeliveryContext,
): Promise<ProviderResult> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim();

  if (!token || !phoneNumberId || !templateName) {
    throw new Error('WhatsApp provider is not configured.');
  }

  const apiVersion = process.env.WHATSAPP_API_VERSION?.trim() || 'v23.0';
  const recipient = normalizePhoneNumber(delivery.event.order.customerPhone);

  const response = await fetch(
    `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipient,
        type: 'template',
        template: {
          name: templateName,
          language: {
            code: process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || 'en',
          },
          components: [
            {
              type: 'body',
              parameters: [
                {
                  type: 'text',
                  text: delivery.event.order.orderNumber,
                },
                {
                  type: 'text',
                  text: eventMessage(delivery.event.eventType),
                },
              ],
            },
          ],
        },
      }),
    },
  );

  const body = await readProviderResponse(response);
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const firstMessage = messages[0] as Record<string, unknown> | undefined;

  return {
    messageId:
      typeof firstMessage?.id === 'string' ? firstMessage.id : null,
  };
}


async function sendEmail(
  delivery: DeliveryContext,
): Promise<ProviderResult> {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = port === 465;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const fromEmail = process.env.SMTP_FROM_EMAIL?.trim();
  const fromName = process.env.SMTP_FROM_NAME?.trim() || "VEE'S TASTE";
  const to = delivery.event.order.customerEmail?.trim();

  if (!host || !user || !pass || !fromEmail || !to) {
    throw new Error('SMTP provider or customer email is not configured.');
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid SMTP port configuration.');
  }

  const orderNumber = escapeHtml(delivery.event.order.orderNumber);
  const customerName = escapeHtml(delivery.event.order.customerName);
  const message = escapeHtml(eventMessage(delivery.event.eventType));

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure,
    auth: {
      user,
      pass,
    },
    connectionTimeout: 60_000,
    greetingTimeout: 60_000,
    socketTimeout: 60_000,
    pool: false,
  });

  try {
    const result = await transporter.sendMail({
      from: {
        name: fromName,
        address: fromEmail,
      },
      to,
      subject: `VEE'S TASTE order update - ${delivery.event.order.orderNumber}`,
      text:
        `Hello ${delivery.event.order.customerName},\n\n` +
        `${eventMessage(delivery.event.eventType)}\n\n` +
        `Order: ${delivery.event.order.orderNumber}\n\n` +
        `Thank you for choosing VEE'S TASTE.`,
      html: `
        <div style="font-family:Arial,sans-serif;color:#302d25;line-height:1.7;max-width:600px;margin:auto">
          <h2 style="color:#a17b31">VEE'S TASTE</h2>
          <p>Hello ${customerName},</p>
          <p>${message}</p>
          <p><strong>Order:</strong> ${orderNumber}</p>
          <p>Thank you for choosing VEE'S TASTE.</p>
        </div>
      `,
    });

    return {
      messageId: result.messageId || null,
    };
  } finally {
    transporter.close();
  }
}


async function sendSms(
  delivery: DeliveryContext,
): Promise<ProviderResult> {
  const apiKey = process.env.TERMII_API_KEY?.trim();
  const senderId = process.env.TERMII_SENDER_ID?.trim();

  if (!apiKey || !senderId) {
    throw new Error('SMS provider is not configured.');
  }

  const recipient = normalizePhoneNumber(delivery.event.order.customerPhone);
  const baseUrl =
    process.env.TERMII_BASE_URL?.trim() ||
    'https://api.ng.termii.com/api/sms/send';

  const message =
    `VEE'S TASTE: ${eventMessage(delivery.event.eventType)} ` +
    `Order ${delivery.event.order.orderNumber}.`;

  const response = await fetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      api_key: apiKey,
      to: recipient,
      from: senderId,
      sms: message,
      type: 'plain',
      channel: process.env.TERMII_CHANNEL?.trim() || 'generic',
    }),
  });

  const body = await readProviderResponse(response);

  return {
    messageId:
      typeof body.message_id === 'string'
        ? body.message_id
        : typeof body.messageId === 'string'
          ? body.messageId
          : null,
  };
}

async function sendThroughProvider(
  delivery: DeliveryContext,
): Promise<ProviderResult> {
  switch (delivery.channel) {
    case 'WHATSAPP':
      return sendWhatsApp(delivery);
    case 'EMAIL':
      return sendEmail(delivery);
    case 'SMS':
      return sendSms(delivery);
    default:
      throw new Error('Unsupported notification channel.');
  }
}

function isConfirmedProviderRejection(error: unknown): boolean {
  if (error instanceof ProviderResponseError) {
    return error.statusCode >= 400 && error.statusCode < 500;
  }

  if (error && typeof error === 'object') {
    const smtpError = error as {
      responseCode?: unknown;
      response?: unknown;
    };

    return (
      typeof smtpError.responseCode === 'number' &&
      smtpError.responseCode >= 400 &&
      smtpError.responseCode < 600 &&
      typeof smtpError.response === 'string'
    );
  }

  return false;
}

function retryDelayMs(attempt: number): number {
  const minutes = Math.min(60, 2 ** Math.max(0, attempt - 1));
  return minutes * 60 * 1000;
}



async function claimNextDelivery(
  onlyDeliveryId?: string,
): Promise<DeliveryContext | null> {
  while (true) {
    const now = new Date();

    const candidate = await prisma.customerNotificationDelivery.findFirst({
        where: {
        ...(onlyDeliveryId ? { id: onlyDeliveryId } : {}),
        status: 'QUEUED',
        nextAttemptAt: { lte: now },
      },
      orderBy: [
        { nextAttemptAt: 'asc' },
        { createdAt: 'asc' },
      ],
      select: {
        id: true,
        attempts: true,
        maxAttempts: true,
      },
    });

    if (!candidate) return null;

    if (candidate.attempts >= candidate.maxAttempts) {
      await prisma.customerNotificationDelivery.updateMany({
        where: {
          id: candidate.id,
          status: 'QUEUED',
          attempts: { gte: candidate.maxAttempts },
        },
        data: {
          status: 'FAILED',
          lastError: 'Maximum delivery attempts reached.',
        },
      });

      continue;
    }

    const claimed = await prisma.customerNotificationDelivery.updateMany({
      where: {
        id: candidate.id,
        status: 'QUEUED',
        nextAttemptAt: { lte: now },
        attempts: { lt: candidate.maxAttempts },
      },
      data: {
        status: 'SENDING',
        attempts: { increment: 1 },
        lastError: null,
      },
    });

    if (claimed.count !== 1) continue;

    const delivery = await prisma.customerNotificationDelivery.findUnique({
      where: { id: candidate.id },
      select: {
        id: true,
        channel: true,
        attempts: true,
        maxAttempts: true,
        event: {
          select: {
            id: true,
            eventType: true,
            order: {
              select: {
                orderNumber: true,
                customerName: true,
                customerEmail: true,
                customerPhone: true,
                notifyWhatsApp: true,
                notifyEmail: true,
                notifySms: true,
              },
            },
          },
        },
      },
    });

    if (delivery) return delivery;
  }
}



async function processDelivery(delivery: DeliveryContext): Promise<void> {
    try {
      if (!isDeliveryOptedIn(delivery)) {
  await prisma.customerNotificationDelivery.update({
    where: { id: delivery.id },
    data: {
      status: 'SKIPPED',
      attempts: { decrement: 1 },
      lastError: 'Delivery blocked because the customer did not opt in to this channel.',
    },
  });

  await refreshParentEventStatus(prisma, delivery.event.id);
  return;
}
    if (!isNotificationChannelConfigured(delivery.channel)) {
      await prisma.customerNotificationDelivery.update({
        where: { id: delivery.id },
        data: {
            status: 'NOT_CONFIGURED',
             attempts: { decrement: 1 },
          lastError: 'The notification provider is not configured.',
        },
      });

      await refreshParentEventStatus(prisma, delivery.event.id);
      return;
    }

    const result = await sendThroughProvider(delivery);

    await prisma.customerNotificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: 'SENT',
        providerMessageId: result.messageId,
        sentAt: new Date(),
        lastError: null,
      },
    });

    await refreshParentEventStatus(prisma, delivery.event.id);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message.slice(0, 1000)
        : 'Unknown notification provider error.';

    const confirmedRejection = isConfirmedProviderRejection(error);
    const permanentlyFailed = delivery.attempts >= delivery.maxAttempts;

    await prisma.customerNotificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: !confirmedRejection
          ? 'UNKNOWN'
          : permanentlyFailed
            ? 'FAILED'
            : 'QUEUED',
        lastError: confirmedRejection
          ? message
          : `Delivery outcome is uncertain. The provider may have accepted the message. Manual review is required. ${message}`,
        nextAttemptAt:
          confirmedRejection && !permanentlyFailed
            ? new Date(Date.now() + retryDelayMs(delivery.attempts))
            : new Date(),
      },
    });

    await refreshParentEventStatus(prisma, delivery.event.id);

    console.error(
      `[notifications] ${delivery.channel} delivery ${delivery.id} failed: ${message}`,
    );
  }
}

let workerRunning = false;
let workerInterval: ReturnType<typeof setInterval> | null = null;

async function recoverStaleDeliveries(
  onlyDeliveryId?: string,
): Promise<void> {
  const staleBefore = new Date(Date.now() - 10 * 60 * 1000);

  const stale = await prisma.customerNotificationDelivery.findMany({
      where: {
         ...(onlyDeliveryId ? { id: onlyDeliveryId } : {}),
      status: 'SENDING',
      updatedAt: { lt: staleBefore },
    },
    select: {
      id: true,
      eventId: true,
      attempts: true,
      maxAttempts: true,
    },
  });

  for (const delivery of stale) {
    await prisma.customerNotificationDelivery.updateMany({
      where: {
        id: delivery.id,
        status: 'SENDING',
        updatedAt: { lt: staleBefore },
      },
      data: {
        status: 'UNKNOWN',
        lastError:
          'Delivery was interrupted while sending. The provider may have received the message. Review the provider before retrying.',
      },
    });

    await refreshParentEventStatus(prisma, delivery.eventId);
  }
}

export async function processNotificationQueue(
  onlyDeliveryId?: string,
): Promise<void> {
  if (workerRunning) return;

  workerRunning = true;

  try {
    await recoverStaleDeliveries(onlyDeliveryId);

    for (let index = 0; index < MAX_BATCH_SIZE; index += 1) {
     const delivery = await claimNextDelivery(onlyDeliveryId);

      if (!delivery) break;

      await processDelivery(delivery);
    }
  } catch (error) {
    console.error('[notifications] Worker error:', error);
  } finally {
    workerRunning = false;
  }
}

export function startNotificationWorker(): void {
  if (workerInterval) return;

  console.log('[notifications] Delivery worker started.');

  void processNotificationQueue();

  workerInterval = setInterval(() => {
    void processNotificationQueue();
  }, WORKER_INTERVAL_MS);
}

export function stopNotificationWorker(): void {
  if (workerInterval) {
    clearInterval(workerInterval);
    workerInterval = null;
  }
}

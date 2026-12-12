-- Add UNKNOWN to both notification status enums.
-- An interrupted send may have reached the provider, so it must not be retried automatically.

ALTER TYPE "CustomerNotificationEventStatus" ADD VALUE 'UNKNOWN';
ALTER TYPE "NotificationDeliveryStatus" ADD VALUE 'UNKNOWN';

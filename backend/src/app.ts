import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { healthRouter } from './routes/health';
import { productsRouter } from './routes/products';
import { cateringRouter } from './routes/catering';
import { ordersRouter } from './routes/orders';
import { adminRouter } from './routes/admin';
import { adminCatalogRouter } from './routes/adminCatalog';
import { adminUploadsRouter } from './routes/adminUploads';
import { adminOrdersRouter } from './routes/adminOrders';
import { adminDeliveryAreasRouter, deliveryAreasRouter } from './routes/deliveryAreas';
import { adminSettingsRouter, publicSettingsRouter } from './routes/settings';
import { adminCustomersRouter } from './routes/adminCustomers';
import { adminFollowUpsRouter } from './routes/adminFollowUps';
import { adminPaymentsRouter } from './routes/adminPayments';
import { adminKitchenRouter } from './routes/adminKitchen';
import { adminPickupsRouter } from './routes/adminPickups';
import { adminDashboardRouter } from './routes/adminDashboard';
import { adminCateringRouter } from './routes/adminCatering';
import { adminStaffRouter } from './routes/adminStaff';
import { adminReportsRouter } from './routes/adminReports';
import { adminNotificationsRouter } from './routes/adminNotifications';
import { adminActivityLogRouter } from './routes/adminActivityLog';
import { reviewsRouter } from './routes/reviews';
import { adminReviewsRouter } from './routes/adminReviews';
import { adminPromotionsRouter } from './routes/adminPromotions';
import { customerAuthRouter } from './routes/customerAuth';
import { customerCartRouter } from './routes/customerCart';
import { customerAddressesRouter } from './routes/customerAddresses';

export const app = express();

app.use(helmet());
const configuredFrontendOrigins = (process.env.FRONTEND_ORIGIN ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

if (
  process.env.NODE_ENV === 'production' &&
  configuredFrontendOrigins.length === 0
) {
  throw new Error('FRONTEND_ORIGIN must be configured in production.');
}

const allowedFrontendOrigins =
  configuredFrontendOrigins.length > 0
    ? configuredFrontendOrigins
    : ['http://localhost:5173'];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedFrontendOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(null, false);
    },
  }),
);
app.use(express.json({ limit: '1mb' }));

app.use('/api/health', healthRouter);
app.use('/api/products', productsRouter);
app.use('/api/catering', cateringRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/delivery-areas', deliveryAreasRouter);
app.use('/api/settings', publicSettingsRouter);
app.use('/api/customer/auth', customerAuthRouter);
app.use('/api/customer/cart', customerCartRouter);
app.use('/api/customer/addresses', customerAddressesRouter);

app.use('/api/admin', adminRouter);
app.use('/api/admin/dashboard', adminDashboardRouter);
app.use('/api/admin/catalog', adminCatalogRouter);
app.use('/api/admin/uploads', adminUploadsRouter);
app.use('/api/admin/orders', adminOrdersRouter);
app.use('/api/reviews', reviewsRouter);
app.use('/api/admin/delivery-areas', adminDeliveryAreasRouter);
app.use('/api/admin/settings', adminSettingsRouter);
app.use('/api/admin/customers', adminCustomersRouter);
app.use('/api/admin/follow-ups', adminFollowUpsRouter);
app.use('/api/admin/payments', adminPaymentsRouter);
app.use('/api/admin/kitchen', adminKitchenRouter);
app.use('/api/admin/pickups', adminPickupsRouter);
app.use('/api/admin/catering', adminCateringRouter);
app.use('/api/admin/staff', adminStaffRouter);
app.use('/api/admin/reports', adminReportsRouter);
app.use('/api/admin/notifications', adminNotificationsRouter);
app.use('/api/admin/activity-log', adminActivityLogRouter);
app.use('/api/admin/reviews', adminReviewsRouter);
app.use('/api/admin/promotions', adminPromotionsRouter);




app.use((_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'The requested resource was not found.' } });
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(error);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' } });
});


import 'dotenv/config';
import { app } from './app';
import { prisma } from './lib/prisma';
import {
  startNotificationWorker,
  stopNotificationWorker,
} from './lib/notifications';

const port = Number(process.env.PORT ?? 4000);

const server = app.listen(port, () => {
  console.log(`VEE'S TASTE API listening on http://localhost:${port}`);
  startNotificationWorker();
});

async function shutdown(signal: string) {
  console.log(`${signal} received. Shutting down...`);

  stopNotificationWorker();

  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

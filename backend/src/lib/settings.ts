
import { prisma } from './prisma';

/**
 * BusinessSettings is a single row (id = 1).
 *
 * Normal requests should read the existing row instead of performing
 * an upsert every time settings are needed.
 *
 * Create the row only when it does not already exist.
 */
export async function getSettings() {
  const existing = await prisma.businessSettings.findUnique({
    where: { id: 1 },
  });

  if (existing) {
    return existing;
  }

  // Preserve safe initialization if the settings row has not been created.
  return prisma.businessSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1 },
  });
}

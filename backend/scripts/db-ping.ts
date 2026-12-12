import { prisma } from '../src/lib/prisma';

(async () => {
  for (let i = 0; i < 5; i++) {
    const start = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    console.log(`query ${i + 1}: ${Date.now() - start} ms`);
  }
  await prisma.$disconnect();
})();
// Запуск напоминаний из командной строки / cron: npm run cron:reminders
import { runReminders } from "../src/lib/reminders";
import { retryDueDeliveries } from "../src/lib/webhooks";
import { prisma } from "../src/lib/db";

(async () => {
  const r = await runReminders();
  const w = await retryDueDeliveries();
  console.log(JSON.stringify({ reminders: r, webhooksRetried: w }, null, 2));
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});

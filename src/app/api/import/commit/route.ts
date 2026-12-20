import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { parseImportBuffer } from "@/lib/excelImport";
import { calcContract, generateSchedule } from "@/lib/money";
import { addMonths, parseDate } from "@/lib/dates";
import { recalcContract } from "@/lib/contracts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
  if (user.role !== "OWNER") return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });

  let filename = "";
  let buf: Buffer;
  try {
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Выберите файл .xlsx или .csv" }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_IMPORT_FILE_BYTES) {
      return NextResponse.json({ error: "Некорректный размер файла (до 10 МБ)" }, { status: 400 });
    }
    filename = file.name;
    buf = Buffer.from(await file.arrayBuffer());
  } catch {
    return NextResponse.json({ error: "Не удалось прочитать файл" }, { status: 400 });
  }

  const parsed = await parseImportBuffer(buf, filename);
  if (parsed.rows.length === 0) {
    return NextResponse.json(
      {
        error: parsed.errors[0]?.message ?? "Нет валидных строк для импорта",
        errors: parsed.errors.slice(0, 50),
      },
      { status: 400 }
    );
  }

  const summary = await prisma.$transaction(
    async (tx) => {
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: user.orgId },
        select: { id: true, roundTo: true, nextContractNumber: true },
      });

      const phones = [...new Set(parsed.rows.map((r) => r.phone))];
      const existingClients = await tx.client.findMany({
        where: { orgId: user.orgId, phone: { in: phones } },
        select: { id: true, phone: true },
      });
      const clientByPhone = new Map<string, string>(
        existingClients.map((c) => [c.phone, c.id])
      );

      let clientsCreated = 0;
      let clientsReused = 0;
      let contractsCreated = 0;
      let paymentsCreated = 0;
      let nextNum = org.nextContractNumber;

      for (const row of parsed.rows) {
        let clientId = clientByPhone.get(row.phone);
        if (clientId) {
          clientsReused++;
        } else {
          const created = await tx.client.create({
            data: {
              orgId: user.orgId,
              fullName: row.fullName,
              phone: row.phone,
              passport: row.passport,
              address: row.address,
              managerId: user.id,
            },
            select: { id: true },
          });
          clientId = created.id;
          clientByPhone.set(row.phone, clientId);
          clientsCreated++;
        }

        const startDate = parseDate(row.startDate);
        const firstDueDate = addMonths(startDate, 1);
        const calc = calcContract({
          price: row.price,
          downPayment: row.downPayment,
          termMonths: row.termMonths,
          markupOverride: row.markup,
          roundTo: org.roundTo,
        });
        const schedule = generateSchedule(calc.financed, row.termMonths, firstDueDate, org.roundTo);

        const contract = await tx.contract.create({
          data: {
            orgId: user.orgId,
            number: nextNum++,
            clientId,
            managerId: user.id,
            productName: row.productName,
            price: row.price,
            downPayment: row.downPayment,
            markupBp: calc.markupOfPriceBp,
            markup: calc.markup,
            total: calc.total,
            termMonths: row.termMonths,
            startDate,
            firstDueDate,
            notes: row.notes,
            schedule: {
              create: schedule.map((it) => ({
                index: it.index,
                dueDate: it.dueDate,
                amount: it.amount,
              })),
            },
          },
          select: { id: true },
        });
        contractsCreated++;

        if (row.alreadyPaid > 0) {
          const dpPaid = Math.min(row.alreadyPaid, row.downPayment);
          if (dpPaid > 0) {
            await tx.payment.create({
              data: {
                orgId: user.orgId,
                contractId: contract.id,
                userId: user.id,
                kind: "DOWN_PAYMENT",
                amount: dpPaid,
                date: startDate,
                note: "Импорт из Excel/CSV (первый взнос)",
              },
            });
            paymentsCreated++;
          }
          const migratedPaid = row.alreadyPaid - dpPaid;
          if (migratedPaid > 0) {
            await tx.payment.create({
              data: {
                orgId: user.orgId,
                contractId: contract.id,
                userId: user.id,
                kind: "MIGRATED",
                amount: migratedPaid,
                date: startDate,
                note: "Импорт из Excel/CSV (оплачено ранее)",
              },
            });
            paymentsCreated++;
          }
          await recalcContract(tx, contract.id);
        }
      }

      await tx.organization.update({
        where: { id: user.orgId },
        data: { nextContractNumber: nextNum },
      });

      return { clientsCreated, clientsReused, contractsCreated, paymentsCreated };
    },
    { timeout: 60000 }
  );

  await audit(user, "import.commit", "organization", user.orgId, {
    filename,
    ...summary,
    skippedErrors: parsed.errors.length,
  });

  return NextResponse.json({
    ok: true,
    ...summary,
    skippedErrors: parsed.errors.length,
  });
}

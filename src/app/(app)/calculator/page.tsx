import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { Calculator } from "@/components/Calculator";

export const metadata = { title: "Калькулятор" };

export default async function CalculatorPage() {
  const u = await requireUser();
  const tariffs = await prisma.tariff.findMany({ where: { orgId: u.orgId, active: true } });
  return (
    <div>
      <PageHeader title="Калькулятор рассрочки" subtitle="Тот же расчёт, что и при оформлении договора" />
      <Calculator tariffs={tariffs} allowCreate={u.role === "OWNER" || u.role === "MANAGER"} />
    </div>
  );
}

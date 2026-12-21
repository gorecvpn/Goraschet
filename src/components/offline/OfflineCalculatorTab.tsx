"use client";

import { useMemo } from "react";
import { PageHeader } from "@/components/ui";
import { Calculator } from "@/components/Calculator";
import type { OfflineViewCtx } from "./offlineHelpers";

export function OfflineCalculatorTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot } = ctx;
  const tariffs = useMemo(
    () =>
      (snapshot.tariffs ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        minMonths: t.minMonths,
        maxMonths: t.maxMonths,
        markupBp: t.markupBp,
        period: t.period,
        base: t.base,
        minDownBp: t.minDownBp,
        isDefault: t.isDefault,
        active: true,
        allowOverride: t.allowOverride,
      })),
    [snapshot.tariffs],
  );
  const allowCreate = snapshot.permissions?.canManageContracts ?? true;

  return (
    <div>
      <PageHeader
        title="Калькулятор рассрочки"
        subtitle="Тот же расчёт, что и при оформлении договора"
      />
      <Calculator tariffs={tariffs} allowCreate={allowCreate} />
    </div>
  );
}

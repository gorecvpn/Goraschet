import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_MAINTENANCE_MESSAGE,
  normalizeFeatureFlagsInput,
  parseFeatureFlags,
} from "../src/lib/featureFlagsPure";

describe("featureFlagsPure — флаги функций и режим техработ", () => {
  it("возвращает безопасные значения по умолчанию при пустом или битом JSON", () => {
    expect(parseFeatureFlags(null)).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(parseFeatureFlags("")).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(parseFeatureFlags("{broken json")).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(DEFAULT_FEATURE_FLAGS.registrationEnabled).toBe(true);
    expect(DEFAULT_FEATURE_FLAGS.exchangeEnabled).toBe(true);
    expect(DEFAULT_FEATURE_FLAGS.meCabinetEnabled).toBe(true);
    expect(DEFAULT_FEATURE_FLAGS.maintenanceMode).toBe(false);
  });

  it("парсит сохранённые флаги и подставляет дефолты для отсутствующих полей", () => {
    const parsed = parseFeatureFlags(
      JSON.stringify({
        registrationEnabled: false,
        maintenanceMode: true,
        maintenanceMessage: "Обновляем базу данных, вернёмся через 10 минут.",
      }),
    );
    expect(parsed).toEqual({
      registrationEnabled: false,
      exchangeEnabled: true,
      meCabinetEnabled: true,
      maintenanceMode: true,
      maintenanceMessage: "Обновляем базу данных, вернёмся через 10 минут.",
    });
  });

  it("заменяет пустое сообщение техработ на стандартное и ограничивает длину", () => {
    const emptyMsg = normalizeFeatureFlagsInput({ maintenanceMode: true, maintenanceMessage: "   " });
    expect(emptyMsg.maintenanceMessage).toBe(DEFAULT_MAINTENANCE_MESSAGE);

    const longMsg = normalizeFeatureFlagsInput({ maintenanceMessage: "А".repeat(700) });
    expect(longMsg.maintenanceMessage.length).toBe(500);
  });
});

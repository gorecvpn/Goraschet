export const FEATURE_FLAGS_SETTING_KEY = "feature_flags";

export const DEFAULT_MAINTENANCE_MESSAGE =
  "Идут плановые технические работы. Мы скоро вернёмся — ваши данные в сохранности.";

export interface FeatureFlags {
  registrationEnabled: boolean;
  exchangeEnabled: boolean;
  meCabinetEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  registrationEnabled: true,
  exchangeEnabled: true,
  meCabinetEnabled: true,
  maintenanceMode: false,
  maintenanceMessage: DEFAULT_MAINTENANCE_MESSAGE,
};

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  return fallback;
}

function asMaintenanceMessage(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_MAINTENANCE_MESSAGE;
  const trimmed = value.trim().slice(0, 500);
  return trimmed.length > 0 ? trimmed : DEFAULT_MAINTENANCE_MESSAGE;
}

export function normalizeFeatureFlagsInput(input: Partial<FeatureFlags> | null | undefined): FeatureFlags {
  if (!input || typeof input !== "object") {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
  return {
    registrationEnabled: asBool(input.registrationEnabled, DEFAULT_FEATURE_FLAGS.registrationEnabled),
    exchangeEnabled: asBool(input.exchangeEnabled, DEFAULT_FEATURE_FLAGS.exchangeEnabled),
    meCabinetEnabled: asBool(input.meCabinetEnabled, DEFAULT_FEATURE_FLAGS.meCabinetEnabled),
    maintenanceMode: asBool(input.maintenanceMode, DEFAULT_FEATURE_FLAGS.maintenanceMode),
    maintenanceMessage: asMaintenanceMessage(input.maintenanceMessage),
  };
}

export function parseFeatureFlags(raw: string | null | undefined): FeatureFlags {
  if (!raw) return { ...DEFAULT_FEATURE_FLAGS };
  try {
    const parsed = JSON.parse(raw) as Partial<FeatureFlags>;
    return normalizeFeatureFlagsInput(parsed);
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}

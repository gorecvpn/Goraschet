import { prisma } from "./db";
import {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAGS_SETTING_KEY,
  normalizeFeatureFlagsInput,
  parseFeatureFlags,
  type FeatureFlags,
} from "./featureFlagsPure";

export {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_MAINTENANCE_MESSAGE,
  FEATURE_FLAGS_SETTING_KEY,
  normalizeFeatureFlagsInput,
  parseFeatureFlags,
  type FeatureFlags,
} from "./featureFlagsPure";

const CACHE_TTL_MS = 5_000;

let cachedFlags: { value: FeatureFlags; expiresAt: number } | null = null;

export function invalidateFeatureFlagsCache(): void {
  cachedFlags = null;
}

/**
 * Быстрое чтение флагов функций и режима техработ из PlatformSetting
 * с 5-секундным кэшем в памяти и безопасным фолбэком при недоступности БД.
 */
export async function getFeatureFlags(): Promise<FeatureFlags> {
  const now = Date.now();
  if (cachedFlags && cachedFlags.expiresAt > now) {
    return { ...cachedFlags.value };
  }
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: FEATURE_FLAGS_SETTING_KEY },
      select: { value: true },
    });
    const parsed = parseFeatureFlags(row?.value);
    cachedFlags = { value: parsed, expiresAt: now + CACHE_TTL_MS };
    return { ...parsed };
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}

export async function getFeatureFlagsWithMeta(): Promise<{
  flags: FeatureFlags;
  updatedAt: Date | null;
  updatedByAdminEmail: string | null;
}> {
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: FEATURE_FLAGS_SETTING_KEY },
    });
    return {
      flags: parseFeatureFlags(row?.value),
      updatedAt: row?.updatedAt ?? null,
      updatedByAdminEmail: row?.updatedByAdminEmail ?? null,
    };
  } catch {
    return {
      flags: { ...DEFAULT_FEATURE_FLAGS },
      updatedAt: null,
      updatedByAdminEmail: null,
    };
  }
}

export async function saveFeatureFlags(
  input: Partial<FeatureFlags>,
  adminEmail: string,
): Promise<FeatureFlags> {
  const normalized = normalizeFeatureFlagsInput(input);
  await prisma.platformSetting.upsert({
    where: { key: FEATURE_FLAGS_SETTING_KEY },
    create: {
      key: FEATURE_FLAGS_SETTING_KEY,
      value: JSON.stringify(normalized),
      updatedByAdminEmail: adminEmail,
    },
    update: {
      value: JSON.stringify(normalized),
      updatedByAdminEmail: adminEmail,
    },
  });
  invalidateFeatureFlagsCache();
  return normalized;
}

import { getSetting } from "@/lib/settings";
import { allTrue, blockKeys, featureKeys, type StorefrontConfig } from "./storefront-options";

export * from "./storefront-options";

export const SETTING_KEY = "site.visibility";

/** Stored values merged over defaults (everything on), so new keys appear as enabled. */
export async function getStorefrontConfig(): Promise<StorefrontConfig> {
  const stored = await getSetting<Partial<StorefrontConfig>>(SETTING_KEY, {});
  return {
    homeBlocks: { ...allTrue(blockKeys), ...(stored.homeBlocks ?? {}) },
    features: { ...allTrue(featureKeys), ...(stored.features ?? {}) },
  };
}

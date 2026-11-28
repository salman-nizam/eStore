// Browser-safe: no database imports here, because client components use these constants.
import { z } from "zod";

/** Homepage blocks the Owner can switch on or off. Add new keys here when a block is built. */
export const HOME_BLOCKS = {
  categoryTiles: { label: "Category tiles", help: "The grid of category links at the top of the home page." },
  newArrivals: { label: "New arrivals", help: "The newest products on the home page." },
} as const;

/** Store-wide features. `status` says whether the feature exists yet; flags for later modules are stored now and take effect when built. */
export const FEATURES = {
  bulkPricing: { label: "Bulk pricing", help: "Quantity discounts. When off, they are hidden on product pages and not applied at checkout.", status: "live" },
  search: { label: "Product search", help: "Search box and results page.", status: "module 4" },
  wishlist: { label: "Wishlist", help: "Let signed-in customers save products.", status: "module 5" },
  guestCheckout: { label: "Guest checkout", help: "Allow ordering without an account. When off, customers must sign in.", status: "module 6" },
} as const;

export type HomeBlockKey = keyof typeof HOME_BLOCKS;
export type FeatureKey = keyof typeof FEATURES;
export type StorefrontConfig = { homeBlocks: Record<HomeBlockKey, boolean>; features: Record<FeatureKey, boolean> };

export const blockKeys = Object.keys(HOME_BLOCKS) as HomeBlockKey[];
export const featureKeys = Object.keys(FEATURES) as FeatureKey[];
export const allTrue = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, true])) as Record<K, boolean>;

export const configSchema = z.object({
  homeBlocks: z.object(Object.fromEntries(blockKeys.map((k) => [k, z.boolean()])) as Record<HomeBlockKey, z.ZodBoolean>).strict(),
  features: z.object(Object.fromEntries(featureKeys.map((k) => [k, z.boolean()])) as Record<FeatureKey, z.ZodBoolean>).strict(),
});

export const topCategories = [
  { name: "LED Bulbs", slug: "led-bulbs" },
  { name: "Panel Lights", slug: "panel-lights" },
  { name: "Outdoor Lighting", slug: "outdoor-lighting" },
  { name: "Strip Lights", slug: "strip-lights" },
  { name: "COB LEDs", slug: "cob-leds" },
  { name: "SMD LEDs", slug: "smd-leds" },
  { name: "Drivers & Power Supplies", slug: "drivers-power-supplies" },
];
export const outdoorChildren = [
  { name: "Flood Lights", slug: "flood-lights" },
  { name: "Street Lights", slug: "street-lights" },
];
export const attributes = [
  { key: "wattage", label: "Wattage", type: "NUMBER", unit: "W", isFilterable: true },
  { key: "voltage", label: "Voltage", type: "TEXT", unit: "V", isFilterable: true },
  { key: "color_temperature", label: "Color temperature", type: "SELECT", unit: null, isFilterable: true, options: ["Warm White (3000K)", "Cool White (4000K)", "Daylight (6500K)"] },
  { key: "lumens", label: "Lumens", type: "NUMBER", unit: "lm", isFilterable: false },
  { key: "base_type", label: "Base type", type: "SELECT", unit: null, isFilterable: true, options: ["B22", "E27", "E14", "GU10", "MR16"] },
  { key: "ip_rating", label: "IP rating", type: "SELECT", unit: null, isFilterable: true, options: ["IP20", "IP44", "IP65", "IP66", "IP67"] },
  { key: "beam_angle", label: "Beam angle", type: "NUMBER", unit: "°", isFilterable: false },
  { key: "dimensions", label: "Dimensions", type: "TEXT", unit: null, isFilterable: false },
  { key: "cri", label: "CRI", type: "NUMBER", unit: null, isFilterable: false },
] as const;
export const defaultSettings: Record<string, unknown> = {
  "store.name": "My Lighting Store",
  "store.currency": "PKR",
  "shipping.flatRate": 300,
  "shipping.freeThreshold": 5000,
  "whatsapp.enabled": false,
  "promo.banner": { enabled: false, text: "", link: "" },
  "bank.details": { bankName: "", accountTitle: "", accountNumber: "", iban: "" },
  "stock.holdHours": 24,
  "whatsapp.noReplyFlagHours": 24,
};

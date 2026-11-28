/**
 * Structured logging: one JSON line per event on stdout (info/warn) or stderr (error), so `docker compose logs`
 * and any log tool can read it. Secrets are masked by key name and long values are cut.
 * LOG_LEVEL = debug | info (default) | warn | error. No database or Next.js imports: safe anywhere.
 */
type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY = /pass(word)?|token|secret|authorization|cookie|api[-_]?key|otp|card|cvv|signature|hash/i;

export function redact(value: unknown, depth = 0): unknown {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  if (depth > 4) return "[deep]";
  if (value instanceof Error) return { name: value.name, message: String(value.message).slice(0, 500) };
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) out[k] = SECRET_KEY.test(k) ? "[hidden]" : redact(v, depth + 1);
    return out;
  }
  return String(value);
}

function emit(level: Level, event: string, fields?: Record<string, unknown>) {
  const min = ORDER[(process.env.LOG_LEVEL as Level) in ORDER ? (process.env.LOG_LEVEL as Level) : "info"];
  if (ORDER[level] < min || process.env.VITEST_QUIET_LOGS === "1") return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...(redact(fields ?? {}) as object) });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
}

export const log = {
  debug: (event: string, fields?: Record<string, unknown>) => emit("debug", event, fields),
  info: (event: string, fields?: Record<string, unknown>) => emit("info", event, fields),
  warn: (event: string, fields?: Record<string, unknown>) => emit("warn", event, fields),
  error: (event: string, fields?: Record<string, unknown>) => emit("error", event, fields),
};

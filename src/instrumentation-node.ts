/** Node-only startup hooks (kept apart so the Edge runtime never loads them). */
export async function registerNode() {
  const g = globalThis as { __errorHooks?: boolean };
  if (g.__errorHooks) return;
  g.__errorHooks = true;
  const { captureError, settleAlerts } = await import("@/lib/error-log");
  const { log } = await import("@/lib/log");
  process.on("unhandledRejection", (reason) => { void captureError(reason, { source: "process", route: "unhandledRejection" }); });
  process.on("uncaughtException", (err) => {
    void captureError(err, { source: "process", route: "uncaughtException" })
      .then(() => Promise.race([settleAlerts(), new Promise((r) => setTimeout(r, 4000))]))
      .finally(() => {
        // In production a crashed process is restarted by Docker; keeping a broken process alive is worse.
        if (process.env.NODE_ENV === "production") process.exit(1);
      });
  });
  log.info("server_started", { env: process.env.NODE_ENV, node: process.version });
}


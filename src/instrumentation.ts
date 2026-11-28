import type { Instrumentation } from "next";

/** Runs once when the server starts: catches errors nobody else caught (crashes, forgotten promises). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("./instrumentation-node")).registerNode();
}

/** Next.js calls this for any error in a page, route handler or server action that nothing else handled. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { captureError } = await import("@/lib/error-log");
  await captureError(err, { source: context.routeType === "route" ? "api" : "page", route: request.path.split("?")[0], method: request.method });
};

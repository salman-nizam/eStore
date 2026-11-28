import type { NextConfig } from "next";

const EXCLUDE = ["./data/**", "./.env*", "./docs/**", "./deploy/**", "./drizzle/**", "./src/tests/**"];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // The key file, uploads, env files and docs must never be copied into a build or a container image.
  outputFileTracingExcludes: { "*": EXCLUDE, "/instrumentation": EXCLUDE, instrumentation: EXCLUDE },
  async headers() {
    const prod = process.env.NODE_ENV === "production";
    // A baseline policy. Next.js needs inline scripts/styles; everything else is limited to this site.
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${prod ? "" : " 'unsafe-eval'"}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ...(prod ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
      ],
    }];
  },
  async redirects() {
    return [
      { source: "/account/contact", destination: "/account/profile#contact", permanent: true },
      { source: "/account/addresses", destination: "/account/profile#addresses", permanent: true },
    ];
  },
};
export default nextConfig;

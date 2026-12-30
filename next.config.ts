import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// Next emits inline scripts and styles, so 'unsafe-inline' stays until nonces are
// added. React needs eval in development only. There is no upgrade-insecure-requests
// because it breaks installs served over plain HTTP on a private network.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Browsers ignore this over plain HTTP.
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Keeps server.js at .next/standalone/ even if a parent directory has a lockfile.
  outputFileTracingRoot: process.cwd(),
  poweredByHeader: false,
  // Stops `next dev` writing AGENTS.md into the repository.
  agentRules: false,
  // The development badge covers the sidebar's sign-out button.
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;

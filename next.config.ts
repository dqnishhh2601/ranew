import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  // Camera and microphone are used on this origin only (identify, voice log). Location is never requested.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
  // Every page is per-user: never let a shared cache keep a copy.
  { key: "Cache-Control", value: "private, no-store" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false, // the idle dev badge sits on top of the bottom navigation on phones
  // Development only: the server binds 127.0.0.1; allow the same machine under its other name too.
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  // Native / large server-only packages stay out of the bundle.
  serverExternalPackages: ["pg", "sharp", "@huggingface/transformers", "onnxruntime-node", "embedded-postgres"],
  experimental: { serverActions: { bodySizeLimit: "1mb" } },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async headers() {
    return [{ source: "/((?!_next/static).*)", headers: securityHeaders }];
  },
};

export default nextConfig;

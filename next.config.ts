import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { verifyReleaseSchema } from "./scripts/verify-release-schema.mjs";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
      { key: "Permissions-Policy", value: "camera=(), payment=(), geolocation=(self), microphone=(self)" },
    ] }];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "tile.openstreetmap.org" },
      { protocol: "https", hostname: "*.basemaps.cartocdn.com" },
    ],
  },
};

// Hosted production builds verify the existing target database automatically.
export default async function config(phase: string): Promise<NextConfig> {
  if (phase === PHASE_PRODUCTION_BUILD) {
    // Retain the explicit offline fixture flag for local compile tests only.
    const localFixture = !process.env.VERCEL && process.env.PROLOCAL_SCHEMA_READY === "0014";
    if (!localFixture) await verifyReleaseSchema();
  }
  return nextConfig;
}

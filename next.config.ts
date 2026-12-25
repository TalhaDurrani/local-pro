import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "tile.openstreetmap.org" },
      { protocol: "https", hostname: "*.basemaps.cartocdn.com" },
    ],
  },
};

// Main can be reviewed/committed before access to the deployed Supabase project.
// A production build must be deliberately unlocked after migration 0007 and
// staging QA. This makes a schema/code mismatch fail before deployment.
export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD && process.env.PROLOCAL_SCHEMA_READY !== "0007") {
    throw new Error("ProLocal deployment blocked: apply and verify migrations 0001–0007 in staging, then set PROLOCAL_SCHEMA_READY=0007 for the intended database. See docs/two-sided-release.md.");
  }
  return nextConfig;
}

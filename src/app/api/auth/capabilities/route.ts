import { NextResponse } from "next/server";
import { readAuthCapabilities } from "@/lib/auth-capabilities";

export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json(await readAuthCapabilities(), { headers: { "Cache-Control": "no-store" } });
}

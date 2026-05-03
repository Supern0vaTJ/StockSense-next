import { NextResponse } from "next/server";
import { activeProvider, providerLabel } from "@/lib/llm";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    provider: activeProvider(),
    provider_label: providerLabel(),
    env: process.env.NODE_ENV || "development",
  });
}

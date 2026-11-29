import { NextResponse } from "next/server";
import { supabaseConfigured } from "@/lib/server/file-store";

export async function GET() {
  return NextResponse.json({
    ok: true,
    time: new Date().toISOString(),
    timezone: "Africa/Kampala",
    supabase: supabaseConfigured(),
    powersync: Boolean(process.env.NEXT_PUBLIC_POWERSYNC_URL),
  });
}

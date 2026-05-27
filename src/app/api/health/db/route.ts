import { NextResponse } from "next/server";
import { checkStoreHealth } from "@/lib/store";

export async function GET() {
  try {
    const health = await checkStoreHealth();
    return NextResponse.json(health, { status: health.ok ? 200 : 503 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Database non disponibile.";
    return NextResponse.json(
      {
        ok: false,
        mode: "error",
        message
      },
      { status: 503 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { buildLoginMessage } from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const address = String(body.address ?? "");
    const message = buildLoginMessage(address, request.nextUrl.origin);

    return NextResponse.json({ message });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Impossibile creare il messaggio di login.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

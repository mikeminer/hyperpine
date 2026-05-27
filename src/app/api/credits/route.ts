import { NextRequest, NextResponse } from "next/server";
import { AuthRequiredError, getWalletSession, walletUserId } from "@/lib/auth";
import { DatabaseNotConfiguredError, ensureUser, listMessages } from "@/lib/store";
import { getPappardelleStatus } from "@/lib/web3";

export async function GET(request: NextRequest) {
  try {
    const session = getWalletSession(request);
    if (!session) throw new AuthRequiredError();

    const userId = walletUserId(session.address);
    const [user, messages, tokenGate] = await Promise.all([
      ensureUser(userId),
      listMessages(userId),
      getPappardelleStatus(session.address)
    ]);

    return NextResponse.json({ user, messages, address: session.address, tokenGate });
  } catch (error) {
    if (error instanceof AuthRequiredError) {
      return NextResponse.json({ error: error.message, authenticated: false }, { status: 401 });
    }
    if (error instanceof DatabaseNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    const message = error instanceof Error ? error.message : "Impossibile leggere lo stato wallet.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

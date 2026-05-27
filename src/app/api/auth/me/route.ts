import { NextRequest, NextResponse } from "next/server";
import { getWalletSession, walletUserId } from "@/lib/auth";
import { DatabaseNotConfiguredError, ensureUser, listMessages } from "@/lib/store";
import type { ChatMessage, UserAccount } from "@/lib/store";
import { buildUnavailablePappardelleStatus, getPappardelleStatus } from "@/lib/web3";

export async function GET(request: NextRequest) {
  try {
    const session = getWalletSession(request);
    if (!session) {
      return NextResponse.json({ authenticated: false });
    }

    const userId = walletUserId(session.address);
    const tokenGatePromise = getPappardelleStatus(session.address).then(
      (tokenGate) => ({ tokenGate, tokenGateError: null }),
      (error: unknown) => ({
        tokenGate: buildUnavailablePappardelleStatus(session.address),
        tokenGateError: error instanceof Error ? error.message : "Verifica PAPPARDELLE temporaneamente non disponibile."
      })
    );

    let user: UserAccount;
    let messages: ChatMessage[];
    let storageError: string | null = null;
    try {
      [user, messages] = await Promise.all([ensureUser(userId), listMessages(userId)]);
    } catch (error) {
      if (!(error instanceof DatabaseNotConfiguredError)) throw error;
      storageError = error.message;
      user = {
        id: userId,
        credits: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      messages = [];
    }

    const tokenGateResult = await tokenGatePromise;

    const response = NextResponse.json({
      authenticated: true,
      address: session.address,
      user,
      messages,
      tokenGate: tokenGateResult.tokenGate,
      tokenGateError: tokenGateResult.tokenGateError,
      storageError
    });

    if (tokenGateResult.tokenGateError) {
      response.headers.set("x-hyperpine-token-gate-warning", tokenGateResult.tokenGateError);
    }

    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sessione wallet non valida.";
    return NextResponse.json({ authenticated: false, error: message }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { verifyMessage } from "viem";
import {
  createSessionToken,
  getSessionCookieName,
  parseLoginMessage,
  sessionCookieOptions,
  walletUserId
} from "@/lib/auth";
import { DatabaseNotConfiguredError, ensureUser } from "@/lib/store";
import { buildUnavailablePappardelleStatus, getPappardelleStatus, normalizeWalletAddress } from "@/lib/web3";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const address = normalizeWalletAddress(String(body.address ?? ""));
    const signature = String(body.signature ?? "");
    const message = String(body.message ?? "");
    const parsed = parseLoginMessage(message);

    if (parsed.wallet !== address) {
      return NextResponse.json({ error: "La firma non appartiene al wallet richiesto." }, { status: 400 });
    }

    const valid = await verifyMessage({
      address: address as `0x${string}`,
      message,
      signature: signature as `0x${string}`
    });

    if (!valid) {
      return NextResponse.json({ error: "Firma wallet non valida." }, { status: 401 });
    }

    const userId = walletUserId(address);
    let storageError: string | null = null;
    let user;
    try {
      user = await ensureUser(userId);
    } catch (error) {
      if (!(error instanceof DatabaseNotConfiguredError)) throw error;
      storageError = error.message;
      user = {
        id: userId,
        credits: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
    }

    const { tokenGate, tokenGateError } = await getPappardelleStatus(address).then(
      (status) => ({ tokenGate: status, tokenGateError: null }),
      (error: unknown) => ({
        tokenGate: buildUnavailablePappardelleStatus(address),
        tokenGateError: error instanceof Error ? error.message : "Verifica PAPPARDELLE temporaneamente non disponibile."
      })
    );
    const response = NextResponse.json({
      authenticated: true,
      address,
      user,
      tokenGate,
      tokenGateError,
      storageError
    });

    response.cookies.set(getSessionCookieName(), createSessionToken(address), sessionCookieOptions());
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Login wallet non riuscito.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

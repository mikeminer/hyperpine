import { NextRequest, NextResponse } from "next/server";
import {
  AuthRequiredError,
  buildWorkerEnv,
  createWorkerToken,
  requireWalletSession,
  walletUserId
} from "@/lib/auth";

export async function GET(request: NextRequest) {
  try {
    const session = requireWalletSession(request);
    const workerUserId = walletUserId(session.address);
    const workerToken = createWorkerToken(workerUserId);
    const siteUrl = process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
    const env = buildWorkerEnv({ siteUrl, workerToken, workerUserId });
    const format = request.nextUrl.searchParams.get("format");

    if (format === "env") {
      return new NextResponse(env, {
        headers: {
          "cache-control": "no-store",
          "content-disposition": 'attachment; filename="hyperpine-worker.env"',
          "content-type": "text/plain; charset=utf-8"
        }
      });
    }

    return NextResponse.json(
      {
        siteUrl,
        workerUserId,
        workerToken,
        env
      },
      {
        headers: {
          "cache-control": "no-store"
        }
      }
    );
  } catch (error) {
    if (error instanceof AuthRequiredError) {
      return NextResponse.json({ error: error.message, authenticated: false }, { status: 401 });
    }

    const message = error instanceof Error ? error.message : "Configurazione worker non disponibile.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

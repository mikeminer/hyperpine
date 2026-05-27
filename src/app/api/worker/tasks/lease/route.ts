import { NextRequest, NextResponse } from "next/server";
import { assertWorkerToken, enforceWorkerUserId } from "@/lib/auth";
import { DatabaseNotConfiguredError, leaseNextTask } from "@/lib/store";

export async function POST(request: NextRequest) {
  try {
    const workerAuth = assertWorkerToken(request);
    const body = await request.json();
    const workerId = String(body.workerId ?? "").trim();
    const workerUserId = String(body.workerUserId ?? "").trim();

    if (!workerId || !workerUserId) {
      return NextResponse.json({ error: "workerId e workerUserId sono richiesti." }, { status: 400 });
    }

    enforceWorkerUserId(workerAuth, workerUserId);
    const task = await leaseNextTask(workerId, workerUserId);
    return NextResponse.json({ task });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Worker non autorizzato.";
    const status = error instanceof DatabaseNotConfiguredError ? error.status : 401;
    return NextResponse.json({ error: message }, { status });
  }
}

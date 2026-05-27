import { NextRequest, NextResponse } from "next/server";
import { assertWorkerToken, enforceWorkerUserId } from "@/lib/auth";
import { completeTask, DatabaseNotConfiguredError } from "@/lib/store";

export async function POST(request: NextRequest) {
  try {
    const workerAuth = assertWorkerToken(request);
    const body = await request.json();
    const workerId = String(body.workerId ?? "").trim();
    const workerUserId = String(body.workerUserId ?? "").trim();
    const taskId = String(body.taskId ?? "").trim();

    if (!workerId || !taskId) {
      return NextResponse.json({ error: "workerId e taskId sono richiesti." }, { status: 400 });
    }

    if (workerAuth.kind === "wallet") {
      if (!workerUserId) {
        return NextResponse.json({ error: "workerUserId richiesto per questo token worker." }, { status: 400 });
      }
      enforceWorkerUserId(workerAuth, workerUserId);
    }

    const task = await completeTask(workerId, taskId, body.result, Boolean(body.failed));
    return NextResponse.json({ task });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Report rifiutato.";
    const status = error instanceof DatabaseNotConfiguredError ? error.status : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { AuthRequiredError, requireWalletSession, walletUserId } from "@/lib/auth";
import { buildVolunteerAiInput } from "@/lib/ai";
import { buildHyperliquidContext } from "@/lib/hyperliquid";
import { buildQiskitInput, shouldQueueQiskitTask, summarizeQiskitResult } from "@/lib/qiskit";
import {
  addMessage,
  createAiTask,
  createComputeTask,
  DatabaseNotConfiguredError,
  ensureUser,
  latestCompletedTask,
  listMessages,
  listTasks
} from "@/lib/store";
import { getPappardelleStatus } from "@/lib/web3";

export async function POST(request: NextRequest) {
  try {
    const session = requireWalletSession(request);
    const tokenGate = await getPappardelleStatus(session.address);
    const taskRouting = tokenGate.hasAccess ? "network" : "self";
    const userId = walletUserId(session.address);
    const body = await request.json();
    const prompt = String(body.prompt ?? "").trim();
    const quantumAssist = Boolean(body.quantumAssist);
    const cost = 0;

    if (!prompt) {
      return NextResponse.json({ error: "Prompt mancante." }, { status: 400 });
    }

    await addMessage(userId, "user", prompt);

    let qiskitTaskQueued = false;
    if (shouldQueueQiskitTask(prompt, quantumAssist)) {
      await createComputeTask(userId, buildQiskitInput(prompt, taskRouting));
      qiskitTaskQueued = true;
    }

    const history = await listMessages(userId);
    const qiskitContext = summarizeQiskitResult(await latestCompletedTask(userId));
    const hyperliquidContext = await buildHyperliquidContext(history);
    const aiTask = await createAiTask(
      userId,
      buildVolunteerAiInput(history, qiskitContext, hyperliquidContext, cost, taskRouting)
    );

    const [user, messages, tasks] = await Promise.all([
      ensureUser(userId),
      listMessages(userId),
      listTasks(userId)
    ]);

    return NextResponse.json({
      user,
      messages,
      tasks,
      aiTaskId: aiTask.id,
      aiTaskQueued: true,
      qiskitTaskQueued,
      taskQueued: true,
      taskRouting,
      tier: tokenGate.hasAccess ? "network" : "free",
      tokenGate
    });
  } catch (error) {
    if (error instanceof AuthRequiredError) {
      return NextResponse.json({ error: error.message, authenticated: false }, { status: 401 });
    }
    if (error instanceof DatabaseNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    const message = error instanceof Error ? error.message : "Errore chat.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

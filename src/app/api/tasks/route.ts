import { NextRequest, NextResponse } from "next/server";
import { AuthRequiredError, requireWalletSession, walletUserId } from "@/lib/auth";
import { buildQiskitInput } from "@/lib/qiskit";
import {
  createComputeTask,
  DatabaseNotConfiguredError,
  ensureUser,
  listTasks
} from "@/lib/store";
import { getPappardelleStatus } from "@/lib/web3";

export async function GET(request: NextRequest) {
  try {
    const session = requireWalletSession(request);
    const tokenGate = await getPappardelleStatus(session.address);
    const userId = walletUserId(session.address);
    const tasks = await listTasks(userId);
    return NextResponse.json({
      tasks,
      tokenGate,
      taskRouting: tokenGate.hasAccess ? "network" : "self",
      tier: tokenGate.hasAccess ? "network" : "free"
    });
  } catch (error) {
    if (error instanceof AuthRequiredError) {
      return NextResponse.json({ tasks: [], authenticated: false }, { status: 401 });
    }
    if (error instanceof DatabaseNotConfiguredError) {
      return NextResponse.json({ tasks: [], error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Task non disponibili.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = requireWalletSession(request);
    const tokenGate = await getPappardelleStatus(session.address);
    const taskRouting = tokenGate.hasAccess ? "network" : "self";
    const userId = walletUserId(session.address);
    const body = await request.json();
    const prompt = String(body.prompt ?? "").trim();
    if (!prompt) return NextResponse.json({ error: "Prompt mancante." }, { status: 400 });

    await createComputeTask(userId, buildQiskitInput(prompt, taskRouting));
    const [user, tasks] = await Promise.all([ensureUser(userId), listTasks(userId)]);
    return NextResponse.json({
      user,
      tasks,
      tokenGate,
      taskRouting,
      tier: tokenGate.hasAccess ? "network" : "free"
    });
  } catch (error) {
    if (error instanceof AuthRequiredError) {
      return NextResponse.json({ error: error.message, authenticated: false }, { status: 401 });
    }
    if (error instanceof DatabaseNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Task non creato.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

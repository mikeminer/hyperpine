import { neon } from "@neondatabase/serverless";
import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { extractCreditCost, extractVolunteerAiContent } from "./ai";
import { buildFallbackPineResponse } from "./pine-fallback";
import { validateAiPineResult } from "./pine-validator";

export type UserAccount = {
  id: string;
  credits: number;
  createdAt: string;
  updatedAt: string;
};

export type LedgerEntry = {
  id: string;
  userId: string;
  delta: number;
  reason: string;
  reference: string;
  createdAt: string;
};

export type ChatMessage = {
  id: string;
  userId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export type ComputeTask = {
  id: string;
  userId: string;
  type: "qiskit_strategy_scan" | "ai_pinescript_generation" | string;
  input: unknown;
  status: "pending" | "running" | "completed" | "failed";
  leasedBy?: string;
  workerUserId?: string;
  leaseExpiresAt?: string;
  result?: unknown;
  rewardCredits: number;
  createdAt: string;
  updatedAt: string;
};

type TaskCompletionOutcome = {
  failed: boolean;
  result: unknown;
  rewardWorker: boolean;
};

type DbShape = {
  users: UserAccount[];
  ledger: LedgerEntry[];
  messages: ChatMessage[];
  tasks: ComputeTask[];
};

export class InsufficientCreditsError extends Error {
  constructor() {
    super("Crediti insufficienti.");
  }
}

export class DatabaseNotConfiguredError extends Error {
  status = 503;

  constructor() {
    super("Vercel Postgres non e configurato. Aggiungi DATABASE_URL o POSTGRES_URL in Production.");
  }
}

const startingCredits = Number(process.env.STARTING_CREDITS || 25);
const workerLeaseSeconds = Math.max(60, Number(process.env.WORKER_LEASE_SECONDS || 20 * 60));
const postgresUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL;
const usePostgres = Boolean(postgresUrl);
const sql = postgresUrl ? neon(postgresUrl) : null;
const requirePersistentStore = Boolean(process.env.VERCEL) && process.env.ALLOW_EPHEMERAL_STORE !== "1" && !usePostgres;
const localPath = process.env.VERCEL && !usePostgres
  ? path.join("/tmp", "hyperpine-local-store.json")
  : path.join(process.cwd(), "data", "local-store.json");
let schemaReady = false;

function now() {
  return new Date().toISOString();
}

function freshDb(): DbShape {
  return { users: [], ledger: [], messages: [], tasks: [] };
}

function assertStoreConfigured() {
  if (requirePersistentStore) throw new DatabaseNotConfiguredError();
}

async function readLocal(): Promise<DbShape> {
  assertStoreConfigured();
  try {
    const raw = await fs.readFile(localPath, "utf8");
    return JSON.parse(raw) as DbShape;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
    return freshDb();
  }
}

async function writeLocal(db: DbShape) {
  assertStoreConfigured();
  await fs.mkdir(path.dirname(localPath), { recursive: true });
  await fs.writeFile(localPath, JSON.stringify(db, null, 2));
}

export function getStoreMode() {
  if (usePostgres) return "postgres";
  if (requirePersistentStore) return "missing-postgres";
  return "local-json";
}

export async function checkStoreHealth() {
  if (requirePersistentStore) {
    return {
      ok: false,
      mode: getStoreMode(),
      message: "Vercel Postgres non e configurato. Aggiungi DATABASE_URL o POSTGRES_URL in Production."
    };
  }

  if (usePostgres && sql) {
    await ensureSchema();
    await sql`SELECT 1 AS ok`;
    return {
      ok: true,
      mode: getStoreMode(),
      message: "Postgres pronto."
    };
  }

  return {
    ok: true,
    mode: getStoreMode(),
    message: "Storage locale JSON attivo. Usalo solo in sviluppo."
  };
}

async function ensureSchema() {
  if (!usePostgres || !sql || schemaReady) return;

  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      credits INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT NOT NULL,
      reference TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS compute_tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      input JSONB NOT NULL,
      status TEXT NOT NULL,
      leased_by TEXT,
      worker_user_id TEXT,
      lease_expires_at TIMESTAMPTZ,
      result JSONB,
      reward_credits INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS compute_tasks_queue_idx
    ON compute_tasks (status, created_at)
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS compute_tasks_user_idx
    ON compute_tasks (user_id, created_at DESC)
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS messages_user_idx
    ON messages (user_id, created_at DESC)
  `;

  schemaReady = true;
}

function mapUser(row: Record<string, unknown>): UserAccount {
  return {
    id: String(row.id),
    credits: Number(row.credits),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString()
  };
}

function mapMessage(row: Record<string, unknown>): ChatMessage {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    role: row.role === "assistant" ? "assistant" : "user",
    content: String(row.content),
    createdAt: new Date(String(row.created_at)).toISOString()
  };
}

function mapTask(row: Record<string, unknown>): ComputeTask {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    type: String(row.type),
    input: row.input,
    status: row.status as ComputeTask["status"],
    leasedBy: row.leased_by ? String(row.leased_by) : undefined,
    workerUserId: row.worker_user_id ? String(row.worker_user_id) : undefined,
    leaseExpiresAt: row.lease_expires_at ? new Date(String(row.lease_expires_at)).toISOString() : undefined,
    result: row.result ?? undefined,
    rewardCredits: Number(row.reward_credits),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString()
  };
}

export async function ensureUser(userId: string) {
  if (usePostgres && sql) {
    await ensureSchema();
    await sql`
      INSERT INTO users (id, credits)
      VALUES (${userId}, ${startingCredits})
      ON CONFLICT (id) DO NOTHING
    `;
    const rows = await sql`SELECT * FROM users WHERE id = ${userId} LIMIT 1`;
    return mapUser(rows[0] as Record<string, unknown>);
  }

  const db = await readLocal();
  let user = db.users.find((item) => item.id === userId);
  if (!user) {
    user = { id: userId, credits: startingCredits, createdAt: now(), updatedAt: now() };
    db.users.push(user);
    db.ledger.push({
      id: randomUUID(),
      userId,
      delta: startingCredits,
      reason: "starting_credits",
      reference: "signup",
      createdAt: now()
    });
    await writeLocal(db);
  }
  return user;
}

export async function addCredits(userId: string, amount: number, reason: string, reference: string) {
  if (amount <= 0) throw new Error("Amount must be positive.");

  if (usePostgres && sql) {
    await ensureUser(userId);
    const rows = await sql`
      UPDATE users
      SET credits = credits + ${amount}, updated_at = NOW()
      WHERE id = ${userId}
      RETURNING *
    `;
    await sql`
      INSERT INTO ledger (id, user_id, delta, reason, reference)
      VALUES (${randomUUID()}, ${userId}, ${amount}, ${reason}, ${reference})
    `;
    return mapUser(rows[0] as Record<string, unknown>);
  }

  const db = await readLocal();
  let user = db.users.find((item) => item.id === userId);
  if (!user) {
    user = { id: userId, credits: startingCredits, createdAt: now(), updatedAt: now() };
    db.users.push(user);
  }
  user.credits += amount;
  user.updatedAt = now();
  db.ledger.push({ id: randomUUID(), userId, delta: amount, reason, reference, createdAt: now() });
  await writeLocal(db);
  return user;
}

export async function useCreditsFor(userId: string, amount: number, reason: string, reference: string) {
  if (amount <= 0) throw new Error("Amount must be positive.");

  if (usePostgres && sql) {
    await ensureUser(userId);
    const rows = await sql`
      UPDATE users
      SET credits = credits - ${amount}, updated_at = NOW()
      WHERE id = ${userId} AND credits >= ${amount}
      RETURNING *
    `;
    if (!rows.length) throw new InsufficientCreditsError();
    await sql`
      INSERT INTO ledger (id, user_id, delta, reason, reference)
      VALUES (${randomUUID()}, ${userId}, ${-amount}, ${reason}, ${reference})
    `;
    return mapUser(rows[0] as Record<string, unknown>);
  }

  const db = await readLocal();
  let user = db.users.find((item) => item.id === userId);
  if (!user) {
    user = { id: userId, credits: startingCredits, createdAt: now(), updatedAt: now() };
    db.users.push(user);
  }
  if (user.credits < amount) throw new InsufficientCreditsError();
  user.credits -= amount;
  user.updatedAt = now();
  db.ledger.push({ id: randomUUID(), userId, delta: -amount, reason, reference, createdAt: now() });
  await writeLocal(db);
  return user;
}

export async function listMessages(userId: string, limit = 40) {
  if (usePostgres && sql) {
    await ensureSchema();
    const rows = await sql`
      SELECT * FROM messages
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
      LIMIT ${limit}
    `;
    return rows.map((row) => mapMessage(row as Record<string, unknown>)).reverse();
  }

  const db = await readLocal();
  return db.messages
    .filter((message) => message.userId === userId)
    .slice(-limit);
}

export async function addMessage(userId: string, role: ChatMessage["role"], content: string) {
  const message: ChatMessage = {
    id: randomUUID(),
    userId,
    role,
    content,
    createdAt: now()
  };

  if (usePostgres && sql) {
    await ensureSchema();
    await sql`
      INSERT INTO messages (id, user_id, role, content)
      VALUES (${message.id}, ${userId}, ${role}, ${content})
    `;
    return message;
  }

  const db = await readLocal();
  db.messages.push(message);
  await writeLocal(db);
  return message;
}

export async function createComputeTask(userId: string, input: unknown, rewardCredits?: number) {
  return createTask(
    userId,
    "qiskit_strategy_scan",
    input,
    rewardCredits ?? Number(process.env.QISKIT_TASK_REWARD || 6)
  );
}

export async function createAiTask(userId: string, input: unknown, rewardCredits?: number) {
  return createTask(
    userId,
    "ai_pinescript_generation",
    input,
    rewardCredits ?? Number(process.env.AI_TASK_REWARD || 8)
  );
}

async function createTask(userId: string, type: ComputeTask["type"], input: unknown, rewardCredits: number) {
  const task: ComputeTask = {
    id: randomUUID(),
    userId,
    type,
    input,
    status: "pending",
    rewardCredits,
    createdAt: now(),
    updatedAt: now()
  };

  if (usePostgres && sql) {
    await ensureSchema();
    await sql`
      INSERT INTO compute_tasks (id, user_id, type, input, status, reward_credits)
      VALUES (${task.id}, ${userId}, ${task.type}, ${JSON.stringify(input)}, ${task.status}, ${rewardCredits})
    `;
    return task;
  }

  const db = await readLocal();
  db.tasks.push(task);
  await writeLocal(db);
  return task;
}

export async function listTasks(userId?: string, limit = 30) {
  if (usePostgres && sql) {
    await ensureSchema();
    const rows = userId
      ? await sql`
          SELECT * FROM compute_tasks
          WHERE user_id = ${userId} OR worker_user_id = ${userId}
          ORDER BY created_at DESC
          LIMIT ${limit}
        `
      : await sql`
          SELECT * FROM compute_tasks
          ORDER BY created_at DESC
          LIMIT ${limit}
        `;
    return rows.map((row) => mapTask(row as Record<string, unknown>));
  }

  const db = await readLocal();
  return db.tasks
    .filter((task) => !userId || task.userId === userId || task.workerUserId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function latestCompletedTask(userId: string) {
  const tasks = await listTasks(userId, 20);
  return tasks.find((task) => task.type === "qiskit_strategy_scan" && task.status === "completed" && task.result);
}

export async function leaseNextTask(workerId: string, workerUserId: string) {
  const expiresAt = new Date(Date.now() + 1000 * workerLeaseSeconds).toISOString();

  if (usePostgres && sql) {
    await ensureSchema();
    const rows = await sql`
      WITH next_task AS (
        SELECT id FROM compute_tasks
        WHERE (status = 'pending'
           OR (status = 'running' AND lease_expires_at < NOW()))
          AND (COALESCE(input->>'routing', 'network') <> 'self' OR user_id = ${workerUserId})
        ORDER BY created_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE compute_tasks
      SET status = 'running',
          leased_by = ${workerId},
          worker_user_id = ${workerUserId},
          lease_expires_at = ${expiresAt},
          updated_at = NOW()
      WHERE id = (SELECT id FROM next_task)
      RETURNING *
    `;
    return rows[0] ? mapTask(rows[0] as Record<string, unknown>) : null;
  }

  const db = await readLocal();
  const task = db.tasks
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .find((item) => {
      const available =
        item.status === "pending" || (item.status === "running" && item.leaseExpiresAt && item.leaseExpiresAt < now());
      return available && canWorkerLeaseTask(item, workerUserId);
    });

  if (!task) return null;
  task.status = "running";
  task.leasedBy = workerId;
  task.workerUserId = workerUserId;
  task.leaseExpiresAt = expiresAt;
  task.updatedAt = now();
  await writeLocal(db);
  return task;
}

function taskRouting(task: ComputeTask) {
  if (!task.input || typeof task.input !== "object") return "network";
  const routing = (task.input as { routing?: unknown }).routing;
  return routing === "self" ? "self" : "network";
}

function canWorkerLeaseTask(task: ComputeTask, workerUserId: string) {
  return taskRouting(task) !== "self" || task.userId === workerUserId;
}

export async function completeTask(workerId: string, taskId: string, result: unknown, failed = false) {
  if (usePostgres && sql) {
    await ensureSchema();
    const currentRows = await sql`
      SELECT * FROM compute_tasks
      WHERE id = ${taskId} AND leased_by = ${workerId}
      LIMIT 1
    `;
    if (!currentRows.length) throw new Error("Task non trovato o non assegnato al worker.");

    const currentTask = mapTask(currentRows[0] as Record<string, unknown>);
    if (currentTask.status === "completed" || currentTask.status === "failed") {
      return currentTask;
    }
    if (currentTask.status !== "running") {
      throw new Error("Task non in esecuzione per questo worker.");
    }

    const outcome = buildTaskCompletionOutcome(currentTask, result, failed);

    const rows = await sql`
      UPDATE compute_tasks
      SET status = ${outcome.failed ? "failed" : "completed"},
          result = ${JSON.stringify(outcome.result)},
          updated_at = NOW()
      WHERE id = ${taskId} AND leased_by = ${workerId} AND status = 'running'
      RETURNING *
    `;
    if (!rows.length) {
      throw new Error("Task gia completato o non piu assegnato al worker.");
    }
    const task = mapTask(rows[0] as Record<string, unknown>);
    await applyTaskCompletionSideEffects(task, outcome.result, outcome.failed, outcome.rewardWorker);
    return task;
  }

  const db = await readLocal();
  const task = db.tasks.find((item) => item.id === taskId && item.leasedBy === workerId);
  if (!task) throw new Error("Task non trovato o non assegnato al worker.");
  if (task.status === "completed" || task.status === "failed") return task;
  if (task.status !== "running") throw new Error("Task non in esecuzione per questo worker.");

  const outcome = buildTaskCompletionOutcome(task, result, failed);
  task.status = outcome.failed ? "failed" : "completed";
  task.result = outcome.result;
  task.updatedAt = now();
  await writeLocal(db);
  await applyTaskCompletionSideEffects(task, outcome.result, outcome.failed, outcome.rewardWorker);
  return task;
}

function buildTaskCompletionOutcome(task: ComputeTask, result: unknown, failed: boolean): TaskCompletionOutcome {
  if (task.type === "ai_pinescript_generation") {
    const validation = validateAiPineResult(task, result);
    if (!failed && validation.valid) {
      return { failed: false, result, rewardWorker: true };
    }

    const reason = failed
      ? "il worker AI ha segnalato un errore; ho pubblicato un template Pine v6 sicuro invece di mostrare l'errore grezzo."
      : "il worker AI non ha prodotto un blocco Pine Script valido con //@version; ho pubblicato un template Pine v6 sicuro invece dell'errore grezzo.";

    return {
      failed: false,
      result: {
        content: buildFallbackPineResponse(task.input, reason),
        provider: "server-fallback",
        model: "validated-pinescript-pinex-template",
        fallbackReason: failed ? "worker_failed" : "worker_invalid_pine",
        validationErrors: validation.errors,
        validationWarnings: validation.warnings,
        generatedAt: now()
      },
      rewardWorker: false
    };
  }

  if (failed) return { failed: true, result, rewardWorker: false };
  return { failed: false, result, rewardWorker: true };
}

async function applyTaskCompletionSideEffects(
  task: ComputeTask,
  result: unknown,
  failed: boolean,
  rewardWorker: boolean
) {
  if (!failed && rewardWorker && task.workerUserId) {
    const reason = task.type === "ai_pinescript_generation" ? "ai_inference_compute" : "qiskit_compute";
    await addCredits(task.workerUserId, task.rewardCredits, reason, task.id);
  }

  if (task.type !== "ai_pinescript_generation") return;

  if (!failed) {
    const assistantContent = ensurePinexUrlNote(extractVolunteerAiContent(result));
    const validation = validateAiPineResult(task, { content: assistantContent });
    const warnings = validation.warnings.length
      ? `\n\nValidazione Pine/Hyperliquid: OK\nAvvisi:\n${validation.warnings.map((warning) => `- ${warning}`).join("\n")}`
      : "";
    await addMessage(task.userId, "assistant", `${assistantContent}${warnings}`);
    return;
  }

  const refund = extractCreditCost(task.input);
  if (refund > 0) {
    await addCredits(task.userId, refund, "ai_generation_refund", task.id);
  }

  await addMessage(
    task.userId,
    "assistant",
    buildFallbackPineResponse(
      task.input,
      "il worker AI ha fallito il task; ho pubblicato un template Pine v6 sicuro invece dell'errore grezzo."
    )
  );
}

function ensurePinexUrlNote(content: string) {
  if (/https:\/\/pinex\.vercel\.app\/?/i.test(content)) return content;
  if (!/hyperliquid|pinex|webhook|tradingview alert|alertcondition|alert\s*\(/i.test(content)) return content;

  return `${content}\n\nPinex webhook executor: https://pinex.vercel.app/`;
}

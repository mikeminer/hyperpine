import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import { NextRequest } from "next/server";
import { getPappardelleStatus, normalizeWalletAddress, PAPPARDELLE_REQUIRED_TOKENS, type TokenGateStatus } from "./web3";

const SESSION_COOKIE = "pq_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const LOGIN_TTL_MS = 1000 * 60 * 10;
const WORKER_TOKEN_PREFIX = "hpw";
const WORKER_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 180;

export class AuthRequiredError extends Error {
  constructor() {
    super("Connetti il wallet per usare il servizio.");
  }
}

export class TokenGateError extends Error {
  status: TokenGateStatus;

  constructor(status: TokenGateStatus) {
    super(`Servono almeno ${status.requiredFormatted} PAPPARDELLE su Base.`);
    this.status = status;
  }
}

export type WalletSession = {
  address: string;
  issuedAt: number;
  expiresAt: number;
};

export type WorkerTokenPayload = {
  workerUserId: string;
  issuedAt: number;
  expiresAt: number;
};

export type WorkerAuth = {
  kind: "shared" | "wallet";
  workerUserId?: string;
  expiresAt?: number;
};

function authSecret() {
  return process.env.AUTH_SECRET || process.env.WORKER_SHARED_SECRET || "dev-worker-token";
}

function base64UrlEncode(value: string) {
  return Buffer.from(value).toString("base64url");
}

function base64UrlDecode(value: string) {
  return Buffer.from(value, "base64url").toString("utf8");
}

function sign(value: string) {
  return createHmac("sha256", authSecret()).update(value).digest("base64url");
}

function signWorkerToken(encodedPayload: string) {
  return sign(`worker:${encodedPayload}`);
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function walletUserId(address: string) {
  return `wallet:${normalizeWalletAddress(address)}`;
}

export function buildLoginMessage(address: string, origin: string) {
  const normalizedAddress = normalizeWalletAddress(address);
  const nonce = randomUUID();
  const issuedAt = new Date().toISOString();

  return `PineScript Quantum Desk login
Origin: ${origin}
Wallet: ${normalizedAddress}
Chain: Base
Token gate: ${PAPPARDELLE_REQUIRED_TOKENS} PAPPARDELLE
Nonce: ${nonce}
Issued At: ${issuedAt}`;
}

export function parseLoginMessage(message: string) {
  const wallet = message.match(/^Wallet:\s*(0x[a-fA-F0-9]{40})$/m)?.[1];
  const issuedAt = message.match(/^Issued At:\s*(.+)$/m)?.[1];
  const nonce = message.match(/^Nonce:\s*([a-fA-F0-9-]{36})$/m)?.[1];

  if (!wallet || !issuedAt || !nonce) {
    throw new Error("Messaggio di login non valido.");
  }

  const issuedAtMs = Date.parse(issuedAt);
  if (!Number.isFinite(issuedAtMs) || Date.now() - issuedAtMs > LOGIN_TTL_MS || issuedAtMs > Date.now() + 60_000) {
    throw new Error("Firma scaduta. Riprova il login wallet.");
  }

  return {
    wallet: normalizeWalletAddress(wallet),
    issuedAt,
    nonce
  };
}

export function createSessionToken(address: string) {
  const now = Math.floor(Date.now() / 1000);
  const payload: WalletSession = {
    address: normalizeWalletAddress(address),
    issuedAt: now,
    expiresAt: now + SESSION_TTL_SECONDS
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  return `${encoded}.${sign(encoded)}`;
}

export function createWorkerToken(workerUserId: string) {
  const normalizedWorkerUserId = workerUserId.trim();
  if (!normalizedWorkerUserId) throw new Error("Worker user id mancante.");

  const now = Math.floor(Date.now() / 1000);
  const payload: WorkerTokenPayload = {
    workerUserId: normalizedWorkerUserId,
    issuedAt: now,
    expiresAt: now + WORKER_TOKEN_TTL_SECONDS
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  return `${WORKER_TOKEN_PREFIX}.${encoded}.${signWorkerToken(encoded)}`;
}

export function verifyWorkerToken(token: string): WorkerTokenPayload {
  const [prefix, encoded, signature] = token.split(".");
  if (prefix !== WORKER_TOKEN_PREFIX || !encoded || !signature) {
    throw new Error("Worker token non valido.");
  }

  const expected = signWorkerToken(encoded);
  if (!safeEqual(expected, signature)) {
    throw new Error("Worker token non valido.");
  }

  const payload = JSON.parse(base64UrlDecode(encoded)) as WorkerTokenPayload;
  const now = Math.floor(Date.now() / 1000);
  if (!payload.workerUserId || payload.expiresAt < now || payload.issuedAt > now + 60) {
    throw new Error("Worker token scaduto o non valido.");
  }

  return payload;
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    maxAge: SESSION_TTL_SECONDS,
    path: "/",
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production"
  };
}

export function clearSessionCookieOptions() {
  return {
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production"
  };
}

export function getSessionCookieName() {
  return SESSION_COOKIE;
}

export function getWalletSession(request: NextRequest) {
  try {
    const raw = request.cookies.get(SESSION_COOKIE)?.value;
    if (!raw) return null;

    const [encoded, signature] = raw.split(".");
    if (!encoded || !signature) return null;

    const expected = sign(encoded);
    if (!safeEqual(expected, signature)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(encoded)) as WalletSession;
    if (!payload.address || payload.expiresAt < Math.floor(Date.now() / 1000)) return null;

    return {
      ...payload,
      address: normalizeWalletAddress(payload.address)
    };
  } catch {
    return null;
  }
}

export function requireWalletSession(request: NextRequest) {
  const session = getWalletSession(request);
  if (!session) throw new AuthRequiredError();
  return session;
}

export function getUserId(request: NextRequest) {
  const session = getWalletSession(request);
  if (session) return walletUserId(session.address);
  return "guest";
}

export async function requireTokenGatedUser(request: NextRequest) {
  const session = requireWalletSession(request);
  const tokenGate = await getPappardelleStatus(session.address);
  if (!tokenGate.hasAccess) throw new TokenGateError(tokenGate);

  return {
    session,
    tokenGate,
    userId: walletUserId(session.address)
  };
}

export function assertWorkerToken(request: NextRequest) {
  const expected = process.env.WORKER_SHARED_SECRET || "dev-worker-token";
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();

  if (!token) {
    throw new Error("Worker token non valido.");
  }

  if (expected && safeEqual(token, expected)) {
    return { kind: "shared" as const };
  }

  const payload = verifyWorkerToken(token);
  return {
    kind: "wallet" as const,
    workerUserId: payload.workerUserId,
    expiresAt: payload.expiresAt
  };
}

export function enforceWorkerUserId(auth: WorkerAuth, workerUserId: string) {
  if (auth.kind === "wallet" && auth.workerUserId !== workerUserId) {
    throw new Error("Worker user id non autorizzato per questo token.");
  }
}

export function buildWorkerEnv({
  siteUrl,
  workerToken,
  workerUserId
}: {
  siteUrl: string;
  workerToken: string;
  workerUserId: string;
}) {
  return [
    `SITE_URL=${siteUrl}`,
    `WORKER_TOKEN=${workerToken}`,
    `WORKER_USER_ID=${workerUserId}`,
    "",
    "# AI provider: ollama, lmstudio/openai-compatible, or demo.",
    "LOCAL_AI_PROVIDER=ollama",
    "OLLAMA_HOST=http://127.0.0.1:11434",
    "OLLAMA_MODEL=qwen2.5-coder:7b",
    "OLLAMA_AUTO_PULL=1",
    "LOCAL_AI_FALLBACK_ON_ERROR=1",
    "",
    "# LM Studio / OpenAI-compatible alternative.",
    "LOCAL_AI_BASE_URL=http://127.0.0.1:1234/v1",
    "LOCAL_AI_MODEL=local-model",
    "LOCAL_AI_API_KEY=local",
    "",
    "# Optional.",
    "WORKER_POLL_MS=5000",
    "LOCAL_AI_TEMPERATURE=0.25",
    "LOCAL_AI_MAX_TOKENS=1800",
    "LOCAL_AI_TIMEOUT_SECONDS=600",
    "PYTHON=python",
    ""
  ].join("\n");
}

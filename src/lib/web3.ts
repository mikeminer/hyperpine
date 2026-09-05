export const BASE_CHAIN_ID = 8453;
export const BASE_CHAIN_ID_HEX = "0x2105";
export const BASE_RPC_URL = process.env.BASE_RPC_URL || "https://mainnet.base.org";
export const PAPPARDELLE_TOKEN_ADDRESS =
  process.env.PAPPARDELLE_TOKEN_ADDRESS || "0x41859a1048fb4f8d668861b1249504bf52e6d3bd";
export const PAPPARDELLE_REQUIRED_TOKENS = process.env.PAPPARDELLE_REQUIRED_TOKENS || "1000";
export const PAPPARDELLE_BUY_URL =
  process.env.NEXT_PUBLIC_PAPPARDELLE_BUY_URL || "https://zora.co/@pappardelle/creator-coin";
export const TRUST_REWARDS_API_URL =
  process.env.TRUST_REWARDS_API_URL || "https://capital.devfridge.cool/api/rewards";

const DECIMALS_SELECTOR = "0x313ce567";
const BALANCE_OF_SELECTOR = "0x70a08231";
const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;

export type TokenGateStatus = {
  address: string;
  hasAccess: boolean;
  balanceRaw: string;
  balanceFormatted: string;
  requiredRaw: string;
  requiredFormatted: string;
  decimals: number;
  tokenAddress: string;
  buyUrl: string;
  chainId: number;
  chainName: "Base";
  accessSource: "pappardelle" | "trust-rewards" | "both" | "none";
  trustRewards: {
    active: boolean;
    expiresAt: number | null;
    rewardId: 6;
    membershipUrl: string;
  };
};

export function normalizeWalletAddress(address: string) {
  const trimmed = address.trim();
  if (!ADDRESS_PATTERN.test(trimmed)) {
    throw new Error("Wallet address non valido.");
  }
  return `0x${trimmed.slice(2).toLowerCase()}`;
}

function normalizeHexResult(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("0x")) {
    throw new Error("Risposta RPC Base non valida.");
  }
  return value;
}

async function ethCall(to: string, data: string) {
  const res = await fetch(BASE_RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "eth_call",
      params: [{ to, data }, "latest"]
    }),
    cache: "no-store"
  });

  if (!res.ok) {
    throw new Error(`Base RPC non raggiungibile (${res.status}).`);
  }

  const payload = await res.json();
  if (payload.error) {
    throw new Error(payload.error.message || "Base RPC ha rifiutato la richiesta.");
  }

  return normalizeHexResult(payload.result);
}

function encodeBalanceOf(address: string) {
  return `${BALANCE_OF_SELECTOR}${address.slice(2).padStart(64, "0")}`;
}

function parseTokenAmount(amount: string, decimals: number) {
  const [whole, fraction = ""] = amount.trim().split(".");
  const normalizedFraction = fraction.padEnd(decimals, "0").slice(0, decimals);
  return BigInt(`${whole || "0"}${normalizedFraction || ""}`);
}

function formatTokenAmount(value: bigint, decimals: number) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const scale = 10n ** BigInt(decimals);
  const whole = absolute / scale;
  const fraction = absolute % scale;
  const fractionText = fraction.toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${fractionText ? `.${fractionText}` : ""}`;
}

async function getTrustRewardsAccess(address: string) {
  try {
    const response = await fetch(`${TRUST_REWARDS_API_URL}/${address}`, {
      headers: { accept: "application/json" },
      next: { revalidate: 30 }
    });
    if (!response.ok) return { active: false, expiresAt: null };
    const payload = await response.json() as {
      access?: Record<string, { active?: boolean; expiresAt?: number | null }>;
    };
    const access = payload.access?.["6"];
    return {
      active: Boolean(access?.active),
      expiresAt: typeof access?.expiresAt === "number" ? access.expiresAt : null
    };
  } catch {
    return { active: false, expiresAt: null };
  }
}

export async function getPappardelleStatus(address: string): Promise<TokenGateStatus> {
  const normalizedAddress = normalizeWalletAddress(address);
  const tokenAddress = normalizeWalletAddress(PAPPARDELLE_TOKEN_ADDRESS);

  const [baseResult, trustRewards] = await Promise.all([
    (async () => {
      const decimalsResult = await ethCall(tokenAddress, DECIMALS_SELECTOR);
      const decimals = Number(BigInt(decimalsResult));
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
        throw new Error("Il token PAPPARDELLE ha decimals non validi.");
      }
      const balanceResult = await ethCall(tokenAddress, encodeBalanceOf(normalizedAddress));
      const balanceRaw = BigInt(balanceResult);
      return { decimals, balanceRaw, requiredRaw: parseTokenAmount(PAPPARDELLE_REQUIRED_TOKENS, decimals) };
    })(),
    getTrustRewardsAccess(normalizedAddress)
  ]);
  const pappardelleAccess = baseResult.balanceRaw >= baseResult.requiredRaw;
  const accessSource = pappardelleAccess && trustRewards.active
    ? "both"
    : pappardelleAccess
      ? "pappardelle"
      : trustRewards.active
        ? "trust-rewards"
        : "none";

  return {
    address: normalizedAddress,
    hasAccess: pappardelleAccess || trustRewards.active,
    balanceRaw: baseResult.balanceRaw.toString(),
    balanceFormatted: formatTokenAmount(baseResult.balanceRaw, baseResult.decimals),
    requiredRaw: baseResult.requiredRaw.toString(),
    requiredFormatted: formatTokenAmount(baseResult.requiredRaw, baseResult.decimals),
    decimals: baseResult.decimals,
    tokenAddress,
    buyUrl: PAPPARDELLE_BUY_URL,
    chainId: BASE_CHAIN_ID,
    chainName: "Base",
    accessSource,
    trustRewards: {
      active: trustRewards.active,
      expiresAt: trustRewards.expiresAt,
      rewardId: 6,
      membershipUrl: "https://capital.devfridge.cool/rewards#hyperpine"
    }
  };
}

export function buildUnavailablePappardelleStatus(address: string): TokenGateStatus & { unavailable: true } {
  const normalizedAddress = normalizeWalletAddress(address);
  const tokenAddress = normalizeWalletAddress(PAPPARDELLE_TOKEN_ADDRESS);

  return {
    address: normalizedAddress,
    hasAccess: false,
    balanceRaw: "0",
    balanceFormatted: "verifica non disponibile",
    requiredRaw: "0",
    requiredFormatted: PAPPARDELLE_REQUIRED_TOKENS,
    decimals: 18,
    tokenAddress,
    buyUrl: PAPPARDELLE_BUY_URL,
    chainId: BASE_CHAIN_ID,
    chainName: "Base",
    accessSource: "none",
    trustRewards: {
      active: false,
      expiresAt: null,
      rewardId: 6,
      membershipUrl: "https://capital.devfridge.cool/rewards#hyperpine"
    },
    unavailable: true
  };
}

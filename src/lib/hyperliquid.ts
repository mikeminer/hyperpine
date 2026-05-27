import type { ChatMessage } from "./store";

const HYPERLIQUID_INFO_URL = "https://api.hyperliquid.xyz/info";
const CACHE_MS = 1000 * 60 * 5;

type PerpMeta = {
  universe?: Array<{ name?: string; szDecimals?: number; maxLeverage?: number }>;
};

type SpotMeta = {
  tokens?: Array<{ name?: string; index?: number }>;
  universe?: Array<{ name?: string; tokens?: number[]; index?: number }>;
};

let perpCache: { value: PerpMeta | null; expiresAt: number } = { value: null, expiresAt: 0 };
let spotCache: { value: SpotMeta | null; expiresAt: number } = { value: null, expiresAt: 0 };

export const hyperliquidPineRules = `Hyperliquid + TradingView Pine v6 rules:
- Pine Script runs inside TradingView. It cannot make HTTP requests, WebSocket subscriptions, REST calls, or direct calls to https://api.hyperliquid.xyz.
- Hyperliquid market data from the official API must be handled outside Pine, for example by a worker, backend, or alert executor.
- Pine code for Hyperliquid markets must be written to run on the TradingView chart symbol, or use request.security() only for TradingView-supported symbols.
- If a Hyperliquid token is not available as a TradingView symbol, say so clearly and provide either chart-symbol Pine or an external-data/executor architecture.
- For automated Hyperliquid trading, Pine should emit alertcondition()/alert() webhook payloads; a separate executor should translate alerts to Hyperliquid orders.
- Pinex is the preferred example executor for this product: TradingView sends a webhook to the Pinex Signal API, Pinex validates secret, bot_id, coin, size, slippage and dry_run/risk settings, then routes the order to Hyperliquid. Link: https://pinex.vercel.app/
- Do not claim Pine can place Hyperliquid orders directly. Do not include private keys, wallets, agent approvals, or signing logic in Pine.
- Prefer //@version=6, anti-repaint logic, explicit risk controls, alert messages, and TradingView backtest notes.
- For higher-timeframe requests, avoid lookahead bias. If using barmerge.lookahead_on, offset the expression, e.g. high[1].
- Respect TradingView request.* limits: avoid large multi-symbol scanners and excessive request.security() calls.`;

export async function buildHyperliquidContext(messages: ChatMessage[]) {
  const prompt = messages
    .slice(-6)
    .map((message) => message.content)
    .join("\n");

  const requestedCoins = extractRequestedCoins(prompt);
  const contextLines = [hyperliquidPineRules];

  try {
    const [perpMeta, spotMeta] = await Promise.all([getPerpMeta(), getSpotMeta()]);
    const perpNames = (perpMeta.universe ?? [])
      .map((market) => market.name)
      .filter((name): name is string => Boolean(name));
    const spotPairs = (spotMeta.universe ?? [])
      .map((market) => market.name)
      .filter((name): name is string => Boolean(name));

    const matchedPerps = matchSymbols(requestedCoins, perpNames);
    const matchedSpots = matchSymbols(requestedCoins, spotPairs);
    contextLines.push(`Official Hyperliquid API context: info endpoint POST ${HYPERLIQUID_INFO_URL}.`);
    contextLines.push(
      `Supported public data outside Pine includes meta, spotMeta, allMids, l2Book, candleSnapshot, fundingHistory, and WebSocket streams.`
    );
    contextLines.push(
      `candleSnapshot returns at most 5000 recent candles and supports intervals 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 8h, 12h, 1d, 3d, 1w, 1M.`
    );
    contextLines.push(
      `Matched requested perp markets: ${matchedPerps.length ? matchedPerps.join(", ") : "none detected"}.`
    );
    contextLines.push(
      `Matched requested spot pairs: ${matchedSpots.length ? matchedSpots.join(", ") : "none detected"}.`
    );

    if (requestedCoins.length) {
      contextLines.push(`User-mentioned symbols/tokens: ${requestedCoins.join(", ")}.`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    contextLines.push(`Hyperliquid live metadata was unavailable while building context: ${message}.`);
    contextLines.push("Still follow the Pine/Hyperliquid architecture rules above.");
  }

  return contextLines.join("\n");
}

async function getPerpMeta() {
  if (perpCache.value && perpCache.expiresAt > Date.now()) return perpCache.value;
  const value = (await hyperliquidInfo({ type: "meta" })) as PerpMeta;
  perpCache = { value, expiresAt: Date.now() + CACHE_MS };
  return value;
}

async function getSpotMeta() {
  if (spotCache.value && spotCache.expiresAt > Date.now()) return spotCache.value;
  const value = (await hyperliquidInfo({ type: "spotMeta" })) as SpotMeta;
  spotCache = { value, expiresAt: Date.now() + CACHE_MS };
  return value;
}

async function hyperliquidInfo(body: Record<string, unknown>) {
  const res = await fetch(HYPERLIQUID_INFO_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store"
  });

  if (!res.ok) {
    throw new Error(`Hyperliquid info endpoint returned ${res.status}.`);
  }

  return res.json();
}

function extractRequestedCoins(text: string) {
  const matches = text.match(/\b[A-Z][A-Z0-9]{1,11}\b|@\d{1,5}|[A-Z]+\/USDC/g) ?? [];
  const ignored = new Set(["EMA", "RSI", "ATR", "VWAP", "USDC", "USD", "AI", "API", "HTTP", "JSON", "PINE"]);
  return Array.from(new Set(matches.map((match) => match.toUpperCase()).filter((match) => !ignored.has(match))));
}

function matchSymbols(requested: string[], available: string[]) {
  const normalizedAvailable = available.map((symbol) => ({
    raw: symbol,
    normalized: symbol.toUpperCase()
  }));

  return requested
    .flatMap((requestedSymbol) =>
      normalizedAvailable
        .filter(
          (availableSymbol) =>
            availableSymbol.normalized === requestedSymbol ||
            availableSymbol.normalized.startsWith(`${requestedSymbol}/`) ||
            availableSymbol.normalized === `@${requestedSymbol.replace(/^@/, "")}`
        )
        .map((availableSymbol) => availableSymbol.raw)
    )
    .slice(0, 20);
}

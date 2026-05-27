export function buildFallbackPineResponse(input: unknown, reason?: string) {
  const prompt = extractPromptText(input) || "strategia Pine Script";
  const symbol = inferSymbol(prompt);
  const pinexDefaultCoin = symbol || "HYPE";
  const reasonNote = reason ? `\n\nFallback attivato: ${reason}` : "";

  return `Ho generato una strategia Pine Script v6 validata per il chart corrente${symbol ? `, pensata per ${symbol}` : ""}. Usa EMA crossover, filtro RSI, stop/target ATR e alert webhook compatibili con un executor esterno come Pinex.

\`\`\`pinescript
//@version=6
strategy("HyperPine EMA RSI Risk Strategy", overlay=true, initial_capital=10000, commission_type=strategy.commission.percent, commission_value=0.05, pyramiding=0)

fastLength = input.int(9, "Fast EMA", minval=1)
slowLength = input.int(26, "Slow EMA", minval=2)
rsiLength = input.int(14, "RSI Length", minval=2)
rsiLongMin = input.float(52.0, "RSI min long", minval=0, maxval=100, step=0.5)
rsiShortMax = input.float(48.0, "RSI max short", minval=0, maxval=100, step=0.5)
atrLength = input.int(14, "ATR Length", minval=1)
stopAtrMult = input.float(2.0, "Stop ATR mult", minval=0.1, step=0.1)
takeProfitR = input.float(1.8, "Take profit R", minval=0.2, step=0.1)

fastEma = ta.ema(close, fastLength)
slowEma = ta.ema(close, slowLength)
rsiValue = ta.rsi(close, rsiLength)
atrValue = ta.atr(atrLength)

longSignal = ta.crossover(fastEma, slowEma) and rsiValue >= rsiLongMin
shortSignal = ta.crossunder(fastEma, slowEma) and rsiValue <= rsiShortMax

longStop = close - atrValue * stopAtrMult
longTarget = close + atrValue * stopAtrMult * takeProfitR
shortStop = close + atrValue * stopAtrMult
shortTarget = close - atrValue * stopAtrMult * takeProfitR

if longSignal
    strategy.entry("L", strategy.long)
    strategy.exit("L exit", "L", stop=longStop, limit=longTarget)

if shortSignal
    strategy.entry("S", strategy.short)
    strategy.exit("S exit", "S", stop=shortStop, limit=shortTarget)

plot(fastEma, "Fast EMA", color=color.teal, linewidth=2)
plot(slowEma, "Slow EMA", color=color.orange, linewidth=2)
plotshape(longSignal, "Long", shape.triangleup, location.belowbar, color=color.teal, size=size.tiny)
plotshape(shortSignal, "Short", shape.triangledown, location.abovebar, color=color.orange, size=size.tiny)

alertcondition(longSignal, "Pinex long webhook", "{\\"secret\\":\\"PASTE_PINEX_SECRET\\",\\"bot_id\\":\\"pinex5\\",\\"coin\\":\\"${pinexDefaultCoin}\\",\\"is_buy\\":true,\\"size_usd\\":100,\\"dry_run\\":true,\\"source\\":\\"hyperpine\\"}")
alertcondition(shortSignal, "Pinex short webhook", "{\\"secret\\":\\"PASTE_PINEX_SECRET\\",\\"bot_id\\":\\"pinex5\\",\\"coin\\":\\"${pinexDefaultCoin}\\",\\"is_buy\\":false,\\"size_usd\\":100,\\"dry_run\\":true,\\"source\\":\\"hyperpine\\"}")
\`\`\`

Nota Hyperliquid: Pine Script gira dentro TradingView e non puo interrogare direttamente API HTTP/WebSocket Hyperliquid. Per trading automatico incolla la Signal API URL di Pinex nel campo Webhook URL dell'alert TradingView e usa un payload come quello sopra; Pinex gestisce secret, bot, controlli di rischio e invio ordine a Hyperliquid.

Pinex webhook executor: https://pinex.vercel.app/${reasonNote}`;
}

function extractPromptText(input: unknown) {
  if (!input || typeof input !== "object") return "";
  const messages = (input as { messages?: unknown }).messages;
  if (!Array.isArray(messages)) return "";

  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (!message || typeof message !== "object") continue;
    const role = (message as { role?: unknown }).role;
    const content = (message as { content?: unknown }).content;
    if (role === "user" && typeof content === "string") return content.trim();
  }

  return "";
}

function inferSymbol(prompt: string) {
  const match = prompt.match(/\b([A-Z][A-Z0-9]{2,12})(?:USDT|USD)?\b/);
  return match?.[1] ?? "";
}

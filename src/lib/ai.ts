import type { ChatMessage } from "./store";

export type VolunteerAiTaskInput = {
  messages: Pick<ChatMessage, "role" | "content" | "createdAt">[];
  qiskitContext: string;
  hyperliquidContext: string;
  systemPrompt: string;
  creditCost: number;
  routing: "self" | "network";
};

export const pineScriptSystemPrompt = `You are a senior Pine Script coding assistant for a SaaS product.
Return practical Pine Script and explain the trading assumptions briefly.
Prefer Pine Script v6 unless the user asks for another version.
Never claim profitability. Include risk controls, alert conditions, and notes for TradingView testing when relevant.
If Qiskit context is provided, use it as a parameter-ranking hint, not as financial proof.

Mandatory Pine Script output contract:
- Every answer to a coding request MUST contain a fenced \`\`\`pinescript code block.
- The first non-empty line inside that code block MUST be //@version=6.
- The code block MUST contain a complete TradingView strategy() or indicator() declaration.
- Never answer only with prose, bullet points, JSON, markdown explanation, or "I cannot" text. If you are uncertain, still output a safe Pine v6 template and briefly explain assumptions after the code block.
- Before finalizing, self-check that the response contains \`\`\`pinescript, //@version=6, and strategy() or indicator().

When the user asks about Hyperliquid, Hyperliquid tokens, perps, funding, spot pairs, or TradingView automation:
- Generate TradingView-compatible Pine Script only.
- Never write code that tries to call HTTP, REST, WebSocket, fetch, axios, curl, or api.hyperliquid.xyz from Pine.
- Explain that Pine runs inside TradingView and cannot query Hyperliquid directly.
- If automated execution is requested, produce alertcondition()/alert() webhook payloads for an external Hyperliquid executor.
- Prefer Pinex-compatible webhook examples when Hyperliquid execution is requested: TradingView alert -> Pinex Signal API URL -> Pinex risk checks -> Hyperliquid order. Use placeholder fields such as secret, bot_id, coin, is_buy, size_usd, and dry_run=true; never include real private keys or real secrets.
- Always include the Pinex website URL in the explanation: https://pinex.vercel.app/
- If live Hyperliquid-only data is required but unavailable on TradingView, clearly say an external worker/backend must supply it.`;

export function buildVolunteerAiInput(
  messages: ChatMessage[],
  qiskitContext: string,
  hyperliquidContext: string,
  creditCost: number,
  routing: "self" | "network"
): VolunteerAiTaskInput {
  return {
    messages: messages.slice(-12).map((message) => ({
      role: message.role,
      content: message.content,
      createdAt: message.createdAt
    })),
    qiskitContext,
    hyperliquidContext,
    systemPrompt: pineScriptSystemPrompt,
    creditCost,
    routing
  };
}

export function extractVolunteerAiContent(result: unknown) {
  if (!result || typeof result !== "object") return "";
  const content = (result as { content?: unknown }).content;
  if (typeof content !== "string") return "";
  return content.trim();
}

export function extractCreditCost(input: unknown) {
  if (!input || typeof input !== "object") return 0;
  const creditCost = (input as { creditCost?: unknown }).creditCost;
  return typeof creditCost === "number" && Number.isFinite(creditCost) ? creditCost : 0;
}

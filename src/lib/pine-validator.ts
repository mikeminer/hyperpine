import { extractVolunteerAiContent } from "./ai";
import type { ComputeTask } from "./store";

export type PineValidationResult = {
  valid: boolean;
  errors: string[];
  warnings: string[];
};

const HYPERLIQUID_HINT = /hyperliquid|hyperliquid\.xyz|hype|perp|perpetual|funding|open interest|l2book|candleSnapshot/i;

export function validateAiPineResult(task: ComputeTask, result: unknown): PineValidationResult {
  const content = extractVolunteerAiContent(result);
  const errors: string[] = [];
  const warnings: string[] = [];
  const pineCode = extractPineCode(content);
  const promptText = extractPromptText(task.input);
  const hyperliquidRelevant = HYPERLIQUID_HINT.test(`${promptText}\n${content}`);

  if (content.length < 80) {
    errors.push("La risposta e troppo corta per essere una generazione Pine utile.");
  }

  if (!pineCode) {
    errors.push("La risposta non contiene un blocco Pine Script o codice con //@version.");
  }

  if (pineCode && !/\/\/@version=6\b/.test(pineCode)) {
    errors.push("Il codice deve usare Pine Script v6.");
  }

  if (pineCode && !/\b(strategy|indicator)\s*\(/.test(pineCode)) {
    errors.push("Il codice deve dichiarare strategy() o indicator().");
  }

  if (pineCode && /\b(fetch|XMLHttpRequest|WebSocket|axios|curl)\b|https?:\/\/|wss?:\/\//i.test(pineCode)) {
    errors.push("Pine Script non puo chiamare HTTP/WebSocket o URL esterni.");
  }

  if (/Pine Script (can|puo|può).{0,60}(Hyperliquid|api\.hyperliquid|HTTP|WebSocket)/i.test(content)) {
    errors.push("La risposta afferma erroneamente che Pine puo chiamare direttamente Hyperliquid/API esterne.");
  }

  if (pineCode && /barmerge\.lookahead_on/.test(pineCode) && !/\[[1-9]\d*\]/.test(pineCode)) {
    warnings.push("Il codice usa lookahead_on senza un offset evidente; rischio repaint.");
  }

  if (hyperliquidRelevant && !/alertcondition|alert\s*\(/.test(content)) {
    warnings.push("Per trading Hyperliquid automatizzato e consigliabile includere alert TradingView/webhook verso un executor come Pinex.");
  }

  if (hyperliquidRelevant && !/non puo|non può|cannot|can't|external executor|executor esterno|webhook|Pinex/i.test(content)) {
    warnings.push("La risposta dovrebbe chiarire che Pine non interroga direttamente Hyperliquid e che serve un webhook executor.");
  }

  if (hyperliquidRelevant && !/https:\/\/pinex\.vercel\.app\/?/i.test(content)) {
    warnings.push("La risposta dovrebbe includere il sito Pinex: https://pinex.vercel.app/");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

export function formatValidationFailure(validation: PineValidationResult) {
  const errors = validation.errors.map((error) => `- ${error}`).join("\n");
  const warnings = validation.warnings.length
    ? `\n\nAvvisi:\n${validation.warnings.map((warning) => `- ${warning}`).join("\n")}`
    : "";
  return `La risposta del worker AI non ha superato la validazione Pine/Hyperliquid e non e stata pubblicata come codice utilizzabile.\n\nErrori:\n${errors}${warnings}`;
}

function extractPineCode(content: string) {
  const fenced = content.match(/```(?:pinescript|pine)?\s*([\s\S]*?)```/i)?.[1];
  if (fenced?.includes("//@version")) return fenced.trim();

  const versionIndex = content.indexOf("//@version");
  if (versionIndex >= 0) return content.slice(versionIndex).trim();

  return "";
}

function extractPromptText(input: unknown) {
  if (!input || typeof input !== "object") return "";
  const messages = (input as { messages?: unknown }).messages;
  if (!Array.isArray(messages)) return "";
  return messages
    .map((message) => {
      if (!message || typeof message !== "object") return "";
      const content = (message as { content?: unknown }).content;
      return typeof content === "string" ? content : "";
    })
    .join("\n");
}

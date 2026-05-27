import type { ComputeTask } from "./store";

const KEYWORDS = /\b(optimi[sz]e|ottimi[sz]za|parametr|walk.?forward|risk|rischio|ema|rsi|atr|sharpe|drawdown)\b/i;

export function shouldQueueQiskitTask(prompt: string, force: boolean) {
  return force || KEYWORDS.test(prompt);
}

export function buildQiskitInput(prompt: string, routing: "self" | "network" = "network") {
  return {
    objective: "rank_parameter_sets_for_pinescript_strategy",
    prompt,
    routing,
    candidates: [
      { fastEma: 8, slowEma: 21, rsiLength: 14, atrMult: 1.8 },
      { fastEma: 9, slowEma: 26, rsiLength: 14, atrMult: 2.0 },
      { fastEma: 12, slowEma: 30, rsiLength: 10, atrMult: 2.4 },
      { fastEma: 13, slowEma: 34, rsiLength: 21, atrMult: 2.2 },
      { fastEma: 5, slowEma: 20, rsiLength: 7, atrMult: 1.5 },
      { fastEma: 10, slowEma: 40, rsiLength: 14, atrMult: 2.8 }
    ],
    constraints: {
      preferLowerDrawdown: true,
      avoidOverfit: true,
      output: "best_candidate_and_reasoning"
    }
  };
}

export function summarizeQiskitResult(task?: ComputeTask) {
  if (!task?.result || task.status !== "completed") {
    return "No completed Qiskit result is available yet.";
  }

  return JSON.stringify(task.result, null, 2).slice(0, 2200);
}

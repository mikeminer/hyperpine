import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import process from "node:process";

const siteUrl = process.env.SITE_URL || "http://localhost:3000";
const token = process.env.WORKER_TOKEN || "dev-worker-token";
const workerUserId = process.env.WORKER_USER_ID || "local-contributor";
const workerId = process.env.WORKER_ID || `worker_${randomUUID().slice(0, 12)}`;
const pollMs = Number(process.env.WORKER_POLL_MS || 5000);
const localAiTimeoutMs = Math.max(30, Number(process.env.LOCAL_AI_TIMEOUT_SECONDS || 600)) * 1000;
const pineOutputContract = `Mandatory Pine Script output contract:
- Return a fenced \`\`\`pinescript code block for every coding answer.
- The first non-empty line in the code block must be //@version=6.
- The code must declare strategy() or indicator().
- For Hyperliquid execution, include TradingView alertcondition()/alert() webhook payloads and the Pinex URL: https://pinex.vercel.app/
- If the model is unsure, it must still return a safe Pine v6 template instead of prose only.`;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function post(path, body) {
  const res = await fetch(`${siteUrl}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${path} failed: ${text}`);
  }

  return res.json();
}

function runQiskit(task) {
  return new Promise((resolve, reject) => {
    const python = process.env.PYTHON || "python";
    const child = spawn(python, ["scripts/qiskit_worker.py"], {
      stdio: ["pipe", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `Qiskit worker exited with ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`Invalid worker JSON: ${stdout}\n${error}`));
      }
    });

    child.stdin.write(JSON.stringify(task.input));
    child.stdin.end();
  });
}

function localAiMessages(input) {
  const messages = Array.isArray(input?.messages) ? input.messages : [];
  return [
    {
      role: "system",
      content:
        input?.systemPrompt ||
        "You are a senior Pine Script assistant. Return practical TradingView Pine Script."
    },
    {
      role: "system",
      content: `Qiskit context, if available:\n${input?.qiskitContext || "No Qiskit context."}`
    },
    {
      role: "system",
      content: `Hyperliquid and TradingView context:\n${input?.hyperliquidContext || "No Hyperliquid context."}`
    },
    {
      role: "system",
      content: pineOutputContract
    },
    ...messages.map((message) => ({
      role: message.role === "assistant" ? "assistant" : "user",
      content: String(message.content || "")
    }))
  ];
}

async function runLocalAi(task) {
  const provider = (process.env.LOCAL_AI_PROVIDER || "ollama").toLowerCase();
  const fallbackOnError = process.env.LOCAL_AI_FALLBACK_ON_ERROR !== "0";

  try {
    let result;
    if (provider === "demo") {
      result = runDemoAi(task);
    } else if (provider === "openai-compatible" || provider === "lmstudio") {
      result = await runOpenAiCompatibleLocal(task);
    } else {
      result = await runOllama(task);
    }

    return ensurePineResult(task, result, provider);
  } catch (error) {
    if (!fallbackOnError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    console.log(`AI provider error, using Pine fallback: ${reason}`);
    return runFallbackAi(task, provider, reason);
  }
}

function ensurePineResult(task, result, provider) {
  const content = String(result?.content || "").trim();
  if (hasValidPineBlock(content)) return result;

  return runFallbackAi(
    task,
    provider,
    "il modello locale ha risposto senza un blocco Pine Script valido con //@version=6."
  );
}

function hasValidPineBlock(content) {
  const fenced = content.match(/```(?:pinescript|pine)?\s*([\s\S]*?)```/i)?.[1] || "";
  return /\/\/@version=6\b/.test(fenced) && /\b(strategy|indicator)\s*\(/.test(fenced);
}

async function runOllama(task) {
  const host = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
  const model = process.env.OLLAMA_MODEL || "qwen2.5-coder:7b";
  let res = await ollamaChat(host, model, task);

  if (res.status === 404 && process.env.OLLAMA_AUTO_PULL !== "0") {
    const text = await res.text();
    if (/model.+not found/i.test(text)) {
      console.log(`Ollama model ${model} not found. Pulling it now; this can take several minutes...`);
      await pullOllamaModel(host, model);
      res = await ollamaChat(host, model, task);
    } else {
      throw new Error(`Ollama request failed: ${text.slice(0, 500)}`);
    }
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Ollama request failed: ${text.slice(0, 500)}`);
  }

  const data = await res.json();
  const content = String(data?.message?.content || "").trim();
  if (!content) throw new Error("Ollama returned an empty response.");

  return {
    content,
    provider: "ollama",
    model,
    generatedAt: new Date().toISOString()
  };
}

function ollamaChat(host, model, task) {
  return fetchWithTimeout(`${host}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages: localAiMessages(task.input),
      options: {
        temperature: Number(process.env.LOCAL_AI_TEMPERATURE || 0.25),
        num_predict: Number(process.env.LOCAL_AI_MAX_TOKENS || 1800)
      }
    })
  }, localAiTimeoutMs);
}

async function pullOllamaModel(host, model) {
  const res = await fetch(`${host}/api/pull`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, stream: false })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Ollama pull failed: ${text.slice(0, 500)}`);
  }
  console.log(`Ollama model ${model} ready.`);
}

async function runOpenAiCompatibleLocal(task) {
  const baseUrl = (process.env.LOCAL_AI_BASE_URL || "http://127.0.0.1:1234/v1").replace(/\/$/, "");
  const model = process.env.LOCAL_AI_MODEL || "local-model";
  const apiKey = process.env.LOCAL_AI_API_KEY || "local";
  const res = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model,
      temperature: Number(process.env.LOCAL_AI_TEMPERATURE || 0.25),
      max_tokens: Number(process.env.LOCAL_AI_MAX_TOKENS || 1800),
      messages: localAiMessages(task.input)
    })
  }, localAiTimeoutMs);

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Local OpenAI-compatible request failed: ${text.slice(0, 500)}`);
  }

  const data = await res.json();
  const content = String(data?.choices?.[0]?.message?.content || "").trim();
  if (!content) throw new Error("Local OpenAI-compatible model returned an empty response.");

  return {
    content,
    provider: "openai-compatible",
    model,
    generatedAt: new Date().toISOString()
  };
}

function runDemoAi(task) {
  const messages = Array.isArray(task.input?.messages) ? task.input.messages : [];
  const lastUser = [...messages].reverse().find((message) => message.role === "user")?.content || "strategia Pine Script";
  return {
    content: `Risposta generata dal worker demo locale per:\n\n> ${lastUser}\n\n\`\`\`pinescript\n//@version=6\nstrategy(\"Volunteer AI EMA RSI Strategy\", overlay=true, initial_capital=10000, commission_type=strategy.commission.percent, commission_value=0.05)\n\nfastLength = input.int(9, \"Fast EMA\", minval=1)\nslowLength = input.int(26, \"Slow EMA\", minval=2)\nrsiLength = input.int(14, \"RSI Length\", minval=2)\natrLength = input.int(14, \"ATR Length\", minval=1)\natrMult = input.float(2.0, \"ATR Stop Mult\", minval=0.1, step=0.1)\nriskReward = input.float(1.8, \"Risk Reward\", minval=0.2, step=0.1)\n\nfastEma = ta.ema(close, fastLength)\nslowEma = ta.ema(close, slowLength)\nrsi = ta.rsi(close, rsiLength)\natr = ta.atr(atrLength)\n\nlongSignal = ta.crossover(fastEma, slowEma) and rsi > 50\nshortSignal = ta.crossunder(fastEma, slowEma) and rsi < 50\n\nif longSignal\n    strategy.entry(\"L\", strategy.long)\n    strategy.exit(\"L Exit\", \"L\", stop=close - atr * atrMult, limit=close + atr * atrMult * riskReward)\n\nif shortSignal\n    strategy.entry(\"S\", strategy.short)\n    strategy.exit(\"S Exit\", \"S\", stop=close + atr * atrMult, limit=close - atr * atrMult * riskReward)\n\nplot(fastEma, \"Fast EMA\", color=color.teal)\nplot(slowEma, \"Slow EMA\", color=color.orange)\nalertcondition(longSignal, \"Long setup\", \"EMA/RSI long setup\")\nalertcondition(shortSignal, \"Short setup\", \"EMA/RSI short setup\")\n\`\`\`\n\nNota: il provider demo serve solo per testare la rete di worker senza modello locale. In produzione usa Ollama o un server OpenAI-compatible sul computer volontario.`,
    provider: "demo",
    model: "deterministic-pinescript-template",
    generatedAt: new Date().toISOString()
  };
}

function runFallbackAi(task, provider, reason) {
  const messages = Array.isArray(task.input?.messages) ? task.input.messages : [];
  const lastUser = [...messages].reverse().find((message) => message.role === "user")?.content || "strategia Pine Script";
  const coin = inferCoin(lastUser);
  return {
    content: `Risposta fallback generata dal worker HyperPine per:\n\n> ${lastUser}\n\n\`\`\`pinescript\n//@version=6\nstrategy(\"HyperPine EMA RSI Pinex Strategy\", overlay=true, initial_capital=10000, commission_type=strategy.commission.percent, commission_value=0.05, pyramiding=0)\n\nfastLength = input.int(9, \"Fast EMA\", minval=1)\nslowLength = input.int(26, \"Slow EMA\", minval=2)\nrsiLength = input.int(14, \"RSI Length\", minval=2)\nrsiLongMin = input.float(52.0, \"RSI min long\", minval=0, maxval=100, step=0.5)\nrsiShortMax = input.float(48.0, \"RSI max short\", minval=0, maxval=100, step=0.5)\natrLength = input.int(14, \"ATR Length\", minval=1)\nstopAtrMult = input.float(2.0, \"Stop ATR mult\", minval=0.1, step=0.1)\ntakeProfitR = input.float(1.8, \"Take profit R\", minval=0.2, step=0.1)\n\nfastEma = ta.ema(close, fastLength)\nslowEma = ta.ema(close, slowLength)\nrsiValue = ta.rsi(close, rsiLength)\natrValue = ta.atr(atrLength)\n\nlongSignal = ta.crossover(fastEma, slowEma) and rsiValue >= rsiLongMin\nshortSignal = ta.crossunder(fastEma, slowEma) and rsiValue <= rsiShortMax\n\nlongStop = close - atrValue * stopAtrMult\nlongTarget = close + atrValue * stopAtrMult * takeProfitR\nshortStop = close + atrValue * stopAtrMult\nshortTarget = close - atrValue * stopAtrMult * takeProfitR\n\nif longSignal\n    strategy.entry(\"L\", strategy.long)\n    strategy.exit(\"L exit\", \"L\", stop=longStop, limit=longTarget)\n\nif shortSignal\n    strategy.entry(\"S\", strategy.short)\n    strategy.exit(\"S exit\", \"S\", stop=shortStop, limit=shortTarget)\n\nplot(fastEma, \"Fast EMA\", color=color.teal, linewidth=2)\nplot(slowEma, \"Slow EMA\", color=color.orange, linewidth=2)\nplotshape(longSignal, \"Long\", shape.triangleup, location.belowbar, color=color.teal, size=size.tiny)\nplotshape(shortSignal, \"Short\", shape.triangledown, location.abovebar, color=color.orange, size=size.tiny)\nalertcondition(longSignal, \"Pinex long webhook\", \"{\\\"secret\\\":\\\"PASTE_PINEX_SECRET\\\",\\\"bot_id\\\":\\\"pinex5\\\",\\\"coin\\\":\\\"${coin}\\\",\\\"is_buy\\\":true,\\\"size_usd\\\":100,\\\"dry_run\\\":true,\\\"source\\\":\\\"hyperpine\\\"}\")\nalertcondition(shortSignal, \"Pinex short webhook\", \"{\\\"secret\\\":\\\"PASTE_PINEX_SECRET\\\",\\\"bot_id\\\":\\\"pinex5\\\",\\\"coin\\\":\\\"${coin}\\\",\\\"is_buy\\\":false,\\\"size_usd\\\":100,\\\"dry_run\\\":true,\\\"source\\\":\\\"hyperpine\\\"}\")\n\`\`\`\n\nNota Hyperliquid: Pine Script gira dentro TradingView e non puo interrogare direttamente API HTTP/WebSocket Hyperliquid. Per trading automatico incolla la Signal API URL di Pinex nel campo Webhook URL dell'alert TradingView.\n\nPinex webhook executor: https://pinex.vercel.app/\n\nFallback attivato: ${reason}`,
    provider: "worker-fallback",
    model: "deterministic-pinescript-template",
    fallbackReason: reason,
    generatedAt: new Date().toISOString()
  };
}

function inferCoin(prompt) {
  const match = String(prompt).match(/\b([A-Z][A-Z0-9]{2,12})(?:USDT|USD)?\b/);
  return match?.[1] || "HYPE";
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function runTask(task) {
  if (task.type === "qiskit_strategy_scan") return runQiskit(task);
  if (task.type === "ai_pinescript_generation") return runLocalAi(task);
  throw new Error(`Unsupported task type: ${task.type}`);
}

console.log(`Worker ${workerId} online for ${siteUrl} as ${workerUserId}`);

while (true) {
  try {
    const { task } = await post("/api/worker/tasks/lease", { workerId, workerUserId });
    if (!task) {
      await wait(pollMs);
      continue;
    }

    console.log(`Leased task ${task.id} (${task.type})`);
    try {
      const result = await runTask(task);
      await post("/api/worker/tasks/report", { workerId, workerUserId, taskId: task.id, result });
      console.log(`Completed task ${task.id}; reward ${task.rewardCredits} credits`);
    } catch (error) {
      await post("/api/worker/tasks/report", {
        workerId,
        workerUserId,
        taskId: task.id,
        failed: true,
        result: { error: error instanceof Error ? error.message : String(error) }
      });
      console.error(`Failed task ${task.id}:`, error);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    await wait(pollMs);
  }
}

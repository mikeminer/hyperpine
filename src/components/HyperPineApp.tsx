"use client";

import {
  BrainCircuit,
  Bot,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Terminal,
  Wallet
} from "lucide-react";
import { FormEvent, KeyboardEvent, useEffect, useState } from "react";
import HyperPineLogo from "@/components/HyperPineLogo";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

type ComputeTask = {
  id: string;
  type: string;
  status: "pending" | "running" | "completed" | "failed";
  rewardCredits: number;
  createdAt: string;
  result?: unknown;
};

type UserAccount = {
  id: string;
  credits: number;
};

type TokenGateStatus = {
  address: string;
  hasAccess: boolean;
  balanceFormatted: string;
  requiredFormatted: string;
  tokenAddress: string;
  buyUrl: string;
  chainId: number;
  chainName: "Base";
  accessSource: "pappardelle" | "trust-rewards" | "both" | "none";
  trustRewards: {
    active: boolean;
    expiresAt: number | null;
    membershipUrl: string;
  };
  unavailable?: boolean;
};

type DbHealth = {
  ok: boolean;
  mode: string;
  message: string;
};

type EthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

const starterPrompt =
  "Crea una strategia Pine Script per EURUSD con EMA crossover, filtro RSI, gestione rischio e alert.";
const workerDownloadUrl = "/downloads/hyperpine-worker-windows-v5.zip";
const workerConfigUrl = "/api/worker/config?format=env";
const faucetUrl = "https://pappardellefaucet.vercel.app/";

function headersFor() {
  return {
    "content-type": "application/json"
  };
}

function taskLabel(type: string) {
  if (type === "ai_pinescript_generation") return "AI Pine Script";
  if (type === "qiskit_strategy_scan") return "Qiskit scan";
  return type;
}

function taskStatusLabel(status: ComputeTask["status"]) {
  if (status === "pending") return "in attesa";
  if (status === "running") return "in esecuzione";
  if (status === "completed") return "completato";
  return "fallito";
}

function activeWorkerText(tasks: ComputeTask[]) {
  const running = tasks.find((task) => task.status === "running");
  if (running) return `Il worker sta eseguendo: ${taskLabel(running.type)}. Attendi, la risposta arrivera qui in chat.`;

  const pending = tasks.find((task) => task.status === "pending");
  if (pending) return `Richiesta inviata al worker: ${taskLabel(pending.type)} in attesa di esecuzione.`;

  return "";
}

function shortAddress(address?: string) {
  if (!address) return "Wallet";
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function getEthereum() {
  return (window as unknown as { ethereum?: EthereumProvider }).ethereum;
}

async function ensureBaseNetwork(ethereum: EthereumProvider) {
  try {
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x2105" }] });
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code !== 4902) throw error;
    await ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: "0x2105",
          chainName: "Base",
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: ["https://mainnet.base.org"],
          blockExplorerUrls: ["https://basescan.org"]
        }
      ]
    });
  }
}

export default function HyperPineApp() {
  const [authenticated, setAuthenticated] = useState(false);
  const [address, setAddress] = useState("");
  const [userId, setUserId] = useState("wallet:guest");
  const [credits, setCredits] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [tasks, setTasks] = useState<ComputeTask[]>([]);
  const [tokenGate, setTokenGate] = useState<TokenGateStatus | null>(null);
  const [prompt, setPrompt] = useState(starterPrompt);
  const [busy, setBusy] = useState(false);
  const [quantumAssist, setQuantumAssist] = useState(true);
  const [notice, setNotice] = useState("");
  const [dbHealth, setDbHealth] = useState<DbHealth | null>(null);

  const hasActiveDistributedTask = tasks.some((task) => task.status === "pending" || task.status === "running");
  const workerStatusText = activeWorkerText(tasks);
  const networkAccess = Boolean(authenticated && tokenGate?.hasAccess);
  const canUseService = authenticated && dbHealth?.ok !== false;

  async function refresh() {
    const authRes = await fetch("/api/auth/me", { credentials: "include" });
    const authData = await authRes.json();

    if (!authRes.ok) {
      throw new Error(authData.error ?? "Stato wallet temporaneamente non disponibile.");
    }

    if (!authData.authenticated) {
      setAuthenticated(false);
      setAddress("");
      setUserId("wallet:guest");
      setCredits(0);
      setMessages([]);
      setTasks([]);
      setTokenGate(authData.tokenGate ?? null);
      return;
    }

    const user = authData.user as UserAccount;
    const gate = authData.tokenGate as TokenGateStatus;
    setAuthenticated(true);
    setAddress(authData.address);
    setUserId(user.id);
    setCredits(user.credits);
    setMessages(authData.messages ?? []);
    setTokenGate((current) => (gate.unavailable && current ? current : gate));
    if (authData.storageError) {
      setNotice(authData.storageError);
    }
    if (authData.tokenGateError) {
      setNotice("Wallet connesso. Verifica saldo PAPPARDELLE temporaneamente non disponibile.");
    }

    const taskRes = await fetch("/api/tasks", { credentials: "include" });
    if (taskRes.ok) {
      const data = await taskRes.json();
      setTasks(data.tasks);
      if (data.tokenGate) setTokenGate(data.tokenGate);
    }
  }

  async function refreshDbHealth() {
    const res = await fetch("/api/health/db", { cache: "no-store" });
    const data = (await res.json()) as DbHealth;
    setDbHealth(data);
  }

  useEffect(() => {
    refreshDbHealth().catch(() =>
      setDbHealth({ ok: false, mode: "error", message: "Stato database non leggibile." })
    );
    refresh().catch(() => setNotice("Connetti il wallet per caricare lo stato."));
  }, []);

  useEffect(() => {
    if (!authenticated || !hasActiveDistributedTask) return;
    const timer = window.setInterval(() => {
      refresh().catch(() => setNotice("Aggiornamento coda non riuscito."));
    }, 2500);
    return () => window.clearInterval(timer);
  }, [authenticated, hasActiveDistributedTask]);

  async function connectWallet() {
    setBusy(true);
    setNotice("");
    try {
      const ethereum = getEthereum();
      if (!ethereum) {
        setNotice("Installa un wallet Web3 compatibile, per esempio MetaMask, e riprova.");
        setBusy(false);
        return;
      }

      await ensureBaseNetwork(ethereum);
      const accounts = (await ethereum.request({ method: "eth_requestAccounts" })) as string[];
      const selectedAddress = accounts[0];
      if (!selectedAddress) throw new Error("Nessun wallet selezionato.");

      const nonceRes = await fetch("/api/auth/nonce", {
        method: "POST",
        headers: headersFor(),
        body: JSON.stringify({ address: selectedAddress })
      });
      const nonceData = await nonceRes.json();
      if (!nonceRes.ok) throw new Error(nonceData.error ?? "Login wallet non avviato.");

      const signature = await ethereum.request({
        method: "personal_sign",
        params: [nonceData.message, selectedAddress]
      });

      const verifyRes = await fetch("/api/auth/verify", {
        method: "POST",
        headers: headersFor(),
        credentials: "include",
        body: JSON.stringify({ address: selectedAddress, message: nonceData.message, signature })
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) throw new Error(verifyData.error ?? "Firma wallet non valida.");

      await refresh();
      if (verifyData.storageError) {
        setNotice(verifyData.storageError);
      } else if (!verifyData.tokenGate?.hasAccess) {
        setNotice("Free tier attivo: avvia il worker locale per elaborare le tue richieste.");
      } else {
        setNotice("Network tier attivo: puoi usare i worker della rete.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Connessione wallet non riuscita.");
    }
    setBusy(false);
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    setAuthenticated(false);
    setAddress("");
    setUserId("wallet:guest");
    setCredits(0);
    setMessages([]);
    setTasks([]);
    setTokenGate(null);
    setNotice("Wallet scollegato.");
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    await submitPrompt();
  }

  async function submitPrompt() {
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;
    if (!canUseService) {
      setNotice("Connetti il wallet per usare la chat.");
      return;
    }

    setBusy(true);
    setNotice("");
    setMessages((current) => [
      ...current,
      { id: crypto.randomUUID(), role: "user", content: trimmed, createdAt: new Date().toISOString() }
    ]);
    setPrompt("");

    const res = await fetch("/api/chat", {
      method: "POST",
      headers: headersFor(),
      credentials: "include",
      body: JSON.stringify({ prompt: trimmed, quantumAssist })
    });

    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error ?? "Richiesta non completata.");
      if (data.tokenGate) setTokenGate(data.tokenGate);
      setBusy(false);
      await refresh();
      return;
    }

    setMessages(data.messages);
    setCredits(data.user.credits);
    setTasks(data.tasks);
    if (data.tokenGate) setTokenGate(data.tokenGate);
    if (data.aiTaskQueued) {
      const qiskitPart = data.qiskitTaskQueued ? " Ho aggiunto anche un task Qiskit." : "";
      const routingPart =
        data.taskRouting === "self"
          ? " Il tuo worker locale deve essere attivo per elaborarla."
          : " Un worker della rete la elaborera.";
      setNotice(`Richiesta AI in coda.${routingPart}${qiskitPart}`);
    }
    setBusy(false);
  }

  async function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    await submitPrompt();
  }

  async function createComputeTask() {
    if (!canUseService) {
      setNotice("Connetti il wallet per creare task Qiskit.");
      return;
    }

    setBusy(true);
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: headersFor(),
      credentials: "include",
      body: JSON.stringify({ prompt: prompt.trim() || starterPrompt })
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error ?? "Task non creato.");
      if (data.tokenGate) setTokenGate(data.tokenGate);
    } else {
      setNotice("Task Qiskit creato.");
      setTasks(data.tasks);
      setCredits(data.user.credits);
      if (data.tokenGate) setTokenGate(data.tokenGate);
    }
    setBusy(false);
  }

  return (
    <main className="app-shell">
      <section className="topbar">
        <div className="brand">
          <HyperPineLogo tagline="Chat AI Pine Script, Hyperliquid e worker distribuiti" />
        </div>
        <div className="top-actions">
          <button className="icon-button" onClick={() => refresh()} title="Aggiorna">
            <RefreshCw size={18} />
          </button>
          {authenticated ? (
            <button className="wallet-button" onClick={logout} title="Scollega wallet">
              <LogOut size={17} />
              <span>{shortAddress(address)}</span>
            </button>
          ) : (
            <button className="wallet-button" onClick={connectWallet} disabled={busy} title="Connetti wallet">
              <Wallet size={17} />
              <span>Connetti</span>
            </button>
          )}
          <div className="credit-pill" title="Crediti disponibili">
            <Wallet size={18} />
            <span>{credits}</span>
          </div>
        </div>
      </section>

      <section className="workspace">
        <div className="chat-panel">
          <div className="chat-header">
            <div>
              <h2>Chat Pine Script</h2>
              <span>{messages.length ? `${messages.length} messaggi` : "Pronta"}</span>
            </div>
            <label className="switch">
              <input
                checked={quantumAssist}
                onChange={(event) => setQuantumAssist(event.target.checked)}
                type="checkbox"
              />
              <span>Qiskit assist</span>
            </label>
          </div>

          <div className="messages">
            {messages.length === 0 ? (
              <div className="empty-state">
                <Bot size={28} />
                <h2>Genera strategie, indicatori e alert Pine Script</h2>
                <p>
                  Free tier con worker locale, oppure network tier con almeno 1000 PAPPARDELLE su Base.
                </p>
              </div>
            ) : (
              messages.map((message) => (
                <article className={`message ${message.role}`} key={message.id}>
                  <div className="message-role">{message.role === "user" ? "Tu" : "AI"}</div>
                  <pre>{message.content}</pre>
                </article>
              ))
            )}
            {workerStatusText ? (
              <article className="message assistant worker-status">
                <div className="message-role">Worker</div>
                <div className="status-line">
                  <span className="status-dot" />
                  <span>{workerStatusText}</span>
                </div>
              </article>
            ) : null}
          </div>

          <form className="composer" onSubmit={sendMessage}>
            <textarea
              disabled={busy || !canUseService}
              onKeyDown={handleComposerKeyDown}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="Descrivi strategia, indicatore, timeframe, regole di rischio..."
              value={prompt}
            />
            <div className="composer-actions">
              <button disabled={busy || !canUseService} type="button" onClick={createComputeTask} title="Crea task Qiskit">
                <Cpu size={18} />
                <span>Task</span>
              </button>
              <button disabled={busy || !canUseService || !prompt.trim()} type="submit" title="Invia">
                <Send size={18} />
                <span>Invia</span>
              </button>
            </div>
          </form>
          {notice ? <div className="notice">{notice}</div> : null}
          {dbHealth && !dbHealth.ok ? <div className="notice danger">{dbHealth.message}</div> : null}
        </div>

        <aside className="side-panel">
          <section className="panel-block">
            <div className="panel-title">
              {networkAccess ? <ShieldCheck size={18} /> : <Lock size={18} />}
              <h2>Accesso</h2>
            </div>
            {dbHealth ? (
              <div className={`db-status ${dbHealth.ok ? "ok" : "bad"}`}>
                <span>Database</span>
                <strong>{dbHealth.mode}</strong>
              </div>
            ) : null}
            {!authenticated ? (
              <button className="wide-action" onClick={connectWallet} disabled={busy}>
                <Wallet size={18} />
                <span>Connetti wallet</span>
              </button>
            ) : (
              <div className="gate-stack">
                <div className={`gate-status ${networkAccess ? "ok" : "locked"}`}>
                  {networkAccess
                    ? tokenGate?.accessSource === "trust-rewards"
                      ? "Trust Rewards access"
                      : tokenGate?.accessSource === "both"
                        ? "Network + Trust Rewards"
                        : "Network tier"
                    : "Free self-worker tier"}
                </div>
                {tokenGate?.trustRewards.active ? (
                  <div className="tier-note">
                    Benefit #6 attivo{tokenGate.trustRewards.expiresAt
                      ? ` fino al ${new Date(tokenGate.trustRewards.expiresAt * 1000).toLocaleDateString("it-IT")}`
                      : ""}.
                  </div>
                ) : null}
                <div className="token-row">
                  <span>Saldo</span>
                  <strong>{tokenGate?.balanceFormatted ?? "0"}</strong>
                </div>
                <div className="token-row">
                  <span>Richiesti</span>
                  <strong>{tokenGate?.requiredFormatted ?? "1000"}</strong>
                </div>
                {!networkAccess ? (
                  <div className="tier-note">
                    Sotto soglia puoi usare il worker locale, richiedere 1000 PAPPARDELLE o riscattare HyperPine con Trust Rewards.
                  </div>
                ) : null}
                {!tokenGate?.trustRewards.active ? (
                  <a className="buy-link" href={tokenGate?.trustRewards.membershipUrl ?? "https://capital.devfridge.cool/rewards#hyperpine"} rel="noreferrer" target="_blank">
                    <ShieldCheck size={16} />
                    <span>Apri Trust Rewards</span>
                  </a>
                ) : null}
                <a
                  className="buy-link"
                  href={tokenGate?.buyUrl ?? "https://zora.co/@pappardelle/creator-coin"}
                  rel="noreferrer"
                  target="_blank"
                >
                  <ExternalLink size={16} />
                  <span>{networkAccess ? "Vedi token su Zora" : "Compra su Zora"}</span>
                </a>
              </div>
            )}
            <a className="faucet-link access-faucet" href={faucetUrl} rel="noreferrer" target="_blank">
              <Wallet size={16} />
              <span>Richiedi 1000 PAPPARDELLE gratis</span>
              <ExternalLink size={15} />
            </a>
          </section>

          <section className="panel-block">
            <div className="panel-title">
              <Terminal size={18} />
              <h2>Worker locale</h2>
            </div>
            <div className="download-stack">
              <a className="download-action primary" download href={workerDownloadUrl}>
                <Download size={18} />
                <span>Worker Windows</span>
              </a>
              {authenticated ? (
                <a className="download-action secondary" download href={workerConfigUrl}>
                  <FileText size={18} />
                  <span>Config wallet</span>
                </a>
              ) : (
                <button className="download-action secondary" onClick={connectWallet} disabled={busy}>
                  <FileText size={18} />
                  <span>Config wallet</span>
                </button>
              )}
            </div>
            <div className="worker-row">
              <span>Worker user id</span>
              <strong>{userId}</strong>
            </div>
          </section>

          <section className="panel-block grow">
            <div className="panel-title">
              <Cpu size={18} />
              <h2>Coda distribuita</h2>
            </div>
            <div className="task-list">
              {tasks.length === 0 ? (
                <div className="task-empty">Nessun task recente</div>
              ) : (
                tasks.slice(0, 8).map((task) => (
                  <div className={`task ${task.status}`} key={task.id}>
                    <div>
                      <strong>
                        {task.type === "ai_pinescript_generation" ? <BrainCircuit size={15} /> : null}
                        {taskLabel(task.type)}
                      </strong>
                      <span>{taskStatusLabel(task.status)}</span>
                    </div>
                    <div className="reward">+{task.rewardCredits}</div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="panel-block compact">
            <button className="wide-action" disabled={busy || !canUseService} onClick={createComputeTask}>
              <Play size={18} />
              <span>Simula domanda compute</span>
            </button>
          </section>
        </aside>
      </section>
    </main>
  );
}

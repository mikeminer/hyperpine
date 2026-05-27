"use client";

import {
  ArrowRight,
  Bot,
  Cpu,
  Download,
  ExternalLink,
  Globe2,
  Network,
  ShieldCheck,
  Wallet
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import HyperPineLogo from "@/components/HyperPineLogo";

type Lang = "en" | "it";

const workerDownloadUrl = "/downloads/hyperpine-worker-windows-v5.zip";
const zoraUrl = "https://zora.co/@pappardelle/creator-coin";
const pinexUrl = "https://pinex.vercel.app/";
const faucetUrl = "https://pappardellefaucet.vercel.app/";

const copy = {
  en: {
    nav: {
      app: "Open app",
      worker: "Download worker"
    },
    hero: {
      eyebrow: "Free distributed AI Pine Script coding for Hyperliquid traders",
      title: "HyperPine",
      body:
        "Generate TradingView Pine Script strategies, indicators and webhook alerts with AI supplied by local volunteer workers, assisted by Qiskit strategy scans.",
      primary: "Open the chat",
      secondary: "Get the worker",
      token: "Network tier requires 1,000 PAPPARDELLE on Base.",
      previewAlt: "HyperPine chat application preview"
    },
    faucet: {
      eyebrow: "Faucet live on Base",
      title: "Claim 1,000 free PAPPARDELLE",
      body:
        "One serving per wallet. Use the faucet, then come back and unlock the network tier without running a worker.",
      cta: "Open PAPPARDELLE faucet"
    },
    metrics: [
      ["Free tier", "Run your own worker"],
      ["Network tier", "Hold PAPPARDELLE"],
      ["AI runtime", "Ollama workers"],
      ["Quant assist", "Qiskit scans"]
    ],
    howTitle: "How It Works",
    how: [
      {
        title: "Connect a wallet",
        body: "The app checks the PAPPARDELLE balance on Base and keeps the session active for the web app."
      },
      {
        title: "Ask for Pine Script",
        body: "Describe strategy logic, market, risk rules and TradingView alerts. HyperPine validates the generated Pine output."
      },
      {
        title: "Workers compute",
        body: "Free users route jobs to their own local worker. Token holders can draw from the distributed worker network."
      }
    ],
    tiersTitle: "Access Tiers",
    tiers: [
      {
        title: "Free worker tier",
        body:
          "Use HyperPine by running the Windows worker locally. Your machine handles your AI jobs and earns credits when it contributes compute."
      },
      {
        title: "PAPPARDELLE network tier",
        body:
          "Hold at least 1,000 PAPPARDELLE to use the site without keeping your own worker online, using available network workers instead."
      }
    ],
    workerTitle: "Local Worker",
    workerBody:
      "The downloadable worker includes a GUI for wallet config, Ollama provider settings, model selection, model install and task logs.",
    workerCta: "Download Windows worker",
    tokenCta: "Buy or view PAPPARDELLE on Zora",
    safetyTitle: "TradingView And Hyperliquid",
    safetyBody:
      "Pine Script runs inside TradingView and cannot call Hyperliquid HTTP or WebSocket APIs directly. To trade on Hyperliquid from TradingView you need a webhook executor. HyperPine creates alert-ready Pine code; Pinex can receive those TradingView webhooks, apply risk checks and route orders to Hyperliquid.",
    safetyCta: "Open Pinex webhook executor"
  },
  it: {
    nav: {
      app: "Apri app",
      worker: "Scarica worker"
    },
    hero: {
      eyebrow: "AI distribuita gratuita per creare Pine Script per trader Hyperliquid",
      title: "HyperPine",
      body:
        "Genera strategie, indicatori e alert webhook TradingView in Pine Script con AI fornita da worker locali volontari, con scansioni strategiche assistite da Qiskit.",
      primary: "Apri la chat",
      secondary: "Scarica il worker",
      token: "Il network tier richiede 1.000 PAPPARDELLE su Base.",
      previewAlt: "Anteprima della chat HyperPine"
    },
    faucet: {
      eyebrow: "Faucet live su Base",
      title: "Richiedi gratis 1.000 PAPPARDELLE",
      body:
        "Una porzione per wallet. Usa il faucet, poi torna qui e sblocca il network tier senza tenere acceso il worker.",
      cta: "Apri faucet PAPPARDELLE"
    },
    metrics: [
      ["Free tier", "Avvia il tuo worker"],
      ["Network tier", "Detieni PAPPARDELLE"],
      ["AI runtime", "Worker Ollama"],
      ["Quant assist", "Scan Qiskit"]
    ],
    howTitle: "Come Funziona",
    how: [
      {
        title: "Connetti il wallet",
        body: "L'app verifica il saldo PAPPARDELLE su Base e mantiene la sessione attiva per il sito."
      },
      {
        title: "Chiedi codice Pine",
        body: "Descrivi logica, mercato, rischio e alert TradingView. HyperPine valida il Pine Script generato."
      },
      {
        title: "I worker elaborano",
        body: "Nel free tier i job vanno al tuo worker locale. Nel tier token holder usi la rete distribuita di worker disponibili."
      }
    ],
    tiersTitle: "Tier Di Accesso",
    tiers: [
      {
        title: "Free worker tier",
        body:
          "Usa HyperPine facendo girare il worker Windows in locale. Il tuo PC elabora i tuoi job AI e guadagna crediti quando contribuisce compute."
      },
      {
        title: "Network tier PAPPARDELLE",
        body:
          "Detieni almeno 1.000 PAPPARDELLE per usare il sito senza tenere online il tuo worker, attingendo ai worker della rete."
      }
    ],
    workerTitle: "Worker Locale",
    workerBody:
      "Il worker scaricabile include GUI per configurazione wallet, provider Ollama, scelta modello, installazione modelli e log dei task.",
    workerCta: "Scarica worker Windows",
    tokenCta: "Compra o vedi PAPPARDELLE su Zora",
    safetyTitle: "TradingView E Hyperliquid",
    safetyBody:
      "Pine Script gira dentro TradingView e non puo chiamare direttamente le API HTTP o WebSocket di Hyperliquid. Per fare trading su Hyperliquid da TradingView serve un executor webhook. HyperPine crea codice Pine pronto per alert; Pinex puo ricevere quei webhook TradingView, applicare controlli di rischio e inviare ordini a Hyperliquid.",
    safetyCta: "Apri executor webhook Pinex"
  }
} as const;

const icons = [Wallet, Bot, Cpu];

export default function LandingPage() {
  const [lang, setLang] = useState<Lang>("en");
  const t = copy[lang];

  return (
    <main className="landing-shell">
      <nav className="landing-nav" aria-label="HyperPine">
        <Link className="landing-brand" href="/">
          <HyperPineLogo />
        </Link>
        <div className="landing-nav-actions">
          <div className="language-switch" aria-label="Language selector">
            <Globe2 size={16} />
            <button aria-pressed={lang === "en"} onClick={() => setLang("en")} type="button">
              EN
            </button>
            <button aria-pressed={lang === "it"} onClick={() => setLang("it")} type="button">
              IT
            </button>
          </div>
          <a className="landing-download-link" download href={workerDownloadUrl}>
            <Download size={17} />
            <span>{t.nav.worker}</span>
          </a>
          <Link className="landing-app-link" href="/app">
            <span>{t.nav.app}</span>
            <ArrowRight size={17} />
          </Link>
        </div>
      </nav>

      <section className="landing-hero">
        <div className="landing-hero-copy">
          <p className="landing-eyebrow">{t.hero.eyebrow}</p>
          <h1>{t.hero.title}</h1>
          <p className="landing-lead">{t.hero.body}</p>
          <div className="landing-cta-row">
            <Link className="landing-primary-cta" href="/app">
              <span>{t.hero.primary}</span>
              <ArrowRight size={18} />
            </Link>
            <a className="landing-secondary-cta" download href={workerDownloadUrl}>
              <Download size={18} />
              <span>{t.hero.secondary}</span>
            </a>
          </div>
          <p className="landing-token-note">{t.hero.token}</p>
        </div>

        <figure className="landing-preview">
          <img src="/assets/hyperpine-app-preview.png" alt={t.hero.previewAlt} />
        </figure>
      </section>

      <section className="faucet-banner" aria-label={t.faucet.title}>
        <div className="faucet-banner-copy">
          <span>{t.faucet.eyebrow}</span>
          <h2>{t.faucet.title}</h2>
          <p>{t.faucet.body}</p>
        </div>
        <a className="faucet-banner-cta" href={faucetUrl} rel="noreferrer" target="_blank">
          <Wallet size={18} />
          <span>{t.faucet.cta}</span>
          <ExternalLink size={16} />
        </a>
      </section>

      <section className="landing-metrics" aria-label="HyperPine highlights">
        {t.metrics.map(([label, value]) => (
          <div className="landing-metric" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </section>

      <section className="landing-section landing-how">
        <div className="landing-section-heading">
          <Network size={22} />
          <h2>{t.howTitle}</h2>
        </div>
        <div className="landing-steps">
          {t.how.map((item, index) => {
            const Icon = icons[index] ?? Cpu;
            return (
              <article className="landing-step" key={item.title}>
                <span className="landing-step-icon">
                  <Icon size={20} />
                </span>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className="landing-section landing-tier-grid">
        <div className="landing-tier-copy">
          <div className="landing-section-heading">
            <ShieldCheck size={22} />
            <h2>{t.tiersTitle}</h2>
          </div>
          <div className="landing-tier-list">
            {t.tiers.map((tier) => (
              <article className="landing-tier" key={tier.title}>
                <h3>{tier.title}</h3>
                <p>{tier.body}</p>
              </article>
            ))}
          </div>
        </div>
        <aside className="landing-worker-panel">
          <Cpu size={24} />
          <h2>{t.workerTitle}</h2>
          <p>{t.workerBody}</p>
          <a className="landing-panel-cta" download href={workerDownloadUrl}>
            <Download size={18} />
            <span>{t.workerCta}</span>
          </a>
          <a className="landing-panel-link" href={zoraUrl} rel="noreferrer" target="_blank">
            <ExternalLink size={16} />
            <span>{t.tokenCta}</span>
          </a>
        </aside>
      </section>

      <section className="landing-safety">
        <ShieldCheck size={22} />
        <div className="landing-safety-copy">
          <h2>{t.safetyTitle}</h2>
          <p>{t.safetyBody}</p>
          <a className="landing-safety-link" href={pinexUrl} rel="noreferrer" target="_blank">
            <span className="pinex-mini-mark">PX</span>
            <span>{t.safetyCta}</span>
            <ExternalLink size={16} />
          </a>
        </div>
      </section>
    </main>
  );
}

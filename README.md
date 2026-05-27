# HyperPine

Servizio SaaS per generare codice Pine Script tramite chat AI distribuita, consumare crediti e permettere ai client locali di contribuire inferenza AI e calcolo Qiskit in cambio di crediti.

## Cosa include

- Chat Pine Script con costo in crediti.
- Nessuna AI centralizzata sul server: Vercel mette in coda le richieste e i client volontari le elaborano.
- Worker AI locale via Ollama o server OpenAI-compatible locale, come LM Studio.
- Knowledge layer Pine v6 + Hyperliquid: il worker riceve regole specifiche per TradingView, Hyperliquid, alert webhook ed executor esterno.
- Integrazione consigliata Pinex: TradingView invia webhook alla Signal API Pinex, Pinex applica guardrail e inoltra ordini a Hyperliquid.
- Validazione server-side delle risposte Pine: blocca codice che tenta HTTP/WebSocket/API Hyperliquid dentro Pine.
- Login Web3 con firma wallet.
- Due tier:
  - Free self-worker: wallet connesso, richieste elaborate solo dal proprio worker locale.
  - Network tier: wallet con almeno `1000` PAPPARDELLE su Base, richieste elaborate dalla rete di worker.
- Faucet PAPPARDELLE: gli utenti possono richiedere gratis `1000` PAPPARDELLE su `https://pappardellefaucet.vercel.app/`.
- Link acquisto PAPPARDELLE su Zora quando il saldo non basta.
- Storage locale JSON in sviluppo, Vercel Postgres in produzione con `DATABASE_URL` o `POSTGRES_URL`.
- Coda di compute Qiskit: Vercel assegna task, i client locali li eseguono e ricevono crediti.
- Worker locale Node + Python che esegue `scripts/qiskit_worker.py`.
- Worker Windows scaricabile dal sito con GUI di configurazione e token per-wallet.

## Avvio locale

```bash
pnpm install
pnpm dev
```

Apri `http://localhost:3000`.

Per contribuire AI e compute in locale con Ollama:

```bash
ollama pull qwen2.5-coder:7b
```

Poi avvia il worker:

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-worker.txt
$env:SITE_URL="http://localhost:3000"
$env:WORKER_TOKEN="dev-worker-token"
$env:WORKER_USER_ID="local-contributor"
$env:LOCAL_AI_PROVIDER="ollama"
$env:OLLAMA_MODEL="qwen2.5-coder:7b"
$env:LOCAL_AI_TIMEOUT_SECONDS="600"
pnpm worker
```

Per testare la rete senza modello locale puoi usare `LOCAL_AI_PROVIDER=demo`. Non usarlo in produzione: serve solo a verificare code, crediti e UI.

Per LM Studio o un server locale OpenAI-compatible:

```bash
$env:LOCAL_AI_PROVIDER="openai-compatible"
$env:LOCAL_AI_BASE_URL="http://127.0.0.1:1234/v1"
$env:LOCAL_AI_MODEL="nome-modello-locale"
pnpm worker
```

## Worker Windows

Per creare il pacchetto distribuibile senza Node:

```powershell
pnpm worker:exe
```

Output:

- `dist/hyperpine-worker.exe` GUI Windows
- `dist/hyperpine-worker-core.exe` core worker Go
- `dist/hyperpine-worker.env.example`
- `dist/hyperpine-worker-windows-v5.zip`
- `public/downloads/hyperpine-worker-windows-v5.zip`

Sul PC del volontario:

1. Installa Ollama e scarica il modello:
   ```powershell
   ollama pull qwen2.5-coder:7b
   ```
2. Per Qiskit opzionale:
   ```powershell
   pip install --user -r requirements-worker.txt
   ```
3. Scarica `hyperpine-worker-windows.zip` dal sito.
4. Connetti il wallet sul sito e scarica `hyperpine-worker.env`.
5. Apri `hyperpine-worker.exe`, importa la config e premi `Avvia`.

Il worker ZIP non contiene token reali. La config generata da `/api/worker/config?format=env` contiene un token firmato per il wallet collegato.
Se il modello locale e lento, aumenta `LOCAL_AI_TIMEOUT_SECONDS` nella scheda Avanzate della GUI. Il default e 600 secondi.
Nella scheda `AI locale` puoi scegliere un modello installato, aggiornare la lista da Ollama e dalla lista consigliata del sito, oppure installare direttamente un modello Ollama consigliato.

## Deploy Vercel

1. Collega il repository a Vercel.
2. Aggiungi un Postgres dal Vercel Marketplace e usa `DATABASE_URL` o `POSTGRES_URL`.
3. Aggiungi `WORKER_SHARED_SECRET` con un valore lungo.
4. Aggiungi `AUTH_SECRET` con un valore lungo diverso dal token worker.
5. Configura `NEXT_PUBLIC_APP_URL` con il dominio finale.
6. Lascia o modifica le variabili token gate:
   - `BASE_RPC_URL=https://mainnet.base.org`
   - `PAPPARDELLE_TOKEN_ADDRESS=0x41859a1048fb4f8d668861b1249504bf52e6d3bd`
   - `PAPPARDELLE_REQUIRED_TOKENS=1000`
   - `NEXT_PUBLIC_PAPPARDELLE_BUY_URL=https://zora.co/@pappardelle/creator-coin`

In Production il sito richiede storage persistente. Senza `DATABASE_URL` o `POSTGRES_URL`, le API rispondono con errore 503 invece di usare `/tmp`. Controllo rapido:

```bash
curl https://hyperpine.vercel.app/api/health/db
```

## Come funziona la AI distribuita

1. L'utente firma il login wallet.
2. Il sito verifica il saldo PAPPARDELLE su Base.
3. Se il saldo e sotto `1000`, i task sono `self`: li puo prendere solo il worker locale dello stesso wallet.
4. Se il wallet detiene almeno `1000` PAPPARDELLE, i task sono `network`: li puo prendere qualunque worker volontario disponibile.
5. Il sito salva il messaggio e crea un task `ai_pinescript_generation`.
6. Un client volontario fa polling, prende il task consentito dal routing, genera con modello locale e riporta il risultato.
7. Il sito pubblica la risposta nella chat e accredita il worker.

Il server non invia prompt ad API AI esterne. I prompt sono pero visibili al worker che li elabora: in produzione serve informativa chiara, policy anti-abuso, device keys revocabili e validazione dei risultati.

## Regole Hyperliquid per Pine

Il generatore deve rispettare una separazione rigida:

- Pine Script gira dentro TradingView e non puo chiamare REST, HTTP, WebSocket o `https://api.hyperliquid.xyz`.
- Per token Hyperliquid disponibili su TradingView, il Pine generato lavora sul chart symbol o su simboli TradingView via `request.security()`.
- Per dati Hyperliquid-only come order book, funding o candle API non disponibili in TradingView, serve un worker/backend esterno.
- Per trading automatico, Pine produce alert TradingView/webhook; un executor esterno traduce l'alert in ordini Hyperliquid.
- Executor consigliato: Pinex (`https://pinex.vercel.app/`). In TradingView si incolla la Signal API URL di Pinex nel campo Webhook URL e nel messaggio alert si usa JSON con `secret`, `bot_id`, `coin`, `is_buy`, `size_usd` e `dry_run`.
- Il server valida le risposte dei worker e non pubblica codice Pine che simula accesso API impossibile.

## Sicurezza produzione

Questo e un MVP tecnico. Prima di aprirlo al pubblico, limita i worker con device keys revocabili, aggiungi rate limiting, verifica anti-frode sui risultati AI/Qiskit e rendi chiara la privacy: i prompt utenti vengono elaborati da computer volontari.

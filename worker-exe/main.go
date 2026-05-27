package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

//go:embed qiskit_worker.py
var embeddedFiles embed.FS

type config struct {
	SiteURL          string
	WorkerToken      string
	WorkerUserID     string
	WorkerID         string
	PollMS           int
	LocalAIProvider  string
	OllamaHost       string
	OllamaModel      string
	LocalAIBaseURL   string
	LocalAIModel     string
	LocalAIAPIKey    string
	Temperature      float64
	MaxTokens        int
	AITimeoutSeconds int
	Python           string
	OllamaAutoPull   bool
	AIFallback       bool
}

type task struct {
	ID            string         `json:"id"`
	Type          string         `json:"type"`
	Input         map[string]any `json:"input"`
	RewardCredits int            `json:"rewardCredits"`
}

type leaseResponse struct {
	Task *task `json:"task"`
}

const pineOutputContract = "Mandatory Pine Script output contract:\n" +
	"- Return a fenced ```pinescript code block for every coding answer.\n" +
	"- The first non-empty line in the code block must be //@version=6.\n" +
	"- The code must declare strategy() or indicator().\n" +
	"- For Hyperliquid execution, include TradingView alertcondition()/alert() webhook payloads and the Pinex URL: https://pinex.vercel.app/\n" +
	"- If the model is unsure, it must still return a safe Pine v6 template instead of prose only."

func main() {
	cfg := loadConfig()
	client := &http.Client{Timeout: 120 * time.Second}

	fmt.Printf("HyperPine Worker online\n")
	fmt.Printf("Site: %s\n", cfg.SiteURL)
	fmt.Printf("Worker user: %s\n", cfg.WorkerUserID)
	fmt.Printf("AI provider: %s\n", cfg.LocalAIProvider)
	fmt.Printf("Worker id: %s\n\n", cfg.WorkerID)

	if cfg.WorkerToken == "" {
		fmt.Println("Missing WORKER_TOKEN. Put it in hyperpine-worker.env next to the exe.")
		waitBeforeExit()
		os.Exit(1)
	}

	for {
		task, err := leaseTask(client, cfg)
		if err != nil {
			fmt.Printf("Lease error: %v\n", err)
			time.Sleep(time.Duration(cfg.PollMS) * time.Millisecond)
			continue
		}

		if task == nil {
			time.Sleep(time.Duration(cfg.PollMS) * time.Millisecond)
			continue
		}

		fmt.Printf("Leased %s (%s)\n", task.ID, task.Type)
		result, err := runTask(cfg, task)
		failed := err != nil
		if failed {
			result = map[string]any{"error": err.Error()}
			fmt.Printf("Task failed: %v\n", err)
		}

		if err := reportTask(client, cfg, task.ID, result, failed); err != nil {
			fmt.Printf("Report error: %v\n", err)
			continue
		}

		if failed {
			fmt.Printf("Reported failure for %s\n", task.ID)
		} else {
			fmt.Printf("Completed %s; reward +%d credits\n", task.ID, task.RewardCredits)
		}
	}
}

func loadConfig() config {
	loadEnvFile()
	cfg := config{
		SiteURL:          env("SITE_URL", "https://hyperpine.vercel.app"),
		WorkerToken:      env("WORKER_TOKEN", ""),
		WorkerUserID:     env("WORKER_USER_ID", "local-contributor"),
		WorkerID:         env("WORKER_ID", "worker_"+randomHex(6)),
		PollMS:           envInt("WORKER_POLL_MS", 5000),
		LocalAIProvider:  strings.ToLower(env("LOCAL_AI_PROVIDER", "ollama")),
		OllamaHost:       strings.TrimRight(env("OLLAMA_HOST", "http://127.0.0.1:11434"), "/"),
		OllamaModel:      env("OLLAMA_MODEL", "qwen2.5-coder:7b"),
		LocalAIBaseURL:   strings.TrimRight(env("LOCAL_AI_BASE_URL", "http://127.0.0.1:1234/v1"), "/"),
		LocalAIModel:     env("LOCAL_AI_MODEL", "local-model"),
		LocalAIAPIKey:    env("LOCAL_AI_API_KEY", "local"),
		Temperature:      envFloat("LOCAL_AI_TEMPERATURE", 0.25),
		MaxTokens:        envInt("LOCAL_AI_MAX_TOKENS", 1800),
		AITimeoutSeconds: envInt("LOCAL_AI_TIMEOUT_SECONDS", 600),
		Python:           env("PYTHON", "python"),
		OllamaAutoPull:   envBool("OLLAMA_AUTO_PULL", true),
		AIFallback:       envBool("LOCAL_AI_FALLBACK_ON_ERROR", true),
	}
	return cfg
}

func loadEnvFile() {
	exePath, err := os.Executable()
	if err != nil {
		return
	}
	envPath := filepath.Join(filepath.Dir(exePath), "hyperpine-worker.env")
	raw, err := os.ReadFile(envPath)
	if err != nil {
		return
	}

	for _, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.Trim(strings.TrimSpace(value), "\"")
		if os.Getenv(key) == "" {
			_ = os.Setenv(key, value)
		}
	}
}

func leaseTask(client *http.Client, cfg config) (*task, error) {
	var response leaseResponse
	err := postJSON(client, cfg, "/api/worker/tasks/lease", map[string]any{
		"workerId":     cfg.WorkerID,
		"workerUserId": cfg.WorkerUserID,
	}, &response)
	return response.Task, err
}

func reportTask(client *http.Client, cfg config, taskID string, result any, failed bool) error {
	return postJSON(client, cfg, "/api/worker/tasks/report", map[string]any{
		"workerId":     cfg.WorkerID,
		"workerUserId": cfg.WorkerUserID,
		"taskId":       taskID,
		"result":       result,
		"failed":       failed,
	}, nil)
}

func postJSON(client *http.Client, cfg config, path string, body any, target any) error {
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}

	req, err := http.NewRequest(http.MethodPost, cfg.SiteURL+path, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.WorkerToken)
	req.Header.Set("Content-Type", "application/json")

	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()

	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return fmt.Errorf("%s returned %d: %s", path, res.StatusCode, strings.TrimSpace(string(raw)))
	}

	if target == nil || len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, target)
}

func runTask(cfg config, t *task) (map[string]any, error) {
	switch t.Type {
	case "ai_pinescript_generation":
		return runLocalAI(cfg, t)
	case "qiskit_strategy_scan":
		return runQiskit(cfg, t)
	default:
		return nil, fmt.Errorf("unsupported task type %q", t.Type)
	}
}

func runLocalAI(cfg config, t *task) (map[string]any, error) {
	var result map[string]any
	var err error

	switch cfg.LocalAIProvider {
	case "demo":
		return demoAI(t), nil
	case "openai-compatible", "lmstudio":
		result, err = openAICompatible(cfg, t)
	default:
		result, err = ollama(cfg, t)
	}

	if err != nil && cfg.AIFallback {
		fmt.Printf("AI provider error, using Pine fallback: %v\n", err)
		return fallbackAI(t, cfg.LocalAIProvider, err.Error()), nil
	}

	if err == nil && !hasValidPineBlock(str(result["content"], "")) {
		return fallbackAI(t, cfg.LocalAIProvider, "il modello locale ha risposto senza un blocco Pine Script valido con //@version=6"), nil
	}

	return result, err
}

func ollama(cfg config, t *task) (map[string]any, error) {
	body := map[string]any{
		"model":    cfg.OllamaModel,
		"stream":   false,
		"messages": localAIMessages(t.Input),
		"options": map[string]any{
			"temperature": cfg.Temperature,
			"num_predict": cfg.MaxTokens,
		},
	}

	var response struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	}

	err := postRawJSON(cfg.OllamaHost+"/api/chat", "", body, &response, cfg.AITimeoutSeconds)
	if err != nil && cfg.OllamaAutoPull && isOllamaModelMissing(err) {
		fmt.Printf("Ollama model %s not found. Pulling it now; this can take several minutes...\n", cfg.OllamaModel)
		if pullErr := pullOllamaModel(cfg.OllamaHost, cfg.OllamaModel); pullErr != nil {
			return nil, fmt.Errorf("ollama model pull failed for %s: %w", cfg.OllamaModel, pullErr)
		}
		err = postRawJSON(cfg.OllamaHost+"/api/chat", "", body, &response, cfg.AITimeoutSeconds)
	}
	if err != nil {
		return nil, err
	}

	content := strings.TrimSpace(response.Message.Content)
	if content == "" {
		return nil, errors.New("Ollama returned an empty response")
	}

	return map[string]any{
		"content":     content,
		"provider":    "ollama",
		"model":       cfg.OllamaModel,
		"generatedAt": time.Now().UTC().Format(time.RFC3339),
	}, nil
}

func isOllamaModelMissing(err error) bool {
	text := strings.ToLower(err.Error())
	return strings.Contains(text, "model") && strings.Contains(text, "not found")
}

func pullOllamaModel(host string, model string) error {
	payload, err := json.Marshal(map[string]any{
		"model":  model,
		"stream": false,
	})
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Minute)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, host+"/api/pull", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")

	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()

	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return fmt.Errorf("ollama pull returned %d: %s", res.StatusCode, strings.TrimSpace(string(raw)))
	}

	fmt.Printf("Ollama model %s ready.\n", model)
	return nil
}

func openAICompatible(cfg config, t *task) (map[string]any, error) {
	body := map[string]any{
		"model":       cfg.LocalAIModel,
		"temperature": cfg.Temperature,
		"max_tokens":  cfg.MaxTokens,
		"messages":    localAIMessages(t.Input),
	}

	var response struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}

	if err := postRawJSON(cfg.LocalAIBaseURL+"/chat/completions", cfg.LocalAIAPIKey, body, &response, cfg.AITimeoutSeconds); err != nil {
		return nil, err
	}

	if len(response.Choices) == 0 {
		return nil, errors.New("local OpenAI-compatible server returned no choices")
	}

	content := strings.TrimSpace(response.Choices[0].Message.Content)
	if content == "" {
		return nil, errors.New("local OpenAI-compatible server returned an empty response")
	}

	return map[string]any{
		"content":     content,
		"provider":    "openai-compatible",
		"model":       cfg.LocalAIModel,
		"generatedAt": time.Now().UTC().Format(time.RFC3339),
	}, nil
}

func postRawJSON(url string, bearer string, body any, target any, timeoutSeconds int) error {
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}

	if timeoutSeconds < 30 {
		timeoutSeconds = 30
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(timeoutSeconds)*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}

	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()

	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return fmt.Errorf("%s returned %d: %s", url, res.StatusCode, strings.TrimSpace(string(raw)))
	}
	return json.Unmarshal(raw, target)
}

func localAIMessages(input map[string]any) []map[string]string {
	messages := []map[string]string{
		{
			"role":    "system",
			"content": str(input["systemPrompt"], "You are a senior Pine Script assistant. Return practical TradingView Pine Script."),
		},
		{
			"role":    "system",
			"content": "Qiskit context, if available:\n" + str(input["qiskitContext"], "No Qiskit context."),
		},
		{
			"role":    "system",
			"content": "Hyperliquid and TradingView context:\n" + str(input["hyperliquidContext"], "No Hyperliquid context."),
		},
		{
			"role":    "system",
			"content": pineOutputContract,
		},
	}

	rawMessages, ok := input["messages"].([]any)
	if !ok {
		return messages
	}

	for _, rawMessage := range rawMessages {
		message, ok := rawMessage.(map[string]any)
		if !ok {
			continue
		}
		role := "user"
		if str(message["role"], "user") == "assistant" {
			role = "assistant"
		}
		messages = append(messages, map[string]string{
			"role":    role,
			"content": str(message["content"], ""),
		})
	}
	return messages
}

func runQiskit(cfg config, t *task) (map[string]any, error) {
	script, err := embeddedFiles.ReadFile("qiskit_worker.py")
	if err != nil {
		return nil, err
	}

	tempDir, err := os.MkdirTemp("", "hyperpine-qiskit-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tempDir)

	scriptPath := filepath.Join(tempDir, "qiskit_worker.py")
	if err := os.WriteFile(scriptPath, script, 0o600); err != nil {
		return nil, err
	}

	payload, err := json.Marshal(t.Input)
	if err != nil {
		return nil, err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, cfg.Python, scriptPath)
	cmd.Stdin = bytes.NewReader(payload)
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		if stderr.Len() > 0 {
			return nil, fmt.Errorf("qiskit worker failed: %s", strings.TrimSpace(stderr.String()))
		}
		return nil, err
	}

	var result map[string]any
	if err := json.Unmarshal(stdout.Bytes(), &result); err != nil {
		return nil, fmt.Errorf("invalid qiskit JSON: %s", stdout.String())
	}
	return result, nil
}

func demoAI(t *task) map[string]any {
	lastUser := lastUserPrompt(t)
	content := fmt.Sprintf("Risposta generata dal worker demo locale per:\n\n> %s\n\n```pinescript\n//@version=6\nstrategy(\"HyperPine Demo EMA RSI\", overlay=true, initial_capital=10000, commission_type=strategy.commission.percent, commission_value=0.05)\n\nfastLength = input.int(9, \"Fast EMA\", minval=1)\nslowLength = input.int(26, \"Slow EMA\", minval=2)\nrsiLength = input.int(14, \"RSI Length\", minval=2)\natrLength = input.int(14, \"ATR Length\", minval=1)\natrMult = input.float(2.0, \"ATR Stop Mult\", minval=0.1, step=0.1)\n\nfastEma = ta.ema(close, fastLength)\nslowEma = ta.ema(close, slowLength)\nrsi = ta.rsi(close, rsiLength)\natr = ta.atr(atrLength)\n\nlongSignal = ta.crossover(fastEma, slowEma) and rsi > 50\nshortSignal = ta.crossunder(fastEma, slowEma) and rsi < 50\n\nif longSignal\n    strategy.entry(\"L\", strategy.long)\n    strategy.exit(\"L Exit\", \"L\", stop=close - atr * atrMult, limit=close + atr * atrMult * 1.8)\n\nif shortSignal\n    strategy.entry(\"S\", strategy.short)\n    strategy.exit(\"S Exit\", \"S\", stop=close + atr * atrMult, limit=close - atr * atrMult * 1.8)\n\nalertcondition(longSignal, \"Long webhook\", \"{\\\"side\\\":\\\"buy\\\",\\\"symbol\\\":\\\"{{ticker}}\\\",\\\"price\\\":\\\"{{close}}\\\"}\")\nalertcondition(shortSignal, \"Short webhook\", \"{\\\"side\\\":\\\"sell\\\",\\\"symbol\\\":\\\"{{ticker}}\\\",\\\"price\\\":\\\"{{close}}\\\"}\")\nplot(fastEma, \"Fast EMA\", color=color.teal)\nplot(slowEma, \"Slow EMA\", color=color.orange)\n```\n\nNota Hyperliquid: Pine non puo chiamare direttamente l'API Hyperliquid; usa alert webhook verso un executor esterno come Pinex (https://pinex.vercel.app/).", lastUser)

	return map[string]any{
		"content":     content,
		"provider":    "demo",
		"model":       "deterministic-pinescript-template",
		"generatedAt": time.Now().UTC().Format(time.RFC3339),
	}
}

func fallbackAI(t *task, provider string, reason string) map[string]any {
	lastUser := lastUserPrompt(t)
	coin := inferCoin(lastUser)
	content := fmt.Sprintf("Risposta fallback generata dal worker HyperPine per:\n\n> %s\n\n```pinescript\n//@version=6\nstrategy(\"HyperPine EMA RSI Pinex Strategy\", overlay=true, initial_capital=10000, commission_type=strategy.commission.percent, commission_value=0.05, pyramiding=0)\n\nfastLength = input.int(9, \"Fast EMA\", minval=1)\nslowLength = input.int(26, \"Slow EMA\", minval=2)\nrsiLength = input.int(14, \"RSI Length\", minval=2)\nrsiLongMin = input.float(52.0, \"RSI min long\", minval=0, maxval=100, step=0.5)\nrsiShortMax = input.float(48.0, \"RSI max short\", minval=0, maxval=100, step=0.5)\natrLength = input.int(14, \"ATR Length\", minval=1)\nstopAtrMult = input.float(2.0, \"Stop ATR mult\", minval=0.1, step=0.1)\ntakeProfitR = input.float(1.8, \"Take profit R\", minval=0.2, step=0.1)\n\nfastEma = ta.ema(close, fastLength)\nslowEma = ta.ema(close, slowLength)\nrsiValue = ta.rsi(close, rsiLength)\natrValue = ta.atr(atrLength)\n\nlongSignal = ta.crossover(fastEma, slowEma) and rsiValue >= rsiLongMin\nshortSignal = ta.crossunder(fastEma, slowEma) and rsiValue <= rsiShortMax\n\nlongStop = close - atrValue * stopAtrMult\nlongTarget = close + atrValue * stopAtrMult * takeProfitR\nshortStop = close + atrValue * stopAtrMult\nshortTarget = close - atrValue * stopAtrMult * takeProfitR\n\nif longSignal\n    strategy.entry(\"L\", strategy.long)\n    strategy.exit(\"L exit\", \"L\", stop=longStop, limit=longTarget)\n\nif shortSignal\n    strategy.entry(\"S\", strategy.short)\n    strategy.exit(\"S exit\", \"S\", stop=shortStop, limit=shortTarget)\n\nplot(fastEma, \"Fast EMA\", color=color.teal, linewidth=2)\nplot(slowEma, \"Slow EMA\", color=color.orange, linewidth=2)\nplotshape(longSignal, \"Long\", shape.triangleup, location.belowbar, color=color.teal, size=size.tiny)\nplotshape(shortSignal, \"Short\", shape.triangledown, location.abovebar, color=color.orange, size=size.tiny)\nalertcondition(longSignal, \"Pinex long webhook\", \"{\\\"secret\\\":\\\"PASTE_PINEX_SECRET\\\",\\\"bot_id\\\":\\\"pinex5\\\",\\\"coin\\\":\\\"%s\\\",\\\"is_buy\\\":true,\\\"size_usd\\\":100,\\\"dry_run\\\":true,\\\"source\\\":\\\"hyperpine\\\"}\")\nalertcondition(shortSignal, \"Pinex short webhook\", \"{\\\"secret\\\":\\\"PASTE_PINEX_SECRET\\\",\\\"bot_id\\\":\\\"pinex5\\\",\\\"coin\\\":\\\"%s\\\",\\\"is_buy\\\":false,\\\"size_usd\\\":100,\\\"dry_run\\\":true,\\\"source\\\":\\\"hyperpine\\\"}\")\n```\n\nNota Hyperliquid: Pine Script gira dentro TradingView e non puo interrogare direttamente API HTTP/WebSocket Hyperliquid. Per trading automatico incolla la Signal API URL di Pinex nel campo Webhook URL dell'alert TradingView.\n\nPinex webhook executor: https://pinex.vercel.app/\n\nFallback attivato: %s", lastUser, coin, coin, reason)

	return map[string]any{
		"content":        content,
		"provider":       "worker-fallback",
		"model":          "deterministic-pinescript-template",
		"fallbackReason": reason,
		"generatedAt":    time.Now().UTC().Format(time.RFC3339),
	}
}

func hasValidPineBlock(content string) bool {
	return strings.Contains(content, "```") &&
		strings.Contains(content, "//@version=6") &&
		(strings.Contains(content, "strategy(") || strings.Contains(content, "indicator("))
}

func inferCoin(prompt string) string {
	ignored := map[string]bool{
		"EMA": true, "RSI": true, "ATR": true, "USD": true, "USDT": true,
		"API": true, "HTTP": true, "JSON": true, "PINE": true, "AI": true,
	}
	for _, field := range strings.Fields(prompt) {
		token := strings.Trim(field, ".,:;!?()[]{}\"'`")
		token = strings.TrimSuffix(strings.TrimSuffix(token, "USDT"), "USD")
		if len(token) < 3 || len(token) > 12 || ignored[token] {
			continue
		}
		ok := true
		for _, char := range token {
			if (char < 'A' || char > 'Z') && (char < '0' || char > '9') {
				ok = false
				break
			}
		}
		if ok {
			return token
		}
	}
	return "HYPE"
}

func lastUserPrompt(t *task) string {
	lastUser := "strategia Pine Script"
	if rawMessages, ok := t.Input["messages"].([]any); ok {
		for i := len(rawMessages) - 1; i >= 0; i-- {
			message, ok := rawMessages[i].(map[string]any)
			if ok && str(message["role"], "") == "user" {
				lastUser = str(message["content"], lastUser)
				break
			}
		}
	}
	return lastUser
}

func env(key string, fallback string) string {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}
	return value
}

func envInt(key string, fallback int) int {
	value, err := strconv.Atoi(env(key, ""))
	if err != nil {
		return fallback
	}
	return value
}

func envFloat(key string, fallback float64) float64 {
	value, err := strconv.ParseFloat(env(key, ""), 64)
	if err != nil {
		return fallback
	}
	return value
}

func envBool(key string, fallback bool) bool {
	value := strings.ToLower(env(key, ""))
	if value == "" {
		return fallback
	}
	return value == "1" || value == "true" || value == "yes" || value == "on"
}

func str(value any, fallback string) string {
	if value == nil {
		return fallback
	}
	text, ok := value.(string)
	if !ok || text == "" {
		return fallback
	}
	return text
}

func randomHex(bytesCount int) string {
	buffer := make([]byte, bytesCount)
	if _, err := rand.Read(buffer); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(buffer)
}

func waitBeforeExit() {
	if os.Getenv("HYPERPINE_NO_PAUSE") == "1" {
		return
	}
	fmt.Println("Press Enter to exit.")
	_, _ = fmt.Scanln()
}

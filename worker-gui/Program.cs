using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using System.Text;

namespace HyperPineWorkerGui;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}

internal sealed class MainForm : Form
{
    private static readonly Encoding EnvEncoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);
    private readonly string baseDir = AppContext.BaseDirectory;
    private readonly TextBox siteUrlBox = new();
    private readonly TextBox workerTokenBox = new();
    private readonly TextBox workerUserIdBox = new();
    private readonly ComboBox providerBox = new();
    private readonly TextBox ollamaHostBox = new();
    private readonly ComboBox ollamaModelBox = new();
    private readonly TextBox localBaseUrlBox = new();
    private readonly TextBox localModelBox = new();
    private readonly TextBox localApiKeyBox = new();
    private readonly NumericUpDown pollMsBox = new();
    private readonly NumericUpDown temperatureBox = new();
    private readonly NumericUpDown maxTokensBox = new();
    private readonly NumericUpDown aiTimeoutBox = new();
    private readonly TextBox pythonBox = new();
    private readonly TextBox logBox = new();
    private readonly Button startButton = new();
    private readonly Button stopButton = new();
    private readonly Button refreshModelsButton = new();
    private readonly Button installModelButton = new();
    private readonly Label modelHintLabel = new();
    private readonly Label statusLabel = new();
    private Process? workerProcess;
    private static readonly string[] BuiltInOllamaModels =
    [
        "qwen2.5-coder:7b",
        "qwen2.5-coder:14b",
        "qwen2.5-coder:32b",
        "qwen3-coder:30b",
        "codestral:22b",
        "deepseek-coder-v2:16b",
        "granite-code:8b",
    ];

    public MainForm()
    {
        Text = "HyperPine Worker";
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(980, 700);
        Size = new Size(1120, 780);
        Font = new Font("Segoe UI", 10F);

        Controls.Add(BuildLayout());
        Load += async (_, _) =>
        {
            LoadConfig();
            await RefreshModelChoicesAsync();
        };
        FormClosing += (_, _) => StopWorker();
    }

    private Control BuildLayout()
    {
        var root = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 1,
            RowCount = 4,
            Padding = new Padding(18),
        };
        root.RowStyles.Add(new RowStyle(SizeType.Absolute, 72));
        root.RowStyles.Add(new RowStyle(SizeType.Absolute, 338));
        root.RowStyles.Add(new RowStyle(SizeType.Absolute, 56));
        root.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

        root.Controls.Add(BuildHeader(), 0, 0);
        root.Controls.Add(BuildConfigPanel(), 0, 1);
        root.Controls.Add(BuildActionBar(), 0, 2);
        root.Controls.Add(BuildLogPanel(), 0, 3);
        return root;
    }

    private Control BuildHeader()
    {
        var panel = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 2,
        };
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 240));

        var title = new Label
        {
            Dock = DockStyle.Fill,
            Text = "HyperPine Worker",
            Font = new Font(Font.FontFamily, 18F, FontStyle.Bold),
            TextAlign = ContentAlignment.MiddleLeft,
        };
        statusLabel.Dock = DockStyle.Fill;
        statusLabel.Text = "Fermo";
        statusLabel.TextAlign = ContentAlignment.MiddleRight;
        statusLabel.ForeColor = Color.DarkRed;

        panel.Controls.Add(title, 0, 0);
        panel.Controls.Add(statusLabel, 1, 0);
        return panel;
    }

    private Control BuildConfigPanel()
    {
        var tabs = new TabControl { Dock = DockStyle.Fill };
        tabs.TabPages.Add(BuildConnectionTab());
        tabs.TabPages.Add(BuildAiTab());
        tabs.TabPages.Add(BuildAdvancedTab());
        return tabs;
    }

    private TabPage BuildConnectionTab()
    {
        var page = new TabPage("Connessione");
        var grid = BuildGrid();
        AddTextRow(grid, "Sito", siteUrlBox, "https://hyperpine.vercel.app");
        AddSecretRow(grid, "Worker token", workerTokenBox);
        AddTextRow(grid, "Worker user id", workerUserIdBox, "wallet:0x...");

        var hint = new Label
        {
            Dock = DockStyle.Fill,
            Text = "Dal sito: connetti il wallet, scarica hyperpine-worker.env e importalo qui. Il token resta sul tuo PC.",
            ForeColor = Color.DimGray,
            AutoSize = false,
            TextAlign = ContentAlignment.MiddleLeft,
        };
        var hintRow = grid.RowCount;
        grid.RowCount++;
        grid.RowStyles.Add(new RowStyle(SizeType.Absolute, 48));
        grid.Controls.Add(hint, 1, hintRow);

        page.Controls.Add(grid);
        return page;
    }

    private TabPage BuildAiTab()
    {
        var page = new TabPage("AI locale");
        var grid = BuildGrid();

        providerBox.DropDownStyle = ComboBoxStyle.DropDownList;
        providerBox.Items.AddRange(["ollama", "lmstudio", "openai-compatible", "demo"]);
        providerBox.SelectedIndex = 0;
        AddControlRow(grid, "Provider", providerBox);
        AddTextRow(grid, "Ollama host", ollamaHostBox, "http://127.0.0.1:11434");
        ollamaModelBox.Dock = DockStyle.Fill;
        ollamaModelBox.DropDownStyle = ComboBoxStyle.DropDown;
        AddBuiltInModels();
        ollamaModelBox.Text = "qwen2.5-coder:7b";
        AddControlRow(grid, "Ollama model", ollamaModelBox);

        var modelActions = new FlowLayoutPanel
        {
            Dock = DockStyle.Fill,
            FlowDirection = FlowDirection.LeftToRight,
            WrapContents = false,
        };
        refreshModelsButton.Text = "Aggiorna lista";
        refreshModelsButton.Width = 128;
        refreshModelsButton.Height = 32;
        refreshModelsButton.Click += async (_, _) => await RefreshModelChoicesAsync();
        installModelButton.Text = "Installa modello";
        installModelButton.Width = 138;
        installModelButton.Height = 32;
        installModelButton.Click += async (_, _) => await InstallSelectedModelAsync();
        modelActions.Controls.Add(refreshModelsButton);
        modelActions.Controls.Add(installModelButton);
        AddControlRow(grid, "Modelli", modelActions);

        modelHintLabel.Dock = DockStyle.Fill;
        modelHintLabel.ForeColor = Color.DimGray;
        modelHintLabel.Text = "Scegli un modello installato o consigliato; puoi anche scrivere un nome Ollama manualmente.";
        AddControlRow(grid, "Info", modelHintLabel);

        AddTextRow(grid, "OpenAI base URL", localBaseUrlBox, "http://127.0.0.1:1234/v1");
        AddTextRow(grid, "OpenAI model", localModelBox, "local-model");
        AddSecretRow(grid, "OpenAI API key", localApiKeyBox, "local");

        page.Controls.Add(grid);
        return page;
    }

    private TabPage BuildAdvancedTab()
    {
        var page = new TabPage("Avanzate");
        var grid = BuildGrid();

        pollMsBox.Minimum = 1000;
        pollMsBox.Maximum = 60000;
        pollMsBox.Increment = 500;
        pollMsBox.Value = 5000;
        AddControlRow(grid, "Polling ms", pollMsBox);

        temperatureBox.DecimalPlaces = 2;
        temperatureBox.Increment = 0.05M;
        temperatureBox.Minimum = 0;
        temperatureBox.Maximum = 2;
        temperatureBox.Value = 0.25M;
        AddControlRow(grid, "Temperatura", temperatureBox);

        maxTokensBox.Minimum = 256;
        maxTokensBox.Maximum = 16000;
        maxTokensBox.Increment = 256;
        maxTokensBox.Value = 1800;
        AddControlRow(grid, "Max token", maxTokensBox);

        aiTimeoutBox.Minimum = 30;
        aiTimeoutBox.Maximum = 3600;
        aiTimeoutBox.Increment = 30;
        aiTimeoutBox.Value = 600;
        AddControlRow(grid, "Timeout AI sec", aiTimeoutBox);

        AddTextRow(grid, "Python", pythonBox, "python");

        page.Controls.Add(grid);
        return page;
    }

    private static TableLayoutPanel BuildGrid()
    {
        return new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 2,
            RowCount = 0,
            Padding = new Padding(14),
            AutoScroll = true,
            ColumnStyles =
            {
                new ColumnStyle(SizeType.Absolute, 170),
                new ColumnStyle(SizeType.Percent, 100),
            },
        };
    }

    private static void AddTextRow(TableLayoutPanel grid, string label, TextBox box, string placeholder)
    {
        box.Dock = DockStyle.Fill;
        box.PlaceholderText = placeholder;
        AddControlRow(grid, label, box);
    }

    private static void AddSecretRow(TableLayoutPanel grid, string label, TextBox box, string placeholder = "")
    {
        box.Dock = DockStyle.Fill;
        box.PlaceholderText = placeholder;
        box.UseSystemPasswordChar = true;

        var panel = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 2,
        };
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 92));

        var toggle = new CheckBox
        {
            Dock = DockStyle.Fill,
            Text = "Mostra",
            TextAlign = ContentAlignment.MiddleCenter,
        };
        toggle.CheckedChanged += (_, _) => box.UseSystemPasswordChar = !toggle.Checked;

        panel.Controls.Add(box, 0, 0);
        panel.Controls.Add(toggle, 1, 0);
        AddControlRow(grid, label, panel);
    }

    private static void AddControlRow(TableLayoutPanel grid, string label, Control control)
    {
        var row = grid.RowCount;
        grid.RowCount++;
        grid.RowStyles.Add(new RowStyle(SizeType.Absolute, 42));

        var labelControl = new Label
        {
            Dock = DockStyle.Fill,
            Text = label,
            TextAlign = ContentAlignment.MiddleLeft,
        };

        control.Dock = DockStyle.Fill;
        grid.Controls.Add(labelControl, 0, row);
        grid.Controls.Add(control, 1, row);
    }

    private Control BuildActionBar()
    {
        var panel = new FlowLayoutPanel
        {
            Dock = DockStyle.Fill,
            FlowDirection = FlowDirection.LeftToRight,
            WrapContents = false,
            Padding = new Padding(0, 10, 0, 0),
        };

        panel.Controls.Add(ActionButton("Apri sito", (_, _) => OpenUrl(siteUrlBox.Text)));
        panel.Controls.Add(ActionButton("Config dal sito", (_, _) => OpenUrl(BuildConfigUrl())));
        panel.Controls.Add(ActionButton("Importa .env", (_, _) => ImportEnv()));
        panel.Controls.Add(ActionButton("Incolla config", (_, _) => PasteEnv()));
        panel.Controls.Add(ActionButton("Salva", (_, _) => SaveConfig()));

        startButton.Text = "Avvia";
        startButton.Width = 110;
        startButton.Height = 36;
        startButton.Click += (_, _) => StartWorker();
        panel.Controls.Add(startButton);

        stopButton.Text = "Ferma";
        stopButton.Width = 110;
        stopButton.Height = 36;
        stopButton.Enabled = false;
        stopButton.Click += (_, _) => StopWorker();
        panel.Controls.Add(stopButton);

        panel.Controls.Add(ActionButton("Cartella", (_, _) => OpenFolder(baseDir)));
        return panel;
    }

    private Control BuildLogPanel()
    {
        logBox.Dock = DockStyle.Fill;
        logBox.Multiline = true;
        logBox.ScrollBars = ScrollBars.Vertical;
        logBox.ReadOnly = true;
        logBox.Font = new Font("Consolas", 9F);
        logBox.BackColor = Color.FromArgb(30, 36, 32);
        logBox.ForeColor = Color.FromArgb(230, 240, 232);
        return logBox;
    }

    private static Button ActionButton(string text, EventHandler onClick)
    {
        var button = new Button
        {
            Text = text,
            Width = 124,
            Height = 36,
            Margin = new Padding(0, 0, 8, 0),
        };
        button.Click += onClick;
        return button;
    }

    private string EnvPath => Path.Combine(baseDir, "hyperpine-worker.env");

    private string CorePath => Path.Combine(baseDir, "hyperpine-worker-core.exe");

    private void LoadConfig()
    {
        SetDefaults();
        var source = File.Exists(EnvPath)
            ? EnvPath
            : Path.Combine(baseDir, "hyperpine-worker.env.example");

        if (File.Exists(source))
        {
            ApplyEnv(File.ReadAllText(source, Encoding.UTF8));
            AppendLog($"Caricata configurazione: {source}");
        }
        else
        {
            AppendLog("Config non trovata. Scaricala dal sito o compila i campi.");
        }
    }

    private void SetDefaults()
    {
        siteUrlBox.Text = "https://hyperpine.vercel.app";
        workerTokenBox.Text = "";
        workerUserIdBox.Text = "";
        providerBox.SelectedItem = "ollama";
        ollamaHostBox.Text = "http://127.0.0.1:11434";
        AddBuiltInModels();
        ollamaModelBox.Text = "qwen2.5-coder:7b";
        localBaseUrlBox.Text = "http://127.0.0.1:1234/v1";
        localModelBox.Text = "local-model";
        localApiKeyBox.Text = "local";
        pollMsBox.Value = 5000;
        temperatureBox.Value = 0.25M;
        maxTokensBox.Value = 1800;
        aiTimeoutBox.Value = 600;
        pythonBox.Text = "python";
    }

    private void ApplyEnv(string envText)
    {
        var env = ParseEnv(envText);
        SetIfPresent(env, "SITE_URL", siteUrlBox);
        SetIfPresent(env, "WORKER_TOKEN", workerTokenBox);
        SetIfPresent(env, "WORKER_USER_ID", workerUserIdBox);
        SetComboIfPresent(env, "LOCAL_AI_PROVIDER", providerBox);
        SetIfPresent(env, "OLLAMA_HOST", ollamaHostBox);
        SetComboIfPresent(env, "OLLAMA_MODEL", ollamaModelBox);
        SetIfPresent(env, "LOCAL_AI_BASE_URL", localBaseUrlBox);
        SetIfPresent(env, "LOCAL_AI_MODEL", localModelBox);
        SetIfPresent(env, "LOCAL_AI_API_KEY", localApiKeyBox);
        SetNumericIfPresent(env, "WORKER_POLL_MS", pollMsBox);
        SetNumericIfPresent(env, "LOCAL_AI_TEMPERATURE", temperatureBox);
        SetNumericIfPresent(env, "LOCAL_AI_MAX_TOKENS", maxTokensBox);
        SetNumericIfPresent(env, "LOCAL_AI_TIMEOUT_SECONDS", aiTimeoutBox);
        SetIfPresent(env, "PYTHON", pythonBox);
    }

    private static Dictionary<string, string> ParseEnv(string envText)
    {
        var env = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var rawLine in envText.Split('\n'))
        {
            var line = rawLine.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;

            var equalsIndex = line.IndexOf('=');
            if (equalsIndex <= 0) continue;

            var key = line[..equalsIndex].Trim();
            var value = line[(equalsIndex + 1)..].Trim().Trim('"');
            env[key] = value;
        }

        return env;
    }

    private static void SetIfPresent(IReadOnlyDictionary<string, string> env, string key, TextBox box)
    {
        if (env.TryGetValue(key, out var value)) box.Text = value;
    }

    private static void SetComboIfPresent(IReadOnlyDictionary<string, string> env, string key, ComboBox box)
    {
        if (!env.TryGetValue(key, out var value)) return;
        if (!box.Items.Contains(value)) box.Items.Add(value);
        box.SelectedItem = value;
    }

    private void AddBuiltInModels()
    {
        foreach (var model in BuiltInOllamaModels)
        {
            AddModelChoice(model);
        }
    }

    private void AddModelChoice(string? model)
    {
        if (string.IsNullOrWhiteSpace(model)) return;
        var normalized = model.Trim();
        if (!ollamaModelBox.Items.Contains(normalized))
        {
            ollamaModelBox.Items.Add(normalized);
        }
    }

    private async Task RefreshModelChoicesAsync()
    {
        refreshModelsButton.Enabled = false;
        try
        {
            AddBuiltInModels();
            await LoadRecommendedModelsAsync();
            await LoadInstalledOllamaModelsAsync();
            AppendLog("Lista modelli aggiornata.");
        }
        catch (Exception ex)
        {
            AppendLog($"Aggiornamento modelli non riuscito: {ex.Message}");
        }
        finally
        {
            refreshModelsButton.Enabled = true;
        }
    }

    private async Task LoadRecommendedModelsAsync()
    {
        var siteUrl = string.IsNullOrWhiteSpace(siteUrlBox.Text)
            ? "https://hyperpine.vercel.app"
            : siteUrlBox.Text.Trim().TrimEnd('/');

        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
        var json = await client.GetStringAsync($"{siteUrl}/api/worker/models");
        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("models", out var models) || models.ValueKind != JsonValueKind.Array) return;

        foreach (var item in models.EnumerateArray())
        {
            if (item.TryGetProperty("id", out var id))
            {
                AddModelChoice(id.GetString());
            }
        }
    }

    private async Task LoadInstalledOllamaModelsAsync()
    {
        var host = NormalizeOllamaHost();
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
        var json = await client.GetStringAsync($"{host}/api/tags");
        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("models", out var models) || models.ValueKind != JsonValueKind.Array) return;

        foreach (var item in models.EnumerateArray())
        {
            if (item.TryGetProperty("name", out var name))
            {
                AddModelChoice(name.GetString());
            }
        }
    }

    private async Task InstallSelectedModelAsync()
    {
        var model = ollamaModelBox.Text.Trim();
        if (string.IsNullOrWhiteSpace(model))
        {
            MessageBox.Show(this, "Scegli o scrivi un modello Ollama da installare.", "Modello mancante", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        installModelButton.Enabled = false;
        try
        {
            AppendLog($"Installazione modello Ollama: {model}. Puo richiedere diversi minuti.");
            using var client = new HttpClient { Timeout = TimeSpan.FromMinutes(60) };
            var payload = JsonSerializer.Serialize(new { model, stream = false });
            using var content = new StringContent(payload, Encoding.UTF8, "application/json");
            using var response = await client.PostAsync($"{NormalizeOllamaHost()}/api/pull", content);
            var responseText = await response.Content.ReadAsStringAsync();
            if (!response.IsSuccessStatusCode)
            {
                throw new InvalidOperationException($"Ollama ha risposto {(int)response.StatusCode}: {responseText}");
            }

            AddModelChoice(model);
            ollamaModelBox.Text = model;
            AppendLog($"Modello pronto: {model}");
        }
        catch (Exception ex)
        {
            AppendLog($"Installazione modello fallita: {ex.Message}");
            MessageBox.Show(this, ex.Message, "Installazione modello fallita", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            installModelButton.Enabled = true;
        }
    }

    private string NormalizeOllamaHost()
    {
        var host = string.IsNullOrWhiteSpace(ollamaHostBox.Text)
            ? "http://127.0.0.1:11434"
            : ollamaHostBox.Text.Trim();
        return host.TrimEnd('/');
    }

    private static void SetNumericIfPresent(IReadOnlyDictionary<string, string> env, string key, NumericUpDown box)
    {
        if (!env.TryGetValue(key, out var value)) return;
        if (!decimal.TryParse(value, NumberStyles.Number, CultureInfo.InvariantCulture, out var parsed) &&
            !decimal.TryParse(value, out parsed))
        {
            return;
        }
        if (parsed < box.Minimum) parsed = box.Minimum;
        if (parsed > box.Maximum) parsed = box.Maximum;
        box.Value = parsed;
    }

    private void SaveConfig()
    {
        var text = BuildEnvText();
        File.WriteAllText(EnvPath, text, EnvEncoding);
        AppendLog($"Salvato {EnvPath}");
    }

    private string BuildEnvText()
    {
        return string.Join(Environment.NewLine, [
            $"SITE_URL={siteUrlBox.Text.Trim()}",
            $"WORKER_TOKEN={workerTokenBox.Text.Trim()}",
            $"WORKER_USER_ID={workerUserIdBox.Text.Trim()}",
            "",
            "# AI provider: ollama, lmstudio/openai-compatible, or demo.",
            $"LOCAL_AI_PROVIDER={providerBox.Text.Trim()}",
            $"OLLAMA_HOST={ollamaHostBox.Text.Trim()}",
            $"OLLAMA_MODEL={ollamaModelBox.Text.Trim()}",
            "OLLAMA_AUTO_PULL=1",
            "LOCAL_AI_FALLBACK_ON_ERROR=1",
            "",
            "# LM Studio / OpenAI-compatible alternative.",
            $"LOCAL_AI_BASE_URL={localBaseUrlBox.Text.Trim()}",
            $"LOCAL_AI_MODEL={localModelBox.Text.Trim()}",
            $"LOCAL_AI_API_KEY={localApiKeyBox.Text.Trim()}",
            "",
            "# Optional.",
            $"WORKER_POLL_MS={pollMsBox.Value.ToString(CultureInfo.InvariantCulture)}",
            $"LOCAL_AI_TEMPERATURE={temperatureBox.Value.ToString(CultureInfo.InvariantCulture)}",
            $"LOCAL_AI_MAX_TOKENS={maxTokensBox.Value.ToString(CultureInfo.InvariantCulture)}",
            $"LOCAL_AI_TIMEOUT_SECONDS={aiTimeoutBox.Value.ToString(CultureInfo.InvariantCulture)}",
            $"PYTHON={pythonBox.Text.Trim()}",
            ""
        ]);
    }

    private string BuildConfigUrl()
    {
        var baseUrl = string.IsNullOrWhiteSpace(siteUrlBox.Text)
            ? "https://hyperpine.vercel.app"
            : siteUrlBox.Text.Trim().TrimEnd('/');
        return $"{baseUrl}/api/worker/config?format=env";
    }

    private void ImportEnv()
    {
        using var dialog = new OpenFileDialog
        {
            Title = "Importa hyperpine-worker.env",
            Filter = "Env files (*.env)|*.env|Text files (*.txt)|*.txt|All files (*.*)|*.*",
        };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;

        var text = File.ReadAllText(dialog.FileName, Encoding.UTF8);
        ApplyEnv(text);
        AppendLog($"Importato {dialog.FileName}");
    }

    private void PasteEnv()
    {
        if (!Clipboard.ContainsText())
        {
            AppendLog("Clipboard vuota.");
            return;
        }

        ApplyEnv(Clipboard.GetText());
        AppendLog("Configurazione incollata dalla clipboard.");
    }

    private void StartWorker()
    {
        if (workerProcess is { HasExited: false })
        {
            AppendLog("Worker gia in esecuzione.");
            return;
        }

        if (!File.Exists(CorePath))
        {
            AppendLog($"Core mancante: {CorePath}");
            MessageBox.Show(this, "hyperpine-worker-core.exe non e presente nella cartella dello ZIP.", "Core mancante", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        if (string.IsNullOrWhiteSpace(workerTokenBox.Text) || string.IsNullOrWhiteSpace(workerUserIdBox.Text))
        {
            MessageBox.Show(this, "Importa la configurazione scaricata dal sito prima di avviare.", "Configurazione incompleta", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        SaveConfig();

        var startInfo = new ProcessStartInfo
        {
            FileName = CorePath,
            WorkingDirectory = baseDir,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        startInfo.Environment["HYPERPINE_NO_PAUSE"] = "1";

        workerProcess = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
        workerProcess.OutputDataReceived += (_, args) => AppendLog(args.Data);
        workerProcess.ErrorDataReceived += (_, args) => AppendLog(args.Data);
        workerProcess.Exited += (_, _) => BeginInvoke((Action)(() =>
        {
            SetRunning(false);
            AppendLog($"Worker terminato con codice {workerProcess?.ExitCode}");
        }));

        workerProcess.Start();
        workerProcess.BeginOutputReadLine();
        workerProcess.BeginErrorReadLine();
        SetRunning(true);
        AppendLog("Worker avviato.");
    }

    private void StopWorker()
    {
        try
        {
            if (workerProcess is { HasExited: false })
            {
                workerProcess.Kill(entireProcessTree: true);
                workerProcess.WaitForExit(3000);
                AppendLog("Worker fermato.");
            }
        }
        catch (Exception ex)
        {
            AppendLog($"Stop fallito: {ex.Message}");
        }
        finally
        {
            SetRunning(false);
        }
    }

    private void SetRunning(bool running)
    {
        startButton.Enabled = !running;
        stopButton.Enabled = running;
        statusLabel.Text = running ? "In esecuzione" : "Fermo";
        statusLabel.ForeColor = running ? Color.DarkGreen : Color.DarkRed;
    }

    private void AppendLog(string? message)
    {
        if (string.IsNullOrWhiteSpace(message)) return;

        void Append()
        {
            logBox.AppendText($"[{DateTime.Now:HH:mm:ss}] {message}{Environment.NewLine}");
        }

        if (logBox.InvokeRequired)
        {
            logBox.BeginInvoke((Action)Append);
            return;
        }

        Append();
    }

    private void OpenUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return;
        Process.Start(new ProcessStartInfo(url.Trim()) { UseShellExecute = true });
    }

    private static void OpenFolder(string folder)
    {
        Process.Start(new ProcessStartInfo(folder) { UseShellExecute = true });
    }
}

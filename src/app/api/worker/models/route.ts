import { NextResponse } from "next/server";

const models = [
  {
    id: "qwen2.5-coder:7b",
    label: "Qwen 2.5 Coder 7B",
    size: "4.7 GB circa",
    tier: "default",
    note: "Miglior default leggero per Pine Script su PC normali."
  },
  {
    id: "qwen2.5-coder:14b",
    label: "Qwen 2.5 Coder 14B",
    size: "9 GB circa",
    tier: "better",
    note: "Piu accurato se hai buona RAM/VRAM."
  },
  {
    id: "qwen2.5-coder:32b",
    label: "Qwen 2.5 Coder 32B",
    size: "20 GB circa",
    tier: "power",
    note: "Alta qualita, richiede macchina potente."
  },
  {
    id: "qwen3-coder:30b",
    label: "Qwen 3 Coder 30B",
    size: "19 GB circa",
    tier: "power",
    note: "Ottimo per coding avanzato, pesante."
  },
  {
    id: "codestral:22b",
    label: "Codestral 22B",
    size: "13 GB circa",
    tier: "better",
    note: "Buona alternativa per generazione codice."
  },
  {
    id: "deepseek-coder-v2:16b",
    label: "DeepSeek Coder V2 16B",
    size: "9 GB circa",
    tier: "better",
    note: "Alternativa valida per coding."
  },
  {
    id: "granite-code:8b",
    label: "Granite Code 8B",
    size: "5 GB circa",
    tier: "legacy",
    note: "Leggero, ma meno consigliato per Pine Script."
  }
];

export async function GET() {
  return NextResponse.json({
    updatedAt: new Date().toISOString(),
    defaultModel: "qwen2.5-coder:7b",
    models
  });
}

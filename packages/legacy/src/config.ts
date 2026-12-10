import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type ModelPreset = { id: string; label: string; price: string };

// OpenRouter models tested for streaming + tool calls. Prices are approx. $ per 1M tokens (input / output).
export const OPENROUTER_PRESETS: ModelPreset[] = [
  { id: 'deepseek/deepseek-v4-flash', label: 'DeepSeek V4 Flash', price: '$0.09 / $0.18' },
  { id: 'deepseek/deepseek-v4-pro', label: 'DeepSeek V4 Pro', price: '$0.88 / $1.51' },
  { id: 'deepseek/deepseek-v3.2', label: 'DeepSeek V3.2', price: '$0.28 / $0.42' },
  { id: 'z-ai/glm-5.3-flash', label: 'GLM 5.3 Flash', price: '$0.04 / $0.18' },
  { id: 'qwen/qwen3-coder-next', label: 'Qwen3 Coder Next', price: '$0.12 / $0.80' },
  { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', label: 'Nemotron 3 Ultra', price: 'FREE (rate-limited)' },
  { id: 'nvidia/nemotron-3.5-lightning:free', label: 'Nemotron 3.5 Lightning', price: 'FREE (rate-limited)' },
  { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5', price: '$0.10 / $0.50' },
  { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5', price: '$2.00 / $10.00' },
];

export const ANTHROPIC_PRESETS: ModelPreset[] = [
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', price: '$0.10 / $0.50' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', price: '$2.00 / $10.00' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', price: '$4.00 / $20.00' },
];

const CONFIG_DIR = join(homedir(), '.samcode');
const CONFIG_FILE = join(CONFIG_DIR, 'config.json');

function readConfig(): Record<string, string> {
  try { return JSON.parse(readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}

// Precedence: --model flag > last model picked with /model > SAMCODE_MODEL in .env > default.
export function initialModel(provider: 'OpenRouter' | 'Anthropic'): string {
  const flag = process.argv.indexOf('--model');
  if (flag !== -1 && process.argv[flag + 1]) return process.argv[flag + 1];
  const saved = readConfig()[`model:${provider}`];
  if (saved) return saved;
  if (process.env.SAMCODE_MODEL) return process.env.SAMCODE_MODEL;
  return provider === 'OpenRouter' ? OPENROUTER_PRESETS[0].id : 'claude-sonnet-5-5';
}

export function saveModel(provider: string, model: string) {
  try {
    mkdirSync(CONFIG_DIR, { recursive: true });
    writeFileSync(CONFIG_FILE, JSON.stringify({ ...readConfig(), [`model:${provider}`]: model }, null, 2));
  } catch {}
}

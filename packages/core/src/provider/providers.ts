/**
 * Built-in provider adapters ([S09] §2). Each `load()` imports its package with a dynamic `import()`
 * the first time a model from that provider is used, so importing `core` never loads a provider
 * package ([SAG] rule 6, [S04] S2.1 AC2).
 */
import type { LanguageModelV4 } from '@ai-sdk/provider';

/** Connection settings handed to a provider factory. `undefined` fields use the package's defaults. */
export interface ProviderSettings {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
}

export type ModelFactory = (modelId: string) => LanguageModelV4;

export interface ProviderDef {
  id: string;
  name: string;
  /** Env vars that hold the key, in priority order ([S10] §3). Empty = no key (local servers, cloud chains). */
  envKeys: readonly string[];
  /** How auth works, for `auth list` and hints. */
  auth: 'api-key' | 'none' | 'cloud-credentials' | 'samcode-cloud';
  /** Default endpoint for OpenAI-compatible local servers. */
  defaultBaseURL?: string;
  load(settings: ProviderSettings): Promise<ModelFactory>;
}

/** Drop `undefined` values so provider factories fall back to their own defaults. */
function clean(settings: ProviderSettings): ProviderSettings {
  const out: ProviderSettings = {};
  if (settings.apiKey !== undefined) out.apiKey = settings.apiKey;
  if (settings.baseURL !== undefined) out.baseURL = settings.baseURL;
  if (settings.headers !== undefined) out.headers = settings.headers;
  return out;
}

/** An OpenAI-compatible endpoint (local servers, custom gateways, the reserved `samcode` gateway). */
export async function loadOpenAICompatible(name: string, settings: ProviderSettings): Promise<ModelFactory> {
  const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
  const { baseURL, ...rest } = clean(settings);
  if (baseURL === undefined) throw new Error(`openai-compatible provider "${name}" needs a baseURL`);
  const provider = createOpenAICompatible({ name, baseURL, ...rest, includeUsage: true });
  return (id) => provider.chatModel(id);
}

export const BUILT_IN_PROVIDERS: readonly ProviderDef[] = [
  {
    id: 'anthropic',
    name: 'Anthropic',
    envKeys: ['ANTHROPIC_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createAnthropic } = await import('@ai-sdk/anthropic');
      const p = createAnthropic(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'openai',
    name: 'OpenAI',
    envKeys: ['OPENAI_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createOpenAI } = await import('@ai-sdk/openai');
      const p = createOpenAI(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'google',
    name: 'Google Gemini',
    envKeys: ['GOOGLE_GENERATIVE_AI_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createGoogle } = await import('@ai-sdk/google');
      const p = createGoogle(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'google-vertex',
    name: 'Google Vertex AI',
    envKeys: [],
    auth: 'cloud-credentials',
    load: async (s) => {
      const { createVertex } = await import('@ai-sdk/google-vertex');
      const { apiKey: _ignored, ...rest } = clean(s);
      const p = createVertex(rest);
      return (id) => p(id);
    },
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    envKeys: ['OPENROUTER_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createOpenRouter } = await import('@openrouter/ai-sdk-provider');
      const p = createOpenRouter({ ...clean(s), compatibility: 'strict' });
      return (id) => p.chat(id, { usage: { include: true } });
    },
  },
  {
    id: 'groq',
    name: 'Groq',
    envKeys: ['GROQ_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createGroq } = await import('@ai-sdk/groq');
      const p = createGroq(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    envKeys: ['DEEPSEEK_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createDeepSeek } = await import('@ai-sdk/deepseek');
      const p = createDeepSeek(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'mistral',
    name: 'Mistral',
    envKeys: ['MISTRAL_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createMistral } = await import('@ai-sdk/mistral');
      const p = createMistral(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'xai',
    name: 'xAI',
    envKeys: ['XAI_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createXai } = await import('@ai-sdk/xai');
      const p = createXai(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'azure',
    name: 'Azure OpenAI',
    envKeys: ['AZURE_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createAzure } = await import('@ai-sdk/azure');
      const p = createAzure(clean(s)); // resource name from AZURE_RESOURCE_NAME or baseURL
      return (id) => p(id);
    },
  },
  {
    id: 'amazon-bedrock',
    name: 'Amazon Bedrock',
    envKeys: [],
    auth: 'cloud-credentials',
    load: async (s) => {
      const { createAmazonBedrock } = await import('@ai-sdk/amazon-bedrock');
      const { apiKey: _ignored, ...rest } = clean(s); // AWS credential chain
      const p = createAmazonBedrock(rest);
      return (id) => p(id);
    },
  },
  {
    id: 'together',
    name: 'Together AI',
    envKeys: ['TOGETHER_AI_API_KEY', 'TOGETHER_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createTogetherAI } = await import('@ai-sdk/togetherai');
      const p = createTogetherAI(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'fireworks',
    name: 'Fireworks',
    envKeys: ['FIREWORKS_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createFireworks } = await import('@ai-sdk/fireworks');
      const p = createFireworks(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    envKeys: ['CEREBRAS_API_KEY'],
    auth: 'api-key',
    load: async (s) => {
      const { createCerebras } = await import('@ai-sdk/cerebras');
      const p = createCerebras(clean(s));
      return (id) => p(id);
    },
  },
  {
    id: 'ollama',
    name: 'Ollama (local)',
    envKeys: [],
    auth: 'none',
    defaultBaseURL: 'http://localhost:11434/v1',
    load: (s) => loadOpenAICompatible('ollama', { ...s, baseURL: s.baseURL ?? 'http://localhost:11434/v1' }),
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (local)',
    envKeys: [],
    auth: 'none',
    defaultBaseURL: 'http://localhost:1234/v1',
    load: (s) => loadOpenAICompatible('lmstudio', { ...s, baseURL: s.baseURL ?? 'http://localhost:1234/v1' }),
  },
];

/** Reserved for the SamCode Cloud gateway ([S18] §2). Resolves only when a cloud token exists. */
export const SAMCODE_PROVIDER_ID = 'samcode';
export const DEFAULT_CLOUD_URL = 'https://api.samcode.dev';

/**
 * Config schema ([S10] §2). Phase 2 needs only a few keys, so this is the minimal subset; the full
 * schema, layers and `gen:schema` arrive with `ConfigService` in Task 4.1. Unknown keys are kept
 * (`looseObject`) so a config written for a later version still loads.
 */
import { z } from 'zod';
import { ModelRefSchema } from '../api/schemas.js';
import { PermissionConfigSchema } from '../permission/rules.js';

/** One model declared under a provider ([S09] §2.1). Prices are USD per 1M tokens. */
export const ProviderModelConfigSchema = z.object({
  name: z.string().optional(),
  context: z.number().int().positive().optional(),
  maxOutput: z.number().int().positive().optional(),
  cost: z
    .object({
      input: z.number().nonnegative(),
      output: z.number().nonnegative(),
      cacheRead: z.number().nonnegative().optional(),
      cacheWrite: z.number().nonnegative().optional(),
    })
    .optional(),
  tools: z.boolean().optional(),
  vision: z.boolean().optional(),
  reasoning: z.boolean().optional(),
});

/**
 * `provider.<id>`: either a custom provider (`type: "openai-compatible"`, needs `baseURL`) or
 * overrides for a built-in one (no `type`).
 */
export const ProviderConfigSchema = z
  .object({
    type: z.literal('openai-compatible').optional(),
    name: z.string().optional(),
    baseURL: z.url().optional(),
    apiKey: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    models: z.record(z.string(), ProviderModelConfigSchema).optional(),
  })
  .refine((p) => p.type === undefined || p.baseURL !== undefined, {
    message: 'an openai-compatible provider needs a baseURL',
    path: ['baseURL'],
  });

export const ReasoningEffortSchema = z.enum(['off', 'low', 'medium', 'high']);

export const ConfigSchema = z.looseObject({
  model: ModelRefSchema.optional(),
  smallModel: ModelRefSchema.optional(),
  fallbackModels: z.array(ModelRefSchema).optional(),
  reasoning: z
    .object({ effort: ReasoningEffortSchema, budgetTokens: z.number().int().positive().optional() })
    .optional(),
  provider: z.record(z.string(), ProviderConfigSchema).optional(),
  disabledProviders: z.array(z.string()).optional(),
  enabledProviders: z.array(z.string()).nullable().optional(),
  maxSteps: z.number().int().positive().optional(),
  /** Shell for `bash` ([S10] §2): unix `auto` or a path; windows pwsh | powershell | git-bash | cmd. */
  shell: z
    .object({
      unix: z.string().optional(),
      windows: z.enum(['pwsh', 'powershell', 'git-bash', 'cmd']).optional(),
    })
    .optional(),
  /** Permission rules and mode ([S08] §3.1, [S10] §4). */
  permission: PermissionConfigSchema.optional(),
  /** [S10] §2 `sessions`; checkpoints used from Task 3.9, retention days from Task 5.x. */
  sessions: z
    .object({
      retentionDays: z.number().int().positive().optional(),
      checkpoints: z
        .object({
          enabled: z.boolean().optional(),
          maxTurns: z.number().int().positive().optional(),
          maxFileSizeMb: z.number().positive().optional(),
        })
        .optional(),
    })
    .optional(),
  /** Globs `list`, `glob` and `grep` skip, on top of .gitignore ([S10] §2). */
  ignore: z.array(z.string()).optional(),
  budget: z
    .object({
      session: z.number().positive().nullable().optional(),
      daily: z.number().positive().nullable().optional(),
    })
    .optional(),
  currency: z
    .object({
      code: z.string().length(3),
      rate: z.number().positive().optional(),
      source: z.literal('manual').optional(),
    })
    .optional(),
  cloud: z.object({ url: z.url().optional(), sync: z.boolean().optional() }).optional(),
});

export type ProviderModelConfig = z.infer<typeof ProviderModelConfigSchema>;
export type ProviderConfig = z.infer<typeof ProviderConfigSchema>;
export type ReasoningEffort = z.infer<typeof ReasoningEffortSchema>;
export type SamCodeConfig = z.infer<typeof ConfigSchema>;

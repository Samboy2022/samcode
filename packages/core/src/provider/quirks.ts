/**
 * Per-provider/model quirks ([S09] §9). Each quirk is a small, named adjustment to the request,
 * matched by model ref, with its own test. Empty until a real quirk is found (add one entry + one
 * test per quirk).
 */
import type { ModelRef } from '../api/types.js';

export interface QuirkRequest {
  providerOptions: Record<string, Record<string, unknown>>;
  temperature?: number;
}

export interface Quirk {
  id: string;
  description: string;
  matches(ref: ModelRef): boolean;
  apply?(request: QuirkRequest): QuirkRequest;
  /** Adjust a tool's JSON schema for providers that reject some JSON Schema features. */
  toolSchema?(schema: JsonSchema): JsonSchema;
}

export type JsonSchema = Record<string, unknown>;

export const QUIRKS: readonly Quirk[] = [];

export function applyQuirks(ref: ModelRef, request: QuirkRequest, quirks: readonly Quirk[] = QUIRKS): QuirkRequest {
  return quirks.filter((q) => q.matches(ref)).reduce((req, q) => (q.apply ? q.apply(req) : req), request);
}

export function applySchemaQuirks(ref: ModelRef, schema: JsonSchema, quirks: readonly Quirk[] = QUIRKS): JsonSchema {
  return quirks.filter((q) => q.matches(ref)).reduce((s, q) => (q.toolSchema ? q.toolSchema(s) : s), schema);
}

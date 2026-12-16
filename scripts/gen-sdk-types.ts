/**
 * Generates `packages/sdk/src/generated.ts` from the server's OpenAPI 3.1.0 specification
 * (`buildOpenApiSpec` in `@samcode-code/core`), keeping SDK types in sync with Zod schemas.
 *
 * Run: `bun scripts/gen-sdk-types.ts`
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildOpenApiSpec } from '../packages/core/src/server/openapi.js';

type JsonSchema = Record<string, unknown>;

function renderSchema(schema: JsonSchema, indent = 0): string {
  if (typeof schema.$ref === 'string') {
    const parts = schema.$ref.split('/');
    return parts[parts.length - 1] ?? 'unknown';
  }
  if ('const' in schema) {
    return JSON.stringify(schema.const);
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum.map((v) => JSON.stringify(v)).join(' | ');
  }
  if (Array.isArray(schema.anyOf)) {
    return (schema.anyOf as JsonSchema[]).map((s) => renderSchema(s, indent)).join(' | ');
  }
  if (Array.isArray(schema.oneOf)) {
    return (schema.oneOf as JsonSchema[]).map((s) => renderSchema(s, indent)).join(' | ');
  }
  if (Array.isArray(schema.allOf)) {
    return (schema.allOf as JsonSchema[]).map((s) => renderSchema(s, indent)).join(' & ');
  }
  if (Array.isArray(schema.prefixItems)) {
    const items = (schema.prefixItems as JsonSchema[]).map((s) => renderSchema(s, indent));
    return `[${items.join(', ')}]`;
  }
  if (schema.type === 'array') {
    const items = schema.items ? renderSchema(schema.items as JsonSchema, indent) : 'unknown';
    return items.includes('|') || items.includes('&') ? `(${items})[]` : `${items}[]`;
  }
  if (schema.type === 'object' || schema.properties || schema.additionalProperties) {
    const props = (schema.properties ?? {}) as Record<string, JsonSchema>;
    const required = new Set<string>(Array.isArray(schema.required) ? (schema.required as string[]) : []);
    const keys = Object.keys(props);
    if (keys.length === 0) {
      if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        const val = renderSchema(schema.additionalProperties as JsonSchema, indent);
        return `Record<string, ${val}>`;
      }
      return 'Record<string, unknown>';
    }
    const pad = '  '.repeat(indent + 1);
    const closePad = '  '.repeat(indent);
    const lines = keys.map((k) => {
      const propSchema = props[k] as JsonSchema;
      const opt = required.has(k) ? '' : '?';
      const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
      return `${pad}${safeKey}${opt}: ${renderSchema(propSchema, indent + 1)};`;
    });
    return `{\n${lines.join('\n')}\n${closePad}}`;
  }
  if (schema.type === 'string') return 'string';
  if (schema.type === 'number' || schema.type === 'integer') return 'number';
  if (schema.type === 'boolean') return 'boolean';
  if (schema.type === 'null') return 'null';
  return 'unknown';
}

export function generateSdkTypesSource(): string {
  const spec = buildOpenApiSpec('0.0.0') as {
    components: { schemas: Record<string, JsonSchema> };
    paths: Record<string, Record<string, { operationId?: string }>>;
  };

  const lines: string[] = [
    '/**',
    ' * GENERATED FILE — DO NOT EDIT BY HAND.',
    ' * Generated from the server OpenAPI 3.1.0 specification by `scripts/gen-sdk-types.ts`.',
    ' */',
    '',
  ];

  for (const [name, schema] of Object.entries(spec.components.schemas)) {
    const rendered = renderSchema(schema, 0);
    lines.push(`export type ${name} = ${rendered};`);
    lines.push('');
  }

  lines.push('export type OpenApiPath =');
  for (const p of Object.keys(spec.paths)) {
    lines.push(`  | ${JSON.stringify(p)}`);
  }
  lines.push(';');
  lines.push('');

  return lines.join('\n');
}

if (import.meta.main) {
  const outPath = resolve(import.meta.dir, '../packages/sdk/src/generated.ts');
  writeFileSync(outPath, generateSdkTypesSource(), 'utf8');
  process.stdout.write(`Wrote ${outPath}\n`);
}

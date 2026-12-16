/**
 * SamCode local HTTP + SSE server Hono app ([S14] §2, Task 7.1).
 * Backed solely by `CoreAPI` + `EventBus` (via `api.subscribe`).
 */
import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import type { CoreAPI } from '../api/core-api.js';
import { ConfigScopeSchema, PermissionAnswerSchema, UserInputSchema } from '../api/schemas.js';
import type { EventFilter, SamCodeEvent, SamCodeEventType } from '../bus/events.js';
import { isSamCodeEventType } from '../bus/events.js';
import { SamCodeError } from '../util/errors.js';
import { searchProjectFiles } from './files.js';
import {
  AnswerQuestionBodySchema,
  buildOpenApiSpec,
  CompactBodySchema,
  CreateSessionBodySchema,
  PatchConfigBodySchema,
  RewindBodySchema,
  SetAgentBodySchema,
  SetModelBodySchema,
  scalarDocsHtml,
} from './openapi.js';
import { extractBearerToken, isAllowedHostHeader, RateLimiter, timingSafeTokenEqual } from './security.js';

export interface ServerAppOptions {
  api: CoreAPI;
  token: string;
  version: string;
  projectDir: string;
  host?: string;
  corsOrigin?: string;
  dev?: boolean;
  rateLimitPerSecond?: number;
  now?: () => number;
  heartbeatMs?: number;
}

function statusForError(err: SamCodeError): ContentfulStatusCode {
  switch (err.code) {
    case 'SESSION_NOT_FOUND':
    case 'REQUEST_NOT_FOUND':
      return 404;
    case 'TURN_IN_PROGRESS':
      return 409;
    case 'PERMISSION_DENIED':
      return 403;
    case 'CONFIG_INVALID':
    case 'PROVIDER_UNKNOWN':
    case 'TOOL_INPUT_INVALID':
      return 400;
    case 'NOT_IMPLEMENTED':
      return 501;
    default:
      return 500;
  }
}

async function parseJsonBody<T>(req: Request, schema: z.ZodType<T>, optional = false): Promise<T> {
  const raw = await req.text();
  let parsed: unknown;
  if (!raw.trim()) {
    if (optional) {
      parsed = {};
    } else {
      throw new SamCodeError('TOOL_INPUT_INVALID', 'Request body is required and must be valid JSON.');
    }
  } else {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new SamCodeError('TOOL_INPUT_INVALID', 'Request body is not valid JSON.');
    }
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
    throw new SamCodeError(
      'TOOL_INPUT_INVALID',
      `Invalid request body: ${path}${issue?.message ?? 'validation failed'}`,
    );
  }
  return result.data;
}

export function createServerApp(options: ServerAppOptions): Hono {
  const app = new Hono();
  const boundHost = options.host ?? '127.0.0.1';
  const limiter = new RateLimiter({
    maxPerSecond: options.rateLimitPerSecond ?? 20,
    ...(options.now ? { now: options.now } : {}),
  });
  const openApiSpec = buildOpenApiSpec(options.version);
  const encoder = new TextEncoder();

  // 1. Host-header check (DNS-rebinding protection, [S16] T6)
  app.use('*', async (c, next) => {
    const headerHost = c.req.header('host');
    const hostToCheck = headerHost !== undefined ? headerHost : new URL(c.req.url).host;
    if (!isAllowedHostHeader(hostToCheck, boundHost)) {
      return c.json(
        { error: { code: 'FORBIDDEN_HOST', message: `Host header "${hostToCheck}" is not allowed.` } },
        403,
      );
    }
    return next();
  });

  // 2. Optional CORS (strictly off unless --cors <origin>)
  app.use('*', async (c, next) => {
    if (options.corsOrigin) {
      const origin = c.req.header('origin');
      if (origin && (options.corsOrigin === '*' || origin === options.corsOrigin)) {
        c.header('Access-Control-Allow-Origin', options.corsOrigin === '*' ? '*' : origin);
        c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        c.header('Vary', 'Origin');
        if (c.req.method === 'OPTIONS') {
          return c.body(null, 204);
        }
      }
    }
    return next();
  });

  // 3. Bearer token authentication on every request ([S14] §2)
  app.use('*', async (c, next) => {
    const provided = extractBearerToken(c.req.header('authorization'));
    if (!provided || !timingSafeTokenEqual(options.token, provided)) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Missing or invalid Bearer token.' } }, 401);
    }
    return next();
  });

  // 4. Rate limit (20 req/s per token, [S14] §2)
  app.use('*', async (c, next) => {
    if (!limiter.allow(options.token)) {
      c.header('Retry-After', '1');
      return c.json({ error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded (max 20 requests/second).' } }, 429);
    }
    return next();
  });

  // Error handler
  app.onError((err, c) => {
    if (err instanceof SamCodeError) {
      return c.json(
        { error: { code: err.code, message: err.message, ...(err.hint ? { hint: err.hint } : {}) } },
        statusForError(err),
      );
    }
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: { code: 'INTERNAL_ERROR', message } }, 500);
  });

  // ── Health & Docs ───────────────────────────────────────────────────────────────────────

  app.get('/health', (c) => c.json({ ok: true as const, version: options.version }));

  app.get('/openapi.json', (c) => c.json(openApiSpec));

  app.get('/docs', (c) => {
    if (!options.dev) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'API docs are only enabled with --dev.' } }, 404);
    }
    return c.html(scalarDocsHtml('/openapi.json'));
  });

  // ── SSE Event Stream ────────────────────────────────────────────────────────────────────

  app.get('/events', (c) => {
    const sessionId = c.req.query('sessionId') || undefined;
    const rawTypes = c.req.query('types');
    let types: SamCodeEventType[] | undefined;
    if (rawTypes) {
      const parsedTypes = rawTypes
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const valid = parsedTypes.filter(isSamCodeEventType);
      if (valid.length > 0) types = valid;
    }
    const filter: EventFilter = {
      ...(sessionId ? { sessionId } : {}),
      ...(types ? { types } : {}),
    };

    let unsubscribe: (() => void) | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const cleanup = () => {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = undefined;
      }
    };

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (chunk: string) => {
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            cleanup();
          }
        };
        // Flush headers immediately so SSE clients resolve fetch() without waiting for an event.
        send(': connected\n\n');
        unsubscribe = options.api.subscribe(filter, (event: SamCodeEvent) => {
          send(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        });
        const hbMs = options.heartbeatMs ?? 15_000;
        if (hbMs > 0) {
          heartbeat = setInterval(() => send(': ping\n\n'), hbMs);
          heartbeat.unref?.();
        }
        c.req.raw.signal.addEventListener(
          'abort',
          () => {
            cleanup();
            try {
              controller.close();
            } catch {
              // already closed
            }
          },
          { once: true },
        );
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  });

  // ── Sessions CRUD & Turns ───────────────────────────────────────────────────────────────

  app.post('/sessions', async (c) => {
    const body = await parseJsonBody(c.req.raw, CreateSessionBodySchema, true);
    const session = await options.api.createSession({
      cwd: body.cwd ?? options.projectDir,
      ...(body.agent ? { agent: body.agent } : {}),
      ...(body.model ? { model: body.model } : {}),
      ...(body.title ? { title: body.title } : {}),
    });
    return c.json(session, 201);
  });

  app.get('/sessions', async (c) => {
    const cwd = c.req.query('cwd') || undefined;
    const rawLimit = c.req.query('limit');
    let limit: number | undefined;
    if (rawLimit !== undefined && rawLimit !== '') {
      const n = Number(rawLimit);
      if (!Number.isInteger(n) || n < 1) {
        throw new SamCodeError('TOOL_INPUT_INVALID', 'Query parameter "limit" must be a positive integer.');
      }
      limit = n;
    }
    const list = await options.api.listSessions({
      ...(cwd ? { cwd } : {}),
      ...(limit !== undefined ? { limit } : {}),
    });
    return c.json(list);
  });

  app.get('/sessions/:id', async (c) => {
    const detail = await options.api.getSession(c.req.param('id'));
    return c.json(detail);
  });

  app.delete('/sessions/:id', async (c) => {
    const deleter = (options.api as { deleteSession?: (id: string) => Promise<void> }).deleteSession;
    if (typeof deleter !== 'function') {
      throw new SamCodeError('NOT_IMPLEMENTED', 'Session deletion is not supported by this CoreAPI implementation.');
    }
    await deleter.call(options.api, c.req.param('id'));
    return c.body(null, 204);
  });

  app.post('/sessions/:id/prompt', async (c) => {
    const input = await parseJsonBody(c.req.raw, UserInputSchema);
    const handle = await options.api.prompt(c.req.param('id'), input);
    return c.json(handle, 202);
  });

  app.post('/sessions/:id/interrupt', async (c) => {
    await options.api.interrupt(c.req.param('id'));
    return c.body(null, 204);
  });

  app.post('/permissions/:requestId', async (c) => {
    const answer = await parseJsonBody(c.req.raw, PermissionAnswerSchema);
    await options.api.answerPermission(c.req.param('requestId'), answer);
    return c.body(null, 204);
  });

  app.post('/questions/:requestId', async (c) => {
    const body = await parseJsonBody(c.req.raw, AnswerQuestionBodySchema);
    await options.api.answerQuestion(c.req.param('requestId'), body.answer);
    return c.body(null, 204);
  });

  app.post('/sessions/:id/undo', async (c) => {
    await options.api.undo(c.req.param('id'));
    return c.body(null, 204);
  });

  app.post('/sessions/:id/rewind', async (c) => {
    const body = await parseJsonBody(c.req.raw, RewindBodySchema);
    await options.api.rewind(c.req.param('id'), body.messageId, {
      files: body.files,
      conversation: body.conversation,
    });
    return c.body(null, 204);
  });

  app.post('/sessions/:id/compact', async (c) => {
    const body = await parseJsonBody(c.req.raw, CompactBodySchema, true);
    const result = await options.api.compact(c.req.param('id'), body.focus);
    return c.json(result);
  });

  app.put('/sessions/:id/model', async (c) => {
    const body = await parseJsonBody(c.req.raw, SetModelBodySchema);
    await options.api.setModel(c.req.param('id'), body.model);
    return c.body(null, 204);
  });

  app.put('/sessions/:id/agent', async (c) => {
    const body = await parseJsonBody(c.req.raw, SetAgentBodySchema);
    await options.api.setAgent(c.req.param('id'), body.agent);
    return c.body(null, 204);
  });

  app.get('/sessions/:id/export', async (c) => {
    const fmt = c.req.query('format') ?? 'md';
    if (fmt !== 'md' && fmt !== 'json') {
      throw new SamCodeError('TOOL_INPUT_INVALID', 'Query parameter "format" must be "md" or "json".');
    }
    const content = await options.api.exportSession(c.req.param('id'), fmt);
    const contentType = fmt === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8';
    return new Response(content, { status: 200, headers: { 'Content-Type': contentType } });
  });

  // ── Catalogue, Config & Files ───────────────────────────────────────────────────────────

  app.get('/providers', async (c) => c.json(await options.api.listProviders()));

  app.get('/models', async (c) => {
    const provider = c.req.query('provider') || undefined;
    return c.json(await options.api.listModels(provider));
  });

  app.get('/agents', async (c) => c.json(await options.api.listAgents()));

  app.get('/commands', async (c) => c.json(await options.api.listCommands()));

  app.get('/mcp', async (c) => c.json(await options.api.mcpStatus()));

  app.get('/config', async (c) => c.json(await options.api.getConfig()));

  app.patch('/config', async (c) => {
    const rawScope = c.req.query('scope') ?? 'user';
    const scopeResult = ConfigScopeSchema.safeParse(rawScope);
    if (!scopeResult.success) {
      throw new SamCodeError('TOOL_INPUT_INVALID', 'Query parameter "scope" must be "user", "project", or "local".');
    }
    const patch = await parseJsonBody(c.req.raw, PatchConfigBodySchema);
    await options.api.updateConfig(scopeResult.data, patch);
    return c.body(null, 204);
  });

  app.get('/files', (c) => {
    const query = c.req.query('query') ?? '';
    const rawLimit = c.req.query('limit');
    let limit = 50;
    if (rawLimit !== undefined && rawLimit !== '') {
      const n = Number(rawLimit);
      if (!Number.isInteger(n) || n < 1) {
        throw new SamCodeError('TOOL_INPUT_INVALID', 'Query parameter "limit" must be a positive integer.');
      }
      limit = Math.min(n, 500);
    }
    return c.json({ files: searchProjectFiles(options.projectDir, query, limit) });
  });

  return app;
}

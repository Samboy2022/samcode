/**
 * Server request/response Zod schemas and OpenAPI 3.1.0 generator ([S14] §2, Task 7.1).
 * Uses Zod v4's built-in `z.toJSONSchema` so `/openapi.json` stays automatically in sync with validation.
 */
import { z } from 'zod';
import {
  ConfigScopeSchema,
  McpServerStatusSchema,
  ModelRefSchema,
  PermissionAnswerSchema,
  SessionDetailSchema,
  SessionInfoSchema,
  TurnHandleSchema,
  UserInputSchema,
} from '../api/schemas.js';

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  version: z.string(),
});

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    hint: z.string().optional(),
  }),
});

export const CreateSessionBodySchema = z.object({
  cwd: z.string().min(1).optional(),
  agent: z.string().min(1).optional(),
  model: ModelRefSchema.optional(),
  title: z.string().optional(),
});

export const AnswerQuestionBodySchema = z.object({
  answer: z.union([z.string(), z.array(z.string())]),
});

export const RewindBodySchema = z.object({
  messageId: z.string().min(1),
  files: z.boolean(),
  conversation: z.boolean(),
});

export const CompactBodySchema = z.object({
  focus: z.string().optional(),
});

export const CompactResponseSchema = z.object({
  action: z.enum(['none', 'pruned', 'summarised']),
});

export const SetModelBodySchema = z.object({
  model: ModelRefSchema,
});

export const SetAgentBodySchema = z.object({
  agent: z.string().min(1),
});

export const ProviderInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  configured: z.boolean(),
});

export const ModelInfoSchema = z.object({
  ref: ModelRefSchema,
  provider: z.string(),
  id: z.string(),
  name: z.string(),
  family: z.enum(['claude', 'gpt', 'gemini', 'llama', 'qwen', 'deepseek', 'other']),
  context: z.number(),
  maxOutput: z.number(),
  cost: z.object({
    input: z.number(),
    output: z.number(),
    cacheRead: z.number().optional(),
    cacheWrite: z.number().optional(),
  }),
  capabilities: z.object({
    tools: z.boolean(),
    vision: z.boolean(),
    reasoning: z.boolean(),
    promptCaching: z.boolean(),
    pdf: z.boolean(),
    webSearch: z.boolean(),
  }),
  preferredEditFormat: z.enum(['replace', 'patch']).optional(),
  releaseDate: z.string().optional(),
  deprecated: z.boolean().optional(),
  free: z.boolean().optional(),
});

export const AgentInfoSchema = z.object({
  name: z.string(),
  description: z.string(),
  mode: z.enum(['primary', 'subagent', 'all']),
  model: ModelRefSchema.optional(),
});

export const CommandInfoSchema = z.object({
  name: z.string(),
  description: z.string(),
  source: z.enum(['builtin', 'user', 'project']).optional(),
  argumentHint: z.string().optional(),
});

export const FilesResponseSchema = z.object({
  files: z.array(z.string()),
});

export const PatchConfigBodySchema = z.record(z.string(), z.unknown());

function toSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>;
  const { $schema: _s, ...rest } = json;
  return rest;
}

const jsonContent = (refName: string) => ({
  'application/json': { schema: { $ref: `#/components/schemas/${refName}` } },
});

const jsonArrayContent = (refName: string) => ({
  'application/json': { schema: { type: 'array', items: { $ref: `#/components/schemas/${refName}` } } },
});

const errorResponses = {
  '400': { description: 'Validation or request error', content: jsonContent('ErrorResponse') },
  '401': { description: 'Missing or invalid Bearer token', content: jsonContent('ErrorResponse') },
  '403': { description: 'Forbidden (Host header or permission)', content: jsonContent('ErrorResponse') },
  '429': { description: 'Rate limit exceeded', content: jsonContent('ErrorResponse') },
};

/** Generate the OpenAPI 3.1.0 specification from the server's Zod schemas. */
export function buildOpenApiSpec(version: string): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'SamCode Local Server API',
      version,
      description: 'HTTP + SSE API for driving the SamCode coding agent engine.',
    },
    security: [{ bearerAuth: [] }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
      },
      schemas: {
        HealthResponse: toSchema(HealthResponseSchema),
        ErrorResponse: toSchema(ErrorResponseSchema),
        SessionInfo: toSchema(SessionInfoSchema),
        SessionDetail: toSchema(SessionDetailSchema),
        CreateSessionBody: toSchema(CreateSessionBodySchema),
        UserInput: toSchema(UserInputSchema),
        TurnHandle: toSchema(TurnHandleSchema),
        PermissionAnswer: toSchema(PermissionAnswerSchema),
        AnswerQuestionBody: toSchema(AnswerQuestionBodySchema),
        RewindBody: toSchema(RewindBodySchema),
        CompactBody: toSchema(CompactBodySchema),
        CompactResponse: toSchema(CompactResponseSchema),
        SetModelBody: toSchema(SetModelBodySchema),
        SetAgentBody: toSchema(SetAgentBodySchema),
        ProviderInfo: toSchema(ProviderInfoSchema),
        ModelInfo: toSchema(ModelInfoSchema),
        AgentInfo: toSchema(AgentInfoSchema),
        CommandInfo: toSchema(CommandInfoSchema),
        McpServerStatus: toSchema(McpServerStatusSchema),
        ConfigScope: toSchema(ConfigScopeSchema),
        PatchConfigBody: toSchema(PatchConfigBodySchema),
        FilesResponse: toSchema(FilesResponseSchema),
      },
    },
    paths: {
      '/health': {
        get: {
          operationId: 'getHealth',
          summary: 'Server health and version',
          responses: {
            '200': { description: 'OK', content: jsonContent('HealthResponse') },
            ...errorResponses,
          },
        },
      },
      '/events': {
        get: {
          operationId: 'streamEvents',
          summary: 'Server-Sent Events stream of SamCodeEvent',
          parameters: [
            { name: 'sessionId', in: 'query', required: false, schema: { type: 'string' } },
            { name: 'types', in: 'query', required: false, schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'SSE stream (`event: <type>\\ndata: <json>\\n\\n`)',
              content: { 'text/event-stream': { schema: { type: 'string' } } },
            },
            ...errorResponses,
          },
        },
      },
      '/sessions': {
        post: {
          operationId: 'createSession',
          summary: 'Create a new session',
          requestBody: { required: false, content: jsonContent('CreateSessionBody') },
          responses: {
            '201': { description: 'Created', content: jsonContent('SessionInfo') },
            ...errorResponses,
          },
        },
        get: {
          operationId: 'listSessions',
          summary: 'List sessions',
          parameters: [
            { name: 'cwd', in: 'query', required: false, schema: { type: 'string' } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
          ],
          responses: {
            '200': { description: 'Session list', content: jsonArrayContent('SessionInfo') },
            ...errorResponses,
          },
        },
      },
      '/sessions/{id}': {
        get: {
          operationId: 'getSession',
          summary: 'Get session details and messages',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Session detail', content: jsonContent('SessionDetail') },
            '404': { description: 'Not found', content: jsonContent('ErrorResponse') },
            ...errorResponses,
          },
        },
        delete: {
          operationId: 'deleteSession',
          summary: 'Delete a session',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '204': { description: 'Deleted' },
            '404': { description: 'Not found', content: jsonContent('ErrorResponse') },
            ...errorResponses,
          },
        },
      },
      '/sessions/{id}/prompt': {
        post: {
          operationId: 'promptSession',
          summary: 'Start a turn on a session',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: jsonContent('UserInput') },
          responses: {
            '202': { description: 'Accepted', content: jsonContent('TurnHandle') },
            '409': { description: 'Turn already in progress', content: jsonContent('ErrorResponse') },
            ...errorResponses,
          },
        },
      },
      '/sessions/{id}/interrupt': {
        post: {
          operationId: 'interruptSession',
          summary: 'Interrupt an active turn',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '204': { description: 'Interrupted' }, ...errorResponses },
        },
      },
      '/permissions/{requestId}': {
        post: {
          operationId: 'answerPermission',
          summary: 'Answer a pending permission ask',
          parameters: [{ name: 'requestId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: jsonContent('PermissionAnswer') },
          responses: { '204': { description: 'Answered' }, ...errorResponses },
        },
      },
      '/questions/{requestId}': {
        post: {
          operationId: 'answerQuestion',
          summary: 'Answer a pending ask_user question',
          parameters: [{ name: 'requestId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: jsonContent('AnswerQuestionBody') },
          responses: { '204': { description: 'Answered' }, ...errorResponses },
        },
      },
      '/sessions/{id}/undo': {
        post: {
          operationId: 'undoSession',
          summary: 'Undo file changes from the last turn',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '204': { description: 'Undone' }, ...errorResponses },
        },
      },
      '/sessions/{id}/rewind': {
        post: {
          operationId: 'rewindSession',
          summary: 'Rewind files and/or conversation to a message',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: jsonContent('RewindBody') },
          responses: { '204': { description: 'Rewound' }, ...errorResponses },
        },
      },
      '/sessions/{id}/compact': {
        post: {
          operationId: 'compactSession',
          summary: 'Compact session history',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: false, content: jsonContent('CompactBody') },
          responses: {
            '200': { description: 'Compacted', content: jsonContent('CompactResponse') },
            ...errorResponses,
          },
        },
      },
      '/sessions/{id}/model': {
        put: {
          operationId: 'setSessionModel',
          summary: 'Switch the session model',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: jsonContent('SetModelBody') },
          responses: { '204': { description: 'Updated' }, ...errorResponses },
        },
      },
      '/sessions/{id}/agent': {
        put: {
          operationId: 'setSessionAgent',
          summary: 'Switch the session agent',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: jsonContent('SetAgentBody') },
          responses: { '204': { description: 'Updated' }, ...errorResponses },
        },
      },
      '/sessions/{id}/export': {
        get: {
          operationId: 'exportSession',
          summary: 'Export session as Markdown or JSON',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'format', in: 'query', required: false, schema: { type: 'string', enum: ['md', 'json'] } },
          ],
          responses: {
            '200': {
              description: 'Exported session',
              content: {
                'text/markdown': { schema: { type: 'string' } },
                'application/json': { schema: { type: 'string' } },
              },
            },
            ...errorResponses,
          },
        },
      },
      '/providers': {
        get: {
          operationId: 'listProviders',
          summary: 'List model providers',
          responses: {
            '200': { description: 'Providers', content: jsonArrayContent('ProviderInfo') },
            ...errorResponses,
          },
        },
      },
      '/models': {
        get: {
          operationId: 'listModels',
          summary: 'List available models',
          parameters: [{ name: 'provider', in: 'query', required: false, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Models', content: jsonArrayContent('ModelInfo') },
            ...errorResponses,
          },
        },
      },
      '/agents': {
        get: {
          operationId: 'listAgents',
          summary: 'List available agents',
          responses: {
            '200': { description: 'Agents', content: jsonArrayContent('AgentInfo') },
            ...errorResponses,
          },
        },
      },
      '/commands': {
        get: {
          operationId: 'listCommands',
          summary: 'List custom slash commands',
          responses: {
            '200': { description: 'Commands', content: jsonArrayContent('CommandInfo') },
            ...errorResponses,
          },
        },
      },
      '/mcp': {
        get: {
          operationId: 'mcpStatus',
          summary: 'Get MCP server statuses',
          responses: {
            '200': { description: 'MCP statuses', content: jsonArrayContent('McpServerStatus') },
            ...errorResponses,
          },
        },
      },
      '/config': {
        get: {
          operationId: 'getConfig',
          summary: 'Get merged resolved configuration',
          responses: {
            '200': { description: 'Resolved config', content: { 'application/json': { schema: { type: 'object' } } } },
            ...errorResponses,
          },
        },
        patch: {
          operationId: 'updateConfig',
          summary: 'Update configuration in a scope',
          parameters: [
            {
              name: 'scope',
              in: 'query',
              required: false,
              schema: { $ref: '#/components/schemas/ConfigScope' },
            },
          ],
          requestBody: { required: true, content: jsonContent('PatchConfigBody') },
          responses: { '204': { description: 'Updated' }, ...errorResponses },
        },
      },
      '/files': {
        get: {
          operationId: 'searchFiles',
          summary: 'Fuzzy file search for mention pickers',
          parameters: [
            { name: 'query', in: 'query', required: false, schema: { type: 'string' } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
          ],
          responses: {
            '200': { description: 'Matching files', content: jsonContent('FilesResponse') },
            ...errorResponses,
          },
        },
      },
      '/openapi.json': {
        get: {
          operationId: 'getOpenApi',
          summary: 'OpenAPI 3.1.0 specification',
          responses: {
            '200': { description: 'OpenAPI JSON', content: { 'application/json': { schema: { type: 'object' } } } },
            ...errorResponses,
          },
        },
      },
    },
  };
}

/** Scalar API reference HTML page served at `/docs` when `--dev` is enabled ([S14] §2). */
export function scalarDocsHtml(specUrl = '/openapi.json'): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>SamCode Server API Docs</title>
  </head>
  <body>
    <script id="api-reference" data-url="${specUrl}"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>
`;
}

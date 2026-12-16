/**
 * GENERATED FILE — DO NOT EDIT BY HAND.
 * Generated from the server OpenAPI 3.1.0 specification by `scripts/gen-sdk-types.ts`.
 */

export type HealthResponse = {
  ok: true;
  version: string;
};

export type ErrorResponse = {
  error: {
    code: string;
    message: string;
    hint?: string;
  };
};

export type SessionInfo = {
  id: string;
  title: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
  agent: string;
  model: string;
  status: 'active' | 'idle' | 'archived';
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    reasoning: number;
    costUsd: number;
  };
  parentId?: string;
};

export type SessionDetail = {
  id: string;
  title: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
  agent: string;
  model: string;
  status: 'active' | 'idle' | 'archived';
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    reasoning: number;
    costUsd: number;
  };
  parentId?: string;
  messages: {
    id: string;
    sessionId: string;
    role: 'user' | 'assistant' | 'system_note';
    createdAt: string;
    agent: string;
    model?: string;
    parts: (
      | {
          type: 'text';
          text: string;
          mention?: true;
        }
      | {
          type: 'reasoning';
          text: string;
          redacted?: boolean;
          providerMeta?: unknown;
        }
      | {
          type: 'file';
          path: string;
          mime: string;
          range?: [number, number];
        }
      | {
          type: 'image';
          data: string;
          mime: string;
        }
      | {
          type: 'tool_call';
          callId: string;
          tool: string;
          input: unknown;
          state: 'requested' | 'asking' | 'allowed' | 'denied' | 'running' | 'completed' | 'failed' | 'cancelled';
          output?: string;
          error?: string;
          meta?: {
            diff?: string;
            exitCode?: number;
            truncatedPath?: string;
          };
          attachments?: {
            type: 'image';
            data: string;
            mime: string;
          }[];
          startedAt?: string;
          endedAt?: string;
          checkpointId?: string;
        }
      | {
          type: 'compaction';
          summary: string;
          replacedMessageIds: string[];
        }
      | {
          type: 'step_start' | 'step_finish';
          usage?: {
            input: number;
            output: number;
            cacheRead: number;
            cacheWrite: number;
            reasoning: number;
            costUsd: number;
          };
        }
    )[];
    usage?: {
      input: number;
      output: number;
      cacheRead: number;
      cacheWrite: number;
      reasoning: number;
      costUsd: number;
    };
    finish?: 'stop' | 'length' | 'content-filter' | 'tool-calls' | 'error' | 'interrupted' | 'other';
  }[];
  turnState:
    | 'idle'
    | 'streaming'
    | 'tool_pending_permission'
    | 'tool_running'
    | 'done'
    | 'interrupted'
    | 'error'
    | 'budget_exceeded';
};

export type CreateSessionBody = {
  cwd?: string;
  agent?: string;
  model?: string;
  title?: string;
};

export type UserInput = {
  parts: (
    | {
        type: 'text';
        text: string;
        mention?: true;
      }
    | {
        type: 'file';
        path: string;
        mime: string;
        range?: [number, number];
      }
    | {
        type: 'image';
        data: string;
        mime: string;
      }
  )[];
  agent?: string;
  model?: string;
  queue?: boolean;
  reasoning?: 'off' | 'low' | 'medium' | 'high';
};

export type TurnHandle = {
  sessionId: string;
  turnId: string;
};

export type PermissionAnswer = {
  answer: 'once' | 'session' | 'project' | 'deny';
  pattern?: string;
  feedback?: string;
};

export type AnswerQuestionBody = {
  answer: string | string[];
};

export type RewindBody = {
  messageId: string;
  files: boolean;
  conversation: boolean;
};

export type CompactBody = {
  focus?: string;
};

export type CompactResponse = {
  action: 'none' | 'pruned' | 'summarised';
};

export type SetModelBody = {
  model: string;
};

export type SetAgentBody = {
  agent: string;
};

export type ProviderInfo = {
  id: string;
  name: string;
  configured: boolean;
};

export type ModelInfo = {
  ref: string;
  provider: string;
  id: string;
  name: string;
  family: 'claude' | 'gpt' | 'gemini' | 'llama' | 'qwen' | 'deepseek' | 'other';
  context: number;
  maxOutput: number;
  cost: {
    input: number;
    output: number;
    cacheRead?: number;
    cacheWrite?: number;
  };
  capabilities: {
    tools: boolean;
    vision: boolean;
    reasoning: boolean;
    promptCaching: boolean;
    pdf: boolean;
    webSearch: boolean;
  };
  preferredEditFormat?: 'replace' | 'patch';
  releaseDate?: string;
  deprecated?: boolean;
  free?: boolean;
};

export type AgentInfo = {
  name: string;
  description: string;
  mode: 'primary' | 'subagent' | 'all';
  model?: string;
};

export type CommandInfo = {
  name: string;
  description: string;
  source?: 'builtin' | 'user' | 'project';
  argumentHint?: string;
};

export type McpServerStatus = {
  name: string;
  state: 'disabled' | 'connecting' | 'connected' | 'needs_auth' | 'failed';
  error?: string;
};

export type ConfigScope = 'user' | 'project' | 'local';

export type PatchConfigBody = Record<string, unknown>;

export type FilesResponse = {
  files: string[];
};

export type OpenApiPath =
  | '/health'
  | '/events'
  | '/sessions'
  | '/sessions/{id}'
  | '/sessions/{id}/prompt'
  | '/sessions/{id}/interrupt'
  | '/permissions/{requestId}'
  | '/questions/{requestId}'
  | '/sessions/{id}/undo'
  | '/sessions/{id}/rewind'
  | '/sessions/{id}/compact'
  | '/sessions/{id}/model'
  | '/sessions/{id}/agent'
  | '/sessions/{id}/export'
  | '/providers'
  | '/models'
  | '/agents'
  | '/commands'
  | '/mcp'
  | '/config'
  | '/files'
  | '/openapi.json';

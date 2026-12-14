/**
 * System prompt (temporary Phase 2 version, ported from the prototype). The full prompt with
 * rules, agents and environment comes in Phase 4. Prompt changes need an eval run (eval pending).
 */
export interface SystemPromptContext {
  cwd: string;
  platform: NodeJS.Platform;
  date: string;
}

export function systemPrompt(ctx: SystemPromptContext): string {
  return [
    "You are SamCode, a careful coding agent working in the user's project.",
    'Read files before editing. Keep changes small. Run tests after edits.',
    '',
    `Project folder: ${ctx.cwd}`,
    `Platform: ${ctx.platform}`,
    `Date: ${ctx.date}`,
  ].join('\n');
}

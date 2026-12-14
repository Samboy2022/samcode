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
    // [S07] §8, [S04] S4.6 AC1 (eval pending).
    'For tasks with 3 or more steps, keep a plan with todo_write: exactly one item in_progress, mark items completed as soon as they are done.',
    "Use ask_user only when you cannot continue well without the user's decision.",
    '',
    `Project folder: ${ctx.cwd}`,
    `Platform: ${ctx.platform}`,
    `Date: ${ctx.date}`,
  ].join('\n');
}

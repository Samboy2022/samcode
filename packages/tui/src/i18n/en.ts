/**
 * English UI strings (NFR-10): every user-visible string of the TUI lives here, so a translation is
 * one more catalogue with the same keys. `{name}` placeholders are filled by `t()`.
 */
export const en = {
  'app.tagline': 'the open-source coding agent',
  'input.placeholder': 'Ask anything · / for commands',
  'input.busy': 'Working… esc to stop',
  'status.send': '⏎ send · esc stop · ctrl+c quit',
  'status.cost': '{cost} est.',
  'status.noModel': 'no model',
  'turn.interrupted': 'Interrupted.',
  'turn.budget': 'Stopped: the budget is used up.',
  'model.none': 'No model is set. Use /model to pick one, or start with -m provider/model-id.',
  'model.set': 'Model set to {model}',
  'model.title': 'Select a model',
  'model.filter': 'Type to filter · ↑↓ move · ⏎ select · esc close',
  'model.current': 'current',
  'model.empty': 'No models match "{filter}".',
  'model.loading': 'Loading models…',
  'model.free': 'free',
  'command.model.desc': 'Pick a model, or switch with /model provider/model-id',
  'command.new.desc': 'Start a new conversation',
  'command.help.desc': 'Show commands and keys',
  'command.quit.desc': 'Leave SamCode',
  'command.menu.keys': '↑↓ select · tab complete · ⏎ run · esc close',
  'command.menu.none': 'No command starts with /{query}',
  'command.unknown': 'Unknown command /{name}. Try /help',
  'command.help':
    'Commands:\n  /model           pick a model\n  /model <ref>     switch to provider/model-id\n  /new, /clear     start a new conversation\n  /help            this list\n  /quit, /exit     leave SamCode\nKeys: esc stops a running turn · ctrl+c twice quits',
  'command.cleared': 'Conversation cleared. New session {id}.',
  'command.later': '/{name} arrives in Build Plan Task {task}.',
  'permission.title': 'Allow {tool}?',
  'permission.once': 'Allow once',
  'permission.session': 'Allow for this session',
  'permission.project': 'Always allow in this project',
  'permission.deny': 'Deny',
  'permission.denyFeedback': 'Deny and tell the agent why',
  'permission.feedback': 'Tell the agent what to do instead, then ⏎:',
  'permission.keys': '1–5 or ↑↓ ⏎ · esc denies',
  'permission.pattern': 'Rule: {pattern}',
  'question.title': 'The agent asks:',
  'question.keys': 'Type an answer, ⏎ to send · esc skips',
  'quit.again': 'Press ctrl+c again to quit.',
  'trust.untrusted':
    'This folder is not trusted yet: project settings that can run code are off and project permission rules can only be stricter. The trust prompt arrives with the setup wizard (Task 4.10).',
  'fullscreen.later': 'ui.fullscreen is not available yet (inline mode is used).',
} as const;

export type MessageKey = keyof typeof en;

/** Look up a UI string and fill `{placeholders}`. */
export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

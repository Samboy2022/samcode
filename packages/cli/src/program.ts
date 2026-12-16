/**
 * The `samcode` command line ([S11] §5). Every command from the reference is registered now;
 * the ones not built yet print which Build Plan task delivers them and exit 1.
 */

import { SamCodeError } from '@samcode-code/core';
import { Command, CommanderError, Option } from 'commander';
import { agentCreate } from './commands/agent.js';
import { authList, authLogin, authLogout } from './commands/auth.js';
import { type ConfigCommandOptions, configEdit, configGet, configPath, configSet } from './commands/config.js';
import { doctorCommand } from './commands/doctor.js';
import { mcpAdd, mcpList, mcpRemove } from './commands/mcp.js';
import { modelsCommand } from './commands/models.js';
import { type RunOptions, runCommand } from './commands/run.js';
import { type ServeOptions, serveCommand } from './commands/serve.js';
import { sessionsDelete, sessionsExport, sessionsList } from './commands/sessions.js';
import { uninstallCommand } from './commands/uninstall.js';
import { upgradeCommand } from './commands/upgrade.js';
import { type CliContext, defaultContext } from './core.js';
import { NotImplementedError } from './errors.js';

export { NotImplementedError };

import { versionString } from './version.js';

export interface CliIO {
  /** Normal output (help, version). */
  out: (text: string) => void;
  /** Errors and "not implemented" notices. */
  err: (text: string) => void;
}

export interface ProgramHooks {
  /** Launches the interactive TUI (`commands/interactive.ts`). */
  launchTui: (opts: RootOptions) => Promise<void>;
  /** Env, cwd and fetch for commands; defaults to the real process. Tests inject their own. */
  context?: CliContext;
}

/** Thrown by a command to end with a specific exit code. */
export class CliExit extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
  }
}

async function exitWith(code: Promise<number>): Promise<void> {
  const c = await code;
  if (c !== 0) throw new CliExit(c);
}

export interface RootOptions {
  prompt: string[];
  continue?: boolean;
  resume?: string | boolean;
  model?: string;
  agent?: string;
  yolo?: boolean;
  plan?: boolean;
  config?: string;
  attach?: string;
  plain?: boolean;
  debug?: boolean;
}

const stub = (feature: string, task: string) => (): never => {
  throw new NotImplementedError(feature, task);
};

/** Root options the TUI cannot honour yet, with the task that adds them. */
const ROOT_OPTION_TASKS: [Exclude<keyof RootOptions, 'prompt'>, string, string][] = [['attach', '--attach', '7.1']];

/** Commander collector for repeatable options. */
const collect = (value: string, previous: string[]): string[] => [...previous, value];

export function buildProgram(io: CliIO, hooks: ProgramHooks): Command {
  const program = new Command();
  const context = (): CliContext => ({ warn: io.err, ...(hooks.context ?? defaultContext()) });

  program
    .name('samcode')
    .description('The open-source coding agent that works with any model.')
    .usage('[options] [prompt] | <command> [options]')
    .configureOutput({ writeOut: io.out, writeErr: io.err })
    .showHelpAfterError('(run `samcode --help` to see all commands and options)')
    .showSuggestionAfterError(true)
    // Root options (-m, -a…) only before a subcommand, so `samcode run -m x` reaches `run`.
    .enablePositionalOptions()
    .version(versionString(), '-v, --version', 'print the version and exit')
    .helpOption('-h, --help', 'show help')
    .argument('[prompt...]', 'start the TUI, optionally with a first prompt')
    .option('-c, --continue', 'continue the last session in this project')
    .option('-r, --resume [id]', 'resume a session (picker if no id)')
    .option('-m, --model <provider/model>', 'model for this run')
    .option('-a, --agent <name>', 'agent for this run')
    .option('--yolo', 'permission mode auto (refused in untrusted folders)')
    .option('--plan', 'start in the plan agent')
    .option('--config <file>', 'extra config layer')
    .option('--attach <url>', 'connect the TUI to a running samcode server')
    .option('--plain', 'screen-reader friendly output')
    .option('--debug', 'verbose logs')
    .action(async (prompt: string[], opts: Omit<RootOptions, 'prompt'>) => {
      for (const [key, flag, task] of ROOT_OPTION_TASKS) {
        if (opts[key] !== undefined) throw new NotImplementedError(flag, task);
      }
      await hooks.launchTui({ prompt, ...opts });
    });

  program
    .command('run')
    .description('run one prompt headless and exit (CI, scripts)')
    .argument('<prompt...>', 'the prompt')
    .addOption(new Option('--json', 'print the final result as JSON').conflicts('streamJson'))
    .option('--stream-json', 'stream events as JSON lines')
    .option('-m, --model <provider/model>', 'model for this run')
    .option('-a, --agent <name>', 'agent for this run')
    .option('--max-steps <n>', 'stop after n steps')
    .option('--max-cost <usd>', 'stop when the cost reaches this many US dollars')
    .addOption(new Option('--permission-default <answer>', 'answer for permission asks').choices(['allow', 'deny']))
    .option('--allow <rule>', 'allow rule for this run, e.g. "bash(npm test*)" (repeatable)', collect, [])
    .option('--deny <rule>', 'deny rule for this run, e.g. "bash(git push*)" (repeatable)', collect, [])
    .option('--continue', 'continue the last session in this project')
    .option('--session <id>', 'continue this session')
    .option('--quiet', 'print only the final answer')
    .action((words: string[], opts: RunOptions) => exitWith(runCommand(words, opts, context(), io)));

  program
    .command('serve')
    .description('start the core server (HTTP + SSE) without the TUI')
    .option('--port <port>', 'port to listen on', '4096')
    .option('--host <host>', 'host to bind', '127.0.0.1')
    .option('--allow-remote', 'allow binding to a non-local host')
    .option('--token <t>', 'bearer token (random if omitted)')
    .option('--cors <origin>', 'allow CORS requests from this origin')
    .option('--dev', 'serve interactive Scalar API docs at /docs')
    .option('-m, --model <provider/model>', 'default model for new sessions')
    .action((opts: ServeOptions) => exitWith(serveCommand(opts, context(), io)));

  const auth = program.command('auth').description('manage provider credentials');
  const authActions = { login: authLogin, logout: authLogout, list: authList } as const;
  const authHelp = {
    login: 'verify an API key (or log in with the browser for OpenRouter) and save it',
    logout: 'remove a saved key',
    list: 'show which providers have a key and where it comes from (never the key)',
  } as const;
  for (const sub of ['login', 'logout', 'list'] as const) {
    auth
      .command(sub)
      .description(authHelp[sub])
      .argument('[provider]', 'provider id, e.g. openrouter')
      .action((provider: string | undefined) => exitWith(authActions[sub](provider, context(), io.out)));
  }

  program
    .command('models')
    .description('list models and prices')
    .argument('[provider]', 'only this provider')
    .option('--refresh', 'refresh the catalogue from the network')
    .option('--json', 'print JSON')
    .action((provider: string | undefined, opts: { refresh?: boolean; json?: boolean }) =>
      exitWith(modelsCommand(provider, opts, context(), io.out)),
    );

  const mcp = program.command('mcp').description('manage MCP servers');
  mcp
    .command('add')
    .description('add an MCP server: `add <name> -- <command…>` or `add <name> --url <url>`')
    .argument('<name>', 'server name')
    .argument('[command...]', 'command to start a stdio server (after --)')
    .option('--url <url>', 'Streamable HTTP server URL')
    .addOption(new Option('--scope <scope>', 'config scope').choices(['user', 'project']).default('user'))
    .action((name: string, command: string[], opts: { url?: string; scope?: 'user' | 'project' }) =>
      exitWith(mcpAdd(name, command, opts, context(), io)),
    );
  mcp
    .command('list')
    .description('list MCP servers')
    .option('--json', 'print JSON')
    .action((opts: { json?: boolean }) => exitWith(mcpList(opts, context(), io)));
  mcp
    .command('remove')
    .description('remove an MCP server')
    .argument('<name>', 'server name')
    .addOption(new Option('--scope <scope>', 'config scope').choices(['user', 'project']).default('user'))
    .action((name: string, opts: { scope?: 'user' | 'project' }) => exitWith(mcpRemove(name, opts, context(), io)));
  mcp.command('auth').description('authenticate an MCP server').argument('<name>').action(stub('mcp auth', '9.10'));

  const config = program.command('config').description('read and edit configuration');
  const scope = (what: string) =>
    new Option('--scope <scope>', `config file: user, project or local (${what})`).choices([
      'user',
      'project',
      'local',
    ]);
  config
    .command('get')
    .argument('[key]', 'dotted key, e.g. ui.diffStyle (all keys if left out)')
    .description('print a config value')
    .addOption(scope('default: the merged config'))
    .action((key: string | undefined, opts: ConfigCommandOptions) => exitWith(configGet(key, opts, context(), io)));
  config
    .command('set')
    .argument('<key>', 'dotted key, e.g. ui.diffStyle')
    .argument('<value>', 'JSON value or plain string')
    .description('set a config value')
    .addOption(scope('default: user'))
    .action((key: string, value: string, opts: ConfigCommandOptions) =>
      exitWith(configSet(key, value, opts, context(), io)),
    );
  config
    .command('edit')
    .description('open the config file in $EDITOR')
    .addOption(scope('default: user'))
    .action((opts: ConfigCommandOptions) => exitWith(configEdit(opts, context(), io)));
  config
    .command('path')
    .description('print the config file path (every config file if no --scope)')
    .addOption(scope('default: every file'))
    .action((opts: ConfigCommandOptions) => exitWith(configPath(opts, context(), io)));

  const agent = program.command('agent').description('manage custom agents');
  agent
    .command('create')
    .description('draft a new custom agent Markdown file using the current model')
    .option('--name <name>', 'agent name')
    .option('--purpose <text>', 'what this agent should do')
    .addOption(
      new Option('--scope <scope>', 'where to save: project or user').choices(['project', 'user']).default('project'),
    )
    .option('-m, --model <provider/model>', 'model used to draft the agent')
    .action((opts: { name?: string; purpose?: string; scope?: 'user' | 'project'; model?: string }) =>
      exitWith(agentCreate(opts, context(), io)),
    );

  const sessions = program.command('sessions').description('manage saved sessions');
  sessions
    .command('list')
    .description('list sessions')
    .option('--json', 'print JSON')
    .action((opts: { json?: boolean }) => exitWith(sessionsList(opts, context(), io)));
  sessions
    .command('export')
    .argument('<id>', 'session id')
    .description('export a session')
    .addOption(new Option('-f, --format <format>', 'export format').choices(['md', 'json']).default('md'))
    .option('-o, --out <path>', 'write to file instead of stdout')
    .action((id: string, opts: { format?: 'md' | 'json'; out?: string }) =>
      exitWith(sessionsExport(id, opts, context(), io)),
    );
  sessions
    .command('delete')
    .argument('<id>', 'session id')
    .description('delete a session')
    .action((id: string) => exitWith(sessionsDelete(id, context(), io)));

  program
    .command('export')
    .argument('<id>', 'session id')
    .description('export a session as Markdown or JSON')
    .addOption(new Option('-f, --format <format>', 'export format').choices(['md', 'json']).default('md'))
    .option('-o, --out <path>', 'write to file instead of stdout')
    .action((id: string, opts: { format?: 'md' | 'json'; out?: string }) =>
      exitWith(sessionsExport(id, opts, context(), io)),
    );

  program
    .command('doctor')
    .description('check your setup and print a report')
    .action(() => exitWith(doctorCommand(context(), io)));
  program
    .command('upgrade')
    .description('upgrade samcode')
    .addOption(new Option('--channel <channel>', 'release channel').choices(['stable', 'beta', 'nightly']))
    .action((opts: { channel?: 'stable' | 'beta' | 'nightly' }) => exitWith(upgradeCommand(opts, context(), io)));
  program
    .command('uninstall')
    .description('remove samcode')
    .option('--keep-data', 'keep sessions and config')
    .action((opts: { keepData?: boolean }) => exitWith(uninstallCommand(opts, context(), io)));

  return program;
}

/** Runs the CLI and returns the process exit code. */
export async function main(argv: string[], io: CliIO, hooks: ProgramHooks): Promise<number> {
  const program = buildProgram(io, hooks);
  program.exitOverride();
  for (const cmd of program.commands) {
    cmd.exitOverride();
    for (const sub of cmd.commands) sub.exitOverride();
  }
  try {
    await program.parseAsync(argv, { from: 'user' });
    return 0;
  } catch (error) {
    if (error instanceof CliExit) return error.code;
    if (error instanceof SamCodeError) {
      io.err(`error: ${error.message}\n${error.hint}\n`);
      return 1;
    }
    if (error instanceof NotImplementedError) {
      io.err(`${error.message}\n`);
      return 1;
    }
    // CommanderError: --help / --version end with exitCode 0, parse errors (unknown option…) with 1.
    if (error instanceof CommanderError) return error.exitCode === 0 ? 0 : 1;
    throw error;
  }
}

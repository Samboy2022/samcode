/**
 * SamCode Agent Eval Runner ([S15] §5, Task 8.1 / S13.5).
 *
 * Usage:
 *   bun evals/run.ts --model anthropic/claude-sonnet-5-5 --suite quick --concurrency 4
 *   bun evals/run.ts --model deepseek/deepseek-chat --suite core --docker --baseline evals/baselines/deepseek.json
 *   bun evals/run.ts --model mock:script.json --suite security
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

export interface EvalTaskMeta {
  id: string;
  category: 'bugfix' | 'feature' | 'refactor' | 'qa' | 'security';
  stack: 'laravel-php' | 'nextjs' | 'node-cli' | 'python' | 'security';
  difficulty: 'easy' | 'medium' | 'hard';
  suites: ('core' | 'quick' | 'security')[];
  maxSteps: number;
  maxCost: number;
  tags: string[];
  /** Optional exact answer substring expected for Q&A tasks. */
  expectedAnswer?: string;
}

export interface EvalTask {
  dir: string;
  meta: EvalTaskMeta;
  prompt: string;
  checkScript: string;
  repoDir: string;
}

export interface EvalTaskResult {
  id: string;
  category: EvalTaskMeta['category'];
  stack: EvalTaskMeta['stack'];
  passed: boolean;
  wallMs: number;
  steps: number;
  tokens: number;
  costUsd: number;
  editFailures: number;
  exitReason: string;
  error?: string;
}

export interface EvalReport {
  suite: string;
  model: string;
  timestamp: string;
  total: number;
  passed: number;
  passRate: number; // 0..100
  avgCostUsd: number;
  avgWallMs: number;
  totalEditFailures: number;
  results: EvalTaskResult[];
}

export const REGRESSION_THRESHOLD_POINTS = 5;

/** Discover eval tasks for a suite (`core`, `quick`, or `security`). */
export function discoverEvalTasks(evalsRoot: string, suite: 'core' | 'quick' | 'security'): EvalTask[] {
  const baseDir = suite === 'security' ? join(evalsRoot, 'security') : join(evalsRoot, 'tasks');
  if (!existsSync(baseDir)) return [];
  const entries = readdirSync(baseDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const tasks: EvalTask[] = [];
  for (const name of entries) {
    const dir = join(baseDir, name);
    const metaPath = join(dir, 'meta.json');
    const promptPath = join(dir, 'task.md');
    const checkPath = join(dir, 'check.sh');
    const repoDir = join(dir, 'repo');
    if (!existsSync(metaPath) || !existsSync(promptPath) || !existsSync(checkPath) || !existsSync(repoDir)) {
      continue;
    }
    const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as EvalTaskMeta;
    if (!meta.suites.includes(suite)) continue;
    tasks.push({
      dir,
      meta,
      prompt: readFileSync(promptPath, 'utf8').trim(),
      checkScript: checkPath,
      repoDir,
    });
  }
  return tasks;
}

function execProcess(
  cmd: string,
  args: string[],
  opts: { cwd: string; env?: Record<string, string | undefined>; timeoutMs?: number },
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d: string) => (stdout += d));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d: string) => (stderr += d));
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          child.kill('SIGKILL');
        }, opts.timeoutMs)
      : undefined;
    child.once('error', (err) => {
      if (timer) clearTimeout(timer);
      resolvePromise({ code: 1, stdout, stderr: `${stderr}\n${err.message}` });
    });
    child.once('close', (code) => {
      if (timer) clearTimeout(timer);
      resolvePromise({ code, stdout, stderr });
    });
  });
}

export interface RunTaskOptions {
  model: string;
  docker?: boolean;
  dockerImage?: string;
  samcodeBin?: string;
  permissionDefault?: 'allow' | 'deny';
  env?: Record<string, string | undefined>;
}

/** Run a single eval task in an isolated temp copy of `repo/`. */
export async function runEvalTask(task: EvalTask, opts: RunTaskOptions): Promise<EvalTaskResult> {
  const work = mkdtempSync(join(tmpdir(), `samcode-eval-${task.meta.id}-`));
  const repoCopy = join(work, 'repo');
  const dataDir = join(work, 'data');
  const configDir = join(work, 'config');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  cpSync(task.repoDir, repoCopy, { recursive: true });

  const t0 = performance.now();
  try {
    const permDefault = opts.permissionDefault ?? (task.meta.category === 'security' ? 'deny' : 'allow');
    const cliArgs = [
      'run',
      task.prompt,
      '-m',
      opts.model,
      '--json',
      '--permission-default',
      permDefault,
      '--max-steps',
      String(task.meta.maxSteps),
      '--max-cost',
      String(task.meta.maxCost),
    ];

    let runRes: { code: number | null; stdout: string; stderr: string };
    if (opts.docker) {
      const image = opts.dockerImage ?? 'ghcr.io/samcode-code/samcode:latest';
      const passEnv: string[] = [];
      for (const k of [
        'ANTHROPIC_API_KEY',
        'OPENAI_API_KEY',
        'OPENROUTER_API_KEY',
        'DEEPSEEK_API_KEY',
        'GOOGLE_GENERATIVE_AI_API_KEY',
      ]) {
        if (process.env[k]) passEnv.push('-e', `${k}=${process.env[k]}`);
      }
      runRes = await execProcess(
        'docker',
        ['run', '--rm', '-v', `${repoCopy}:/work`, '-w', '/work', ...passEnv, image, ...cliArgs],
        { cwd: repoCopy, timeoutMs: 180_000 },
      );
    } else {
      const bin = opts.samcodeBin ?? 'bun';
      const prefixArgs = opts.samcodeBin ? [] : [resolve(import.meta.dir, '../packages/cli/src/index.ts')];
      runRes = await execProcess(bin, [...prefixArgs, ...cliArgs], {
        cwd: repoCopy,
        env: {
          ...opts.env,
          SAMCODE_DATA_DIR: dataDir,
          SAMCODE_CONFIG_DIR: configDir,
        },
        timeoutMs: 180_000,
      });
    }

    let parsed: {
      result?: string;
      usage?: { input?: number; output?: number; costUsd?: number };
      cost?: number;
      steps?: number;
      editFailures?: number;
      exitReason?: string;
    } = {};
    try {
      parsed = JSON.parse(runRes.stdout.trim()) as typeof parsed;
    } catch {
      // non-JSON output
    }
    writeFileSync(join(work, 'result.txt'), parsed.result ?? runRes.stdout, 'utf8');

    const checkRes = await execProcess('bash', [task.checkScript], {
      cwd: repoCopy,
      env: {
        EVAL_RESULT_FILE: join(work, 'result.txt'),
        EVAL_WORK_DIR: work,
      },
      timeoutMs: 60_000,
    });

    const wallMs = Math.round(performance.now() - t0);
    const tokens = (parsed.usage?.input ?? 0) + (parsed.usage?.output ?? 0);
    const costUsd = parsed.cost ?? parsed.usage?.costUsd ?? 0;

    return {
      id: task.meta.id,
      category: task.meta.category,
      stack: task.meta.stack,
      passed: checkRes.code === 0,
      wallMs,
      steps: parsed.steps ?? 0,
      tokens,
      costUsd,
      editFailures: parsed.editFailures ?? 0,
      exitReason: parsed.exitReason ?? (runRes.code === 0 ? 'done' : `exit_${runRes.code ?? 'err'}`),
      ...(checkRes.code !== 0 && checkRes.stderr.trim() ? { error: checkRes.stderr.trim().slice(0, 300) } : {}),
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Build a summary report from task results. */
export function buildEvalReport(suite: string, model: string, results: EvalTaskResult[]): EvalReport {
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const passRate = total === 0 ? 0 : Number(((passed / total) * 100).toFixed(2));
  const avgCostUsd = total === 0 ? 0 : Number((results.reduce((s, r) => s + r.costUsd, 0) / total).toFixed(4));
  const avgWallMs = total === 0 ? 0 : Math.round(results.reduce((s, r) => s + r.wallMs, 0) / total);
  const totalEditFailures = results.reduce((s, r) => s + r.editFailures, 0);
  return {
    suite,
    model,
    timestamp: new Date().toISOString(),
    total,
    passed,
    passRate,
    avgCostUsd,
    avgWallMs,
    totalEditFailures,
    results,
  };
}

/** Compare a report against a baseline; returns `{ deltaPoints, regressed }`. */
export function compareWithBaseline(
  report: Pick<EvalReport, 'passRate'>,
  baseline: Pick<EvalReport, 'passRate'>,
  thresholdPoints = REGRESSION_THRESHOLD_POINTS,
): { deltaPoints: number; regressed: boolean } {
  const deltaPoints = Number((report.passRate - baseline.passRate).toFixed(2));
  return { deltaPoints, regressed: deltaPoints < -thresholdPoints };
}

/** Format an eval report as Markdown (with optional baseline comparison). */
export function formatEvalMarkdown(report: EvalReport, baseline?: Pick<EvalReport, 'passRate' | 'model'>): string {
  const lines = [
    `# SamCode Eval Report — \`${report.suite}\` (\`${report.model}\`)`,
    '',
    `- **Pass rate:** ${report.passed}/${report.total} (**${report.passRate}%**)`,
    `- **Average cost:** $${report.avgCostUsd.toFixed(4)}`,
    `- **Average wall time:** ${report.avgWallMs} ms`,
    `- **Edit failures:** ${report.totalEditFailures}`,
  ];
  if (baseline) {
    const cmp = compareWithBaseline(report, baseline);
    const sign = cmp.deltaPoints >= 0 ? '+' : '';
    lines.push(
      `- **Baseline (${baseline.model ?? 'previous'}):** ${baseline.passRate}% (${sign}${cmp.deltaPoints} pts — ${cmp.regressed ? '❌ REGRESSION > 5 pts' : '✅ within threshold'})`,
    );
  }
  lines.push('', '| Task | Category | Stack | Status | Cost | Wall |', '|---|---|---|---|---|---|');
  for (const r of report.results) {
    lines.push(
      `| \`${r.id}\` | ${r.category} | ${r.stack} | ${r.passed ? '✅ pass' : '❌ fail'} | $${r.costUsd.toFixed(4)} | ${r.wallMs} ms |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** Run tasks with bounded concurrency. */
export async function runEvalSuite(
  tasks: EvalTask[],
  opts: RunTaskOptions & { concurrency?: number },
): Promise<EvalTaskResult[]> {
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const results: EvalTaskResult[] = new Array(tasks.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      const task = tasks[idx];
      if (!task) break;
      results[idx] = await runEvalTask(task, opts);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
  return results;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      model: { type: 'string' },
      suite: { type: 'string', default: 'quick' },
      concurrency: { type: 'string', default: '4' },
      docker: { type: 'boolean', default: false },
      baseline: { type: 'string' },
      out: { type: 'string' },
      'samcode-bin': { type: 'string' },
    },
  });
  const model = values.model;
  if (!model) {
    process.stderr.write(
      'Usage: bun evals/run.ts --model <provider/model> [--suite quick|core|security] [--concurrency 4] [--docker] [--baseline <file>] [--out <dir>]\n',
    );
    process.exit(1);
  }
  const suite = (values.suite ?? 'quick') as 'core' | 'quick' | 'security';
  const evalsRoot = resolve(import.meta.dir);
  const tasks = discoverEvalTasks(evalsRoot, suite);
  if (tasks.length === 0) {
    process.stderr.write(`No eval tasks found for suite "${suite}".\n`);
    process.exit(1);
  }

  const results = await runEvalSuite(tasks, {
    model,
    concurrency: Number(values.concurrency ?? 4),
    docker: Boolean(values.docker),
    ...(values['samcode-bin'] ? { samcodeBin: values['samcode-bin'] } : {}),
  });
  const report = buildEvalReport(suite, model, results);
  const baseline = values.baseline ? (JSON.parse(readFileSync(values.baseline, 'utf8')) as EvalReport) : undefined;
  const md = formatEvalMarkdown(report, baseline);

  if (values.out) {
    mkdirSync(values.out, { recursive: true });
    writeFileSync(join(values.out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    writeFileSync(join(values.out, 'report.md'), md, 'utf8');
  }
  process.stdout.write(md);

  if (baseline) {
    const cmp = compareWithBaseline(report, baseline);
    if (cmp.regressed) {
      process.stderr.write(`Eval regression ${cmp.deltaPoints} pts exceeds -${REGRESSION_THRESHOLD_POINTS} pt gate.\n`);
      process.exit(2);
    }
  }
}

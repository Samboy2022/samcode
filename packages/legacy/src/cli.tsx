#!/usr/bin/env node
import React, { useRef, useState } from 'react';
import { render, Box, Static, Text, useInput } from 'ink';
import TextInput from 'ink-text-input';
import Spinner from 'ink-spinner';
import type Anthropic from '@anthropic-ai/sdk';
import { runAgent, PROVIDER, type Approval, type DiffLine } from './agent.js';
import { renderMarkdown, highlightLine, languageFor, diffWidth } from './markdown.js';
import { ANTHROPIC_PRESETS, OPENROUTER_PRESETS, initialModel, saveModel } from './config.js';

const PRESETS = PROVIDER === 'OpenRouter' ? OPENROUTER_PRESETS : ANTHROPIC_PRESETS;

type Line =
  | { kind: 'header' }
  | { kind: 'user' | 'ai' | 'tool' | 'error' | 'ok' | 'info'; text: string; diff?: DiffLine[]; path?: string };

const MAX_DIFF_LINES = 80;
const HELP = [
  '/model          pick a model from the list',
  '/model <id>     use any model ID (e.g. deepseek/deepseek-chat)',
  '/clear          start a fresh conversation',
  '/help           show this help',
].join('\n');

function Diff({ lines, path }: { lines: DiffLine[]; path?: string }) {
  const shown = lines.slice(0, MAX_DIFF_LINES);
  const lang = languageFor(path);
  const w = diffWidth();
  return (
    <Box flexDirection="column" marginY={1}>
      {shown.map((l, i) => {
        if (l.kind === 'hunk') return <Text key={i} color="cyan" dimColor>{l.text}</Text>;
        const code = highlightLine(l.text.padEnd(w), lang);
        if (l.kind === 'add') return <Text key={i} backgroundColor="#0e3b1a"><Text color="green">+ </Text>{code}</Text>;
        if (l.kind === 'del') return <Text key={i} backgroundColor="#4a1219"><Text color="red">- </Text>{code}</Text>;
        return <Text key={i} dimColor>  {code}</Text>;
      })}
      {lines.length > shown.length && <Text dimColor>… {lines.length - shown.length} more lines</Text>}
      {lines.length === 0 && <Text dimColor>(no changes)</Text>}
    </Box>
  );
}

function LineView({ line }: { line: Line }) {
  if (line.kind === 'header') return (
    <Box borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold color="cyan">✻ SamCode</Text>
      <Text dimColor>  · your coding agent · {process.cwd()}</Text>
    </Box>
  );
  return (
    <Box marginTop={1} flexDirection="column">
      {line.kind === 'user' && <Text color="gray">› {line.text}</Text>}
      {line.kind === 'ai' && <Text>{renderMarkdown(line.text)}</Text>}
      {line.kind === 'tool' && <Text color="yellow">⏺ {line.text}</Text>}
      {line.kind === 'ok' && <Text color="green">✓ {line.text}</Text>}
      {line.kind === 'info' && <Text color="cyan">{line.text}</Text>}
      {line.kind === 'error' && <Text color="red">✗ {line.text}</Text>}
      {line.diff && <Diff lines={line.diff} path={line.path} />}
    </Box>
  );
}

function ModelPicker({ current, onPick }: { current: string; onPick: (id: string | null) => void }) {
  const [i, setI] = useState(Math.max(0, PRESETS.findIndex((p) => p.id === current)));
  useInput((_, key) => {
    if (key.upArrow) setI((n) => (n - 1 + PRESETS.length) % PRESETS.length);
    if (key.downArrow) setI((n) => (n + 1) % PRESETS.length);
    if (key.return) onPick(PRESETS[i].id);
    if (key.escape) onPick(null);
  });
  return (
    <Box marginTop={1} flexDirection="column" borderStyle="round" borderColor="magenta" paddingX={1}>
      <Text bold color="magenta">Select a model</Text>
      <Text dimColor>↑/↓ move · Enter choose · Esc cancel · $ per 1M tokens in / out</Text>
      <Box flexDirection="column" marginY={1}>
        {PRESETS.map((p, n) => (
          <Text key={p.id} color={n === i ? 'magenta' : undefined}>
            {n === i ? '❯ ' : '  '}{p.label.padEnd(24)}<Text dimColor>{p.price}</Text>{p.id === current ? <Text color="green">  ✓ current</Text> : null}
          </Text>
        ))}
      </Box>
      <Text dimColor>ID: {PRESETS[i].id}</Text>
      <Text dimColor>Any other model: /model &lt;id&gt;</Text>
    </Box>
  );
}

function App() {
  // Finished lines go in <Static> (printed once); only the streaming text re-renders.
  const [done, setDone] = useState<Line[]>([{ kind: 'header' }]);
  const [live, setLive] = useState('');
  const liveRef = useRef('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [model, setModel] = useState(() => initialModel(PROVIDER));
  const [ask, setAsk] = useState<(Approval & { resolve: (ok: boolean) => void }) | null>(null);
  const history = useRef<Anthropic.MessageParam[]>([]);

  const add = (l: Line) => setDone((prev) => [...prev, l]);
  const flush = () => {
    const text = liveRef.current.trim();
    liveRef.current = '';
    setLive('');
    if (text) add({ kind: 'ai', text });
  };
  const switchModel = (id: string) => {
    setModel(id);
    saveModel(PROVIDER, id);
    add({ kind: 'ok', text: `Model set to ${id}` });
  };

  useInput((ch) => {
    if (!ask || (ch !== 'y' && ch !== 'n')) return;
    const ok = ch === 'y';
    add(ok
      ? { kind: 'ok', text: ask.diff ? `Applied: ${ask.title}` : ask.title, diff: ask.diff, path: ask.path }
      : { kind: 'error', text: `Rejected: ${ask.title}` });
    ask.resolve(ok);
    setAsk(null);
  });

  const runCommand = (value: string) => {
    const [cmd, ...rest] = value.trim().split(/\s+/);
    const arg = rest.join(' ');
    if (cmd === '/model') { if (arg) switchModel(arg); else setPicking(true); }
    else if (cmd === '/clear') { history.current = []; add({ kind: 'info', text: 'Conversation cleared.' }); }
    else if (cmd === '/help') add({ kind: 'info', text: HELP });
    else add({ kind: 'error', text: `Unknown command ${cmd}. Try /help` });
  };

  const submit = async (value: string) => {
    if (!value.trim()) return;
    setInput('');
    if (value.trim().startsWith('/')) return runCommand(value);
    add({ kind: 'user', text: value }); setBusy(true);
    history.current.push({ role: 'user', content: value });
    try {
      await runAgent(history.current, model,
        (e) => {
          if (e.type === 'text') { liveRef.current += e.text; setLive(liveRef.current); return; }
          flush();
          add({ kind: 'tool', text: `${e.name} ${e.detail}` });
        },
        (a) => new Promise((resolve) => { flush(); setAsk({ ...a, resolve }); }));
    } catch (err: any) {
      add({ kind: 'error', text: err.message });
      if (err.status === 429) add({ kind: 'info', text: 'This model is rate-limited (common for free models). Try again shortly or /model to switch.' });
    }
    flush();
    setBusy(false);
  };

  return (
    <Box flexDirection="column" paddingX={1}>
      <Static items={done}>{(l, i) => <LineView key={i} line={l} />}</Static>

      {live && <Box marginTop={1}><Text>{renderMarkdown(live)}</Text></Box>}

      {ask && (
        <Box marginTop={1} flexDirection="column" borderStyle="round" borderColor="yellow" paddingX={1}>
          <Text bold color="yellow">{ask.title}</Text>
          {ask.diff && <Diff lines={ask.diff} path={ask.path} />}
          <Text>{ask.diff ? 'Apply this edit?' : 'Allow this command?'}  <Text bold>[y/n]</Text></Text>
        </Box>
      )}
      {busy && !ask && !live && <Box marginTop={1}><Text color="cyan"><Spinner type="dots" /> Thinking…</Text></Box>}
      {picking && <ModelPicker current={model} onPick={(id) => { setPicking(false); if (id && id !== model) switchModel(id); }} />}
      {!busy && !picking && (
        <Box marginTop={1} borderStyle="round" borderColor="gray" paddingX={1}>
          <Text color="cyan">› </Text>
          <TextInput value={input} onChange={setInput} onSubmit={submit} placeholder="Ask me to build something… (/help for commands)" />
        </Box>
      )}
      <Box paddingX={1}>
        <Text dimColor>{model} · {PROVIDER} · /model to switch</Text>
      </Box>
    </Box>
  );
}

render(<App />);

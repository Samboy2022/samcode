/**
 * Prompt input ([S03] §6 `InputBox`, [S04] S6.4): multi-line (Shift/Alt+Enter, `\`+Enter), the
 * placeholder from [S11] §2, history on ↑/↓ (persisted by the host) and Ctrl+R search, Ctrl+G opens
 * `$EDITOR`, `/` command menu, `@` file menu, `!` shell mode (border turns amber), image chips for
 * `@image.png` (a dropped image path becomes a mention), queued messages while the agent works, and
 * Esc Esc to clear.
 */
import { Box, type Key, Text, useStdin } from 'ink';
import { useEffect, useRef, useState } from 'react';
import { type SlashCommand, suggestCommands } from '../commands/registry.js';
import { t } from '../i18n/en.js';
import { editInEditor, editorCommand } from '../input/editor.js';
import { pushHistory, searchHistory } from '../input/history.js';
import { imageMentions, insertMention, mentionAt, pastedImagePath, rankFiles } from '../input/mentions.js';
import type { InputHistoryStore } from '../input/services.js';
import { useTheme } from '../theme/context.js';
import { CommandMenu } from './CommandMenu.js';
import { FileMenu } from './FileMenu.js';
import { split } from './text-buffer.js';
import { useTextInput } from './use-text-input.js';

const DOUBLE_ESC_MS = 600;

/** Run a state update from a key handler and report the key as handled. */
function handled(f: () => unknown): true {
  f();
  return true;
}

export interface InputBoxProps {
  isActive: boolean;
  busy: boolean;
  width: number;
  onSubmit: (text: string) => void;
  onKey?: (input: string, key: Key, empty: boolean) => boolean | undefined;
  /** Slash commands for the `/` menu; no menu without them. */
  commands?: readonly SlashCommand[];
  /** Told when a menu opens or closes (Esc closes it instead of stopping the turn). */
  onMenuChange?: (open: boolean) => void;
  history?: InputHistoryStore;
  /** Project files for `@` (loaded on the first `@`). */
  listFiles?: () => Promise<string[]>;
  /** Messages waiting for the next step boundary. */
  queued?: readonly string[];
  /** Text to put back into the input (queued messages a turn did not take); `seq` changes each time. */
  restore?: { text: string; seq: number };
  onNote?: (text: string, tone?: 'info' | 'warning' | 'error') => void;
}

export function InputBox(props: InputBoxProps) {
  const { theme, glyphs, plain } = useTheme();
  const c = theme.color;
  const { setRawMode, isRawModeSupported } = useStdin();
  const history = useRef<string[]>([]);
  const pos = useRef(0);
  const lastEsc = useRef(0);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [search, setSearch] = useState<{ query: string; index: number } | undefined>();
  const [files, setFiles] = useState<string[] | undefined>();
  const filesRequested = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: load persisted history once
  useEffect(() => {
    props.history?.load().then(
      (h) => {
        history.current = [...h, ...history.current];
        pos.current = history.current.length;
      },
      () => undefined,
    );
  }, []);

  // Assigned below once the buffer exists; read by the key handlers of the same render.
  let menu: SlashCommand[] | undefined;
  let fileList: string[] | undefined;
  let mention: { start: number; query: string } | undefined;

  const remember = (text: string) => {
    history.current = pushHistory(history.current, text);
    pos.current = history.current.length;
    void props.history?.append(text).catch(() => undefined);
  };

  const { buffer, setText, setBuffer } = useTextInput({
    isActive: props.isActive,
    onPaste: (text) => {
      const image = pastedImagePath(text);
      return image ? `@${/\s/.test(image) ? `"${image}"` : image} ` : text;
    },
    onSubmit: (raw) => {
      if (search) return;
      const pickFile = fileList?.[selected];
      if (mention && pickFile) return setBuffer(insertMention(buffer, mention.start, pickFile));
      // ⏎ on the menu runs the highlighted command.
      const pick = menu?.[selected];
      const text = pick ? `/${pick.name}` : raw;
      if (text.trim() === '') return;
      remember(text);
      setText('');
      props.onSubmit(text);
    },
    onKey: (input, key) => {
      if (search) return searchKey(input, key);
      if (key.ctrl && input === 'r') {
        const index = searchHistory(history.current, '');
        setSearch({ query: '', index });
        return true;
      }
      if (key.ctrl && input === 'g') return openEditor();
      const m = mention;
      if (fileList && m) {
        const n = fileList.length;
        const pick = fileList[selected];
        if (key.escape) return handled(() => setDismissed(true));
        if (key.upArrow && n > 0) return handled(() => setSelected((s) => (s + n - 1) % n));
        if (key.downArrow && n > 0) return handled(() => setSelected((s) => (s + 1) % n));
        if (key.tab && pick) return handled(() => setBuffer(insertMention(buffer, m.start, pick)));
      }
      if (menu) {
        const n = menu.length;
        const pick = menu[selected];
        if (key.escape) return handled(() => setDismissed(true));
        if (key.upArrow && n > 0) return handled(() => setSelected((s) => (s + n - 1) % n));
        if (key.downArrow && n > 0) return handled(() => setSelected((s) => (s + 1) % n));
        if (key.tab && pick) return handled(() => setText(`/${pick.name}${pick.args ? ' ' : ''}`));
      }
      if (props.onKey?.(input, key, buffer.text === '')) return true;
      if (key.escape && !props.busy && buffer.text !== '') {
        const now = Date.now();
        if (now - lastEsc.current < DOUBLE_ESC_MS) {
          setText('');
          lastEsc.current = 0;
        } else lastEsc.current = now;
        return true;
      }
      const h = history.current;
      const browsing = pos.current < h.length;
      if (key.upArrow && pos.current > 0 && (buffer.text === '' || browsing)) {
        pos.current--;
        setText(h[pos.current] ?? '');
        return true;
      }
      if (key.downArrow && browsing) {
        pos.current++;
        setText(h[pos.current] ?? '');
        return true;
      }
      return undefined;
    },
  });

  function searchKey(input: string, key: Key): true {
    if (!search) return true;
    const h = history.current;
    if (key.escape) setSearch(undefined);
    else if (key.return) {
      if (search.index >= 0) setText(h[search.index] ?? '');
      setSearch(undefined);
    } else if (key.ctrl && input === 'r') {
      const older = searchHistory(h, search.query, search.index >= 0 ? search.index : h.length);
      if (older >= 0) setSearch({ ...search, index: older });
    } else if (key.backspace || key.delete) {
      const query = search.query.slice(0, -1);
      setSearch({ query, index: searchHistory(h, query) });
    } else if (input && !key.ctrl && !key.meta) {
      const query = search.query + input;
      setSearch({ query, index: searchHistory(h, query) });
    }
    return true;
  }

  function openEditor(): true {
    if (isRawModeSupported) setRawMode(false);
    let edited: string | undefined;
    try {
      edited = editInEditor(buffer.text);
    } finally {
      if (isRawModeSupported) setRawMode(true);
    }
    if (edited === undefined) props.onNote?.(t('editor.failed', { editor: editorCommand() }), 'warning');
    else setText(edited);
    return true;
  }

  mention = props.isActive && !dismissed ? mentionAt(buffer) : undefined;
  if (mention && props.listFiles && !filesRequested.current) {
    filesRequested.current = true;
    props.listFiles().then(setFiles, () => setFiles([]));
  }
  fileList = mention && props.listFiles ? (files ? rankFiles(files, mention.query) : []) : undefined;
  menu =
    !mention && props.commands && !dismissed && props.isActive
      ? suggestCommands(buffer.text, props.commands)
      : undefined;
  const menuOpen = menu !== undefined || fileList !== undefined || search !== undefined;
  // A new query starts at the top and reopens a menu closed with Esc.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on every text change
  useEffect(() => {
    setSelected(0);
    setDismissed(false);
  }, [buffer.text]);
  const onMenuChange = props.onMenuChange;
  useEffect(() => onMenuChange?.(menuOpen), [menuOpen, onMenuChange]);
  // Queued messages the turn did not take come back into the input.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the host restores
  useEffect(() => {
    if (props.restore?.text) setText(buffer.text ? `${props.restore.text}\n${buffer.text}` : props.restore.text);
  }, [props.restore?.seq]);

  const [before, at, after] = split(buffer);
  const empty = buffer.text === '';
  const shell = buffer.text.startsWith('!');
  const images = imageMentions(buffer.text);
  const found = search && search.index >= 0 ? history.current[search.index] : undefined;
  return (
    <Box flexDirection="column">
      {(props.queued ?? []).map((q, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: queued texts may repeat
        <Text key={i} color={c('textMuted')} wrap="truncate">
          {'  ↳ '}
          {q.split('\n')[0]} <Text color={c('textSubtle')}>· {t('input.queued')}</Text>
        </Text>
      ))}
      <Box
        borderStyle={plain ? undefined : 'round'}
        borderColor={shell ? c('warning') : props.isActive ? c('borderFocus') : c('border')}
        width={props.width}
        paddingX={1}
      >
        <Text color={shell ? c('warning') : c('accent')}>{shell ? '!' : glyphs.user} </Text>
        {empty ? (
          <Text>
            {props.isActive ? <Text inverse> </Text> : null}
            <Text color={c('textSubtle')}>{props.busy ? t('input.busy') : t('input.placeholder')}</Text>
          </Text>
        ) : (
          <Text color={c('text')}>
            {shell ? before.slice(1) : before}
            {props.isActive ? <Text inverse>{at === '\n' ? ' ' : at}</Text> : at}
            {at === '\n' ? '\n' : ''}
            {after}
          </Text>
        )}
      </Box>
      {shell ? <Text color={c('warning')}> {t('input.shellMode')}</Text> : null}
      {images.length > 0 ? (
        <Text color={c('textMuted')}>
          {' '}
          {t('input.images', { list: images.map((p, i) => `[image ${i + 1}: ${p.split(/[\\/]/).at(-1)}]`).join(' ') })}
        </Text>
      ) : null}
      {search ? (
        <Text color={c('info')}>
          {' '}
          {t(found === undefined && search.query ? 'input.searchNone' : 'input.search', { query: search.query })}
          {found !== undefined ? <Text color={c('text')}> → {found.split('\n')[0]}</Text> : null}
        </Text>
      ) : null}
      {fileList && mention ? (
        <FileMenu files={files ? fileList : undefined} selected={selected} query={mention.query} width={props.width} />
      ) : null}
      {menu ? <CommandMenu items={menu} selected={selected} query={buffer.text.slice(1)} width={props.width} /> : null}
    </Box>
  );
}

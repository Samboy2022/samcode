/**
 * Screen layout ([S11] §1). Inline (default): finished items go to `<Static>` (native scrollback)
 * and the live area plus the input sit below them. Fullscreen (`ui.fullscreen`, alternate screen):
 * the conversation is a scroll view that fills the window above the input box and status bar,
 * which stay pinned at the bottom. It follows new output until you scroll up (mouse wheel,
 * PgUp/PgDn); scrolling back to the bottom, or End on an empty input, follows again.
 */
import { Box, Static, Text, useInput, useWindowSize } from 'ink';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/en.js';
import type { ScrollSource } from '../state/mouse.js';
import type { DoneItem } from '../state/reducer.js';
import { useTheme } from '../theme/context.js';

/** Fullscreen keeps this many finished items in the scroll view (older ones: /export, resume). */
export const FULLSCREEN_ITEMS = 300;
const WHEEL_STEP = 3;

interface ScreenProps {
  items: DoneItem[];
  /** Items before this index are ready for <Static> (inline mode). */
  ready: number;
  /** Changing it reprints <Static> (inline mode, after a resize). */
  repaint: number;
  renderItem: (item: DoneItem) => ReactNode;
  /** Streaming message, running tools, todos. */
  live: ReactNode;
  /** Input area and status bar. */
  children: ReactNode;
  width: number;
  fullscreen?: { scroll?: ScrollSource } | undefined;
}

export function Screen(props: ScreenProps) {
  if (props.fullscreen) return <ScrollScreen {...props} scroll={props.fullscreen.scroll} />;
  return (
    <>
      <Static key={props.repaint} items={props.items.slice(0, props.ready)}>
        {(item) => props.renderItem(item)}
      </Static>
      <Box flexDirection="column" width={props.width}>
        {props.items.slice(props.ready).map((item) => props.renderItem(item))}
        {props.live}
        {props.children}
      </Box>
    </>
  );
}

/** Rows of `node`'s laid-out content (Ink's Yoga node; 0 before the first layout). */
function heightOf(node: unknown): number {
  const yoga = (node as { yogaNode?: { getComputedHeight(): number } } | null)?.yogaNode;
  return yoga ? Math.round(yoga.getComputedHeight()) : 0;
}

function ScrollScreen(props: ScreenProps & { scroll?: ScrollSource | undefined }) {
  const { rows } = useWindowSize();
  const { theme } = useTheme();
  const viewRef = useRef(null);
  const contentRef = useRef(null);
  const [sizes, setSizes] = useState({ view: 0, content: 0 });
  /** Rows scrolled up from the bottom; 0 = follow new output. */
  const [up, setUp] = useState(0);
  const maxUp = Math.max(0, sizes.content - sizes.view);
  const shownUp = Math.min(up, maxUp);

  // Measure after every render: content grows while a reply streams. Scrolled up, the view stays
  // on what you are reading (`up` grows with the content); at the bottom it follows.
  useEffect(() => {
    const next = { view: heightOf(viewRef.current), content: heightOf(contentRef.current) };
    if (next.view === sizes.view && next.content === sizes.content) return;
    const grew = next.content - sizes.content;
    if (grew > 0 && sizes.content > 0) setUp((u) => (u > 0 ? u + grew : 0));
    setSizes(next);
  });
  // Sending a message jumps back to the latest output.
  const lastUser = props.items.findLast((i) => i.kind === 'user')?.id;
  useEffect(() => {
    if (lastUser) setUp(0);
  }, [lastUser]);

  const scrollBy = (rowsDelta: number) => setUp((u) => Math.max(0, Math.min(maxUp, Math.min(u, maxUp) + rowsDelta)));
  const scrollRef = useRef(scrollBy);
  scrollRef.current = scrollBy;
  useEffect(
    () => props.scroll?.onWheel((dir) => scrollRef.current(dir === 'up' ? WHEEL_STEP : -WHEEL_STEP)),
    [props.scroll],
  );
  const page = Math.max(1, sizes.view - 2);
  useInput((_input, key) => {
    if (key.pageUp) scrollBy(page);
    else if (key.pageDown) scrollBy(-page);
    else if (key.ctrl && key.home) setUp(maxUp);
    else if (key.ctrl && key.end) setUp(0);
  });

  const items = props.items.slice(-FULLSCREEN_ITEMS);
  return (
    <Box flexDirection="column" width={props.width} height={rows}>
      <Box
        ref={viewRef}
        flexDirection="column"
        flexGrow={1}
        flexShrink={1}
        overflow="hidden"
        contentOffsetY={Math.max(0, maxUp - shownUp)}
      >
        <Box ref={contentRef} flexDirection="column" flexShrink={0}>
          {items.map((item) => props.renderItem(item))}
          {props.live}
        </Box>
      </Box>
      {shownUp > 0 ? (
        <Text color={theme.color('textMuted')} wrap="truncate">
          {`  ${t('fullscreen.more', { n: shownUp })}`.padEnd(props.width)}
        </Text>
      ) : null}
      <Box flexDirection="column" flexShrink={0}>
        {props.children}
      </Box>
    </Box>
  );
}

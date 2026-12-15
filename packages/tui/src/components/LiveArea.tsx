/**
 * The live part of the conversation: the streaming message and running tool cards, with the todo
 * list docked on the right (wide terminals) or below ([S03] §6, [S04] S6.6).
 */
import { Box } from 'ink';
import type { UiState } from '../state/reducer.js';
import { LiveRegion } from './Messages.js';
import { DOCK_WIDTH, TodoPanel } from './TodoPanel.js';

export function LiveArea(props: { state: UiState; docked: boolean; hidden: boolean; frame: string; width: number }) {
  const { state, frame, width } = props;
  const live = (w: number) => (
    <LiveRegion
      {...(state.live ? { live: state.live } : {})}
      busy={state.busy}
      frame={frame}
      width={w}
      afterTool={state.done.at(-1)?.kind === 'tool'}
    />
  );
  if (!props.docked) {
    return (
      <>
        {live(width)}
        <TodoPanel todos={state.todos} hidden={props.hidden} />
      </>
    );
  }
  return (
    <Box flexDirection="row">
      <Box flexDirection="column" width={width - DOCK_WIDTH - 1}>
        {live(width - DOCK_WIDTH - 1)}
      </Box>
      <Box marginLeft={1} marginTop={1}>
        <TodoPanel todos={state.todos} hidden={props.hidden} width={DOCK_WIDTH} />
      </Box>
    </Box>
  );
}

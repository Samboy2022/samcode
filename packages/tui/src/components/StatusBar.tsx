/** Bottom line: agent · model, estimated cost, key hints ([S03] §6 `StatusBar`; meters and badges: Task 4.6). */
import type { CostTotals } from '@samcode-code/core';
import { Box, Text } from 'ink';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

export function formatUsd(v: number): string {
  return v === 0 || v >= 0.01 ? v.toFixed(2) : v.toFixed(4);
}

export function StatusBar(props: {
  agent: string;
  model?: string;
  cost?: CostTotals;
  width: number;
  badge?: string;
  note?: string;
}) {
  const { theme } = useTheme();
  const c = theme.color;
  const model = props.model ?? t('status.noModel');
  const shortModel = props.width < 80 ? (model.split('/').at(-1) ?? model) : model;
  return (
    <Box width={props.width} justifyContent="space-between">
      <Text>
        <Text color={c('agent.build')}> {props.agent}</Text>
        <Text color={c('textMuted')}> · {shortModel}</Text>
        {props.badge ? (
          <Text color={c('danger')} bold>
            {' '}
            {props.badge}
          </Text>
        ) : null}
        {props.cost ? (
          <Text color={c('textMuted')}> · {t('status.cost', { cost: `$${formatUsd(props.cost.costUsd)}` })}</Text>
        ) : null}
      </Text>
      <Text color={c('textSubtle')}>{props.note ?? t('status.send')} </Text>
    </Box>
  );
}

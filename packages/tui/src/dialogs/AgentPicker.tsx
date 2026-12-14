/** `/agent` picker ([S11] §3): primary agents with their descriptions and colours. */
import type { AgentInfo } from '@samcode-code/core';
import { useEffect, useState } from 'react';
import { Picker, type PickerItem } from '../components/Picker.js';
import { t } from '../i18n/en.js';
import { TOKEN_NAMES, type TokenName } from '../theme/tokens.js';

export function agentItems(agents: readonly AgentInfo[], current: string): PickerItem[] {
  return agents
    .filter((a) => a.mode !== 'subagent')
    .map((a) => {
      const token = `agent.${a.name}`;
      return {
        id: a.name,
        label: a.name,
        search: a.description,
        description: a.description,
        ...((TOKEN_NAMES as readonly string[]).includes(token) ? { color: token as TokenName } : {}),
        ...(a.name === current ? { marker: `✓ ${t('model.current')}` } : {}),
      };
    });
}

export function AgentPicker(props: {
  load: () => Promise<AgentInfo[]>;
  current: string;
  width: number;
  onSelect: (name: string) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<PickerItem[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once when the picker opens
  useEffect(() => {
    props.load().then(
      (a) => setItems(agentItems(a, props.current)),
      (e: Error) => setError(e.message),
    );
  }, []);
  return (
    <Picker
      title={t('agent.title')}
      items={items}
      width={props.width}
      initialId={props.current}
      {...(error ? { error } : {})}
      onClose={props.onClose}
      onSelect={(i) => props.onSelect(i.id)}
    />
  );
}

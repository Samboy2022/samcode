/**
 * `/theme` picker ([S11] §3): moving the selection previews the theme live; ⏎ saves it to the user
 * config, Esc restores the current one.
 */
import { Picker, type PickerItem } from '../components/Picker.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';
import { themeNames } from '../theme/engine.js';

export function themeItems(current: string | undefined, names: readonly string[] = themeNames()): PickerItem[] {
  return names.map((n) => ({
    id: n,
    label: n,
    ...(n === 'system' ? { description: t('theme.system') } : {}),
    ...(n === (current ?? 'system') ? { marker: `✓ ${t('model.current')}` } : {}),
  }));
}

export function ThemePicker(props: {
  current?: string;
  width: number;
  onSelect: (name: string) => void;
  onClose: () => void;
}) {
  const { preview, themeNames: names } = useTheme();
  return (
    <Picker
      title={t('theme.title')}
      items={themeItems(props.current, names)}
      width={props.width}
      initialId={props.current ?? 'system'}
      hint={t('theme.keys')}
      onMove={(i) => preview?.(i?.id)}
      onClose={() => {
        preview?.(undefined);
        props.onClose();
      }}
      onSelect={(i) => {
        preview?.(undefined);
        props.onSelect(i.id);
      }}
    />
  );
}

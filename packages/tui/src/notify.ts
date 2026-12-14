/**
 * Turn notifications ([S04] S6.6 AC3, `ui.notifications`): when a turn that has run for more than
 * 30 seconds finishes or stops to ask for permission, ring the terminal bell, or show an OS
 * notification through the platform's own command (no extra package). Failures are ignored.
 */
import { spawn } from 'node:child_process';

export type NotifyMode = 'off' | 'bell' | 'os';

export const NOTIFY_AFTER_MS = 30_000;

export type Notifier = (title: string, body: string) => void;

/** Command line for an OS notification, or undefined where there is none. */
export function osNotifyCommand(
  platform: NodeJS.Platform,
  title: string,
  body: string,
): [string, string[]] | undefined {
  if (platform === 'darwin') {
    const q = (s: string) => `"${s.replace(/["\\]/g, '\\$&')}"`;
    return ['osascript', ['-e', `display notification ${q(body)} with title ${q(title)}`]];
  }
  if (platform === 'linux') return ['notify-send', ['--app-name=samcode', title, body]];
  if (platform === 'win32') {
    const ps = (s: string) => `'${s.replace(/'/g, "''")}'`;
    const script = [
      '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null',
      '$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)',
      `$t = $x.GetElementsByTagName('text'); $t.Item(0).AppendChild($x.CreateTextNode(${ps(title)})) > $null; $t.Item(1).AppendChild($x.CreateTextNode(${ps(body)})) > $null`,
      "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('samcode').Show([Windows.UI.Notifications.ToastNotification]::new($x))",
    ].join('; ');
    return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]];
  }
  return undefined;
}

export function createNotifier(
  mode: NotifyMode,
  o: { write?: (s: string) => void; platform?: NodeJS.Platform; run?: typeof spawn } = {},
): Notifier {
  const write = o.write ?? ((s: string) => process.stdout.write(s));
  return (title, body) => {
    if (mode === 'off') return;
    if (mode === 'bell') return write('\u0007');
    const cmd = osNotifyCommand(o.platform ?? process.platform, title, body);
    if (!cmd) return write('\u0007');
    try {
      const child = (o.run ?? spawn)(cmd[0], cmd[1], { stdio: 'ignore', detached: true, windowsHide: true });
      child.on('error', () => write('\u0007'));
      child.unref();
    } catch {
      write('\u0007');
    }
  };
}

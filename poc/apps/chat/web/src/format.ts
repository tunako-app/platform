const time = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hour12: false });
const day = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' });

export const formatTime = (iso: string) => time.format(new Date(iso));

/** "Today", "Yesterday" or "Friday, December 11". */
export function formatDay(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return day.format(d);
}

export const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

const HUES = ['--lagune', '--algue', '--sable', '--anemone', '--corail'];

/** A stable avatar colour per user id, from the brand's family colours. */
export function avatarColor(userId: string): string {
  let h = 0;
  for (const ch of userId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `var(${HUES[h % HUES.length]})`;
}

export const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase();

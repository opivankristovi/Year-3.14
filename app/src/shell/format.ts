/** Small display formatters shared by the online screens. Dates are shown in the player's local time. */
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

export const formatDateTime = (ms: number) => dateTime.format(ms);
export const formatDate = (ms: number) => dateOnly.format(ms);
export const formatTime = (ms: number) => timeOnly.format(ms);

/** "6 h 12 min", "12 min", "under a minute". */
export function formatCountdown(ms: number): string {
  const min = Math.max(0, Math.ceil(ms / 60000));
  if (min < 1) return 'under a minute';
  const h = Math.floor(min / 60);
  return h ? `${h} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}

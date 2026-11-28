import { useEffect } from 'react';
import { useParams } from 'wouter';
import type { RouteDef } from '../routes';
import { AppShell } from './AppShell';
import { navigate } from './hashRouter';
import { SettingsNav } from './SettingsNav';

/** Something modal or floating is open: Escape belongs to it, not to navigation. */
const overlayOpen = () =>
  !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-trigger][aria-expanded="true"]');

const NON_TEXT_INPUTS = new Set(['radio', 'checkbox', 'button', 'submit', 'reset', 'range', 'file']);

/** True when focus is inside a text-entry control (never radios, switches or buttons). */
export const isTypingTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable ||
    t.tagName === 'TEXTAREA' ||
    t.tagName === 'SELECT' ||
    (t instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(t.type)));

/**
 * Wraps a screen in the chrome its route asks for and installs the global Escape = Back shortcut.
 * Screens that need Escape for something else call preventDefault on it; chrome-less screens (S07) own their keys.
 */
export function RouteFrame({ def }: { def: RouteDef }) {
  const params = useParams<Record<string, string | undefined>>();
  const back = def.back ? def.back(params) : null;
  const { Screen } = def;

  useEffect(() => {
    document.title = def.chrome === 'bare' || def.title === 'Year-3.14' ? 'Year-3.14' : `${def.title} · Year-3.14`;
  }, [def]);

  useEffect(() => {
    if (def.chrome === 'bare' || !back) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isTypingTarget(e.target) || overlayOpen()) return;
      e.preventDefault();
      navigate(back);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [def.chrome, back]);

  if (def.chrome === 'bare') return <Screen />;
  return (
    <AppShell title={def.title} back={back} nav={def.chrome === 'settings' ? <SettingsNav /> : undefined}>
      <Screen />
    </AppShell>
  );
}

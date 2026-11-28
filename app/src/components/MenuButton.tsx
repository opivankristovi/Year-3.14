import { useEffect, useRef, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { cn, focusRingData, ic } from './ui';

export type MenuButtonVariant = 'default' | 'featured';

export interface MenuButtonProps {
  label: string;
  subLabel?: string;
  icon?: LucideIcon;
  variant?: MenuButtonVariant;
  isDisabled?: boolean;
  onPress?: () => void;
}

export function MenuButton({
  label,
  subLabel,
  icon: Icon,
  variant = 'default',
  isDisabled,
  onPress,
}: MenuButtonProps) {
  const LeadIcon = Icon;
  return (
    <AriaButton
      data-menu-item=""
      isDisabled={isDisabled}
      onPress={onPress}
      className={cn(
        'group relative flex h-16 w-full max-w-[420px] items-center gap-4 overflow-hidden rounded-lg px-5 text-left shadow-card',
        'text-lg transition-colors duration-(--kt-motion-fast) ease-out',
        focusRingData,
        variant === 'featured' ? 'bg-surface-raised border border-accent' : 'bg-surface',
        'text-text',
        isDisabled
          ? 'opacity-40 cursor-not-allowed'
          : 'hover:bg-surface-raised data-[focus-visible]:bg-surface-raised motion-safe:active:scale-[.99]',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 left-0 w-1 bg-accent opacity-0 -translate-x-full',
          'transition-[transform,opacity] duration-(--kt-motion-base) ease-out',
          !isDisabled &&
            'group-hover:opacity-100 group-hover:translate-x-0 group-data-[focus-visible]:opacity-100 group-data-[focus-visible]:translate-x-0',
          variant === 'featured' && 'opacity-100 translate-x-0',
        )}
      />
      {LeadIcon ? <LeadIcon {...ic} className="shrink-0" /> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{label}</span>
        {subLabel ? (
          <span className="truncate text-xs text-text-muted">{subLabel}</span>
        ) : null}
      </span>
      <ChevronRight {...ic} className="shrink-0 text-text-muted" />
    </AriaButton>
  );
}

/** Vertical list with roving tabindex. Arrow keys move; Enter activates (native button). */
export function MenuList({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const items = () =>
    Array.from(ref.current?.querySelectorAll<HTMLElement>('[data-menu-item]:not(:disabled)') ?? []);

  // Index of the tab stop. Kept in a ref so re-renders never reset it.
  const active = useRef(0);
  const applyTabStop = () => {
    const list = items();
    if (active.current >= list.length) active.current = 0;
    list.forEach((el, i) => el.setAttribute('tabindex', i === active.current ? '0' : '-1'));
  };

  useEffect(() => {
    applyTabStop();
  });

  const focusItem = (el?: HTMLElement) => {
    el?.focus(); // onFocus below moves the tab stop
  };
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const i = items().indexOf(e.target as HTMLElement);
    if (i < 0) return;
    active.current = i;
    applyTabStop();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    if (e.key === 'ArrowDown') focusItem(list[(i + 1) % list.length]);
    else if (e.key === 'ArrowUp') focusItem(list[(i - 1 + list.length) % list.length]);
    else if (e.key === 'Home') focusItem(list[0]);
    else if (e.key === 'End') focusItem(list[list.length - 1]);
    else return;
    e.preventDefault();
  };
  return (
    <div ref={ref} role="group" aria-label={label} onKeyDown={onKeyDown} onFocus={onFocus} className="flex flex-col gap-3">
      {children}
    </div>
  );
}

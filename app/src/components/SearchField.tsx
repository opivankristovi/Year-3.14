import { useEffect, useRef } from 'react';
import { Button, Input, SearchField as AriaSearchField } from 'react-aria-components';
import { Search, X } from 'lucide-react';
import { cn, focusRingData, ic } from './ui';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Announced politely, e.g. "12 songs". */
  resultCount?: number;
  /** Hint chip for tag prefixes, e.g. "composer:". */
  tagHint?: string;
  /** Focus on "/" or Ctrl+F. */
  enableShortcut?: boolean;
  placeholder?: string;
}

export function SearchField({
  value,
  onChange,
  resultCount,
  tagHint,
  enableShortcut = false,
  placeholder = 'Search songs',
}: SearchFieldProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!enableShortcut) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'f' && e.ctrlKey)) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enableShortcut]);

  return (
    <div className="flex flex-col gap-1">
      <AriaSearchField
        aria-label="Search songs"
        value={value}
        onChange={onChange}
        className="group relative flex h-10 items-center rounded-md border border-border-input bg-surface focus-within:border-accent"
      >
        <Search {...ic} className="pointer-events-none ml-3 shrink-0 text-text-muted" />
        <Input
          ref={ref}
          placeholder={placeholder}
          className={cn(
            'h-full min-w-0 flex-1 rounded-md bg-transparent px-2 text-sm text-text placeholder:text-text-muted',
            'outline-none [&::-webkit-search-cancel-button]:hidden',
            'data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent data-[focus-visible]:ring-offset-2 data-[focus-visible]:ring-offset-bg',
          )}
        />
        {value === '' ? (
          enableShortcut ? (
          <kbd className="mr-3 hidden rounded-sm border border-border px-1.5 text-xs text-text-muted group-focus-within:hidden sm:block">
            /
          </kbd>
          ) : null
        ) : (
          <Button
            aria-label="Clear search"
            className={cn(
              'relative mr-1 flex size-8 items-center justify-center rounded-md text-text-muted hover:text-text',
              // invisible hit area: 40px target, 32px visual
              'after:absolute after:-inset-1 after:content-[""]',
              focusRingData,
            )}
          >
            <X {...ic} />
          </Button>
        )}
      </AriaSearchField>
      {tagHint && value === '' ? (
        <p className="text-xs text-text-muted">
          Try <span className="rounded-sm bg-surface-raised px-1 text-text">{tagHint}</span>
        </p>
      ) : null}
      {resultCount !== undefined ? (
        <p role="status" aria-live="polite" className="sr-only">
          {resultCount} {resultCount === 1 ? 'song' : 'songs'}
        </p>
      ) : null}
    </div>
  );
}

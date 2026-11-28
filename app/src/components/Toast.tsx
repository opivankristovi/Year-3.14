import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { Award, CircleAlert, CircleCheck, Info, TriangleAlert, TrendingUp, X } from 'lucide-react';
import { useAnnounce } from './Announcer';
import { cn, focusRingData, ic } from './ui';

export type ToastKind = 'info' | 'success' | 'warning' | 'danger' | 'achievement' | 'level-up';

export interface ToastData {
  kind: ToastKind;
  title: string;
  body?: string;
}

const kindIcon = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
  achievement: Award,
  'level-up': TrendingUp,
} as const;
const kindTone: Record<ToastKind, string> = {
  info: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  achievement: 'text-grade-s',
  'level-up': 'text-xp',
};
const kindEdge: Record<ToastKind, string> = {
  info: 'border-l-accent',
  success: 'border-l-success',
  warning: 'border-l-warning',
  danger: 'border-l-danger',
  achievement: 'border-l-grade-s',
  'level-up': 'border-l-xp',
};

export interface ToastProps extends ToastData {
  onDismiss?: () => void;
  /** Pointer entered or left the toast. */
  onHoverChange?: (hovered: boolean) => void;
  /** Focus moved into or out of the toast. */
  onFocusChange?: (focused: boolean) => void;
  /** Play the slide-in. Off for static previews. */
  animate?: boolean;
}

/**
 * Visual toast. It carries no live-region role: ToastProvider announces the text through the
 * persistent app-level announcer (polite, or assertive for danger). Never takes focus.
 */
export function Toast({ kind, title, body, onDismiss, onHoverChange, onFocusChange, animate }: ToastProps) {
  const Icon = kindIcon[kind];
  return (
    <div
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
      onFocus={() => onFocusChange?.(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFocusChange?.(false);
      }}
      className={cn(
        'flex w-80 items-start gap-3 rounded-lg border border-border border-l-4 bg-surface-raised p-3 shadow-pop',
        kindEdge[kind],
        animate && 'kt-toast-in',
        kind === 'achievement' && 'shadow-glow text-grade-s',
      )}
    >
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-pill bg-surface',
          kindTone[kind],
        )}
      >
        <Icon {...ic} />
      </span>
      <div className="min-w-0 flex-1 text-text">
        <p className="text-sm font-semibold">{title}</p>
        {body ? <p className="text-sm text-text-muted">{body}</p> : null}
      </div>
      {onDismiss ? (
        <AriaButton
          aria-label="Dismiss"
          onPress={onDismiss}
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-md text-text-muted hover:text-text',
            focusRingData,
          )}
        >
          <X {...ic} />
        </AriaButton>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- queue hook */

interface Queued extends ToastData {
  id: number;
}
interface ToastApi {
  push: (t: ToastData) => number;
  dismiss: (id: number) => void;
  /** Toasts waiting while `held` (e.g. during play). */
  queuedCount: number;
}
const ToastCtx = createContext<ToastApi | null>(null);

export function useToasts(): ToastApi {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToasts must be used inside <ToastProvider>');
  return ctx;
}

function Timed({ toast, onDone }: { toast: Queued; onDone: () => void }) {
  const total = toast.kind === 'achievement' ? 6000 : 4000;
  const remaining = useRef(total);
  const startedAt = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (paused) return;
    startedAt.current = Date.now();
    timer.current = window.setTimeout(() => done.current(), remaining.current);
    return () => {
      window.clearTimeout(timer.current);
      remaining.current -= Date.now() - startedAt.current;
    };
  }, [paused]);

  return <Toast {...toast} animate onDismiss={onDone} onHoverChange={setHovered} onFocusChange={setFocused} />;
}

export function ToastProvider({ children, held = false }: { children: ReactNode; held?: boolean }) {
  const [items, setItems] = useState<Queued[]>([]);
  const nextId = useRef(1);
  const announce = useAnnounce();
  const push = useCallback(
    (t: ToastData) => {
      const id = nextId.current++;
      setItems((s) => [...s, { ...t, id }]);
      if (!held) announce(t.body ? `${t.title}. ${t.body}` : t.title, t.kind === 'danger' ? 'assertive' : 'polite');
      return id;
    },
    [announce, held],
  );
  const dismiss = useCallback((id: number) => setItems((s) => s.filter((x) => x.id !== id)), []);
  const api = useMemo<ToastApi>(
    () => ({ push, dismiss, queuedCount: held ? items.length : 0 }),
    [push, dismiss, held, items.length],
  );
  const visible = held ? [] : items.slice(-4);
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div role="region" aria-label="Notifications" className="pointer-events-none fixed right-4 top-4 z-[60] flex flex-col gap-2">
        {visible.map((t) => (
          <div key={t.id} className="pointer-events-auto">
            <Timed toast={t} onDone={() => dismiss(t.id)} />
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

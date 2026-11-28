import type { ReactNode } from 'react';
import {
  Button as AriaButton,
  ToggleButton as AriaToggleButton,
  Tooltip,
  TooltipTrigger,
  type ButtonProps as AriaButtonProps,
} from 'react-aria-components';
import { LoaderCircle, type LucideIcon } from 'lucide-react';
import { cn, focusRingData, ic, icSm } from './ui';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const variantClass: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent',
  secondary: 'bg-surface-raised text-text border border-border',
  ghost: 'bg-transparent text-text',
  danger: 'bg-danger text-on-status',
};
const hoverClass: Record<ButtonVariant, string> = {
  primary: 'hover:brightness-[1.08]',
  secondary: 'hover:brightness-[1.08]',
  ghost: 'hover:bg-surface-raised',
  danger: 'hover:brightness-[1.08]',
};
const sizeClass: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-5 text-base',
};

export interface ButtonProps extends Omit<AriaButtonProps, 'className' | 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner in place of the icon; the label stays so the accessible name is unchanged. */
  loading?: boolean;
  icon?: LucideIcon;
  className?: string;
  children?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon: Icon,
  className,
  children,
  isDisabled,
  ...rest
}: ButtonProps) {
  return (
    <AriaButton
      {...rest}
      isDisabled={isDisabled}
      isPending={loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-md font-semibold select-none',
        'transition-[filter,background-color,transform,opacity] duration-(--kt-motion-fast) ease-out',
        'motion-safe:active:scale-[.98] motion-reduce:active:opacity-80',
        focusRingData,
        variantClass[variant],
        sizeClass[size],
        isDisabled ? 'opacity-40 cursor-not-allowed' : !loading && hoverClass[variant],
        loading && 'cursor-progress',
        className,
      )}
    >
      {loading ? (
        <LoaderCircle {...(size === 'lg' ? ic : icSm)} className="kt-spin" />
      ) : Icon ? (
        <Icon {...(size === 'lg' ? ic : icSm)} />
      ) : null}
      {children}
    </AriaButton>
  );
}

export type IconButtonVariant = 'ghost' | 'toolbar' | 'toggle';

interface IconButtonBase {
  icon: LucideIcon;
  /** Required: icon-only controls need a name. Also used as the tooltip text. */
  'aria-label': string;
  variant?: IconButtonVariant;
  /** 32 for toolbars, 40 otherwise. */
  size?: 32 | 40;
  isDisabled?: boolean;
  tooltip?: string;
  className?: string;
  onPress?: () => void;
}
export interface IconButtonProps extends IconButtonBase {
  /** Only for variant="toggle": controlled pressed state (exposed as aria-pressed). */
  pressed?: boolean;
  /** Only for variant="toggle": initial state when uncontrolled. */
  defaultPressed?: boolean;
  onPressedChange?: (pressed: boolean) => void;
}

const tooltipClass =
  'rounded-md bg-surface-raised border border-border px-2 py-1 text-xs text-text shadow-pop';

export function IconButton({
  icon: Icon,
  variant = 'ghost',
  size,
  pressed,
  defaultPressed,
  onPressedChange,
  isDisabled,
  tooltip,
  className,
  onPress,
  ...rest
}: IconButtonProps) {
  const px = size ?? (variant === 'toolbar' ? 32 : 40);
  const base = cn(
    'inline-flex shrink-0 items-center justify-center rounded-md text-text',
    'transition-[background-color,transform,opacity] duration-(--kt-motion-fast) ease-out',
    'motion-safe:active:scale-[.98]',
    focusRingData,
    px === 32 ? 'size-8' : 'size-10',
    isDisabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-surface-raised',
    variant === 'toolbar' && 'bg-surface/60',
    className,
  );
  const label = rest['aria-label'];
  return (
    <TooltipTrigger delay={400} closeDelay={0}>
      {variant === 'toggle' ? (
        <AriaToggleButton
          aria-label={label}
          isSelected={pressed}
          defaultSelected={defaultPressed}
          onChange={onPressedChange}
          onPress={onPress}
          isDisabled={isDisabled}
          className={({ isSelected }) => cn(base, isSelected && 'bg-surface-raised text-accent')}
        >
          <Icon {...ic} />
        </AriaToggleButton>
      ) : (
        <AriaButton aria-label={label} isDisabled={isDisabled} onPress={onPress} className={base}>
          <Icon {...ic} />
        </AriaButton>
      )}
      <Tooltip offset={8} className={tooltipClass}>
        {tooltip ?? label}
      </Tooltip>
    </TooltipTrigger>
  );
}

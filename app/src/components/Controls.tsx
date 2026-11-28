import type { ReactNode } from 'react';
import {
  Button as AriaButton,
  Input,
  Label,
  Menu,
  MenuItem,
  MenuTrigger,
  SliderOutput,
  Popover,
  Slider as AriaSlider,
  SliderThumb,
  SliderTrack,
  Switch,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  TextField as AriaTextField,
  FieldError,
  Text,
} from 'react-aria-components';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn, focusRingData, ic, icSm } from './ui';

/* --------------------------------------------------------------------- Toggle */

export interface ToggleProps {
  label: string;
  isSelected?: boolean;
  defaultSelected?: boolean;
  onChange?: (v: boolean) => void;
  isDisabled?: boolean;
}

export function Toggle({ label, ...rest }: ToggleProps) {
  return (
    <Switch
      {...rest}
      className={cn(
        'group relative inline-flex min-h-10 items-center gap-3 text-sm text-text',
        'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex h-6 w-11 shrink-0 items-center rounded-pill border border-border-input bg-surface-raised p-0.5',
          'transition-colors duration-(--kt-motion-base) ease-out',
          'group-data-[selected]:border-accent group-data-[selected]:bg-accent',
          'group-data-[focus-visible]:ring-2 group-data-[focus-visible]:ring-accent group-data-[focus-visible]:ring-offset-2 group-data-[focus-visible]:ring-offset-bg',
        )}
      >
        <span
          className={cn(
            'block size-4 rounded-pill bg-text-muted',
            'transition-transform duration-(--kt-motion-base) ease-out motion-reduce:transition-none',
            'group-data-[selected]:translate-x-5 group-data-[selected]:bg-on-accent',
          )}
        />
      </span>
      {label}
    </Switch>
  );
}

/* --------------------------------------------------------------------- Slider */

export interface SliderProps {
  label: string;
  value?: number;
  defaultValue?: number;
  onChange?: (v: number) => void;
  minValue?: number;
  maxValue?: number;
  step?: number;
  /** Intl.NumberFormat options; give a unit so aria-valuetext reads "40 percent" or "3 milliseconds". */
  formatOptions?: Intl.NumberFormatOptions;
  isDisabled?: boolean;
}

export function Slider({ label, onChange, formatOptions, ...rest }: SliderProps) {
  return (
    <AriaSlider
      {...rest}
      formatOptions={formatOptions}
      onChange={onChange ? (v) => onChange(v as number) : undefined}
      className="flex w-full max-w-sm flex-col gap-1 data-[disabled]:opacity-40"
    >
      <div className="flex items-baseline justify-between text-sm">
        <Label className="text-text">{label}</Label>
        <SliderOutput className="text-text-muted tabular-nums" />
      </div>
      <SliderTrack className="relative flex h-10 w-full items-center">
        {({ state }) => (
          <>
            <span aria-hidden="true" className="h-1.5 w-full rounded-pill bg-surface-raised" />
            <span
              aria-hidden="true"
              className="absolute left-0 h-1.5 rounded-pill bg-accent"
              style={{ width: `${state.getThumbPercent(0) * 100}%` }}
            />
            <SliderThumb
              className={cn(
                'top-1/2 size-5 -translate-y-1/2 rounded-pill border-2 border-accent bg-text',
                'data-[dragging]:scale-110 motion-reduce:data-[dragging]:scale-100',
                'data-[disabled]:cursor-not-allowed',
                focusRingData,
              )}
            />
          </>
        )}
      </SliderTrack>
    </AriaSlider>
  );
}

/* --------------------------------------------------------------------- TabBar */

export interface TabItem {
  id: string;
  label: string;
  content: ReactNode;
}

export function TabBar({ tabs, label, defaultSelectedKey }: { tabs: TabItem[]; label: string; defaultSelectedKey?: string }) {
  return (
    <Tabs defaultSelectedKey={defaultSelectedKey ?? tabs[0]?.id}>
      <TabList aria-label={label} className="flex gap-1 border-b border-border">
        {tabs.map((t) => (
          <Tab
            key={t.id}
            id={t.id}
            className={({ isSelected }) =>
              cn(
                'relative -mb-px h-10 cursor-pointer border-b-2 px-4 text-sm font-semibold',
                'transition-colors duration-(--kt-motion-fast) ease-out',
                focusRingData,
                isSelected
                  ? 'border-accent text-text'
                  : 'border-transparent text-text-muted hover:text-text',
              )
            }
          >
            {t.label}
          </Tab>
        ))}
      </TabList>
      {tabs.map((t) => (
        <TabPanel key={t.id} id={t.id} className={cn('pt-4 text-sm', focusRingData)}>
          {t.content}
        </TabPanel>
      ))}
    </Tabs>
  );
}

/* ---------------------------------------------------------------- PopoverMenu */

export interface PopoverMenuItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  destructive?: boolean;
  isDisabled?: boolean;
}

export interface PopoverMenuProps {
  /** Visible trigger label. Omit to render an icon-only trigger (then `ariaLabel` is the name). */
  label?: string;
  ariaLabel?: string;
  triggerIcon?: LucideIcon;
  items: PopoverMenuItem[];
  onAction?: (id: string) => void;
  defaultOpen?: boolean;
}

export function PopoverMenu({ label, ariaLabel, triggerIcon: TriggerIcon, items, onAction, defaultOpen }: PopoverMenuProps) {
  return (
    <MenuTrigger defaultOpen={defaultOpen}>
      <AriaButton
        aria-label={label ? undefined : ariaLabel}
        className={cn(
          'inline-flex h-10 items-center gap-2 rounded-md border border-border bg-surface-raised px-3 text-sm font-semibold text-text',
          'hover:brightness-[1.08]',
          focusRingData,
          !label && 'w-10 justify-center px-0',
        )}
      >
        {TriggerIcon ? <TriggerIcon {...ic} /> : null}
        {label}
        {label ? <ChevronDown {...icSm} /> : null}
      </AriaButton>
      <Popover
        placement="bottom start"
        offset={6}
        className="min-w-48 rounded-lg border border-border bg-surface-raised p-1 shadow-pop kt-fade-in"
      >
        <Menu onAction={(k) => onAction?.(String(k))} className="outline-none">
          {items.map((it) => (
            <MenuItem
              key={it.id}
              id={it.id}
              textValue={it.label}
              isDisabled={it.isDisabled}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-3 text-sm outline-none',
                it.destructive ? 'text-danger' : 'text-text',
                'data-[focused]:bg-surface data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40',
                'data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent data-[focus-visible]:ring-offset-2 data-[focus-visible]:ring-offset-surface-raised',
              )}
            >
              {it.icon ? <it.icon {...icSm} /> : null}
              {it.label}
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

/* ------------------------------------------------------------------ TextField */

export interface TextFieldProps {
  label: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  description?: string;
  errorMessage?: string;
  isInvalid?: boolean;
  placeholder?: string;
  isDisabled?: boolean;
  autoFocus?: boolean;
  type?: 'text' | 'email' | 'search';
  autoComplete?: string;
  maxLength?: number;
  name?: string;
}

export function TextField({ label, description, errorMessage, placeholder, ...rest }: TextFieldProps) {
  return (
    <AriaTextField {...rest} className="flex w-full flex-col gap-1">
      <Label className="text-sm text-text">{label}</Label>
      <Input
        placeholder={placeholder}
        className={cn(
          'h-10 rounded-md border border-border-input bg-surface px-3 text-sm text-text placeholder:text-text-muted',
          'data-[invalid]:border-danger data-[disabled]:opacity-40',
          focusRingData,
        )}
      />
      {description ? (
        <Text slot="description" className="text-xs text-text-muted">
          {description}
        </Text>
      ) : null}
      <FieldError className="text-xs text-danger">{errorMessage}</FieldError>
    </AriaTextField>
  );
}

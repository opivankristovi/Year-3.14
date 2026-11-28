import { Button as AriaButton, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';
import { Check, ChevronDown } from 'lucide-react';
import { cn, focusRingData, icSm } from './ui';

export interface SelectOption {
  id: string;
  label: string;
  isDisabled?: boolean;
}

export interface SelectFieldProps {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (id: string) => void;
  isDisabled?: boolean;
  className?: string;
}

/** Labelled single-select dropdown (React Aria Select). Long option labels truncate in the trigger and wrap in the list. */
export function SelectField({ label, value, options, onChange, isDisabled, className }: SelectFieldProps) {
  return (
    <Select
      selectedKey={value}
      onSelectionChange={(k) => k !== null && onChange(String(k))}
      isDisabled={isDisabled}
      className={cn('flex min-w-0 flex-col gap-1', className)}
    >
      <Label className="text-sm text-text">{label}</Label>
      <AriaButton
        className={cn(
          'flex h-10 w-full min-w-0 items-center gap-2 rounded-md border border-border-input bg-surface px-3 text-left text-sm text-text',
          'data-[disabled]:opacity-40',
          focusRingData,
        )}
      >
        <SelectValue className="min-w-0 flex-1 truncate" />
        <ChevronDown {...icSm} className="shrink-0 text-text-muted" />
      </AriaButton>
      <Popover className="w-(--trigger-width) rounded-lg border border-border bg-surface-raised p-1 shadow-pop kt-fade-in">
        <ListBox className="max-h-72 overflow-y-auto outline-none">
          {options.map((o) => (
            <ListBoxItem
              key={o.id}
              id={o.id}
              textValue={o.label}
              isDisabled={o.isDisabled}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-3 py-1 text-sm text-text outline-none',
                'data-[focused]:bg-surface data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40',
                'data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent',
              )}
            >
              {({ isSelected }) => (
                <>
                  <span className="min-w-0 flex-1 break-words">{o.label}</span>
                  {isSelected ? <Check {...icSm} className="shrink-0 text-accent" /> : null}
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
}

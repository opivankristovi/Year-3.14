import { useId, type ReactNode } from 'react';
import { Dialog as AriaDialog, Modal, ModalOverlay } from 'react-aria-components';
import { Button } from './Button';
import { cn } from './ui';

export type DialogVariant = 'confirm' | 'destructive' | 'form';

export interface DialogBodyProps {
  variant?: DialogVariant;
  title: string;
  description?: string;
  /** Form fields for the form variant. */
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  submitting?: boolean;
  /** Inline message in danger colour. */
  error?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  headingId?: string;
}

/** The dialog card without overlay behaviour; also used for static previews. */
export function DialogBody({
  variant = 'confirm',
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  submitting,
  error,
  onConfirm,
  onCancel,
  headingId,
}: DialogBodyProps) {
  const label = confirmLabel ?? (variant === 'destructive' ? 'Delete' : variant === 'form' ? 'Save' : 'Continue');
  return (
    <div className="flex w-full max-w-md flex-col gap-4 rounded-lg border border-border bg-surface-raised p-6 shadow-pop">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg text-text">
          {title}
        </h2>
        {description ? <p className="text-sm text-text-muted">{description}</p> : null}
      </div>
      {children}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onPress={onCancel} isDisabled={submitting}>
          {cancelLabel}
        </Button>
        <Button
          variant={variant === 'destructive' ? 'danger' : 'primary'}
          loading={submitting}
          onPress={onConfirm}
        >
          {label}
        </Button>
      </div>
    </div>
  );
}

export interface DialogProps extends DialogBodyProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Modal: focus trap, Escape cancels, focus returns to the trigger. */
export function Dialog({ isOpen, onOpenChange, onCancel, onConfirm, ...body }: DialogProps) {
  const id = useId();
  // Every dismissal (Cancel, Escape, outside click) goes through here, so onCancel runs exactly once.
  const handleOpenChange = (open: boolean) => {
    if (!open) onCancel?.();
    onOpenChange(open);
  };
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      isDismissable={!body.submitting}
      isKeyboardDismissDisabled={body.submitting}
      className={cn('fixed inset-0 z-50 flex items-center justify-center bg-bg/70 p-4 kt-fade-in')}
    >
      <Modal>
        <AriaDialog aria-labelledby={id} className="outline-none">
          <DialogBody
            {...body}
            headingId={id}
            onCancel={() => handleOpenChange(false)}
            onConfirm={onConfirm}
          />
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}

import { useId, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";

type BaseFieldProps = {
  label: string;
  hint?: string;
  error?: string;
};

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> &
  BaseFieldProps & {
    id?: string;
    ref?: Ref<HTMLInputElement>;
  };

export function Input({
  label,
  hint,
  error,
  id,
  ref,
  className = "",
  disabled,
  ...props
}: InputProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-[0.8125rem] font-semibold text-[var(--color-ink)]">
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={[
          "min-h-11 w-full rounded-[var(--radius-md)] border bg-[var(--color-surface-elevated)] px-3.5 py-2 text-[0.9375rem] text-[var(--color-ink)]",
          "placeholder:text-[var(--color-ink-muted)] transition-colors",
          "disabled:cursor-not-allowed disabled:bg-[var(--color-disabled-bg)] disabled:text-[var(--color-disabled-ink)]",
          error
            ? "border-[var(--color-error)]"
            : "border-[var(--color-border-strong)] hover:border-[var(--color-teal)]",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        {...props}
      />
      {error && (
        <p id={errorId} role="alert" className="text-[0.8125rem] font-medium text-[var(--color-error)]">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-[0.8125rem] text-[var(--color-ink-muted)]">
          {hint}
        </p>
      )}
    </div>
  );
}

type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> &
  BaseFieldProps & {
    id?: string;
    ref?: Ref<HTMLTextAreaElement>;
    trailingControl?: ReactNode;
  };

export function Textarea({
  label,
  hint,
  error,
  id,
  rows = 3,
  className = "",
  disabled,
  trailingControl,
  ...props
}: TextareaProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fieldId} className="text-[0.8125rem] font-semibold text-[var(--color-ink)]">
        {label}
      </label>
      <div className="flex items-end gap-2">
        <textarea
          id={fieldId}
          rows={rows}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={[
            "w-full min-w-0 flex-1 rounded-[var(--radius-md)] border bg-[var(--color-surface-elevated)] px-3.5 py-2.5 text-[0.9375rem] text-[var(--color-ink)]",
            "placeholder:text-[var(--color-ink-muted)] transition-colors resize-y",
            "disabled:cursor-not-allowed disabled:bg-[var(--color-disabled-bg)] disabled:text-[var(--color-disabled-ink)]",
            error
              ? "border-[var(--color-error)]"
              : "border-[var(--color-border-strong)] hover:border-[var(--color-teal)]",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
          {...props}
        />
        {trailingControl}
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-[0.8125rem] font-medium text-[var(--color-error)]">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-[0.8125rem] text-[var(--color-ink-muted)]">
          {hint}
        </p>
      )}
    </div>
  );
}

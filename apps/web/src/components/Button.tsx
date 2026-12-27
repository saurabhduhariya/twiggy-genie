import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { SpinnerIcon } from "./Icons";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--color-teal)] text-[var(--color-on-teal)] border border-[var(--color-teal)] enabled:hover:bg-[var(--color-teal-hover)] enabled:active:bg-[var(--color-teal-active)]",
  secondary:
    "bg-[var(--color-surface-elevated)] text-[var(--color-ink)] border border-[var(--color-border-strong)] enabled:hover:bg-[var(--color-teal-soft)] enabled:active:bg-[var(--color-surface-subtle)]",
  ghost:
    "bg-transparent text-[var(--color-ink-secondary)] border border-transparent enabled:hover:bg-[var(--color-teal-soft)] enabled:hover:underline enabled:hover:text-[var(--color-ink)] enabled:active:bg-[var(--color-surface-subtle)]",
  destructive:
    "bg-[var(--color-error)] text-white border border-[var(--color-error)] enabled:hover:bg-[var(--color-error-hover)] enabled:active:bg-[var(--color-error-active)]",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-11 px-3 py-1.5 text-sm gap-1.5",
  md: "min-h-11 px-4 py-2.5 text-base gap-2",
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingLabel?: string;
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  loadingLabel,
  disabled = false,
  type = "button",
  className = "",
  children,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      type={type}
      data-button-variant={variant}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={[
        "inline-flex items-center justify-center rounded-[var(--radius-md)] font-semibold transition-colors",
        "cursor-pointer disabled:cursor-not-allowed disabled:bg-[var(--color-disabled-bg)] disabled:text-[var(--color-disabled-ink)] disabled:border-[var(--color-border)]",
        variantClasses[variant],
        sizeClasses[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {loading && <SpinnerIcon size={16} />}
      <span>{loading && loadingLabel ? loadingLabel : children}</span>
    </button>
  );
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  variant?: "secondary" | "ghost";
  children: ReactNode;
};

export function IconButton({
  label,
  variant = "ghost",
  type = "button",
  className = "",
  children,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={[
        "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-md)] transition-colors",
        "cursor-pointer disabled:cursor-not-allowed disabled:bg-[var(--color-disabled-bg)] disabled:text-[var(--color-disabled-ink)]",
        variant === "secondary"
          ? "bg-[var(--color-surface-elevated)] text-[var(--color-ink)] border border-[var(--color-border-strong)] enabled:hover:bg-[var(--color-teal-soft)]"
          : "bg-transparent text-[var(--color-ink-secondary)] border border-transparent enabled:hover:bg-[var(--color-teal-soft)] enabled:hover:text-[var(--color-ink)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {children}
    </button>
  );
}

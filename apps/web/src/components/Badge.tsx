import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "teal" | "saffron" | "success" | "warning" | "error" | "info";

const toneClasses: Record<BadgeTone, string> = {
  neutral:
    "bg-[var(--color-surface)] text-[var(--color-ink-secondary)] border-[var(--color-border)]",
  teal: "bg-[var(--color-teal-soft)] text-[var(--color-teal)] border-[var(--color-teal-border)]",
  saffron:
    "bg-[var(--color-saffron-soft)] text-[var(--color-saffron-ink)] border-[var(--color-saffron-border)]",
  success:
    "bg-[var(--color-success-soft)] text-[var(--color-success)] border-[var(--color-success-border)]",
  warning:
    "bg-[var(--color-warning-soft)] text-[var(--color-warning)] border-[var(--color-warning-border)]",
  error:
    "bg-[var(--color-error-soft)] text-[var(--color-error)] border-[var(--color-error-border)]",
  info: "bg-[var(--color-info-soft)] text-[var(--color-info)] border-[var(--color-info-border)]",
};

type BadgeProps = {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
};

export function Badge({ tone = "neutral", children, className = "" }: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-0.5 text-sm font-semibold tracking-wide",
        toneClasses[tone],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </span>
  );
}

import type { ReactNode } from "react";
import { AlertCircleIcon, SpinnerIcon } from "./Icons";

type SkeletonProps = {
  className?: string;
};

export function Skeleton({ className = "h-4 w-full" }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`tg-skeleton rounded-[var(--radius-sm)] bg-[var(--color-surface-subtle)] ${className}`}
    />
  );
}

type LoadingStateProps = {
  label?: string;
  lines?: number;
};

export function LoadingState({ label = "Loading…", lines = 3 }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div className="flex items-center gap-2 text-sm font-medium text-[var(--color-ink-secondary)]">
        <SpinnerIcon size={16} className="text-[var(--color-teal)]" />
        <span>{label}</span>
      </div>
      <div className="flex flex-col gap-2">
        {[1, 2, 3, 4, 5].slice(0, lines).map((lineNumber) => (
          <Skeleton
            key={`skeleton-line-${lineNumber}`}
            className={lineNumber === lines ? "h-3.5 w-2/3" : "h-3.5 w-full"}
          />
        ))}
      </div>
    </div>
  );
}

type EmptyStateProps = {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
};

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = "",
}: EmptyStateProps) {
  return (
    <div
      className={[
        "flex flex-col items-start gap-2 rounded-[var(--radius-md)] border border-dashed border-[var(--color-border-strong)] bg-[color-mix(in_srgb,var(--color-surface)_65%,transparent)] p-4",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {icon && <div className="text-[var(--color-ink-muted)]">{icon}</div>}
      <p className="text-sm font-semibold text-[var(--color-ink)]">{title}</p>
      <p className="text-[0.8125rem] leading-relaxed text-[var(--color-ink-muted)]">{description}</p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

type ErrorStateProps = {
  title?: string;
  description: string;
  action?: ReactNode;
  className?: string;
};

export function ErrorState({
  title = "Something went wrong",
  description,
  action,
  className = "",
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={[
        "flex flex-col items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-error-border)] bg-[var(--color-error-soft)] p-4",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-error)]">
        <AlertCircleIcon size={18} />
        <span>{title}</span>
      </div>
      <p className="text-[0.8125rem] leading-relaxed text-[var(--color-ink-secondary)]">
        {description}
      </p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

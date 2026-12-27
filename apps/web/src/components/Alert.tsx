import type { ReactNode } from "react";
import { AlertCircleIcon, AlertTriangleIcon, CheckCircleIcon, InfoIcon } from "./Icons";

export type AlertTone = "info" | "success" | "warning" | "error";

const toneStyles: Record<AlertTone, { container: string; label: string }> = {
  info: {
    container:
      "bg-[var(--color-info-soft)] border-[var(--color-info-border)] text-[var(--color-info)]",
    label: "Information",
  },
  success: {
    container:
      "bg-[var(--color-success-soft)] border-[var(--color-success-border)] text-[var(--color-success)]",
    label: "Success",
  },
  warning: {
    container:
      "bg-[var(--color-warning-soft)] border-[var(--color-warning-border)] text-[var(--color-warning)]",
    label: "Warning",
  },
  error: {
    container:
      "bg-[var(--color-error-soft)] border-[var(--color-error-border)] text-[var(--color-error)]",
    label: "Error",
  },
};

function ToneIcon({ tone }: { tone: AlertTone }) {
  switch (tone) {
    case "success":
      return <CheckCircleIcon size={18} className="mt-0.5 shrink-0" />;
    case "warning":
      return <AlertTriangleIcon size={18} className="mt-0.5 shrink-0" />;
    case "error":
      return <AlertCircleIcon size={18} className="mt-0.5 shrink-0" />;
    case "info":
      return <InfoIcon size={18} className="mt-0.5 shrink-0" />;
  }
}

type AlertProps = {
  tone?: AlertTone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
};

export function Alert({ tone = "info", title, children, action, className = "" }: AlertProps) {
  const style = toneStyles[tone];
  const role = tone === "error" || tone === "warning" ? "alert" : "status";

  return (
    <div
      role={role}
      className={[
        "flex flex-wrap items-start gap-3 rounded-[var(--radius-md)] border px-3.5 py-3 text-sm",
        style.container,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <ToneIcon tone={tone} />
      <div className="min-w-0 flex-[1_1_10rem] wrap-anywhere">
        {title ? (
          <p className="font-semibold leading-snug">{title}</p>
        ) : (
          <span className="sr-only">{style.label}: </span>
        )}
        <div
          className={
            title ? "mt-0.5 text-[var(--color-ink-secondary)]" : "text-[var(--color-ink-secondary)]"
          }
        >
          {children}
        </div>
      </div>
      {action && <div className="max-w-full">{action}</div>}
    </div>
  );
}

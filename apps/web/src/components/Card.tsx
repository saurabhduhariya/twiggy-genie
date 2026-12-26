import type { HTMLAttributes, ReactNode } from "react";

type CardProps = HTMLAttributes<HTMLElement> & {
  as?: "section" | "article" | "div";
  tone?: "elevated" | "paper" | "canvas";
};

const toneClasses = {
  elevated: "bg-[var(--color-surface-elevated)] shadow-[var(--shadow-card)]",
  paper: "bg-[var(--color-surface)]",
  canvas: "bg-[var(--color-canvas)]",
};

export function Card({
  as = "section",
  tone = "elevated",
  className = "",
  children,
  ...props
}: CardProps) {
  const Tag = as;
  return (
    <Tag
      className={[
        "rounded-[var(--radius-lg)] border border-[var(--color-border)] p-4 sm:p-5",
        toneClasses[tone],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {children}
    </Tag>
  );
}

type SectionHeadingProps = {
  as?: "h2" | "h3";
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
};

export function SectionHeading({
  as = "h2",
  title,
  subtitle,
  action,
  className = "",
}: SectionHeadingProps) {
  const Heading = as;
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-2 ${className}`}>
      <div className="min-w-0">
        <Heading className={as === "h2" ? "text-lg font-bold leading-snug" : "text-base font-bold"}>
          {title}
        </Heading>
        {subtitle && (
          <p className="mt-0.5 text-[0.8125rem] text-[var(--color-ink-muted)]">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Divider({ className = "" }: { className?: string }) {
  return <hr className={`my-4 border-0 border-t border-[var(--color-border)] ${className}`} />;
}

import type { ReactNode } from "react";
import { Badge, BrandWordmark, Card } from "../components";

type AuthLayoutProps = {
  title: string;
  subtitle: string;
  modeBadge?: string;
  children: ReactNode;
  footer?: ReactNode;
};

export function AuthLayout({
  title,
  subtitle,
  modeBadge,
  children,
  footer,
}: AuthLayoutProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="border-b border-[var(--color-border)] bg-[var(--color-canvas)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <BrandWordmark />
          {modeBadge && <Badge tone="saffron">{modeBadge}</Badge>}
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-12"
      >
        <Card as="section" tone="elevated" className="p-5 sm:p-7">
          <div className="border-b border-[var(--color-border)] pb-4">
            <h1 className="text-2xl font-bold leading-tight text-[var(--color-ink)]">{title}</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
              {subtitle}
            </p>
          </div>

          <div className="mt-5">{children}</div>

          {footer && (
            <div className="mt-5 border-t border-[var(--color-border)] pt-4 text-sm text-[var(--color-ink-secondary)]">
              {footer}
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}

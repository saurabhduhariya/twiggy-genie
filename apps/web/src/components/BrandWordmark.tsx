import { BrandMark } from "./Icons";

type BrandWordmarkProps = {
  compact?: boolean;
};

export function BrandWordmark({ compact = false }: BrandWordmarkProps) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <BrandMark size={compact ? 26 : 30} className="shrink-0" />
      <span className="flex flex-col leading-none">
        <span
          className="whitespace-nowrap font-bold tracking-tight text-[var(--color-ink)]"
          style={{ fontFamily: "var(--font-display)", fontSize: compact ? "1.05rem" : "1.175rem" }}
        >
          Twiggy Genie
        </span>
        {!compact && (
          <span className="mt-0.5 text-[0.6875rem] font-medium tracking-wide text-[var(--color-ink-muted)] uppercase">
            Kitchen Notebook
          </span>
        )}
      </span>
    </span>
  );
}

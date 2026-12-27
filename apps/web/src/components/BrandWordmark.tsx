import { BrandMark } from "./Icons";

export function BrandWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="wordmark">
      <BrandMark size={compact ? 28 : 32} />
      Twiggy Genie
    </span>
  );
}

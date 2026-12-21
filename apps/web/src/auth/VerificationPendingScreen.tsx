import { Alert, Button } from "../components";
import type { AppPath } from "../navigation/routes";
import { AuthLayout } from "./AuthLayout";

type VerificationPendingScreenProps = {
  email: string;
  onNavigate: (path: AppPath) => void;
  modeBadge?: string;
};

export function VerificationPendingScreen({
  email,
  onNavigate,
  modeBadge,
}: VerificationPendingScreenProps) {
  return (
    <AuthLayout
      title="Check your email"
      subtitle="Verify your email address before signing in to Twiggy Genie."
      {...(modeBadge ? { modeBadge } : {})}
      footer={
        <span>
          Already verified your address?{" "}
          <button
            type="button"
            onClick={() => onNavigate("/login")}
            className="cursor-pointer font-semibold text-[var(--color-teal)] underline underline-offset-2 hover:text-[var(--color-teal-hover)]"
          >
            Return to sign in
          </button>
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        <Alert tone="info" title="Verification required">
          We sent a verification link to{" "}
          <strong className="break-all text-[var(--color-ink)]">{email}</strong>. Your account
          stays locked until verification is confirmed by the authentication provider.
        </Alert>

        <p className="text-sm leading-relaxed text-[var(--color-ink-secondary)]">
          Open the link in your inbox, then return here to sign in with your email and password.
        </p>

        <Button variant="primary" onClick={() => onNavigate("/login")} className="w-full">
          Back to sign in
        </Button>
      </div>
    </AuthLayout>
  );
}

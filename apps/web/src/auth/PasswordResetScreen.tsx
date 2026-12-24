import { useRef, useState, type FormEvent } from "react";
import { operations } from "@twiggy/contracts";
import { Alert, Button, Divider, Input } from "../components";
import type { AppPath } from "../navigation/routes";
import { AuthLayout } from "./AuthLayout";
import { formatAuthError, isAbortedError, normalizeError } from "./errors";
import { useSession } from "./SessionContext";

type PasswordResetScreenProps = {
  onNavigate: (path: AppPath) => void;
  modeBadge?: string;
};

export function PasswordResetScreen({ onNavigate, modeBadge }: PasswordResetScreenProps) {
  const { requestReset } = useSession();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const trimmed = email.trim();
    const parsed = operations.requestReset.args.safeParse([trimmed]);
    if (!parsed.success) {
      setEmailError("Enter a valid email address.");
      setSubmitError(null);
      emailRef.current?.focus();
      return;
    }

    setEmailError(null);
    setSubmitError(null);
    setBusy(true);
    try {
      await requestReset(parsed.data[0]);
      setSubmitted(true);
    } catch (err) {
      if (isAbortedError(err)) return;
      setSubmitError(formatAuthError(normalizeError(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your email address to request a password reset link."
      {...(modeBadge ? { modeBadge } : {})}
      footer={
        <span>
          Remembered your password?{" "}
          <button
            type="button"
            onClick={() => onNavigate("/login")}
            className="cursor-pointer font-semibold text-[var(--color-teal)] underline underline-offset-2 hover:text-[var(--color-teal-hover)]"
          >
            Back to sign in
          </button>
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        {submitted ? (
          <Alert tone="success" title="Reset request received">
            If an account exists for that email address, password reset instructions have been
            sent.
          </Alert>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            {submitError && (
              <Alert tone="error" title="Could not send reset email">
                {submitError}
              </Alert>
            )}

            <Input
              ref={emailRef}
              id="reset-email"
              name="email"
              type="email"
              label="Email address"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
              {...(emailError ? { error: emailError } : {})}
            />

            <Button
              type="submit"
              variant="primary"
              loading={busy}
              loadingLabel="Sending reset link…"
              className="w-full"
            >
              Send reset link
            </Button>
          </form>
        )}

        <Divider />

        <section aria-labelledby="recovery-heading" className="flex flex-col gap-2">
          <h2 id="recovery-heading" className="text-base font-bold text-[var(--color-ink)]">
            Completing password recovery
          </h2>
          <Alert tone="warning" title="Verified recovery session required">
            Setting a new password requires opening a verified recovery link issued by the
            authentication provider. Direct anonymous password updates are disabled.
          </Alert>
        </section>
      </div>
    </AuthLayout>
  );
}

import { useRef, useState, type FormEvent } from "react";
import { Credentials } from "@twiggy/contracts";
import { Alert, Button, Input } from "../components";
import type { AppPath } from "../navigation/routes";
import { AuthLayout } from "./AuthLayout";
import { formatAuthError, isAbortedError, normalizeError } from "./errors";
import { useSession } from "./SessionContext";

type LoginScreenProps = {
  onNavigate: (path: AppPath) => void;
  modeBadge?: string;
};

export function LoginScreen({ onNavigate, modeBadge }: LoginScreenProps) {
  const { signIn, sessionError } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const trimmedEmail = email.trim();
    const errors: { email?: string; password?: string } = {};
    if (!trimmedEmail) {
      errors.email = "Enter your email address.";
    }
    if (!password) {
      errors.password = "Enter your password.";
    }

    const parsed = Credentials.safeParse({ email: trimmedEmail, password });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "email" && !errors.email) {
          errors.email = "Enter a valid email address.";
        }
        if (issue.path[0] === "password" && !errors.password) {
          errors.password = "Enter your password.";
        }
      }
    }

    if (errors.email || errors.password || !parsed.success) {
      setFieldErrors(errors);
      setSubmitError(null);
      if (errors.email) {
        emailRef.current?.focus();
      } else if (errors.password) {
        passwordRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setBusy(true);
    try {
      const result = await signIn(parsed.data);
      setPassword("");
      if (result.state === "verificationPending") {
        onNavigate("/verify");
      } else if (result.state === "authenticated") {
        onNavigate("/chat");
      }
    } catch (err) {
      setPassword("");
      if (isAbortedError(err)) return;
      setSubmitError(formatAuthError(normalizeError(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title="Sign in to Twiggy Genie"
      subtitle="Access your dietary preferences, delivery addresses, and personalized food assistant."
      {...(modeBadge ? { modeBadge } : {})}
      footer={
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span>
            New to Twiggy Genie?{" "}
            <button
              type="button"
              onClick={() => onNavigate("/signup")}
              className="cursor-pointer font-semibold text-[var(--color-teal)] underline underline-offset-2 hover:text-[var(--color-teal-hover)]"
            >
              Create an account
            </button>
          </span>
          <button
            type="button"
            onClick={() => onNavigate("/reset")}
            className="cursor-pointer self-start font-semibold text-[var(--color-ink-secondary)] underline underline-offset-2 hover:text-[var(--color-ink)] sm:self-auto"
          >
            Forgot password?
          </button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {sessionError && (
          <Alert tone="warning" title="Session check failed">
            {formatAuthError(sessionError)}
          </Alert>
        )}

        {submitError && (
          <Alert tone="error" title="Could not sign in">
            {submitError}
          </Alert>
        )}

        <Input
          ref={emailRef}
          id="login-email"
          name="email"
          type="email"
          label="Email address"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={busy}
          {...(fieldErrors.email ? { error: fieldErrors.email } : {})}
        />

        <div className="flex flex-col gap-1.5">
          <Input
            ref={passwordRef}
            id="login-password"
            name="password"
            type={showPassword ? "text" : "password"}
            label="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
            {...(fieldErrors.password ? { error: fieldErrors.password } : {})}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              className="cursor-pointer rounded-[var(--radius-sm)] px-2 py-1 text-xs font-semibold text-[var(--color-teal)] hover:bg-[var(--color-surface)]"
            >
              {showPassword ? "Hide password" : "Show password"}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          variant="primary"
          loading={busy}
          loadingLabel="Signing in…"
          className="mt-1 w-full"
        >
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}

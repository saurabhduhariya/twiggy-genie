import { useRef, useState, type FormEvent } from "react";
import { Credentials } from "@twiggy/contracts";
import { Alert, Button, Input } from "../components";
import type { AppPath } from "../navigation/routes";
import { AuthLayout } from "./AuthLayout";
import { formatAuthError, isAbortedError, normalizeError } from "./errors";
import { useSession } from "./SessionContext";

type SignupScreenProps = {
  onNavigate: (path: AppPath) => void;
  modeBadge?: string;
};

export function SignupScreen({ onNavigate, modeBadge }: SignupScreenProps) {
  const { signUp } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const trimmedEmail = email.trim();
    const errors: { email?: string; password?: string; confirmPassword?: string } = {};
    if (!trimmedEmail) errors.email = "Enter your email address.";
    if (!password) errors.password = "Enter a password.";
    if (password && confirmPassword !== password) {
      errors.confirmPassword = "Passwords do not match.";
    }

    const parsed = Credentials.safeParse({ email: trimmedEmail, password });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "email" && !errors.email) {
          errors.email = "Enter a valid email address.";
        }
        if (issue.path[0] === "password" && !errors.password) {
          errors.password = "Enter a password.";
        }
      }
    }

    if (errors.email || errors.password || errors.confirmPassword || !parsed.success) {
      setFieldErrors(errors);
      setSubmitError(null);
      if (errors.email) emailRef.current?.focus();
      else if (errors.password) passwordRef.current?.focus();
      else if (errors.confirmPassword) confirmRef.current?.focus();
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setBusy(true);
    try {
      const result = await signUp(parsed.data);
      setPassword("");
      setConfirmPassword("");
      if (result.state === "verificationPending") {
        onNavigate("/verify");
      } else if (result.state === "authenticated") {
        onNavigate("/chat");
      }
    } catch (err) {
      setPassword("");
      setConfirmPassword("");
      if (isAbortedError(err)) return;
      setSubmitError(formatAuthError(normalizeError(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Set up your personal kitchen notebook with dietary, allergen, and budget preferences."
      {...(modeBadge ? { modeBadge } : {})}
      footer={
        <span>
          Already have an account?{" "}
          <button
            type="button"
            onClick={() => onNavigate("/login")}
            className="cursor-pointer font-semibold text-[var(--color-teal)] underline underline-offset-2 hover:text-[var(--color-teal-hover)]"
          >
            Sign in
          </button>
        </span>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {submitError && (
          <Alert tone="error" title="Could not create account">
            {submitError}
          </Alert>
        )}

        <Input
          ref={emailRef}
          id="signup-email"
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

        <Input
          ref={passwordRef}
          id="signup-password"
          name="password"
          type={showPassword ? "text" : "password"}
          label="Password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
          {...(fieldErrors.password ? { error: fieldErrors.password } : {})}
        />

        <div className="flex flex-col gap-1.5">
          <Input
            ref={confirmRef}
            id="signup-confirm-password"
            name="confirmPassword"
            type={showPassword ? "text" : "password"}
            label="Confirm password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={busy}
            {...(fieldErrors.confirmPassword ? { error: fieldErrors.confirmPassword } : {})}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              className="cursor-pointer rounded-[var(--radius-sm)] px-2 py-1 text-xs font-semibold text-[var(--color-teal)] hover:bg-[var(--color-surface)]"
            >
              {showPassword ? "Hide passwords" : "Show passwords"}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          variant="primary"
          loading={busy}
          loadingLabel="Creating account…"
          className="mt-1 w-full"
        >
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}

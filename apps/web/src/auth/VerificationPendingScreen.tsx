import { Button } from "../components";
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
      subtitle="Open the verification link we sent to this address, then sign in."
      {...(modeBadge ? { modeBadge } : {})}
    >
      <div className="flex flex-col gap-4">
        <strong className="break-all">{email}</strong>
        <Button variant="primary" onClick={() => onNavigate("/login")} className="w-full">
          Back to sign in
        </Button>
      </div>
    </AuthLayout>
  );
}

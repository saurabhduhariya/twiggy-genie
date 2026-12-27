import { useState, useEffect, useRef } from "react";
import type { Address } from "@twiggy/contracts";
import { isAbortedError, normalizeError } from "../auth/errors";
import { useSession } from "../auth/SessionContext";
import { Badge, BrandWordmark, Button } from "../components";
import { AddressForm } from "./AddressForm";
import { PreferencesForm, type PreferencesDraft } from "./PreferencesForm";
import {
  formatAddressError,
  validateProfilePayload,
  type ValidatedAddressInput,
} from "./validation";

type SetupScreenProps = {
  modeBadge?: string;
};

export function SetupScreen({ modeBadge }: SetupScreenProps) {
  const { profile, replaceAddress, addAddress, saveProfile, signOut } = useSession();
  const [savedAddress, setSavedAddress] = useState<Address | null>(null);
  const [addressBusy, setAddressBusy] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);

  const [editing, setEditing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (editing || savedAddress) heading.current?.focus();
  }, [savedAddress, editing]);

  async function handleSaveAddress(input: ValidatedAddressInput) {
    setAddressBusy(true);
    setAddressError(null);
    try {
      const created = savedAddress
        ? await replaceAddress(savedAddress.id, { ...input, version: savedAddress.version })
        : await addAddress(input);
      setEditing(false);
      setSavedAddress(created);
    } catch (err) {
      if (isAbortedError(err)) return;
      setAddressError(formatAddressError(normalizeError(err)));
    } finally {
      setAddressBusy(false);
    }
  }

  async function handleSaveProfile(draft: PreferencesDraft) {
    if (!savedAddress) {
      setProfileError("Save a delivery address first before completing setup.");
      return;
    }

    const version = profile?.version ?? 0;
    const validated = validateProfilePayload({
      diet: draft.diet,
      allergens: draft.allergens,
      budget: draft.budget,
      addressId: savedAddress.id,
      version,
    });
    if (!validated.ok) {
      setProfileError(validated.error);
      return;
    }

    setProfileBusy(true);
    setProfileError(null);
    try {
      await saveProfile(validated.value);
    } catch (err) {
      if (isAbortedError(err)) return;
      setProfileError(normalizeError(err).message);
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleSignOut() {
    if (signOutBusy) return;
    setSignOutBusy(true);
    try {
      await signOut();
    } catch (err) {
      if (isAbortedError(err)) return;
      setSignOutBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="border-b border-[var(--color-border)] bg-[var(--color-canvas)]">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <BrandWordmark compact />
          <div className="flex items-center gap-2">
            {modeBadge && <Badge tone="saffron">{modeBadge}</Badge>}
            <Button
              variant="secondary"
              size="sm"
              loading={signOutBusy}
              loadingLabel="Signing out…"
              onClick={handleSignOut}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8"
      >
        <div>
          <p className="helper">Step {savedAddress && !editing ? "2" : "1"} of 2</p>
          <h1 ref={heading} tabIndex={-1} className="mt-3">
            {savedAddress && !editing ? "What can you eat?" : "Where should we deliver?"}
          </h1>
        </div>
        {savedAddress && !editing ? (
          <div className="pair border-y border-[var(--color-border)] py-3">
            <div>
              <p className="helper">Delivery address confirmed</p>
              {savedAddress.label} · {savedAddress.city}
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={profileBusy}
              onClick={() => setEditing(true)}
            >
              Edit address
            </Button>
          </div>
        ) : (
          <AddressForm
            {...(savedAddress
              ? {
                  initialValue: savedAddress,
                  onCancel: () => {
                    setEditing(false);
                    setAddressError(null);
                  },
                }
              : {})}
            submitLabel="Save delivery address"
            busy={addressBusy}
            serverError={addressError}
            onSubmit={handleSaveAddress}
          />
        )}
        {savedAddress && (
          <div hidden={editing}>
            <p className="mb-4">
              Vegetarian is the default. Check your diet and exclusions before continuing.
            </p>
            <PreferencesForm
              initialDiet={profile?.diet ?? "veg"}
              initialAllergens={profile?.allergens ?? []}
              initialBudget={profile?.budget ?? null}
              submitLabel="Save profile & continue"
              submitDisabled={!savedAddress}
              busy={profileBusy}
              serverError={profileError}
              onSubmit={handleSaveProfile}
            />
          </div>
        )}
      </main>
    </div>
  );
}

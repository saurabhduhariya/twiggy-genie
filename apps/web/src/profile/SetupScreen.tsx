import { useState } from "react";
import type { Address } from "@twiggy/contracts";
import { isAbortedError, normalizeError } from "../auth/errors";
import { useSession } from "../auth/SessionContext";
import {
  Alert,
  Badge,
  BrandWordmark,
  Button,
  Card,
  Divider,
  SectionHeading,
} from "../components";
import { AddressForm, type ValidatedAddressInput } from "./AddressForm";
import { PreferencesForm, type PreferencesDraft } from "./PreferencesForm";
import { validateProfilePayload } from "./validation";

type SetupScreenProps = {
  modeBadge?: string;
};

export function SetupScreen({ modeBadge }: SetupScreenProps) {
  const { session, profile, addAddress, saveProfile, signOut } = useSession();
  const [savedAddress, setSavedAddress] = useState<Address | null>(null);
  const [addressBusy, setAddressBusy] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);

  const userEmail = session !== "loading" && session.state === "authenticated" ? session.email : "";

  async function handleSaveAddress(input: ValidatedAddressInput) {
    setAddressBusy(true);
    setAddressError(null);
    try {
      const created = await addAddress(input);
      setSavedAddress(created);
    } catch (err) {
      if (isAbortedError(err)) return;
      setAddressError(normalizeError(err).message);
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
        <div className="border-b border-[var(--color-border)] pb-4">
          <Badge tone="teal">Required setup</Badge>
          <h1 className="mt-2.5 text-2xl font-bold leading-tight text-[var(--color-ink)] sm:text-3xl">
            Complete your delivery &amp; dietary profile
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
            Signed in as <strong className="break-all text-[var(--color-ink)]">{userEmail}</strong>.
            Twiggy Genie requires a delivery address and dietary preferences before recommending or
            ordering food.
          </p>
        </div>

        <Card as="section" tone="elevated" aria-labelledby="setup-address-heading">
          <SectionHeading
            title="Step 1 · Delivery address"
            subtitle="Save a delivery address in one of the six supported cities first."
            action={
              savedAddress ? (
                <Badge tone="success">Saved</Badge>
              ) : (
                <Badge tone="saffron">Required</Badge>
              )
            }
          />
          <div id="setup-address-heading" className="sr-only">
            Step 1 Delivery address
          </div>
          <Divider />

          {savedAddress ? (
            <Alert tone="success" title="Delivery address confirmed">
              {savedAddress.label} · {savedAddress.city} ({savedAddress.lat}, {savedAddress.lng})
            </Alert>
          ) : (
            <AddressForm
              submitLabel="Save delivery address"
              busy={addressBusy}
              serverError={addressError}
              onSubmit={handleSaveAddress}
            />
          )}
        </Card>

        <Card as="section" tone="elevated" aria-labelledby="setup-preferences-heading">
          <SectionHeading
            title="Step 2 · Dietary, allergen & budget rules"
            subtitle="Review your restrictions before saving your profile."
            action={
              savedAddress ? (
                <Badge tone="teal">Ready</Badge>
              ) : (
                <Badge tone="neutral">Waiting for address</Badge>
              )
            }
          />
          <div id="setup-preferences-heading" className="sr-only">
            Step 2 Dietary, allergen and budget rules
          </div>
          <Divider />

          {!savedAddress && (
            <div className="mb-4">
              <Alert tone="info">
                Save your delivery address in Step 1 first. Your profile references the confirmed
                address ID.
              </Alert>
            </div>
          )}

          <PreferencesForm
            initialDiet={profile?.diet ?? "veg"}
            initialAllergens={profile?.allergens ?? []}
            initialBudget={profile?.budget ?? null}
            activeAddressSummary={
              savedAddress ? `${savedAddress.label} · ${savedAddress.city}` : null
            }
            submitLabel="Save profile & continue"
            submitDisabled={!savedAddress}
            busy={profileBusy}
            serverError={profileError}
            onSubmit={handleSaveProfile}
          />
        </Card>
      </main>
    </div>
  );
}

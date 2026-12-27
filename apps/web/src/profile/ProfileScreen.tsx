import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Address, Profile } from "@twiggy/contracts";
import { isAbortedError, isVersionConflictError, normalizeError } from "../auth/errors";
import { useSession } from "../auth/SessionContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  Divider,
  EmptyState,
  MapPinIcon,
  SectionHeading,
} from "../components";
import { AddressForm } from "./AddressForm";
import { PreferencesForm, type PreferencesDraft } from "./PreferencesForm";
import {
  formatAddressError,
  formatBudgetInr,
  getAllergenLabel,
  getDietLabel,
  validateAddressUpdatePayload,
  validateProfilePayload,
  type ValidatedAddressInput,
} from "./validation";

export function ProfileScreen({ cartSettings }: { cartSettings?: ReactNode }) {
  const {
    session,
    profile,
    addresses,
    addressesLoaded,
    previewInvalidationCount,
    reloadProfile,
    saveProfile,
    loadAddresses,
    addAddress,
    replaceAddress,
    archiveAddress,
    signOut,
  } = useSession();

  const [formKey, setFormKey] = useState(0);
  const [saveBusy, setSaveBusy] = useState(false);
  const [reloadBusy, setReloadBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<{
    draft: PreferencesDraft;
    latest: Profile;
    destination: Address | null;
  } | null>(null);

  const [addressReview, setAddressReview] = useState<{
    draft: PreferencesDraft;
    destination: Address;
    version: number;
  } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Address | null>(null);
  const [addrBusy, setAddrBusy] = useState(false);
  const [addrError, setAddrError] = useState<string | null>(null);
  const [addrNotice, setAddrNotice] = useState<string | null>(null);
  const [addingAddress, setAddingAddress] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);

  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!saveBusy && (saveSuccess || saveError || conflictState)) {
      feedback.current?.focus({ preventScroll: true });
      feedback.current?.scrollIntoView({ block: "start" });
    }
  }, [saveBusy, saveSuccess, saveError, conflictState]);

  if (!profile) return null;

  const userEmail = session !== "loading" && session.state === "authenticated" ? session.email : "";
  const savedProfile = conflictState?.latest ?? profile;

  const changesLocked = addrBusy || saveBusy || reloadBusy || !!conflictState;
  const savedAddress = addresses.find((item) => item.id === savedProfile.addressId);

  async function handleSaveProfile(
    draft: PreferencesDraft,
    targetVersion: number,
    destination: Address | null,
  ) {
    if (!profile || saveBusy || reloadBusy || addrBusy) return;
    setAddressReview(null);
    setSaveSuccess(null);
    const validated = validateProfilePayload({
      diet: draft.diet,
      allergens: draft.allergens,
      budget: draft.budget,
      addressId: destination?.id ?? profile.addressId,
      version: targetVersion,
    });
    if (!validated.ok) {
      setSaveError(validated.error);
      return;
    }

    setSaveBusy(true);
    setSaveError(null);
    try {
      await saveProfile(validated.value);
      setConflictState(null);
      setSaveSuccess(
        destination
          ? `Profile saved. Delivering to ${destination.label}, ${destination.city}.`
          : "Profile saved.",
      );
      setFormKey((k) => k + 1);
    } catch (err) {
      if (isAbortedError(err)) return;
      if (isVersionConflictError(err)) {
        try {
          const latest = await reloadProfile();
          if (!latest) return;
          setConflictState({ draft, latest, destination });
          setSaveError(null);
        } catch (reloadErr) {
          if (isAbortedError(reloadErr)) return;
          setSaveError(normalizeError(reloadErr).message);
        }
      } else {
        setSaveError(normalizeError(err).message);
      }
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleReloadProfile() {
    if (reloadBusy) return;
    setReloadBusy(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const latest = await reloadProfile();
      if (latest) {
        setConflictState(null);
        setFormKey((k) => k + 1);
        setSaveSuccess("Profile reloaded.");
      }
    } catch (err) {
      if (isAbortedError(err)) return;
      setSaveError(normalizeError(err).message);
    } finally {
      setReloadBusy(false);
    }
  }

  async function handleLoadAddresses() {
    if (addrBusy) return;
    setAddrBusy(true);
    setAddrError(null);
    setAddrNotice(null);
    try {
      await loadAddresses();
    } catch (err) {
      if (isAbortedError(err)) return;
      setAddrError(normalizeError(err).message);
    } finally {
      setAddrBusy(false);
    }
  }

  async function handleCreateAddress(input: ValidatedAddressInput) {
    setAddrBusy(true);
    setAddrError(null);
    setAddrNotice(null);
    try {
      const created = await addAddress(input);
      setAddingAddress(false);
      setAddrNotice(`Added delivery address "${created.label}" (${created.city}).`);
    } catch (err) {
      if (isAbortedError(err)) return;
      setAddrError(formatAddressError(normalizeError(err)));
    } finally {
      setAddrBusy(false);
    }
  }

  async function handleEditAddress(target: Address, input: ValidatedAddressInput) {
    const validated = validateAddressUpdatePayload(input, target.version);
    if (!validated.success) {
      setAddrError("Check the delivery address and try again.");
      return;
    }

    setAddrBusy(true);
    setAddrError(null);
    setAddrNotice(null);
    try {
      await replaceAddress(target.id, validated.data);
      setEditingAddress(null);
      setAddrNotice("Delivery address updated.");
    } catch (err) {
      if (isAbortedError(err)) return;
      if (isVersionConflictError(err)) {
        setAddrError(
          "This address changed elsewhere. Review the latest address before editing again.",
        );
        setEditingAddress(null);
        try {
          await loadAddresses();
        } catch {
          // Keep conflict notice visible even if follow-up refresh fails.
        }
      } else {
        setAddrError(formatAddressError(normalizeError(err)));
      }
    } finally {
      setAddrBusy(false);
    }
  }

  async function handleArchiveAddress(target: Address) {
    if (changesLocked || target.id === profile?.addressId) return;
    setArchiveTarget(null);
    setAddrBusy(true);
    setAddrError(null);
    setAddrNotice(null);
    try {
      await archiveAddress(target.id, target.version);
      setAddrNotice(`Archived delivery address "${target.label}".`);
    } catch (err) {
      if (isAbortedError(err)) return;
      setAddrError(normalizeError(err).message);
    } finally {
      setAddrBusy(false);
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
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight text-[var(--color-ink)] sm:text-3xl">
            Profile &amp; delivery preferences
          </h1>
          <p className="mt-1 break-all text-sm text-[var(--color-ink-secondary)]">
            Account: <strong className="text-[var(--color-ink)]">{userEmail}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={changesLocked}
            loading={reloadBusy}
            loadingLabel="Reloading…"
            onClick={handleReloadProfile}
          >
            Reload profile
          </Button>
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
      </header>

      {previewInvalidationCount > 0 && (
        <Alert tone="info">
          Review your cart again before confirming an order with these changes.
        </Alert>
      )}

      <div ref={feedback} tabIndex={-1} hidden={!saveSuccess && !saveError && !conflictState}>
        {saveError && <Alert tone="error">{saveError}</Alert>}
        {saveSuccess && <Alert tone="success">{saveSuccess}</Alert>}

        {conflictState && (
          <Alert
            tone="warning"
            title="Profile changed elsewhere"
            action={
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  loading={saveBusy}
                  onClick={() =>
                    handleSaveProfile(
                      conflictState.draft,
                      conflictState.latest.version,
                      conflictState.destination,
                    )
                  }
                >
                  Save my draft
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={saveBusy}
                  onClick={() => {
                    setConflictState(null);
                    setFormKey((k) => k + 1);
                  }}
                >
                  Discard my draft
                </Button>
              </div>
            }
          >
            <div className="space-y-1">
              <p>
                <strong>Saved</strong> · {savedAddress?.label ?? "Current delivery address"} ·{" "}
                {getDietLabel(savedProfile.diet)}, {formatBudgetInr(savedProfile.budget)}, allergen
                exclusions {savedProfile.allergens.map(getAllergenLabel).join(", ") || "none"}
              </p>
              <p>
                <strong>Your draft</strong> ·{" "}
                {conflictState.destination?.label ?? "Keep latest delivery address"} ·{" "}
                {getDietLabel(conflictState.draft.diet)},{" "}
                {formatBudgetInr(conflictState.draft.budget)}, allergen exclusions{" "}
                {conflictState.draft.allergens.map(getAllergenLabel).join(", ") || "none"}
              </p>
            </div>
          </Alert>
        )}
      </div>

      <Card as="section" tone="elevated" aria-labelledby="profile-preferences-heading">
        <SectionHeading title="Dietary, allergen & budget settings" />
        <div id="profile-preferences-heading" className="sr-only">
          Dietary, allergen and budget settings
        </div>
        <Divider className="my-3" />

        <fieldset disabled={!!conflictState || reloadBusy || addrBusy} className="min-w-0">
          <PreferencesForm
            id="profile-changes"
            key={formKey}
            initialDiet={conflictState ? conflictState.draft.diet : profile.diet}
            initialAllergens={conflictState ? conflictState.draft.allergens : profile.allergens}
            initialBudget={conflictState ? conflictState.draft.budget : profile.budget}
            submitLabel="Save profile changes"
            busy={saveBusy}
            submitDisabled={changesLocked}
            onSubmit={(draft, addressId) => {
              if (!addressId) return handleSaveProfile(draft, profile.version, null);
              const destination = addresses.find((item) => item.id === addressId);
              if (destination && destination.id !== profile.addressId) {
                setAddressReview({ draft, destination, version: profile.version });
              }
            }}
          />
        </fieldset>
      </Card>

      {cartSettings}

      <Card as="section" tone="elevated" aria-labelledby="profile-addresses-heading">
        <SectionHeading
          title="Delivery addresses"
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={changesLocked}
                loading={addrBusy && !addingAddress && !editingAddress}
                onClick={handleLoadAddresses}
              >
                {addressesLoaded ? "Refresh addresses" : "Load saved addresses"}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={changesLocked}
                onClick={() => {
                  setAddingAddress(true);
                  setEditingAddress(null);
                  setAddrError(null);
                }}
              >
                Add address
              </Button>
            </div>
          }
        />
        <div id="profile-addresses-heading" className="sr-only">
          Delivery addresses
        </div>
        <Divider className="my-3" />

        {addrNotice && (
          <div className="mb-4">
            <Alert tone="success">{addrNotice}</Alert>
          </div>
        )}

        {addrError && (
          <div className="mb-4">
            <Alert tone="error" title="Address update failed">
              {addrError}
            </Alert>
          </div>
        )}

        {addingAddress && (
          <div className="mb-4 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4">
            <p className="mb-3 text-sm font-bold text-[var(--color-ink)]">New delivery address</p>
            <AddressForm
              submitLabel="Save new address"
              busy={addrBusy || saveBusy || reloadBusy}
              onCancel={() => setAddingAddress(false)}
              onSubmit={handleCreateAddress}
            />
          </div>
        )}

        {editingAddress && (
          <div className="mb-4 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4">
            <p className="mb-3 wrap-anywhere text-sm font-bold text-[var(--color-ink)]">
              Edit &ldquo;{editingAddress.label}&rdquo;
            </p>
            <AddressForm
              key={`${editingAddress.id}-${editingAddress.version}`}
              initialValue={editingAddress}
              submitLabel="Save address changes"
              busy={addrBusy || saveBusy || reloadBusy}
              onCancel={() => setEditingAddress(null)}
              onSubmit={(input) => handleEditAddress(editingAddress, input)}
            />
          </div>
        )}

        {addresses.length === 0 ? (
          <EmptyState
            icon={<MapPinIcon size={20} />}
            title={
              addressesLoaded ? "No saved addresses returned" : "Saved addresses not loaded yet"
            }
            description={
              addressesLoaded
                ? "Add a delivery address in one of the six supported cities."
                : "Select Load saved addresses to view, edit, or archive your saved locations."
            }
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {[...addresses]
              .sort(
                (a, b) => Number(b.id === profile.addressId) - Number(a.id === profile.addressId),
              )
              .map((item) => {
                const isActive = item.id === profile.addressId;
                return (
                  <li
                    key={item.id}
                    aria-label={`${item.label}, ${item.city}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 wrap-anywhere font-semibold text-[var(--color-ink)]">
                          {item.label}
                        </span>
                        <Badge tone="neutral">{item.city}</Badge>
                        {isActive && <Badge tone="teal">Active</Badge>}
                      </div>
                      {isActive && (
                        <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                          Select another address before archiving this one.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isActive && (
                        <Button
                          type="submit"
                          form="profile-changes"
                          name="addressId"
                          value={item.id}
                          disabled={changesLocked || addingAddress || !!editingAddress}
                        >
                          Use this address
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={changesLocked}
                        onClick={() => {
                          setEditingAddress(item);
                          setAddingAddress(false);
                          setAddrError(null);
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={changesLocked || isActive || addingAddress || !!editingAddress}
                        title={
                          isActive
                            ? "Active delivery address cannot be archived while selected on your profile"
                            : `Archive ${item.label}`
                        }
                        onClick={() => setArchiveTarget(item)}
                      >
                        Archive
                      </Button>
                    </div>
                  </li>
                );
              })}
          </ul>
        )}
      </Card>
      {addressReview && (
        <Dialog
          open
          title="Change delivery address?"
          description="Save this address and your current preferences together. Review your cart again before ordering."
          onClose={() => setAddressReview(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setAddressReview(null)}>
                Go back
              </Button>
              <Button
                onClick={() =>
                  void handleSaveProfile(
                    addressReview.draft,
                    addressReview.version,
                    addressReview.destination,
                  )
                }
              >
                Save address and preferences
              </Button>
            </>
          }
        >
          <p className="wrap-anywhere font-semibold">
            {addressReview.destination.label}, {addressReview.destination.city}
          </p>
          <p>
            {getDietLabel(addressReview.draft.diet)} · {formatBudgetInr(addressReview.draft.budget)}
          </p>
          <p>
            Allergen exclusions:{" "}
            {addressReview.draft.allergens.map(getAllergenLabel).join(", ") || "none"}
          </p>
        </Dialog>
      )}
      {archiveTarget && (
        <Dialog
          open
          title="Archive delivery address?"
          onClose={() => setArchiveTarget(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setArchiveTarget(null)}>
                Keep address
              </Button>
              <Button
                variant="destructive"
                onClick={() => void handleArchiveAddress(archiveTarget)}
              >
                Confirm archive
              </Button>
            </>
          }
        >
          <p className="wrap-anywhere">
            Remove {archiveTarget.label}, {archiveTarget.city} from your saved addresses?
          </p>
        </Dialog>
      )}
    </div>
  );
}

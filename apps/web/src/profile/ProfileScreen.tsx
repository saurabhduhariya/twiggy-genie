import { useState } from "react";
import type { Address, Profile } from "@twiggy/contracts";
import { isAbortedError, isVersionConflictError, normalizeError } from "../auth/errors";
import { useSession } from "../auth/SessionContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  EmptyState,
  MapPinIcon,
  SectionHeading,
} from "../components";
import { AddressForm, type ValidatedAddressInput } from "./AddressForm";
import { PreferencesForm, type PreferencesDraft } from "./PreferencesForm";
import {
  formatBudgetInr,
  getAllergenLabel,
  getDietLabel,
  validateAddressUpdatePayload,
  validateProfilePayload,
} from "./validation";

export function ProfileScreen() {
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
    latest: Profile | null;
  } | null>(null);

  const [addrBusy, setAddrBusy] = useState(false);
  const [addrError, setAddrError] = useState<string | null>(null);
  const [addrNotice, setAddrNotice] = useState<string | null>(null);
  const [addingAddress, setAddingAddress] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);

  if (!profile) return null;

  const userEmail = session !== "loading" && session.state === "authenticated" ? session.email : "";
  const activeAddress = addresses.find((a) => a.id === profile.addressId) ?? null;

  async function handleSaveProfile(draft: PreferencesDraft, targetVersion?: number) {
    if (!profile) return;
    const validated = validateProfilePayload({
      diet: draft.diet,
      allergens: draft.allergens,
      budget: draft.budget,
      addressId: profile.addressId,
      version: targetVersion ?? profile.version,
    });
    if (!validated.ok) {
      setSaveError(validated.error);
      return;
    }

    setSaveBusy(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const updated = await saveProfile(validated.value);
      setConflictState(null);
      setSaveSuccess(`Profile saved (version ${updated.version}).`);
      setFormKey((k) => k + 1);
    } catch (err) {
      if (isAbortedError(err)) return;
      if (isVersionConflictError(err)) {
        try {
          const latest = await reloadProfile();
          setConflictState({ draft, latest });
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
        setSaveSuccess(`Reloaded authoritative profile (version ${latest.version}).`);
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
      setAddrError(normalizeError(err).message);
    } finally {
      setAddrBusy(false);
    }
  }

  async function handleEditAddress(target: Address, input: ValidatedAddressInput) {
    const validated = validateAddressUpdatePayload(
      {
        label: input.label,
        city: input.city,
        lat: String(input.lat),
        lng: String(input.lng),
      },
      target.version,
    );
    if (!validated.ok) {
      setAddrError("Address update did not pass validation.");
      return;
    }

    setAddrBusy(true);
    setAddrError(null);
    setAddrNotice(null);
    try {
      const updated = await replaceAddress(target.id, validated.value);
      setEditingAddress(null);
      setAddrNotice(`Updated "${updated.label}" to version ${updated.version}.`);
    } catch (err) {
      if (isAbortedError(err)) return;
      if (isVersionConflictError(err)) {
        setAddrError(
          "This address was modified elsewhere (version conflict). Reloading the latest addresses — review the current version before saving again.",
        );
        setEditingAddress(null);
        try {
          await loadAddresses();
        } catch {
          // Keep conflict notice visible even if follow-up refresh fails.
        }
      } else {
        setAddrError(normalizeError(err).message);
      }
    } finally {
      setAddrBusy(false);
    }
  }

  async function handleArchiveAddress(target: Address) {
    if (addrBusy) return;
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
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="teal">Version {profile.version}</Badge>
            <Badge tone="neutral">{getDietLabel(profile.diet)}</Badge>
            <Badge tone="neutral">{formatBudgetInr(profile.budget)}</Badge>
          </div>
          <h1 className="mt-2.5 text-2xl font-bold leading-tight text-[var(--color-ink)] sm:text-3xl">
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
        <Alert tone="info" title="Active previews invalidated">
          Your preferences or active address changed ({previewInvalidationCount}{" "}
          {previewInvalidationCount === 1 ? "update" : "updates"} this session). Any prior checkout
          preview will require a fresh review.
        </Alert>
      )}

      {saveSuccess && (
        <Alert tone="success" title="Profile up to date">
          {saveSuccess}
        </Alert>
      )}

      {conflictState && (
        <Alert
          tone="warning"
          title="Profile changed elsewhere — review before saving"
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                loading={saveBusy}
                onClick={() =>
                  handleSaveProfile(conflictState.draft, conflictState.latest?.version)
                }
              >
                Save my draft on v{conflictState.latest?.version ?? profile.version}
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
          <p>
            The server now holds version {conflictState.latest?.version ?? profile.version} (
            {getDietLabel(conflictState.latest?.diet ?? profile.diet)},{" "}
            {formatBudgetInr(conflictState.latest?.budget ?? profile.budget)}, allergens:{" "}
            {(conflictState.latest?.allergens ?? profile.allergens)
              .map(getAllergenLabel)
              .join(", ") || "none"}
            ). Your draft ({getDietLabel(conflictState.draft.diet)},{" "}
            {formatBudgetInr(conflictState.draft.budget)}, allergens:{" "}
            {conflictState.draft.allergens.map(getAllergenLabel).join(", ") || "none"}) was
            preserved so nothing is overwritten silently.
          </p>
        </Alert>
      )}

      <Card as="section" tone="elevated" aria-labelledby="profile-preferences-heading">
        <SectionHeading
          title="Dietary, allergen & budget settings"
          subtitle="Edits are sent with your authoritative profile version."
        />
        <div id="profile-preferences-heading" className="sr-only">
          Dietary, allergen and budget settings
        </div>
        <Divider />

        <PreferencesForm
          key={`${profile.version}-${formKey}`}
          initialDiet={conflictState ? conflictState.draft.diet : profile.diet}
          initialAllergens={conflictState ? conflictState.draft.allergens : profile.allergens}
          initialBudget={conflictState ? conflictState.draft.budget : profile.budget}
          activeAddressSummary={
            activeAddress
              ? `${activeAddress.label} · ${activeAddress.city}`
              : profile.addressId
                ? `Address ID ${profile.addressId}`
                : null
          }
          submitLabel="Save profile changes"
          busy={saveBusy}
          serverError={saveError}
          onSubmit={(draft) => handleSaveProfile(draft)}
        />
      </Card>

      <Card as="section" tone="elevated" aria-labelledby="profile-addresses-heading">
        <SectionHeading
          title="Delivery addresses"
          subtitle="Manage your saved delivery locations in supported cities."
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={addrBusy && !addingAddress && !editingAddress}
                onClick={handleLoadAddresses}
              >
                {addressesLoaded ? "Refresh addresses" : "Load saved addresses"}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={addrBusy}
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
        <Divider />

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
              busy={addrBusy}
              onCancel={() => setAddingAddress(false)}
              onSubmit={handleCreateAddress}
            />
          </div>
        )}

        {editingAddress && (
          <div className="mb-4 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4">
            <p className="mb-3 text-sm font-bold text-[var(--color-ink)]">
              Edit &ldquo;{editingAddress.label}&rdquo; (v{editingAddress.version})
            </p>
            <AddressForm
              key={`${editingAddress.id}-${editingAddress.version}`}
              initialValue={{
                label: editingAddress.label,
                city: editingAddress.city,
                lat: String(editingAddress.lat),
                lng: String(editingAddress.lng),
              }}
              submitLabel="Save address changes"
              busy={addrBusy}
              onCancel={() => setEditingAddress(null)}
              onSubmit={(input) => handleEditAddress(editingAddress, input)}
            />
          </div>
        )}

        {addresses.length === 0 ? (
          <EmptyState
            icon={<MapPinIcon size={20} />}
            title={addressesLoaded ? "No saved addresses returned" : "Saved addresses not loaded yet"}
            description={
              addressesLoaded
                ? "Add a delivery address in one of the six supported cities."
                : "Select Load saved addresses to view, edit, or archive your saved locations."
            }
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {addresses.map((item) => {
              const isActive = item.id === profile.addressId;
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--color-ink)]">{item.label}</span>
                      <Badge tone="neutral">{item.city}</Badge>
                      <Badge tone="neutral">v{item.version}</Badge>
                      {isActive && <Badge tone="teal">Active</Badge>}
                    </div>
                    <p className="tabular-price mt-1 text-xs text-[var(--color-ink-muted)]">
                      {item.lat}, {item.lng}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={addrBusy}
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
                      disabled={addrBusy || isActive}
                      title={
                        isActive
                          ? "Active delivery address cannot be archived while selected on your profile"
                          : `Archive ${item.label}`
                      }
                      onClick={() => handleArchiveAddress(item)}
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
    </div>
  );
}

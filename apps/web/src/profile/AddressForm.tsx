import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Alert, Button, Input, MapPinIcon } from "../components";
import { lookupAddress } from "./addressLookup";
import { AddressMap } from "./AddressMap";
import {
  City,
  DELIVERY_ADDRESS_MAX_LENGTH,
  SUPPORTED_CITIES,
  validateAddressDraft,
  type AddressDraft,
  type AddressPosition,
  type ValidatedAddressInput,
} from "./validation";

type AddressFormProps = {
  initialValue?: ValidatedAddressInput;
  submitLabel: string;
  busy?: boolean;
  serverError?: string | null;
  onCancel?: () => void;
  onSubmit: (value: ValidatedAddressInput) => Promise<void> | void;
};

type LocationRequest = {
  controller: AbortController;
  labelRevision: number;
};

export function AddressForm({
  initialValue,
  submitLabel,
  busy = false,
  serverError = null,
  onCancel,
  onSubmit,
}: AddressFormProps) {
  const citySelectId = useId();
  const mapId = useId();
  const locationHintId = useId();
  const [label, setLabel] = useState(initialValue?.label ?? "");
  const [city, setCity] = useState(initialValue?.city ?? "Bengaluru");
  const [position, setPosition] = useState<AddressPosition | null>(
    initialValue ? { lat: initialValue.lat, lng: initialValue.lng } : null,
  );
  const [showMap, setShowMap] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof AddressDraft, string>>>({});
  const [geoError, setGeoError] = useState<string | null>(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<"idle" | "loading" | "filled" | "unavailable">(
    "idle",
  );
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const locationRef = useRef<HTMLFieldSetElement>(null);
  const labelEdits = useRef(0);
  const locationRequest = useRef<LocationRequest | null>(null);

  useEffect(() => () => locationRequest.current?.controller.abort(), []);

  function beginLocationRequest(): LocationRequest | null {
    if (locationRequest.current || busy) return null;

    const request = { controller: new AbortController(), labelRevision: labelEdits.current };
    locationRequest.current = request;
    setGeoError(null);
    setSuggestion(null);
    setLookupStatus("idle");
    setLocationBusy(true);
    return request;
  }

  async function selectPosition(
    nextPosition: AddressPosition,
    request: LocationRequest,
    source: "device" | "map",
  ) {
    const { signal } = request.controller;
    if (signal.aborted) return;
    setPosition(nextPosition);
    setShowMap(false);
    setLookupStatus("loading");
    setErrors((prev) => ({ ...prev, position: "" }));
    const address = await lookupAddress(nextPosition, signal);
    if (signal.aborted) return;

    if (source === "device" && address?.city) setCity(address.city);
    if (address && request.labelRevision === labelEdits.current) {
      if (label.trim()) {
        setSuggestion(address.label);
      } else {
        setLabel(address.label);
        setErrors((prev) => ({ ...prev, label: "" }));
      }
      setLookupStatus("filled");
    } else {
      setLookupStatus(address ? "idle" : "unavailable");
    }
    locationRequest.current = null;
    setLocationBusy(false);
  }

  function handleUseCurrentLocation() {
    if (locationRequest.current || busy) return;

    if (!navigator.geolocation) {
      setGeoError("Location is unavailable. Choose a pin on the map.");
      return;
    }

    const request = beginLocationRequest();
    if (!request) return;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        void selectPosition({ lat: coords.latitude, lng: coords.longitude }, request, "device");
      },
      (error) => {
        if (request.controller.signal.aborted) return;
        locationRequest.current = null;
        setLocationBusy(false);
        setGeoError(
          error.code === 1
            ? "Location permission was denied. Choose a pin on the map."
            : "Could not get your location. Try again or choose a pin on the map.",
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || locationRequest.current || showMap) return;

    const result = validateAddressDraft({ label, city, position });
    if (!result.ok) {
      setErrors(result.errors);
      if (result.errors.label) labelRef.current?.focus();
      else if (result.errors.position) locationRef.current?.focus();
      return;
    }

    setErrors({});
    await onSubmit(result.value);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
      {serverError && (
        <Alert tone="error" title="Address could not be saved">
          {serverError}
        </Alert>
      )}

      <Input
        ref={labelRef}
        name="label"
        label="Delivery address"
        placeholder="Flat, building, street and locality"
        autoComplete="street-address"
        maxLength={DELIVERY_ADDRESS_MAX_LENGTH}
        required
        value={label}
        onChange={(event) => {
          labelEdits.current += 1;
          setSuggestion(null);
          setLabel(event.target.value);
          if (errors.label) setErrors((prev) => ({ ...prev, label: "" }));
        }}
        disabled={busy}
        {...(errors.label ? { error: errors.label } : {})}
      />

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={citySelectId}
          className="text-[0.8125rem] font-semibold text-[var(--color-ink)]"
        >
          Supported city
        </label>
        <select
          id={citySelectId}
          name="city"
          value={city}
          onChange={(event) => {
            const selected = City.safeParse(event.target.value);
            if (!selected.success || selected.data === city) return;
            setSuggestion(null);
            setCity(selected.data);
            setPosition(null);
            setGeoError(null);
            setLookupStatus("idle");
            setErrors({});
          }}
          disabled={busy || locationBusy}
          className="min-h-11 w-full rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] px-3.5 py-2 text-[0.9375rem] text-[var(--color-ink)] hover:border-[var(--color-teal)] disabled:cursor-not-allowed disabled:bg-[var(--color-disabled-bg)] disabled:text-[var(--color-disabled-ink)]"
        >
          {SUPPORTED_CITIES.map((supported) => (
            <option key={supported} value={supported}>
              {supported}
            </option>
          ))}
        </select>
      </div>

      <fieldset
        ref={locationRef}
        tabIndex={-1}
        aria-describedby={locationHintId}
        className="flex flex-col gap-2"
      >
        <legend className="sr-only">Delivery location</legend>
        <p className="text-xs text-[var(--color-ink-muted)]">
          Photon uses the selected coordinates to suggest a nearby address. We don’t send your typed
          address to Photon.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={locationBusy}
            loadingLabel={lookupStatus === "loading" ? "Finding address…" : "Locating…"}
            disabled={busy}
            onClick={handleUseCurrentLocation}
          >
            Use current location
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || locationBusy}
            aria-expanded={showMap}
            aria-controls={mapId}
            onClick={() => setShowMap((open) => !open)}
          >
            <span className="inline-flex items-center gap-1.5">
              <MapPinIcon size={15} />
              {showMap ? "Hide map" : position ? "Adjust pin on map" : "Choose pin on map"}
            </span>
          </Button>
        </div>

        <p id={locationHintId} role="status" className="text-xs text-[var(--color-ink-muted)]">
          {lookupStatus === "loading"
            ? "Finding a nearby address…"
            : position
              ? "Delivery location selected."
              : "Choose your current location or a map pin."}
        </p>
        {suggestion && (
          <div className="space-y-1 text-sm">
            <p className="wrap-anywhere">Suggested address: {suggestion}</p>
            <Button
              variant="secondary"
              disabled={busy || locationBusy}
              onClick={() => {
                setLabel(suggestion);
                setSuggestion(null);
                setErrors((prev) => ({ ...prev, label: "" }));
                labelRef.current?.focus();
              }}
            >
              Use suggested address
            </Button>
          </div>
        )}
        {lookupStatus === "filled" && (
          <p className="text-xs text-[var(--color-ink-muted)]">
            Review the suggested address and add any missing details.{" "}
            <a href="https://www.openstreetmap.org/copyright" className="underline">
              © OpenStreetMap contributors
            </a>
          </p>
        )}
        {lookupStatus === "unavailable" && (
          <p role="status" className="text-xs text-[var(--color-ink-muted)]">
            Address lookup is unavailable. Enter your delivery address above to use the selected
            location.
          </p>
        )}
        {geoError && <Alert tone="warning">{geoError}</Alert>}
        {errors.position && (
          <p role="alert" className="text-[0.8125rem] font-medium text-[var(--color-error)]">
            {errors.position}
          </p>
        )}

        <div id={mapId} hidden={!showMap}>
          {showMap && (
            <AddressMap
              key={city}
              city={city}
              position={position}
              disabled={busy || locationBusy}
              onSelect={(nextPosition) => {
                const request = beginLocationRequest();
                if (!request) return;
                void selectPosition(nextPosition, request, "map");
                locationRef.current?.focus();
              }}
            />
          )}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          loading={busy}
          loadingLabel="Saving address…"
          disabled={locationBusy || showMap}
        >
          {submitLabel}
        </Button>
        {onCancel && (
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

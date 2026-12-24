import { useId, useRef, useState, type FormEvent } from "react";
import { Alert, Button, Input, MapPinIcon } from "../components";
import {
  SUPPORTED_CITIES,
  validateAddressDraft,
  type AddressDraft,
  type CityValue,
} from "./validation";

export type ValidatedAddressInput = {
  label: string;
  city: CityValue;
  lat: number;
  lng: number;
};

type AddressFormProps = {
  initialValue?: Partial<AddressDraft>;
  submitLabel: string;
  busy?: boolean;
  serverError?: string | null;
  onCancel?: () => void;
  onSubmit: (value: ValidatedAddressInput) => Promise<void> | void;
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
  const [label, setLabel] = useState(initialValue?.label ?? "");
  const [city, setCity] = useState<string>(initialValue?.city ?? "Bengaluru");
  const [lat, setLat] = useState(initialValue?.lat ?? "");
  const [lng, setLng] = useState(initialValue?.lng ?? "");
  const [errors, setErrors] = useState<Partial<Record<keyof AddressDraft, string>>>({});
  const [geoStatus, setGeoStatus] = useState<{
    tone: "info" | "warning" | "error";
    message: string;
  } | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);

  const labelRef = useRef<HTMLInputElement>(null);
  const latRef = useRef<HTMLInputElement>(null);
  const lngRef = useRef<HTMLInputElement>(null);

  function handleUseBrowserLocation() {
    if (geoBusy || busy) return;

    if (lat.trim() !== "" || lng.trim() !== "") {
      setGeoStatus({
        tone: "warning",
        message:
          "Manual coordinates are already entered. Clear latitude and longitude first before requesting browser location so your values are not overwritten.",
      });
      return;
    }

    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGeoStatus({
        tone: "warning",
        message:
          "Browser location is unavailable in this environment. Enter latitude and longitude manually below.",
      });
      return;
    }

    setGeoBusy(true);
    setGeoStatus({
      tone: "info",
      message: "Requesting location permission from your browser…",
    });

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeoBusy(false);
        const nextLat = Number(position.coords.latitude.toFixed(7));
        const nextLng = Number(position.coords.longitude.toFixed(7));
        setLat(String(nextLat));
        setLng(String(nextLng));
        setErrors((prev) => {
          const next = { ...prev };
          delete next.lat;
          delete next.lng;
          return next;
        });
        setGeoStatus({
          tone: "info",
          message:
            "Coordinates filled from your browser. Review them and save; they are not sent to any external geocoding service.",
        });
      },
      (geoError) => {
        setGeoBusy(false);
        if (geoError.code === 1) {
          setGeoStatus({
            tone: "warning",
            message:
              "Location permission was denied. You can enter latitude and longitude manually below.",
          });
        } else if (geoError.code === 3) {
          setGeoStatus({
            tone: "warning",
            message: "Location request timed out. Enter latitude and longitude manually below.",
          });
        } else {
          setGeoStatus({
            tone: "warning",
            message: "Could not determine your location. Enter latitude and longitude manually below.",
          });
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const result = validateAddressDraft({ label, city, lat, lng });
    if (!result.ok) {
      setErrors(result.errors);
      if (result.errors.label) labelRef.current?.focus();
      else if (result.errors.lat) latRef.current?.focus();
      else if (result.errors.lng) lngRef.current?.focus();
      return;
    }

    setErrors({});
    await onSubmit(result.value);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {serverError && (
        <Alert tone="error" title="Address could not be saved">
          {serverError}
        </Alert>
      )}

      <Input
        ref={labelRef}
        name="label"
        label="Delivery label"
        placeholder="Home or Office"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        disabled={busy}
        hint="Required, up to 160 characters."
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
          onChange={(e) => setCity(e.target.value)}
          disabled={busy}
          aria-invalid={errors.city ? true : undefined}
          className="min-h-11 w-full rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] px-3.5 py-2 text-[0.9375rem] text-[var(--color-ink)] hover:border-[var(--color-teal)] disabled:cursor-not-allowed disabled:bg-[var(--color-disabled-bg)] disabled:text-[var(--color-disabled-ink)]"
        >
          {SUPPORTED_CITIES.map((supported) => (
            <option key={supported} value={supported}>
              {supported}
            </option>
          ))}
        </select>
        {errors.city && (
          <p role="alert" className="text-[0.8125rem] font-medium text-[var(--color-error)]">
            {errors.city}
          </p>
        )}
      </div>

      <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--color-ink)]">
              Optional browser location
            </p>
            <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
              Fills coordinates locally using your browser permission. Never sent to external
              geocoders.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            loading={geoBusy}
            loadingLabel="Locating…"
            disabled={busy}
            onClick={handleUseBrowserLocation}
          >
            <span className="inline-flex items-center gap-1.5">
              <MapPinIcon size={14} />
              <span>Use browser location</span>
            </span>
          </Button>
        </div>

        {geoStatus && (
          <div className="mt-3">
            <Alert tone={geoStatus.tone}>{geoStatus.message}</Alert>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          ref={latRef}
          name="lat"
          label="Latitude"
          inputMode="decimal"
          placeholder="12.9680135"
          value={lat}
          onChange={(e) => setLat(e.target.value)}
          disabled={busy}
          hint="Between -90 and 90."
          {...(errors.lat ? { error: errors.lat } : {})}
        />
        <Input
          ref={lngRef}
          name="lng"
          label="Longitude"
          inputMode="decimal"
          placeholder="77.587095"
          value={lng}
          onChange={(e) => setLng(e.target.value)}
          disabled={busy}
          hint="Between -180 and 180."
          {...(errors.lng ? { error: errors.lng } : {})}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" variant="primary" loading={busy} loadingLabel="Saving address…">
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

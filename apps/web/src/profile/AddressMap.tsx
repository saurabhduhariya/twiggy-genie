import { useEffect, useId, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import { Button, MapPinIcon } from "../components";
import type { AddressPosition, CityValue } from "./validation";

// Catalogue city centres are the initial viewport only. A location is saved from an explicit gesture.
const cityCentres: Record<CityValue, [number, number]> = {
  Bengaluru: [12.9680135, 77.587095],
  Mumbai: [19.058968, 72.878222],
  Delhi: [28.622484, 77.214566],
  Hyderabad: [17.3892275, 78.4803605],
  Chennai: [13.0689295, 80.2746715],
  Pune: [18.51159, 73.874473],
};

export function AddressMap({
  city,
  position,
  disabled,
  onSelect,
}: {
  city: CityValue;
  position: AddressPosition | null;
  disabled: boolean;
  onSelect: (position: AddressPosition) => void;
}) {
  const mapNode = useRef<HTMLElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const hintId = useId();
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    const node = mapNode.current;
    if (!node) return;
    let cancelled = false;
    let observer: ResizeObserver | undefined;

    void import("leaflet")
      .then(({ map, tileLayer }) => {
        if (cancelled) return;

        const leaflet = map(node, {
          minZoom: 10,
          maxZoom: 19,
          scrollWheelZoom: false,
          doubleClickZoom: false,
          inertia: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          zoomAnimation: false,
          fadeAnimation: false,
          worldCopyJump: true,
        }).setView(position ? [position.lat, position.lng] : cityCentres[city], position ? 17 : 13);
        mapRef.current = leaflet;

        const tiles = tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          referrerPolicy: "strict-origin-when-cross-origin",
          updateWhenIdle: true,
          updateWhenZooming: false,
        });

        function updateStatus() {
          if (!node || tiles.isLoading()) return;
          const size = leaflet.getSize();
          const viewport = node.getBoundingClientRect();
          const x = viewport.left + size.x / 2;
          const y = viewport.top + size.y / 2;
          const loadedTiles = node.querySelectorAll<HTMLImageElement>("img.leaflet-tile-loaded");
          const centreLoaded = Array.from(loadedTiles).some((tile) => {
            const bounds = tile.getBoundingClientRect();
            return (
              tile.naturalWidth > 0 &&
              x >= bounds.left &&
              x < bounds.right &&
              y >= bounds.top &&
              y < bounds.bottom
            );
          });
          setStatus(centreLoaded ? "ready" : "unavailable");
        }

        tiles.on("loading", () => setStatus("loading"));
        tiles.on("load", updateStatus);
        tiles.addTo(leaflet);
        leaflet.on("moveend", updateStatus);
        leaflet.on("click", (event) => leaflet.panTo(event.latlng, { animate: false }));
        observer = new ResizeObserver(() => leaflet.invalidateSize({ pan: false }));
        observer.observe(node);
      })
      .catch(() => {
        if (!cancelled) setStatus("unavailable");
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [city, position]);

  return (
    <div className="flex flex-col items-start gap-2">
      <p id={hintId} className="text-xs text-[var(--color-ink-muted)]">
        Drag, tap, or use the arrow keys to move the pin. Zoom in for a precise location.
      </p>
      <div className="relative isolate w-full overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)]">
        <section
          ref={mapNode}
          aria-label={`${city} delivery map`}
          aria-describedby={hintId}
          className="h-64 w-full focus-visible:outline-offset-[-3px]"
        />
        <MapPinIcon
          size={34}
          className="pointer-events-none absolute top-[calc(50%+4px)] left-1/2 z-[500] -translate-x-1/2 -translate-y-full fill-[var(--color-surface-elevated)] text-[var(--color-teal)] drop-shadow-sm"
        />
      </div>
      {status === "loading" && (
        <p role="status" className="text-xs text-[var(--color-ink-muted)]">
          Loading map…
        </p>
      )}
      {status === "unavailable" && (
        <p role="status" className="text-xs text-[var(--color-ink-muted)]">
          Map tiles are unavailable here. Move the map, reopen it to retry, or use your current
          location.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={disabled || status !== "ready"}
          onClick={() => {
            const center = mapRef.current?.getCenter().wrap();
            if (center) onSelect({ lat: center.lat, lng: center.lng });
          }}
        >
          Use this pin
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || status === "loading"}
          onClick={() => mapRef.current?.setView(cityCentres[city], 13)}
        >
          Center on {city}
        </Button>
      </div>
    </div>
  );
}

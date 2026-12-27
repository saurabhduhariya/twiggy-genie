import { useState } from "react";

// Fixed editorial placements only. No menu, merchant or profile data selects a photograph.
const photos = {
  hero: {
    source: "/landing/masala-dosa.webp",
    compact: "/landing/masala-dosa-small.webp",
    media: "(width <= 700px)",
    width: 1200,
    height: 1097,
    alt: "Golden dosa with small bowls of sambar and chutney",
  },
  connect: {
    source: "/landing/kathi-rolls.webp",
    compact: "/landing/kathi-rolls-small.webp",
    media: "(width <= 640px)",
    width: 960,
    height: 640,
    alt: "Toasted kathi rolls with fresh herbs and lime",
  },
  welcome: {
    source: "/landing/genie-portrait.webp",
    compact: "/landing/genie-wide.webp",
    media: "(width < 64rem)",
    width: 736,
    height: 800,
    alt: "Rice and curry garnished with fresh herbs",
  },
} as const;

function BowlIllustration() {
  return (
    <svg
      viewBox="0 0 240 160"
      role="img"
      aria-label="Illustration of a steaming bowl"
      className="editorial-bowl"
    >
      <ellipse cx="120" cy="136" rx="81" ry="5" fill="#d9d4ad" />
      <circle cx="120" cy="80" r="74" fill="#fff9e7" />
      <g fill="none" stroke="#ae490a" strokeWidth="4" strokeLinecap="round">
        <path d="M102 45c6-9-11-10-3-22M122 41c8-12-12-13-3-28M142 45c7-10-10-11-3-22" />
      </g>
      <path fill="#075b4e" d="M48 72h144q-5 42-53 57v5h-38v-5Q53 114 48 72Z" />
      <ellipse cx="120" cy="72" rx="72" ry="21" fill="#075b4e" />
      <ellipse cx="120" cy="72" rx="65" ry="16" fill="#faf7ee" />
      <ellipse cx="120" cy="75" rx="58" ry="12" fill="#efab45" />
      <path d="M118 78q-4-16-26-13 4 15 26 13m3 0q4-17 25-18-1 17-25 18" fill="#226443" />
      <path d="M65 95q55 26 110 0" fill="none" stroke="#ffdc84" strokeWidth="3" />
    </svg>
  );
}

export function EditorialPhoto({ placement }: { placement: keyof typeof photos }) {
  const [failed, setFailed] = useState(false);
  const photo = photos[placement];
  return (
    <figure className={`editorial-photo editorial-photo--${placement}`}>
      {failed ? (
        <BowlIllustration />
      ) : (
        <>
          <picture>
            <source media={photo.media} srcSet={photo.compact} />
            <img
              src={photo.source}
              alt={photo.alt}
              width={photo.width}
              height={photo.height}
              loading={placement === "hero" ? "eager" : "lazy"}
              fetchPriority={placement === "hero" ? "high" : "auto"}
              decoding={placement === "welcome" ? "async" : "auto"}
              onError={() => setFailed(true)}
            />
          </picture>
          <figcaption>Illustrative photo</figcaption>
        </>
      )}
    </figure>
  );
}

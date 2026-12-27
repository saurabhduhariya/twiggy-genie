// Printed details on the public menu. The surrounding text carries the meaning.
export function KitchenSeal() {
  return (
    <svg className="kitchen-seal" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <path id="seal-top" d="M19 60a41 41 0 1 1 82 0" />
        <path id="seal-bottom" d="M10 60a50 50 0 0 0 100 0" />
      </defs>
      <circle cx="60" cy="60" r="55" fill="#ffbc49" />
      <circle
        cx="60"
        cy="60"
        r="52"
        fill="none"
        stroke="#ffbc49"
        strokeWidth="15"
        strokeDasharray="0.1 14.75"
        strokeLinecap="round"
      />
      <g
        fill="currentColor"
        textAnchor="middle"
        fontSize="10.5"
        letterSpacing="1.4"
        fontWeight="800"
      >
        <text>
          <textPath href="#seal-top" startOffset="50%">
            TWIGGY GENIE
          </textPath>
        </text>
        <text>
          <textPath href="#seal-bottom" startOffset="50%">
            CHAT TO ORDER
          </textPath>
        </text>
        <path d="m14 54 1.7 4.5L20 60l-4.3 1.5L14 66l-1.7-4.5L8 60l4.3-1.5Zm92 0 1.7 4.5L112 60l-4.3 1.5L106 66l-1.7-4.5L100 60l4.3-1.5Z" />
      </g>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M49 45c5-6-7-7-1-14m12 13c6-8-8-9 0-18m10 19c5-6-6-7 1-14" />
        <ellipse cx="60" cy="55" rx="29" ry="6.5" />
        <path d="M31 55q2 28 29 29t29-29M49 83l-1 4q12 4 24 0l-1-4" />
        <path d="M50 67v2m20-2v2m-15 4c3 5 8 5 10 0" strokeWidth="3.5" />
      </g>
    </svg>
  );
}

export function BrushLine() {
  return (
    <svg className="brush-line" viewBox="0 0 235 23" preserveAspectRatio="none" aria-hidden="true">
      <path
        fill="currentColor"
        d="M1 17C45 3 169-6 227 6l5 3-11 1 14 2C177 6 79 8 6 21l-6-1 10-4Z"
      />
      <path fill="currentColor" d="M44 21C95 10 179 6 207 13c-63-2-96 1-163 8Z" />
    </svg>
  );
}

const illustrations = {
  restaurant: (
    <>
      <path d="M11 30v24h42V30M7 54h50M14 17v-6h36v6" />
      <path fill="#f6bc5a" d="M13 17h38l6 9q0 9-10 4-5 5-10 0-5 5-10 0-5 5-10 0-10 5-10-4Z" />
      <path d="m21 17-4 9v4m11-13-1 9v4m9-13 1 9v4m6-13 4 9v4M17 54V37h12v17m-4-10v2m10-9h12v10H35zM34 47h14M20 7h24" />
    </>
  ),
  dish: (
    <>
      <path d="M8 42c1-15 11-25 24-25s23 10 24 25M13 48l6 5h26l6-5" />
      <path fill="#f6bc5a" d="M5 42h54q2 0 1 2l-3 4H7l-3-4q-1-2 1-2ZM29 17a4 4 0 1 1 6 0Z" />
      <path d="M15 35q2-8 11-11M13 15l-4-5m-1 12-5-2m48-5 4-5m1 12 5-2" />
    </>
  ),
  city: (
    <>
      <path d="M4 54h56M8 54V20h6v34m36 0V20h6v34M6 20h10l-5-9Zm42 0h10l-5-9ZM11 11V8m42 3V8M14 38l7-4h22l7 4M21 54V30h22v24M7 31h8m34 0h8M7 42h8m34 0h8" />
      <path fill="#f6bc5a" d="M21 30c-6-10 7-12 11-19 4 7 17 9 11 19Z" />
      <path d="M32 11V5m-6 49V44q0-4 6-7 6 3 6 7v10M14 48h7m22 0h7" />
    </>
  ),
};

export function MenuIllustration({ name }: { name: keyof typeof illustrations }) {
  return (
    <svg
      width="64"
      height="64"
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {illustrations[name]}
    </svg>
  );
}

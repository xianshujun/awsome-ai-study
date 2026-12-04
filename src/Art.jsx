import React from "react";

const paths = {
  home: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  book: "M3 4q5-1 9 2 4-3 9-2v15q-5-1-9 2-4-3-9-2z M12 6v15",
  stack: "m12 3 10 5-10 5L2 8z M3 12l9 5 9-5 M3 16l9 5 9-5",
  chat: "M4 4h16v12H9l-5 4z M8 8h8 M8 12h5",
  shield: "m12 2 8 4v5c0 5-4 9-8 11-4-2-8-6-8-11V6z m-4 10 3 3 5-6",
  arrow: "M4 12h15 m-6-6 6 6-6 6",
  plus: "M12 4v16 M4 12h16",
  list: "M8 6h13 M8 12h13 M8 18h13 M3 6h.5 M3 12h.5 M3 18h.5",
  check: "m4 12 5 5L20 6",
  close: "m5 5 14 14 M19 5 5 19",
  file: "M5 2h9l5 5v15H5z M14 2v6h5 M8 13h8 M8 17h6",
  branch: "M6 5v14 M6 16q0-6 10-6V6 M4 3h4v4H4z M4 17h4v4H4z M14 3h4v4h-4z",
  back: "m14 5-7 7 7 7",
  play: "m7 4 13 8-13 8z",
  spark: "m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z",
};
export function Icon({ name, size = 18 }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Cover() {
  return (
    <svg className="cover" viewBox="0 0 350 210" aria-hidden="true">
      <defs>
        <pattern id="dots" width="13" height="13" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".9" fill="#ad8b45" />
        </pattern>
      </defs>
      <rect
        x="12"
        y="7"
        width="326"
        height="197"
        fill="url(#dots)"
        opacity=".48"
      />
      <g stroke="#383426" strokeWidth="2" strokeLinejoin="round">
        <g transform="rotate(8 215 105)">
          <rect x="128" y="39" width="160" height="116" rx="7" fill="#e4b758" />
          <rect x="120" y="32" width="160" height="116" rx="7" fill="#fff2c5" />
          <path d="M120 52h160" fill="none" />
        </g>
        <g transform="rotate(-7 170 112)">
          <rect x="74" y="53" width="178" height="118" rx="7" fill="#514931" />
          <rect x="68" y="47" width="178" height="118" rx="7" fill="#fff9e6" />
          <path d="M68 69h178" />
          <g fill="#494530" stroke="none">
            <circle cx="80" cy="58" r="2.4" />
            <circle cx="89" cy="58" r="2.4" />
            <circle cx="98" cy="58" r="2.4" />
          </g>
          <rect x="85" y="83" width="48" height="46" rx="4" fill="#edb84b" />
          <path d="m102 96-7 9 7 7m14-15 7 9-7 7m-4-18-5 22" fill="none" />
          <path
            d="M147 90h76m-76 12h53m-53 18h67M85 143h62"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>
        <path d="m221 128 37 25-17 2 8 17-9 5-8-17-10 12z" fill="#fff9e8" />
        <path d="M50 45v14m-7-7h14m237 113v16m-8-8h16" strokeWidth="2" />
        <path d="M62 171q-46-15-25-44" strokeDasharray="4 5" fill="none" />
        <path d="m33 132 4-7 4 7" fill="none" />
      </g>
      <text
        x="255"
        y="200"
        fontFamily="monospace"
        fontSize="9"
        letterSpacing="1.5"
        fill="#66562d"
      >
        FIG. 01
      </text>
    </svg>
  );
}

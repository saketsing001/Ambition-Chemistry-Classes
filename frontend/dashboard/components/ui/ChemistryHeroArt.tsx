export interface ChemistryHeroArtProps {
  className?: string
}

/**
 * Lightweight decorative Erlenmeyer flask with subtle orbital rings and benzene motif
 * matching the Design 1 royal-blue hero banner. Strictly decorative (aria-hidden).
 */
export function ChemistryHeroArt({ className }: ChemistryHeroArtProps) {
  return (
    <svg
      className={className ? `amb-hero-art ${className}` : 'amb-hero-art'}
      viewBox="0 0 240 164"
      fill="none"
      aria-hidden="true"
    >
      {/* Subtle hexagonal benzene ring motif */}
      <g opacity="0.22" stroke="#D5E0FF" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M36 46 54 36 72 46v20L54 76 36 66V46Z" />
        <path d="M41.5 49.5 54 42.3l12.5 7.2v13L54 69.7 41.5 62.5v-13Z" opacity="0.55" />
        <path d="M22 96 36 88 50 96v16L36 120 22 112V96Z" opacity="0.65" />
        <path d="M72 56l14-8" />
        <path d="M50 104l18 10" opacity="0.5" />
      </g>

      {/* Tilted orbital ellipses */}
      <g transform="rotate(-18 152 86)">
        <ellipse
          cx="152"
          cy="86"
          rx="66"
          ry="24"
          stroke="rgba(224,234,255,0.42)"
          strokeWidth="1.6"
        />
        <circle cx="96" cy="96" r="4.2" fill="#DCE5FF" />
      </g>
      <g transform="rotate(24 152 86)">
        <ellipse
          cx="152"
          cy="86"
          rx="62"
          ry="21"
          stroke="rgba(224,234,255,0.28)"
          strokeWidth="1.4"
          strokeDasharray="4 5"
        />
        <circle cx="206" cy="76" r="3.4" fill="#F4C76B" />
      </g>

      {/* Minimal Erlenmeyer flask */}
      <g transform="translate(106 16) rotate(8 44 68)">
        {/* Flask neck rim */}
        <path
          d="M32 10h24"
          stroke="#FFFFFF"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {/* Flask body outline */}
        <path
          d="M35 12v33L10.5 110c-2.6 6.8 2.4 14 9.7 14h47.6c7.3 0 12.3-7.2 9.7-14L53 45V12"
          fill="rgba(255,255,255,0.14)"
          stroke="#FFFFFF"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Amber chemistry liquid inside */}
        <path
          d="M25.5 80c9.5-5.5 18 4.5 29.5-1.5 4.2-2.2 6.8-1 8.8 1.5l10 28.2c1.8 5-1.9 10.3-7.2 10.3H21.4c-5.3 0-9-5.3-7.2-10.3L25.5 80Z"
          fill="url(#ambFlaskAmber)"
        />
        {/* Soft highlight on glass */}
        <path
          d="M39 54 24 94"
          stroke="rgba(255,255,255,0.52)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        {/* Rising bubbles */}
        <circle cx="38" cy="96" r="3.2" fill="rgba(255,255,255,0.68)" />
        <circle cx="51" cy="89" r="2.2" fill="rgba(255,255,255,0.55)" />
        <circle cx="44" cy="64" r="3" fill="#FFF4D6" />
        <circle cx="50" cy="48" r="2" fill="rgba(255,255,255,0.72)" />
        <circle cx="41" cy="30" r="2.4" fill="rgba(255,255,255,0.58)" />
      </g>

      {/* Crisp accent sparkles */}
      <path
        d="M212 96v14M205 103h14"
        stroke="#F4C76B"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <circle cx="110" cy="34" r="2.6" fill="#F4C76B" />
      <circle cx="198" cy="32" r="2" fill="#FFFFFF" opacity="0.8" />
      <circle cx="102" cy="126" r="2.2" fill="#FFFFFF" opacity="0.65" />

      <defs>
        <linearGradient id="ambFlaskAmber" x1="18" y1="80" x2="72" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F9D584" />
          <stop offset="100%" stopColor="#ECA93C" />
        </linearGradient>
      </defs>
    </svg>
  )
}

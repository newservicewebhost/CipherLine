export type StickerPackId =
  | 'greetings'
  | 'reactions'
  | 'celebrations'
  | 'business_pro'
  | 'founder_gold';

export interface StickerPackMeta {
  id: StickerPackId;
  title: string;
  description: string;
  isPremium: boolean;
  priceUsd: number;
}

export interface StickerDef {
  id: string;
  pack: StickerPackId;
  label: string;
  bgFrom: string;
  bgTo: string;
  accent: string;
}

export const STICKER_PACKS: StickerPackMeta[] = [
  {
    id: 'greetings',
    title: 'Greetings',
    description: 'Essential everyday hellos and quick replies',
    isPremium: false,
    priceUsd: 0,
  },
  {
    id: 'reactions',
    title: 'Reactions',
    description: 'Expressive chat reactions with instant impact',
    isPremium: false,
    priceUsd: 0,
  },
  {
    id: 'celebrations',
    title: 'Celebrations',
    description: 'Wins, birthdays, and team milestones',
    isPremium: false,
    priceUsd: 0,
  },
  {
    id: 'business_pro',
    title: 'Business Pro',
    description: 'Deal closed, invoice paid, shipped & VIP service stickers',
    isPremium: true,
    priceUsd: 2.99,
  },
  {
    id: 'founder_gold',
    title: 'Founder Gold',
    description: 'Limited gold-foil executive & creator badge stickers',
    isPremium: true,
    priceUsd: 4.99,
  },
];

export function getStickerPackMeta(packId: StickerPackId): StickerPackMeta {
  return STICKER_PACKS.find((p) => p.id === packId) || STICKER_PACKS[0];
}

export const STICKER_CATALOG: StickerDef[] = [
  // Greetings
  {
    id: 'greet_hi',
    pack: 'greetings',
    label: 'Hey There!',
    bgFrom: '#059669',
    bgTo: '#10b981',
    accent: '#fef08a',
  },
  {
    id: 'greet_gm',
    pack: 'greetings',
    label: 'Good Morning',
    bgFrom: '#f59e0b',
    bgTo: '#fb7185',
    accent: '#fef9c3',
  },
  {
    id: 'greet_thanks',
    pack: 'greetings',
    label: 'Thank You!',
    bgFrom: '#e11d48',
    bgTo: '#fb7185',
    accent: '#ffe4e6',
  },
  {
    id: 'greet_otw',
    pack: 'greetings',
    label: 'On My Way!',
    bgFrom: '#0284c7',
    bgTo: '#38bdf8',
    accent: '#e0f2fe',
  },
  {
    id: 'greet_ok',
    pack: 'greetings',
    label: 'Got It!',
    bgFrom: '#0d9488',
    bgTo: '#34d399',
    accent: '#ccfbf1',
  },
  {
    id: 'greet_gn',
    pack: 'greetings',
    label: 'Good Night',
    bgFrom: '#312e81',
    bgTo: '#6366f1',
    accent: '#fde68a',
  },

  // Reactions
  {
    id: 'react_fire',
    pack: 'reactions',
    label: 'So Fire!',
    bgFrom: '#ea580c',
    bgTo: '#f59e0b',
    accent: '#fef08a',
  },
  {
    id: 'react_love',
    pack: 'reactions',
    label: 'Love It!',
    bgFrom: '#be123c',
    bgTo: '#f43f5e',
    accent: '#fecdd3',
  },
  {
    id: 'react_lol',
    pack: 'reactions',
    label: 'Haha!',
    bgFrom: '#eab308',
    bgTo: '#f97316',
    accent: '#ffffff',
  },
  {
    id: 'react_hundred',
    pack: 'reactions',
    label: '100%',
    bgFrom: '#dc2626',
    bgTo: '#fb7185',
    accent: '#fef2f2',
  },
  {
    id: 'react_clap',
    pack: 'reactions',
    label: 'Bravo!',
    bgFrom: '#7c3aed',
    bgTo: '#a855f7',
    accent: '#fde047',
  },
  {
    id: 'react_mindblown',
    pack: 'reactions',
    label: 'Whoa!',
    bgFrom: '#0891b2',
    bgTo: '#8b5cf6',
    accent: '#a5f3fc',
  },

  // Celebrations
  {
    id: 'celeb_party',
    pack: 'celebrations',
    label: 'Party Time!',
    bgFrom: '#db2777',
    bgTo: '#9333ea',
    accent: '#fde047',
  },
  {
    id: 'celeb_hbd',
    pack: 'celebrations',
    label: 'Happy B-Day!',
    bgFrom: '#f43f5e',
    bgTo: '#f59e0b',
    accent: '#fef3c7',
  },
  {
    id: 'celeb_trophy',
    pack: 'celebrations',
    label: 'Winner!',
    bgFrom: '#ca8a04',
    bgTo: '#facc15',
    accent: '#fef9c3',
  },
  {
    id: 'celeb_cheers',
    pack: 'celebrations',
    label: 'Cheers!',
    bgFrom: '#059669',
    bgTo: '#0ea5e9',
    accent: '#fde68a',
  },
  {
    id: 'celeb_star',
    pack: 'celebrations',
    label: 'Superstar!',
    bgFrom: '#4f46e5',
    bgTo: '#ec4899',
    accent: '#fef08a',
  },
  {
    id: 'celeb_gift',
    pack: 'celebrations',
    label: 'Surprise!',
    bgFrom: '#047857',
    bgTo: '#14b8a6',
    accent: '#fde047',
  },

  // Business Pro (Premium Pack)
  {
    id: 'biz_deal',
    pack: 'business_pro',
    label: 'Deal Closed!',
    bgFrom: '#065f46',
    bgTo: '#10b981',
    accent: '#fef08a',
  },
  {
    id: 'biz_paid',
    pack: 'business_pro',
    label: 'Paid & Settled',
    bgFrom: '#0f766e',
    bgTo: '#2dd4bf',
    accent: '#ecfdf5',
  },
  {
    id: 'biz_shipped',
    pack: 'business_pro',
    label: 'Dispatched!',
    bgFrom: '#1d4ed8',
    bgTo: '#38bdf8',
    accent: '#fde047',
  },
  {
    id: 'biz_booked',
    pack: 'business_pro',
    label: 'Slot Booked',
    bgFrom: '#4338ca',
    bgTo: '#818cf8',
    accent: '#fef08a',
  },
  {
    id: 'biz_vip',
    pack: 'business_pro',
    label: 'VIP Client',
    bgFrom: '#7e22ce',
    bgTo: '#ec4899',
    accent: '#fef08a',
  },
  {
    id: 'biz_open',
    pack: 'business_pro',
    label: 'Open Now',
    bgFrom: '#0e7490',
    bgTo: '#22d3ee',
    accent: '#ffffff',
  },

  // Founder Gold (Premium Pack)
  {
    id: 'gold_crown',
    pack: 'founder_gold',
    label: 'Founder Club',
    bgFrom: '#854d0e',
    bgTo: '#eab308',
    accent: '#fef9c3',
  },
  {
    id: 'gold_rocket',
    pack: 'founder_gold',
    label: 'Ship It!',
    bgFrom: '#b45309',
    bgTo: '#f59e0b',
    accent: '#ffffff',
  },
  {
    id: 'gold_gem',
    pack: 'founder_gold',
    label: 'Top Tier',
    bgFrom: '#92400e',
    bgTo: '#fbbf24',
    accent: '#fef3c7',
  },
  {
    id: 'gold_Verified',
    pack: 'founder_gold',
    label: 'Pro Verified',
    bgFrom: '#1e293b',
    bgTo: '#d97706',
    accent: '#fde047',
  },
  {
    id: 'gold_growth',
    pack: 'founder_gold',
    label: 'All-Time High',
    bgFrom: '#78350f',
    bgTo: '#facc15',
    accent: '#ecfdf5',
  },
  {
    id: 'gold_toast',
    pack: 'founder_gold',
    label: 'Milestone!',
    bgFrom: '#a16207',
    bgTo: '#f59e0b',
    accent: '#fef08a',
  },
];

export function findStickerById(stickerId?: string): StickerDef {
  return STICKER_CATALOG.find((s) => s.id === stickerId) || STICKER_CATALOG[0];
}

function renderStickerGlyph(id: string, accent: string) {
  switch (id) {
    case 'greet_hi':
      return (
        <g>
          <path
            d="M36 44c0-10 8-18 24-18s24 8 24 18-8 17-20 18l-11 8 2-10c-11-2-19-8-19-16z"
            fill="#ffffff"
            fillOpacity="0.95"
          />
          <circle cx="51" cy="44" r="3" fill="#059669" />
          <circle cx="60" cy="44" r="3" fill="#059669" />
          <circle cx="69" cy="44" r="3" fill="#059669" />
          <circle cx="86" cy="24" r="5" fill={accent} />
        </g>
      );
    case 'greet_gm':
      return (
        <g>
          <circle cx="60" cy="46" r="15" fill={accent} />
          <path
            d="M60 22v6M60 64v6M36 46h6M78 46h6M43 29l4 4M73 59l4 4M43 63l4-4M73 33l4-4"
            stroke={accent}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path d="M32 60c6-5 15-6 28-6s22 1 28 6H32z" fill="#ffffff" fillOpacity="0.9" />
        </g>
      );
    case 'greet_thanks':
    case 'react_love':
      return (
        <g>
          <path
            d="M60 68C45 58 34 48 34 37a13 13 0 0 1 26-3 13 13 0 0 1 26 3c0 11-11 21-26 31z"
            fill="#ffffff"
            fillOpacity="0.95"
          />
          <circle cx="40" cy="24" r="3.5" fill={accent} />
          <circle cx="82" cy="26" r="2.5" fill={accent} />
          <path d="M84 52l3 3-3 3-3-3z" fill={accent} />
        </g>
      );
    case 'greet_otw':
      return (
        <g>
          <path
            d="M78 28c-14 2-26 10-34 22l12 12c12-8 20-20 22-34z"
            fill="#ffffff"
            fillOpacity="0.95"
          />
          <circle cx="63" cy="43" r="5" fill="#0284c7" />
          <path d="M39 55l-7 13 13-7z" fill={accent} />
          <path d="M32 45l8-2M49 68l-2 8" stroke={accent} strokeWidth="3" strokeLinecap="round" />
        </g>
      );
    case 'greet_ok':
      return (
        <g>
          <circle cx="60" cy="45" r="21" fill="#ffffff" fillOpacity="0.95" />
          <path
            d="M49 45l8 8 15-16"
            fill="none"
            stroke="#0d9488"
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    case 'greet_gn':
      return (
        <g>
          <path
            d="M66 24a20 20 0 1 0 20 31 16 16 0 1 1-20-31z"
            fill={accent}
          />
          <circle cx="77" cy="28" r="2.8" fill="#ffffff" />
          <circle cx="42" cy="29" r="2.2" fill="#ffffff" />
          <circle cx="82" cy="45" r="2" fill="#ffffff" />
        </g>
      );
    case 'react_fire':
      return (
        <g>
          <path
            d="M62 20c2 11-7 16-7 25 0 4 3 7 6 7 4 0 7-4 6-10 8 5 14 14 14 23 0 12-9 20-21 20s-21-8-21-20c0-13 10-25 23-45z"
            fill="#ffffff"
            fillOpacity="0.92"
            transform="translate(0,-14) scale(0.95) translate(3,8)"
          />
          <path
            d="M60 44c5 4 8 9 8 14a8 8 0 1 1-16 0c0-5 3-10 8-14z"
            fill={accent}
          />
        </g>
      );
    case 'react_lol':
      return (
        <g>
          <circle cx="60" cy="45" r="21" fill="#ffffff" fillOpacity="0.95" />
          <path d="M47 40l5 3-5 3M73 40l-5 3 5 3" fill="none" stroke="#ea580c" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M48 51c3 7 21 7 24 0z" fill="#ea580c" />
        </g>
      );
    case 'react_hundred':
      return (
        <g>
          <text
            x="60"
            y="49"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="26"
            fontWeight="900"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            100
          </text>
          <path d="M38 56h44M41 62h38" stroke={accent} strokeWidth="3.5" strokeLinecap="round" />
        </g>
      );
    case 'react_clap':
    case 'celeb_star':
      return (
        <g>
          <path
            d="M60 22l7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2z"
            fill={accent}
            stroke="#ffffff"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="35" cy="30" r="3" fill="#ffffff" />
          <circle cx="85" cy="30" r="3" fill="#ffffff" />
        </g>
      );
    case 'react_mindblown':
      return (
        <g>
          <polygon
            points="60,20 67,35 83,31 73,45 86,57 69,56 64,71 55,58 39,65 46,49 34,39 50,37"
            fill={accent}
            stroke="#ffffff"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="60" cy="46" r="7" fill="#ffffff" />
        </g>
      );
    case 'celeb_party':
      return (
        <g>
          <path d="M41 66l9-27 18 18z" fill={accent} stroke="#ffffff" strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="67" cy="27" r="4" fill="#ffffff" />
          <circle cx="81" cy="37" r="3.5" fill={accent} />
          <circle cx="52" cy="24" r="3" fill={accent} />
          <path d="M70 43c5-4 10-4 14 0" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
        </g>
      );
    case 'celeb_hbd':
      return (
        <g>
          <rect x="38" y="47" width="44" height="19" rx="5" fill="#ffffff" fillOpacity="0.95" />
          <rect x="44" y="38" width="32" height="11" rx="4" fill={accent} />
          <rect x="58" y="27" width="4" height="11" rx="2" fill="#ffffff" />
          <circle cx="60" cy="23" r="3.5" fill="#fde047" />
        </g>
      );
    case 'celeb_trophy':
      return (
        <g>
          <path
            d="M44 26h32v14c0 9-7 16-16 16s-16-7-16-16V26z"
            fill="#ffffff"
            fillOpacity="0.95"
          />
          <path d="M44 31h-7c0 8 3 12 7 12M76 31h7c0 8-3 12-7 12" fill="none" stroke="#ffffff" strokeWidth="3" />
          <rect x="57" y="55" width="6" height="8" fill="#ffffff" />
          <rect x="48" y="62" width="24" height="5" rx="2.5" fill="#ffffff" />
        </g>
      );
    case 'celeb_cheers':
      return (
        <g>
          <path d="M41 29h14l-2 15a6 6 0 0 1-10 0z" fill="#ffffff" fillOpacity="0.95" />
          <path d="M65 29h14l-2 15a6 6 0 0 1-10 0z" fill={accent} />
          <path d="M48 49v14M43 63h10M72 49v14M67 63h10" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="60" cy="22" r="3" fill={accent} />
        </g>
      );
    case 'biz_deal':
    case 'biz_paid':
      return (
        <g>
          <circle cx="60" cy="45" r="21" fill="#ffffff" fillOpacity="0.95" />
          <text
            x="60"
            y="54"
            textAnchor="middle"
            fill="#065f46"
            fontSize="26"
            fontWeight="900"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            $
          </text>
          <circle cx="81" cy="26" r="5" fill={accent} />
        </g>
      );
    case 'biz_shipped':
      return (
        <g>
          <rect x="34" y="34" width="32" height="24" rx="4" fill="#ffffff" fillOpacity="0.95" />
          <path d="M66 40h13l7 9v9H66z" fill={accent} />
          <circle cx="44" cy="62" r="5.5" fill="#0f172a" stroke="#ffffff" strokeWidth="2.5" />
          <circle cx="74" cy="62" r="5.5" fill="#0f172a" stroke="#ffffff" strokeWidth="2.5" />
        </g>
      );
    case 'biz_booked':
      return (
        <g>
          <rect x="38" y="30" width="44" height="36" rx="6" fill="#ffffff" fillOpacity="0.95" />
          <rect x="38" y="30" width="44" height="11" rx="4" fill={accent} />
          <path
            d="M50 53l6 6 14-12"
            fill="none"
            stroke="#4338ca"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    case 'biz_vip':
      return (
        <g>
          <path d="M36 57l5-24 19 12 19-12 5 24z" fill={accent} stroke="#ffffff" strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="41" cy="29" r="3.5" fill="#ffffff" />
          <circle cx="60" cy="25" r="4" fill="#ffffff" />
          <circle cx="79" cy="29" r="3.5" fill="#ffffff" />
        </g>
      );
    case 'biz_open':
      return (
        <g>
          <rect x="33" y="33" width="54" height="28" rx="8" fill="#ffffff" fillOpacity="0.95" />
          <text
            x="60"
            y="52"
            textAnchor="middle"
            fill="#0e7490"
            fontSize="15"
            fontWeight="900"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
          >
            OPEN
          </text>
          <circle cx="60" cy="23" r="3.5" fill={accent} />
        </g>
      );
    case 'gold_crown':
      return (
        <g>
          <path d="M35 58l6-26 19 14 19-14 6 26z" fill={accent} stroke="#ffffff" strokeWidth="2.5" strokeLinejoin="round" />
          <rect x="35" y="60" width="50" height="6" rx="3" fill="#ffffff" />
        </g>
      );
    case 'gold_rocket':
      return (
        <g>
          <path d="M60 21c10 8 15 20 15 33H45c0-13 5-25 15-33z" fill="#ffffff" fillOpacity="0.95" />
          <circle cx="60" cy="40" r="5" fill="#b45309" />
          <path d="M45 50l-8 10h8zM75 50l8 10h-8z" fill={accent} />
        </g>
      );
    case 'gold_gem':
    case 'gold_Verified':
      return (
        <g>
          <polygon
            points="44,28 76,28 86,43 60,67 34,43"
            fill={accent}
            stroke="#ffffff"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M34 43h52M44 28l16 39 16-39" fill="none" stroke="#92400e" strokeWidth="2" />
        </g>
      );
    case 'gold_growth':
    case 'gold_toast':
      return (
        <g>
          <path
            d="M36 60l14-14 10 8 20-22"
            fill="none"
            stroke="#ffffff"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M70 32h11v11" fill="none" stroke={accent} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    default:
      return (
        <g>
          <rect x="38" y="39" width="44" height="27" rx="5" fill="#ffffff" fillOpacity="0.95" />
          <rect x="56" y="39" width="8" height="27" fill={accent} />
          <rect x="38" y="48" width="44" height="7" fill={accent} />
          <path d="M60 39c-6-9-15-8-14-1 1 5 14 1 14 1zm0 0c6-9 15-8 14-1-1 5-14 1-14 1z" fill={accent} />
        </g>
      );
  }
}

export function StickerGraphic({
  stickerId,
  size = 112,
  labelOverride,
}: {
  stickerId?: string;
  size?: number;
  labelOverride?: string;
}) {
  const def = findStickerById(stickerId);
  const gradId = `st-grad-${def.id}-${size}`;
  const label = labelOverride || def.label;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={label}
      className="select-none drop-shadow-md shrink-0"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={def.bgFrom} />
          <stop offset="100%" stopColor={def.bgTo} />
        </linearGradient>
      </defs>
      <rect
        x="6"
        y="6"
        width="108"
        height="108"
        rx="28"
        fill={`url(#${gradId})`}
        stroke="#ffffff"
        strokeWidth="3.5"
        strokeOpacity="0.9"
      />
      {renderStickerGlyph(def.id, def.accent)}
      <rect
        x="15"
        y="78"
        width="90"
        height="24"
        rx="12"
        fill="#0b1218"
        fillOpacity="0.72"
      />
      <text
        x="60"
        y="94"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="12"
        fontWeight="700"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {label.slice(0, 14)}
      </text>
    </svg>
  );
}

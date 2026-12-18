import { useEffect, useState, type FormEvent } from 'react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Check,
  CheckCheck,
  ChevronDown,
  CircleDot,
  CreditCard,
  Globe,
  KeyRound,
  Lock,
  Mic,
  Moon,
  Phone,
  Radio,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Users,
  Video,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { unlockVaultWithPassphrase } from '../lib/chatService';
import type { IdentityKeyBundle } from '../lib/crypto';
import { syncDocumentSeo } from '../lib/seo';
import {
  applyThemePreferences,
  getStoredAccent,
  getStoredTheme,
  type ThemeMode,
} from '../lib/theme';
import type { KeyVault } from '../lib/types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  user: User | null;
  pendingVault: KeyVault | null;
  onUnlocked: (keys: IdentityKeyBundle) => void;
}

const PUBLIC_PLANS = [
  {
    name: 'Personal Free',
    price: '$0',
    cadence: 'forever',
    highlight: false,
    description: 'Private everyday messaging, voice notes, and HD calling for everyone.',
    features: [
      'Unlimited E2EE 1:1 & group chats',
      'Voice & HD video calls + screen share',
      '2 MB encrypted file sharing & 24h statuses',
      'Locked Chats folder & Screen PIN protection',
    ],
  },
  {
    name: 'CipherLine Pro',
    price: '$4.99',
    cadence: '/month',
    highlight: true,
    description: 'Larger encrypted media, custom themes, and larger encrypted rooms.',
    features: [
      'Up to 6 MB encrypted file & media uploads',
      '50-member encrypted groups & custom themes',
      'Priority support & custom call links',
      'Premium animated sticker packs included',
    ],
  },
  {
    name: 'Business & Creator',
    price: '$14.99',
    cadence: '/month',
    highlight: false,
    description: 'Sell products, bookings, and paid channels directly inside chat.',
    features: [
      'Verified Business storefront & bookings badge',
      'In-chat invoices, paid channels & premium stickers',
      '1-to-many broadcasts, quick replies & ledger',
      'Direct card & UPI payment request workflows',
    ],
  },
  {
    name: 'Team Enterprise',
    price: '$8',
    cadence: '/seat/mo',
    highlight: false,
    description: 'White-label workspaces with centralized security and audit controls.',
    features: [
      'White-label workspace branding & color',
      'Centralized team directory & seat billing',
      'Admin moderation console & audit trail logs',
      'Dedicated TURN relay privacy controls',
    ],
  },
];

const FEATURE_ITEMS = [
  {
    icon: Lock,
    title: 'Zero-Knowledge Messaging',
    body: 'Every message, reply, forward, reaction, poll, event, and file is sealed on-device with ECDH P-256 + AES-GCM-256.',
  },
  {
    icon: Video,
    title: 'HD Calls & Screen Share',
    body: '1:1 and multi-party WebRTC voice and HD video calls with picture-in-picture, audio switching, call links, and IP relay mode.',
  },
  {
    icon: Mic,
    title: 'Studio Voice Messages',
    body: 'Pause, resume, preview before sending, toggle view-once audio, scrub waveforms, and listen at 1x, 1.5x, or 2x speed.',
  },
  {
    icon: CircleDot,
    title: '24h Statuses & Channels',
    body: 'Post camera photos, text typography slides, or 30s voice statuses with segmented rings, or launch public broadcast channels.',
  },
  {
    icon: Users,
    title: 'Communities & Groups',
    body: 'Link topic groups under one home with admin announcement rooms, group invite links, disappearing timers, and @mentions.',
  },
  {
    icon: Briefcase,
    title: 'In-Chat Storefronts & Pay',
    body: 'Send verified booking invoices, collect UPI or Stripe card payments inside threads, manage broadcasts, and save /quick replies.',
  },
];

const FAQS = [
  {
    q: 'Can CipherLine read my personal messages or voice notes?',
    a: 'No. CipherLine generates identity keys locally inside your browser using the Web Crypto API. Room keys are wrapped per-participant via ECDH P-256 so only chat members can decrypt content.',
  },
  {
    q: 'How does CipherLine cross-device sync work without exposing keys?',
    a: 'You can set a Sync Passphrase in Settings to wrap your private key with PBKDF2 + AES-GCM before storing an encrypted backup. Without your passphrase, Linked Devices cannot unwrap history.',
  },
  {
    q: 'Does CipherLine work on mobile like a native WhatsApp-style app?',
    a: 'Yes. Install CipherLine on Android, iOS, macOS, or Windows as a Progressive Web App with offline read caching, lock-screen notifications, app PIN lock, swipe-to-reply, and HD WebRTC calls.',
  },
  {
    q: 'How is CipherLine different from ordinary web messengers?',
    a: 'CipherLine unifies zero-knowledge ECDH + AES-GCM encryption with studio voice notes, 24-hour statuses, public broadcast channels, multi-group communities, WebRTC screen sharing, and in-chat Stripe or UPI business checkouts in one installable platform.',
  },
];

export function AuthGate({ user, pendingVault, onUnlocked }: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState('');
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    syncDocumentSeo({
      title: 'CipherLine — Encrypted Messaging, HD Video Calls & Channels',
      description:
        'Send end-to-end encrypted messages, studio voice notes, HD video calls, broadcast channels, and in-chat payments across desktop and mobile with CipherLine.',
    });
  }, []);

  const toggleTheme = () => {
    const next: ThemeMode = themeMode === 'dark' ? 'light' : 'dark';
    setThemeMode(next);
    applyThemePreferences(next, getStoredAccent());
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete sign-in.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleUnlockVault = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !pendingVault || !passphrase.trim()) return;
    setError('');
    setUnlocking(true);
    try {
      const keys = await unlockVaultWithPassphrase(user, pendingVault, passphrase.trim());
      onUnlocked(keys);
    } catch {
      setError('Incorrect sync passphrase. Please check and try again.');
    } finally {
      setUnlocking(false);
    }
  };

  if (user && pendingVault) {
    return (
      <div className="min-h-[100dvh] cl-canvas cl-text flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md cl-surface border cl-border rounded-3xl p-6 sm:p-8 space-y-6 shadow-xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src="/pwa-192x192.png"
                alt="CipherLine Logo"
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-cover border cl-border shrink-0"
              />
              <div className="min-w-0">
                <h1 className="text-xl font-semibold cl-text truncate">Unlock Encrypted Vault</h1>
                <p className="text-xs sm:text-sm cl-text-muted truncate">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="min-h-[40px] min-w-[40px] rounded-xl cl-surface-2 border cl-border cl-text-muted flex items-center justify-center shrink-0"
            >
              {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          <p className="text-sm cl-text-muted leading-relaxed">
            Enter your Cross-Device Sync Passphrase to decrypt your identity key on this device and
            restore your message history.
          </p>

          <form onSubmit={handleUnlockVault} className="space-y-4">
            <div>
              <label htmlFor="sync-passphrase" className="block text-xs font-medium cl-text-muted mb-2">
                Sync Passphrase
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 cl-text-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="sync-passphrase"
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Enter your sync passphrase"
                  className="w-full min-h-[46px] cl-surface-2 border cl-border focus:border-emerald-500/70 rounded-xl pl-10 pr-4 text-[15px] sm:text-sm cl-text placeholder:text-slate-500 focus:outline-none"
                  autoFocus
                />
              </div>
            </div>

            {error && <p className="text-xs text-rose-500 dark:text-rose-400">{error}</p>}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={unlocking || !passphrase.trim()}
                className="flex-1 min-h-[46px] flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl cl-accent-bg disabled:opacity-50 text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {unlocking ? 'Decrypting Keys...' : 'Unlock Device'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="min-h-[46px] px-4 py-2.5 rounded-xl border cl-border hover:bg-black/5 dark:hover:bg-white/5 cl-text-muted text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                Switch Account
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] cl-canvas cl-text flex flex-col">
      {/* Sticky Single-Line 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 cl-surface-glass border-b cl-border">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Left: Brand */}
          <a href="#top" className="flex items-center gap-2.5 shrink-0" aria-label="CipherLine Home">
            <img
              src="/pwa-192x192.png"
              alt="CipherLine Logo"
              width={36}
              height={36}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl object-cover border cl-border"
            />
            <span className="font-display text-lg font-bold tracking-tight cl-text whitespace-nowrap">
              CipherLine
            </span>
          </a>

          {/* Center: Clean Text Navigation Links */}
          <nav
            aria-label="Website navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium cl-text-muted"
          >
            <a href="#features" className="hover:cl-text transition-colors whitespace-nowrap">
              Features
            </a>
            <a href="#security" className="hover:cl-text transition-colors whitespace-nowrap">
              Security
            </a>
            <a href="#business" className="hover:cl-text transition-colors whitespace-nowrap">
              Business
            </a>
            <a href="#pricing" className="hover:cl-text transition-colors whitespace-nowrap">
              Pricing
            </a>
          </nav>

          {/* Right: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Switch color theme"
              className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl cl-surface-2 border cl-border cl-text-muted hover:opacity-85 text-xs font-medium flex items-center justify-center gap-1.5 transition-opacity whitespace-nowrap"
            >
              {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span className="hidden lg:inline">{themeMode === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              className="min-h-[38px] px-4 rounded-xl cl-accent-bg disabled:opacity-60 text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-xs"
            >
              <span>{signingIn ? 'Connecting...' : 'Open Web App'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split Canvas */}
        <section className="relative overflow-hidden border-b cl-border">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-55 dark:opacity-40"
            style={{
              background:
                'radial-gradient(60% 55% at 18% 20%, var(--cl-accent-soft), transparent 72%)',
            }}
          />

          <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20 grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="flex items-center gap-2 text-xs font-semibold cl-accent-text">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>End-to-End Encrypted Web &amp; Mobile Messenger</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight cl-text leading-[1.08] [text-wrap:balance]">
                Speak freely, call clearly, and run business in chat with CipherLine.
              </h1>

              <p className="text-base sm:text-lg cl-text-muted leading-relaxed max-w-xl">
                CipherLine encrypts every message, studio voice note, HD video call, broadcast
                channel, and customer payment on your device before it touches the network.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={signingIn}
                  className="min-h-[48px] px-6 rounded-xl cl-accent-bg disabled:opacity-60 text-sm font-semibold flex items-center justify-center gap-2.5 shadow-lg whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{signingIn ? 'Connecting securely...' : 'Continue with Google'}</span>
                </button>
                <a
                  href="#pricing"
                  className="min-h-[48px] px-5 rounded-xl cl-surface border cl-border hover:opacity-85 cl-text text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <span>Compare Plans</span>
                  <ArrowRight className="w-4 h-4 cl-accent-text" />
                </a>
              </div>

              {error && <p className="text-xs text-rose-500 dark:text-rose-400">{error}</p>}

              <p className="text-xs cl-text-subtle font-mono">
                ECDH P-256 · AES-GCM-256 · WebRTC DTLS-SRTP · Free forever for personal chats
              </p>
            </div>

            {/* Interactive Flagship Preview Card */}
            <div className="lg:col-span-6">
              <div className="relative rounded-3xl overflow-hidden border cl-border bg-[#0B141A] shadow-2xl">
                <img
                  src="/src/assets/images/cipherline_og_card_1797559961804.jpg"
                  alt="CipherLine encrypted messaging, video calling, and cross-device sync overview"
                  referrerPolicy="no-referrer"
                  className="w-full h-56 sm:h-64 object-cover opacity-90"
                />
                <div className="absolute inset-x-0 top-0 h-56 sm:h-64 bg-gradient-to-b from-black/25 via-black/15 to-[#0B141A]" />

                <div className="relative z-10 p-5 sm:p-6 bg-[#0B141A] space-y-3.5 text-slate-100">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[#00A884] text-[#0B141A] font-bold text-xs flex items-center justify-center shrink-0">
                        DS
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white flex items-center gap-1 truncate">
                          <span>Design Studio</span>
                          <BadgeCheck className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                        </p>
                        <p className="text-[11px] text-emerald-400">online · end-to-end encrypted</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-slate-300 shrink-0">
                      <Video className="w-4 h-4" />
                      <Phone className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Sample Incoming Voice Note */}
                  <div className="max-w-[85%] rounded-2xl rounded-bl-sm bg-[#202C33] px-3.5 py-2.5 space-y-1">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-full bg-[#00A884] text-[#0B141A] flex items-center justify-center shrink-0">
                        <Mic className="w-3.5 h-3.5" />
                      </span>
                      <div className="flex-1 flex items-center gap-0.5 h-4">
                        {[30, 75, 50, 90, 45, 80, 65, 95, 55, 70, 40, 85, 60, 45].map((h, i) => (
                          <span
                            key={i}
                            className={`flex-1 rounded-full ${i < 9 ? 'bg-[#25D366]' : 'bg-white/25'}`}
                            style={{ height: `${h}%` }}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-slate-300">0:24 · 1.5x</span>
                    </div>
                  </div>

                  {/* Sample Outgoing Confirmed Message */}
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#005C4B] px-3.5 py-2.5 space-y-1">
                      <p className="text-xs text-slate-100 leading-relaxed">
                        Just approved the booking and sent the encrypted contract invoice.
                      </p>
                      <div className="flex items-center justify-end gap-1 text-[10px] font-mono tabular-nums text-emerald-200/80">
                        <span>10:42 AM</span>
                        <CheckCheck className="w-3.5 h-3.5 text-sky-300" />
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 pt-1 text-center font-mono">
                    HD Voice &amp; Video · Paid Channels · In-Chat Payments · Business Storefronts
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section
          id="features"
          aria-labelledby="features-heading"
          className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10"
        >
          <div className="max-w-2xl space-y-2.5">
            <h2
              id="features-heading"
              className="font-display text-2xl sm:text-3xl font-bold cl-text tracking-tight"
            >
              Everything you expect from CipherLine—and more.
            </h2>
            <p className="text-sm sm:text-base cl-text-muted leading-relaxed">
              Engineered for instant responsiveness across desktop browsers and installable mobile
              PWAs with local offline caching.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {FEATURE_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="cl-surface border cl-border rounded-2xl p-6 space-y-3 shadow-xs hover:border-[var(--cl-accent)]/45 transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl cl-accent-soft flex items-center justify-center">
                    <Icon className="w-5 h-5 cl-accent-text" />
                  </div>
                  <h3 className="font-display text-base font-bold cl-text">{item.title}</h3>
                  <p className="text-sm cl-text-muted leading-relaxed">{item.body}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Security & Architecture Split */}
        <section id="security" aria-labelledby="security-heading" className="border-y cl-border cl-surface">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-5">
              <div className="rounded-3xl overflow-hidden border cl-border shadow-xl bg-[#0B141A] relative">
                <img
                  src="/src/assets/images/cipherline_logo_mark_1797559959857.jpg"
                  alt="CipherLine official encrypted lock and speech bubble logo mark"
                  referrerPolicy="no-referrer"
                  className="w-full h-64 sm:h-72 object-cover"
                />
                <div className="p-5 space-y-1.5 bg-[#0F1820] text-slate-100 border-t border-white/10">
                  <p className="text-xs font-mono text-[#25D366]">
                    SHA-256 VERIFIED IDENTITY KEYS
                  </p>
                  <p className="text-sm font-medium text-slate-200">
                    Inspect safety numbers per contact or enable Security Change Notifications in Settings.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-6">
              <h2
                id="security-heading"
                className="font-display text-2xl sm:text-3xl font-bold cl-text tracking-tight"
              >
                Private by mathematics, not just promises.
              </h2>
              <p className="text-sm sm:text-base cl-text-muted leading-relaxed">
                CipherLine runs Web Crypto directly in your browser. Private keys never leave your
                device unencrypted, group keys rotate safely, and media chunks are encrypted
                individually.
              </p>

              <div className="grid sm:grid-cols-2 gap-4 pt-1">
                <div className="p-4 rounded-2xl cl-surface-2 border cl-border space-y-1.5">
                  <p className="text-sm font-semibold cl-text flex items-center gap-2">
                    <Smartphone className="w-4 h-4 cl-accent-text shrink-0" />
                    <span>Locked Chats &amp; Screen PIN</span>
                  </p>
                  <p className="text-xs cl-text-muted leading-relaxed">
                    Hide sensitive conversations inside a separate PIN folder and configure idle or
                    instant tab-switch screen locking.
                  </p>
                </div>
                <div className="p-4 rounded-2xl cl-surface-2 border cl-border space-y-1.5">
                  <p className="text-sm font-semibold cl-text flex items-center gap-2">
                    <Globe className="w-4 h-4 cl-accent-text shrink-0" />
                    <span>Call IP Relay Protection</span>
                  </p>
                  <p className="text-xs cl-text-muted leading-relaxed">
                    Silence unknown callers, inspect real-time RTT &amp; candidate routes, or route
                    WebRTC calls strictly through TURN relays.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Business & Creator Monetization Section */}
        <section
          id="business"
          aria-labelledby="business-heading"
          className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-8"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold cl-accent-text uppercase tracking-wider">
                For Creators, Freelancers &amp; Teams
              </p>
              <h2
                id="business-heading"
                className="font-display text-2xl sm:text-3xl font-bold cl-text tracking-tight"
              >
                Turn conversations into bookings, paid channels, and repeat revenue.
              </h2>
            </div>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              className="min-h-[42px] px-4 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 text-xs font-semibold flex items-center gap-2 self-start whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4 cl-accent-text" />
              <span>Launch Business Profile</span>
            </button>
          </div>

          <div className="grid md:grid-cols-3 gap-4 sm:gap-5">
            <div className="cl-surface border cl-border rounded-2xl p-6 space-y-3">
              <CreditCard className="w-5 h-5 cl-accent-text" />
              <h3 className="font-display text-base font-bold cl-text">In-Chat Payments &amp; Invoices</h3>
              <p className="text-sm cl-text-muted leading-relaxed">
                Send encrypted booking requests or itemized checkout cards via Stripe or direct UPI
                links inside any thread.
              </p>
            </div>
            <div className="cl-surface border cl-border rounded-2xl p-6 space-y-3">
              <Radio className="w-5 h-5 cl-accent-text" />
              <h3 className="font-display text-base font-bold cl-text">Paid &amp; Promoted Channels</h3>
              <p className="text-sm cl-text-muted leading-relaxed">
                Monetize subscriber-only updates with monthly access pricing and optional directory
                boost placements.
              </p>
            </div>
            <div className="cl-surface border cl-border rounded-2xl p-6 space-y-3">
              <BadgeCheck className="w-5 h-5 cl-accent-text" />
              <h3 className="font-display text-base font-bold cl-text">Verified Storefront &amp; Catalog</h3>
              <p className="text-sm cl-text-muted leading-relaxed">
                Display hours, booking rates, quick-book actions, and catalog summaries directly in
                Contact Info and chat headers.
              </p>
            </div>
          </div>
        </section>

        {/* Full Transparent Pricing Grid */}
        <section id="pricing" aria-labelledby="pricing-heading" className="border-t cl-border cl-surface">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
            <div className="text-center max-w-2xl mx-auto space-y-2.5">
              <h2
                id="pricing-heading"
                className="font-display text-2xl sm:text-3xl font-bold cl-text tracking-tight"
              >
                Simple, transparent CipherLine plans
              </h2>
              <p className="text-sm sm:text-base cl-text-muted">
                Start free for personal messaging forever. Upgrade anytime for Pro storage, Creator
                monetization, or Team Workspaces.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
              {PUBLIC_PLANS.map((plan) => (
                <div
                  key={plan.name}
                  className={`rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-6 ${
                    plan.highlight
                      ? 'border-[var(--cl-accent)] cl-accent-soft'
                      : 'cl-border cl-canvas'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-base font-bold cl-text">{plan.name}</h3>
                        {plan.highlight && (
                          <span className="text-[11px] font-semibold cl-accent-text">
                            Most Popular
                          </span>
                        )}
                      </div>
                      <p className="text-xs cl-text-muted leading-relaxed">{plan.description}</p>
                    </div>

                    <div className="flex items-baseline gap-1 font-mono tabular-nums pt-1">
                      <span className="text-3xl font-bold cl-text">{plan.price}</span>
                      <span className="text-xs cl-text-muted">{plan.cadence}</span>
                    </div>

                    <ul className="space-y-2.5 text-xs cl-text-muted">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 cl-accent-text shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={signingIn}
                    className={`w-full min-h-[42px] rounded-xl text-xs font-semibold transition-colors ${
                      plan.highlight
                        ? 'cl-accent-bg shadow-sm'
                        : 'cl-surface border cl-border cl-text hover:opacity-85'
                    }`}
                  >
                    Get Started
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ Strip */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="max-w-4xl mx-auto px-4 sm:px-6 py-14 sm:py-16 space-y-6"
        >
          <h2
            id="faq-heading"
            className="font-display text-xl sm:text-2xl font-bold cl-text text-center"
          >
            Frequently Asked Questions about CipherLine
          </h2>
          <div className="cl-surface border cl-border rounded-2xl divide-y cl-border overflow-hidden">
            {FAQS.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={faq.q} className="p-4 sm:p-5">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-3 text-left"
                  >
                    <h3 className="text-sm font-semibold cl-text">{faq.q}</h3>
                    <ChevronDown
                      className={`w-4 h-4 cl-text-muted shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="text-xs sm:text-sm cl-text-muted leading-relaxed mt-3">
                      {faq.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Clean Brand Footer */}
      <footer className="border-t cl-border cl-surface">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs cl-text-muted">
          <div className="flex items-center gap-2.5">
            <img
              src="/pwa-192x192.png"
              alt="CipherLine Logo"
              width={20}
              height={20}
              referrerPolicy="no-referrer"
              className="w-5 h-5 rounded-md object-cover border cl-border shrink-0"
            />
            <span className="font-semibold cl-text">CipherLine</span>
            <span aria-hidden="true">·</span>
            <span>End-to-End Encrypted Messenger</span>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5">
            <a href="#features" className="hover:cl-text">Features</a>
            <a href="#security" className="hover:cl-text">Security</a>
            <a href="#business" className="hover:cl-text">Business</a>
            <a href="#pricing" className="hover:cl-text">Pricing</a>
            <a href="#faq" className="hover:cl-text">FAQ</a>
            <a href="/llms.txt" className="hover:cl-text">AI Context (llms.txt)</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

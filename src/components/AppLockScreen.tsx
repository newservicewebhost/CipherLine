import { useState, type FormEvent } from 'react';
import { Delete, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { verifyAppLockPin } from '../lib/appLock';
import { Avatar } from './Avatar';

interface AppLockScreenProps {
  displayName: string;
  avatarUrl: string;
  onUnlock: () => void;
  onSignOut: () => void;
}

export function AppLockScreen({
  displayName,
  avatarUrl,
  onUnlock,
  onSignOut,
}: AppLockScreenProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const attemptUnlock = async (candidate: string) => {
    if (!candidate.trim() || checking) return;
    setChecking(true);
    setError('');
    try {
      const ok = await verifyAppLockPin(candidate);
      if (ok) {
        setPin('');
        onUnlock();
      } else {
        setError('Incorrect PIN. Please try again.');
        setPin('');
      }
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await attemptUnlock(pin);
  };

  const handleKeypadPress = (digit: string) => {
    setError('');
    if (pin.length >= 8) return;
    setPin((prev) => `${prev}${digit}`);
  };

  return (
    <div className="fixed inset-0 z-50 cl-canvas cl-text flex flex-col items-center justify-center p-4 sm:p-8 select-none">
      <div className="w-full max-w-sm cl-surface border cl-border rounded-3xl p-6 sm:p-7 shadow-2xl space-y-6 text-center">
        <div className="flex flex-col items-center gap-2.5">
          <div className="relative">
            <Avatar src={avatarUrl} name={displayName} size="lg" />
            <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full cl-accent-bg border-2 border-[var(--cl-surface)] flex items-center justify-center">
              <Lock className="w-3.5 h-3.5" />
            </div>
          </div>
          <div>
            <h1 className="font-display text-lg font-bold cl-text">CipherLine Locked</h1>
            <p className="text-xs cl-text-muted mt-0.5">
              Enter your privacy PIN to unlock {displayName}&apos;s chats
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={pin}
            onChange={(e) => {
              setError('');
              setPin(e.target.value.replace(/\D/g, '').slice(0, 8));
            }}
            placeholder="••••"
            autoFocus
            className="w-full min-h-[48px] text-center tracking-[0.55em] text-xl font-mono cl-surface-2 border cl-border focus:border-[var(--cl-accent)] rounded-2xl px-4 cl-text focus:outline-none"
          />

          {error && (
            <p className="text-xs font-medium text-rose-500 dark:text-rose-300">{error}</p>
          )}

          {/* Touch-Friendly Numeric Keypad */}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => handleKeypadPress(digit)}
                className="min-h-[48px] rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.08] font-mono text-base font-semibold cl-text active:scale-95 transition-transform"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin('')}
              className="min-h-[48px] rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.08] text-xs font-medium cl-text-muted"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => handleKeypadPress('0')}
              className="min-h-[48px] rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.08] font-mono text-base font-semibold cl-text active:scale-95 transition-transform"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setPin((p) => p.slice(0, -1))}
              aria-label="Backspace"
              className="min-h-[48px] rounded-xl cl-surface-2 border cl-border hover:bg-black/5 dark:hover:bg-white/[0.08] flex items-center justify-center cl-text-muted hover:cl-text"
            >
              <Delete className="w-4 h-4" />
            </button>
          </div>

          <button
            type="submit"
            disabled={pin.length < 4 || checking}
            className="w-full min-h-[46px] rounded-xl cl-accent-bg disabled:opacity-45 text-sm font-semibold shadow-sm"
          >
            {checking ? 'Verifying...' : 'Unlock CipherLine'}
          </button>
        </form>

        <div className="pt-2 border-t cl-border flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1 cl-text-subtle">
            <ShieldCheck className="w-3.5 h-3.5 cl-accent-text" />
            <span>Screen lock active</span>
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1 text-rose-500 dark:text-rose-300 font-medium hover:opacity-80"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
}

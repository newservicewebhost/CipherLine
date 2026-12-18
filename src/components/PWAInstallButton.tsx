import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install CipherLine as an app"
        className={
          compact
            ? 'min-h-[38px] px-3 rounded-xl cl-accent-soft border border-[var(--cl-accent)]/35 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-opacity hover:opacity-90'
            : 'min-h-[42px] px-4 rounded-xl cl-accent-bg text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap shadow-sm transition-colors'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install CipherLine on iPhone or iPad"
          className={
            compact
              ? 'min-h-[38px] px-3 rounded-xl cl-surface-2 border cl-border cl-text text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap hover:opacity-85'
              : 'min-h-[42px] px-4 rounded-xl cl-surface-2 border cl-border cl-text text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap hover:opacity-85'
          }
        >
          <Smartphone className="w-3.5 h-3.5 cl-accent-text shrink-0" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm cl-surface border cl-border rounded-t-3xl sm:rounded-2xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold cl-text">
                  Install CipherLine on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-h-[36px] min-w-[36px] rounded-lg cl-text-muted hover:cl-text flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2.5 text-sm cl-text-muted leading-relaxed">
                <p className="flex items-start gap-2">
                  <span className="font-mono cl-accent-text font-semibold">1.</span>
                  <span>
                    Tap the <Share className="w-3.5 h-3.5 inline cl-accent-text mx-0.5" />{' '}
                    <strong className="cl-text">Share</strong> icon in Safari&apos;s toolbar.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="font-mono cl-accent-text font-semibold">2.</span>
                  <span>
                    Scroll down and tap <strong className="cl-text">Add to Home Screen</strong>.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="font-mono cl-accent-text font-semibold">3.</span>
                  <span>
                    Launch <strong className="cl-text">CipherLine</strong> directly from your Home Screen.
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl cl-accent-bg text-xs font-semibold"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

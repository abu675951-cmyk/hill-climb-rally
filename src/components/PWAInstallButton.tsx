import { useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'title' | 'modal';
}

export function PWAInstallButton({ variant = 'title' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) {
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const buttonClasses =
    variant === 'title'
      ? 'pointer-events-auto mt-3.5 inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-gradient-to-b from-[#FFFDF5] to-[#E5DEC9] text-[#2B1B12] font-display font-extrabold text-[19px] sm:text-[21px] tracking-wide border-[3px] border-[#2B1B12] shadow-[0_4px_0_#2B1B12,0_8px_16px_rgba(0,0,0,0.28)] hover:brightness-105 active:translate-y-0.5 active:shadow-[0_2px_0_#2B1B12] transition-[transform,box-shadow,filter] duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300'
      : 'w-full inline-flex items-center justify-center gap-2 py-2 rounded-xl bg-[#EEF8FF] text-[#144362] font-display font-bold text-[18px] tracking-wide border-[2.5px] border-[#2A6F97] hover:bg-[#DCF1FF] transition-colors cursor-pointer';

  const label = isInstallable ? 'Install App' : isIOS ? 'Install on iPhone' : 'Install / APK Guide';

  return (
    <>
      <button type="button" onClick={handleAction} className={buttonClasses}>
        {isInstallable ? (
          <Download className="w-5 h-5" strokeWidth={2.6} />
        ) : (
          <Smartphone className="w-5 h-5" strokeWidth={2.4} />
        )}
        <span>{label}</span>
      </button>

      {showGuide && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#FFFDF5] border-[4px] border-[#2B1B12] shadow-[0_10px_0_#2B1B12,0_20px_36px_rgba(0,0,0,0.45)] p-5 text-[#2B1B12]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3
                id="install-guide-title"
                className="font-display font-extrabold text-[28px] leading-none uppercase tracking-wide"
              >
                {isIOS ? 'Install on iOS' : 'Install or Build APK'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="p-1 rounded-lg hover:bg-[#E5DEC9] text-[#5C4534] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" strokeWidth={2.6} />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-3.5 space-y-2 text-sm font-medium text-[#4B3629] leading-snug list-decimal list-inside">
                <li>
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to play full-screen anytime, even offline.
                </li>
              </ol>
            ) : (
              <div className="mt-3.5 space-y-3 text-sm text-[#4B3629] leading-snug">
                <div className="rounded-xl bg-[#F4EFE0] border border-[#DDD3B8] p-3">
                  <p className="font-bold text-[#2B1B12]">Direct Android Install (Fastest)</p>
                  <p className="mt-1">
                    Open the published link in Android Chrome, tap the menu (<strong>⋮</strong>), and select{' '}
                    <strong>Install app</strong> to play full-screen offline.
                  </p>
                </div>

                <div className="rounded-xl bg-[#F4EFE0] border border-[#DDD3B8] p-3">
                  <p className="font-bold text-[#2B1B12]">Download as an .APK File</p>
                  <p className="mt-1">
                    This web app includes a complete manifest, icons, and offline service worker. Paste your published
                    URL into <strong>pwabuilder.com</strong>, pick <strong>Android</strong>, and download your real
                    signed <strong>.apk</strong>.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg bg-[#E5DEC9] hover:bg-[#D8CEB3] text-[#2B1B12] font-semibold text-sm transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-[#15803D]" strokeWidth={2.6} />
                      <span>App URL Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" strokeWidth={2.4} />
                      <span>Copy Current App URL</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full py-2.5 rounded-xl bg-gradient-to-b from-[#9CF030] to-[#65B812] text-[#1D3305] font-display font-extrabold text-[20px] tracking-wider border-[3px] border-[#1E2E0B] shadow-[0_4px_0_#1E2E0B] hover:brightness-105 active:translate-y-0.5 active:shadow-[0_1px_0_#1E2E0B] transition-[transform,box-shadow] cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'drawer';
  onAfterAction?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  onAfterAction,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstall = async () => {
    if (isInstallable) {
      await install();
      onAfterAction?.();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  if (!isInstallable && !isIOS) {
    return null;
  }

  const buttonClass =
    variant === 'drawer'
      ? 'w-full flex items-center justify-center gap-2 rounded-lg bg-[#4F46E5] px-3 py-2.5 text-sm font-medium text-white hover:bg-[#4338CA] transition-colors'
      : 'inline-flex items-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-1.5 text-xs font-medium text-[#4338CA] hover:bg-[#E0E7FF] transition-colors whitespace-nowrap shrink-0';

  const modal =
    showIOSGuide && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-[#FFFFFF] border border-[#E2E8F0] p-6 shadow-xl shadow-slate-900/15"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/pwa-192x192.png"
                    alt="ATTIC ROOM"
                    className="w-10 h-10 rounded-xl border border-[#E2E8F0]"
                  />
                  <div>
                    <h3 className="text-base font-semibold text-[#0F172A]">
                      홈 화면에 앱 설치
                    </h3>
                    <p className="text-xs text-[#64748B]">ATTIC ROOM · One.base</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-[#64748B] hover:text-[#0F172A] rounded-lg"
                  aria-label="닫기"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="mt-5 space-y-3 text-sm text-[#334155]">
                <li className="flex items-start gap-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#EEF2FF] text-[#4F46E5] text-xs font-semibold shrink-0">
                    1
                  </span>
                  <div className="flex-1">
                    Safari 하단 메뉴에서{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                      <Share className="w-3.5 h-3.5 text-[#4F46E5]" /> 공유
                    </span>{' '}
                    버튼을 누르세요.
                  </div>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#EEF2FF] text-[#4F46E5] text-xs font-semibold shrink-0">
                    2
                  </span>
                  <div className="flex-1">
                    메뉴를 아래로 내려{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                      <PlusSquare className="w-3.5 h-3.5 text-[#4F46E5]" /> 홈 화면에 추가
                    </span>
                    를 누른 뒤 <strong>추가</strong>를 선택하세요.
                  </div>
                </li>
              </ol>

              <button
                onClick={() => {
                  setShowIOSGuide(false);
                  onAfterAction?.();
                }}
                className="mt-5 w-full rounded-lg bg-[#4F46E5] py-2.5 text-sm font-medium text-white hover:bg-[#4338CA] transition-colors"
              >
                확인
              </button>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={handleInstall}
        className={buttonClass}
        title="휴대폰 홈 화면에 앱으로 설치"
        aria-label="앱 설치"
      >
        {isIOS && !isInstallable ? (
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Download className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className={variant === 'header' ? 'hidden sm:inline' : ''}>앱 설치</span>
      </button>
      {modal}
    </>
  );
};

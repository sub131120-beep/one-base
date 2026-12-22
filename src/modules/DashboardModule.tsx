import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  Cloud,
  ExternalLink,
  Gamepad2,
  ImagePlus,
  Maximize2,
  MessageSquare,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import {
  compressImageToDataUrl,
  deleteUserBanner,
  fetchGameOverrides,
  fetchUserBanner,
  getCachedGameOverrides,
  getCachedUserBanner,
  saveUserBanner,
  type GameOverride,
} from '../lib/imageUpload';
import {
  formatKoreanDate,
  type DashboardWidgetConfig,
  type EventEntry,
  type GameEntry,
  type ModuleId,
  type NoticeItem,
  type WalletAccount,
} from '../lib/types';

const DEFAULT_HERO_BANNER = '/src/assets/images/onebase_hero_backdrop_1797854529294.jpg';

interface DashboardModuleProps {
  userId?: string;
  userName: string;
  isSignedIn: boolean;
  wallet: WalletAccount | null;
  games: GameEntry[];
  events: EventEntry[];
  notices: NoticeItem[];
  onlineCount: number;
  widgets: DashboardWidgetConfig[];
  onSaveWidgets: (next: DashboardWidgetConfig[]) => void;
  onCheckIn: () => Promise<void>;
  onNavigate: (module: ModuleId) => void;
  onOpenAuth: () => void;
  onNotify?: (msg: string) => void;
}

export const DashboardModule: React.FC<DashboardModuleProps> = ({
  userId = 'guest',
  userName,
  isSignedIn,
  wallet,
  games,
  events,
  notices,
  onlineCount,
  widgets,
  onSaveWidgets,
  onCheckIn,
  onNavigate,
  onOpenAuth,
  onNotify,
}) => {
  const [editing, setEditing] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [customBanner, setCustomBanner] = useState<string | null>(() =>
    isSignedIn && userId !== 'guest' ? getCachedUserBanner(userId) : null,
  );
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [gameOverrides, setGameOverrides] = useState<Record<string, GameOverride>>(() =>
    getCachedGameOverrides(),
  );
  const bannerInputRef = React.useRef<HTMLInputElement | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const checkedInToday = wallet?.lastCheckIn === today;

  React.useEffect(() => {
    let active = true;
    fetchGameOverrides().then((map) => {
      if (active) setGameOverrides(map);
    });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    let active = true;
    if (!isSignedIn || !userId || userId === 'guest') {
      setCustomBanner(null);
      return () => {
        active = false;
      };
    }
    setCustomBanner(getCachedUserBanner(userId));
    fetchUserBanner(userId).then((data) => {
      if (active) setCustomBanner(data);
    });
    return () => {
      active = false;
    };
  }, [isSignedIn, userId]);

  const handleBannerFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSignedIn || userId === 'guest') {
      onOpenAuth();
      return;
    }
    setUploadingBanner(true);
    try {
      const dataUrl = await compressImageToDataUrl(file, {
        maxWidth: 1280,
        maxHeight: 520,
      });
      await saveUserBanner(userId, dataUrl);
      setCustomBanner(dataUrl);
      onNotify?.('대시보드 배경 이미지가 변경되었습니다.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '배경 이미지를 업로드하지 못했습니다.');
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleResetBanner = async () => {
    if (!isSignedIn || userId === 'guest') return;
    setUploadingBanner(true);
    try {
      await deleteUserBanner(userId);
      setCustomBanner(null);
      onNotify?.('대시보드 배경이 기본 이미지로 복구되었습니다.');
    } catch {
      onNotify?.('배경 이미지를 초기화하지 못했습니다.');
    } finally {
      setUploadingBanner(false);
    }
  };

  const moveWidget = (index: number, delta: number) => {
    const next = [...widgets];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onSaveWidgets(next);
  };

  const toggleVisible = (id: string) => {
    onSaveWidgets(widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  };

  const toggleSize = (id: string) => {
    onSaveWidgets(
      widgets.map((w) => (w.id === id ? { ...w, size: w.size === 'wide' ? 'normal' : 'wide' } : w)),
    );
  };

  const handleCheckIn = async () => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    setCheckingIn(true);
    try {
      await onCheckIn();
    } finally {
      setCheckingIn(false);
    }
  };

  const renderWidget = (w: DashboardWidgetConfig) => {
    if (!w.visible && !editing) return null;
    const spanClass = w.size === 'wide' ? 'lg:col-span-2' : 'lg:col-span-1';

    let body: React.ReactNode = null;
    if (w.id === 'summary') {
      body = (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
          <div>
            <p className="text-xs text-[#475569]">보유 포인트</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-[#0F172A]">
              {(wallet?.points ?? 0).toLocaleString()} P
            </p>
          </div>
          <div>
            <p className="text-xs text-[#475569]">레벨</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-[#0F172A]">
              Lv. {wallet?.level ?? 1}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#475569]">경험치</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-[#0F172A]">
              {(wallet?.xp ?? 0).toLocaleString()} XP
            </p>
          </div>
          <div>
            <p className="text-xs text-[#475569]">실시간 접속</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-[#4F46E5]">
              {onlineCount}명
            </p>
          </div>
        </div>
      );
    } else if (w.id === 'chat') {
      body = (
        <div className="space-y-3 pt-2">
          <p className="text-sm text-[#334155] leading-relaxed">
            실시간 공개 광장과 크리에이터 채널에서 메시지를 주고받고 반응을 남길 수 있습니다.
          </p>
          <button
            onClick={() => onNavigate('chat')}
            className="inline-flex items-center gap-2 text-sm text-[#4F46E5] hover:text-[#4338CA] transition-colors"
          >
            <MessageSquare className="w-4 h-4" />
            채팅 열기
          </button>
        </div>
      );
    } else if (w.id === 'games') {
      const safeGames = (Array.isArray(games) ? games : [])
        .filter((g) => !gameOverrides[g.id]?.hidden)
        .map((g) => ({
          ...g,
          thumbnail: gameOverrides[g.id]?.thumbnailData || g.thumbnail,
        }));
      body = safeGames.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          {safeGames.slice(0, 2).map((g) => (
            <button
              key={g.id}
              onClick={() => onNavigate('games')}
              className="group flex items-center gap-3 p-2 rounded-lg bg-[#FFFFFF] hover:bg-[#F1F5F9] transition-colors text-left"
            >
              <SafeImage
                src={g.thumbnail}
                alt={g.title}
                className="w-16 h-12 rounded-md object-cover shrink-0"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#0F172A] truncate">{g.title}</p>
                <p className="text-xs text-[#475569] tabular-nums">
                  {g.genre} · 플레이 {g.plays}
                </p>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-2 pt-2">
          <p className="text-sm text-[#475569]">Game Center에서 내장 게임과 랭킹을 바로 즐기실 수 있습니다.</p>
          <button
            onClick={() => onNavigate('games')}
            className="inline-flex items-center gap-2 text-sm text-[#4F46E5] hover:text-[#4338CA] transition-colors"
          >
            <Gamepad2 className="w-4 h-4" />
            Game Center 열기
          </button>
        </div>
      );
    } else if (w.id === 'events') {
      const ev = events[0];
      body = ev ? (
        <div className="space-y-3 pt-2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-[#0F172A]">{ev.title}</p>
              <p className="text-xs text-[#475569] mt-1">{ev.condition}</p>
            </div>
            <span className="text-xs text-[#4F46E5] whitespace-nowrap shrink-0 tabular-nums">
              +{ev.rewardPoints}P
            </span>
          </div>
          <button
            onClick={() => onNavigate('events')}
            className="inline-flex items-center gap-2 text-sm text-[#4F46E5] hover:text-[#4338CA] transition-colors"
          >
            <Calendar className="w-4 h-4" />
            이벤트 확인
          </button>
        </div>
      ) : (
        <p className="text-sm text-[#475569] pt-2">진행 중인 이벤트가 없습니다.</p>
      );
    } else if (w.id === 'notices') {
      const safeNotices = Array.isArray(notices) ? notices : [];
      body = safeNotices.length > 0 ? (
        <div className="divide-y divide-[#E2E8F0] pt-1">
          {safeNotices.slice(0, 3).map((n) => (
            <div key={n.id} className="py-2.5">
              <p className="text-sm text-[#0F172A] font-medium">{n.title}</p>
              <p className="text-xs text-[#475569] mt-0.5 line-clamp-1">{n.body}</p>
              <p className="text-xs text-[#64748B] mt-1">
                {n.createdBy} · {formatKoreanDate(n.createdAt)}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-[#475569] pt-2">등록된 공지사항이 없습니다.</p>
      );
    } else if (w.id === 'quick') {
      const items: { id: ModuleId; label: string; icon: React.ReactNode }[] = [
        { id: 'shop', label: '포인트 상점', icon: <Sparkles className="w-4 h-4" /> },
        { id: 'cloud', label: '개인 클라우드', icon: <Cloud className="w-4 h-4" /> },
        { id: 'links', label: '링크 관리', icon: <ExternalLink className="w-4 h-4" /> },
        { id: 'portal', label: '개인 포털', icon: <Gamepad2 className="w-4 h-4" /> },
      ];
      body = (
        <div className="grid grid-cols-2 gap-2 pt-2">
          {items.map((it) => (
            <button
              key={it.id}
              onClick={() => onNavigate(it.id)}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#FFFFFF] hover:bg-[#F1F5F9] text-sm text-[#334155] transition-colors text-left"
            >
              <span className="text-[#4F46E5]">{it.icon}</span>
              <span className="truncate">{it.label}</span>
            </button>
          ))}
        </div>
      );
    }

    return (
      <section
        key={w.id}
        className={`${spanClass} bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 flex flex-col justify-between ${
          !w.visible ? 'opacity-50' : ''
        }`}
      >
        <div>
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E9EEF6]">
            <h2 className="text-sm font-semibold text-[#0F172A]">{w.label}</h2>
            {editing && (
              <div className="flex items-center gap-1">
                <button
                  onClick={() => moveWidget(widgets.indexOf(w), -1)}
                  title="위로 이동"
                  className="p-1.5 rounded text-[#475569] hover:text-[#0F172A] hover:bg-[#EEF2F7]"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => moveWidget(widgets.indexOf(w), 1)}
                  title="아래로 이동"
                  className="p-1.5 rounded text-[#475569] hover:text-[#0F172A] hover:bg-[#EEF2F7]"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => toggleSize(w.id)}
                  title="크기 전환"
                  className="p-1.5 rounded text-[#475569] hover:text-[#0F172A] hover:bg-[#EEF2F7]"
                >
                  {w.size === 'wide' ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  onClick={() => toggleVisible(w.id)}
                  className="px-2 py-1 text-xs rounded bg-[#EEF2F7] text-[#334155] hover:bg-[#CBD5E1]"
                >
                  {w.visible ? '숨기기' : '표시'}
                </button>
              </div>
            )}
          </div>
          {body}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="relative rounded-2xl overflow-hidden border border-[#E2E8F0] min-h-[240px] flex items-end group">
        <SafeImage
          src={customBanner || DEFAULT_HERO_BANNER}
          alt="One.base 통합 디지털 공간"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/20" />
        <input
          ref={bannerInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={handleBannerFileChange}
          className="hidden"
        />
        <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
          <button
            type="button"
            disabled={uploadingBanner}
            onClick={() => {
              if (!isSignedIn || userId === 'guest') {
                onOpenAuth();
                return;
              }
              bannerInputRef.current?.click();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-950/65 hover:bg-slate-950/85 text-white border border-white/25 backdrop-blur-sm transition-colors disabled:opacity-60"
            title="내 배경 이미지 업로드"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            {uploadingBanner ? '업로드 중...' : '배경 변경'}
          </button>
          {customBanner && isSignedIn && (
            <button
              type="button"
              disabled={uploadingBanner}
              onClick={handleResetBanner}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-950/65 hover:bg-slate-950/85 text-slate-200 border border-white/25 backdrop-blur-sm transition-colors disabled:opacity-60"
              title="기본 배경으로 복구"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              기본
            </button>
          )}
        </div>
        <div className="relative z-10 w-full p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-xl space-y-2">
            <p className="text-xs text-indigo-200 font-medium tracking-wide">
              Everything Starts Here.
            </p>
            <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
              {isSignedIn ? `${userName}님의 One.base 워크스페이스` : '하나의 기반에서 연결되는 모든 서비스'}
            </h1>
            <p className="text-sm text-slate-200 leading-relaxed">
              채팅, 게임, 다운로드, 개인 클라우드, 커뮤니티, 이벤트, 포인트 상점, 런처와 포털을 한곳에서 이용하세요.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={handleCheckIn}
              disabled={checkingIn || checkedInToday}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                checkedInToday
                  ? 'bg-white/20 text-slate-200 cursor-default backdrop-blur-sm'
                  : 'bg-[#4F46E5] text-white hover:bg-[#4338CA]'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              {checkedInToday ? '오늘 출석 완료' : checkingIn ? '처리 중...' : '출석 체크 +50P'}
            </button>
            <button
              onClick={() => setEditing((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-white/95 border border-white/60 text-[#0F172A] hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-4 h-4" />
              {editing ? '편집 완료' : '대시보드 편집'}
            </button>
          </div>
        </div>
      </div>

      {/* Modular Widget Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {widgets.map((w) => renderWidget(w))}
      </div>

      {!isSignedIn && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5">
          <div className="flex items-start gap-3">
            <Bell className="w-5 h-5 text-[#4F46E5] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-[#0F172A]">계정을 연결하고 모든 데이터를 동기화하세요</p>
              <p className="text-xs text-[#475569] mt-0.5">
                로그인하면 개인 클라우드, 링크, 대시보드 구성, 포인트 내역과 포털이 안전하게 저장됩니다.
              </p>
            </div>
          </div>
          <button
            onClick={onOpenAuth}
            className="px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] transition-colors whitespace-nowrap shrink-0"
          >
            로그인 / 회원가입
          </button>
        </div>
      )}
    </div>
  );
};

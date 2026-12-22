import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  Cloud,
  ExternalLink,
  Gamepad2,
  Maximize2,
  MessageSquare,
  Minimize2,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import {
  formatKoreanDate,
  type DashboardWidgetConfig,
  type EventEntry,
  type GameEntry,
  type ModuleId,
  type NoticeItem,
  type WalletAccount,
} from '../lib/types';

interface DashboardModuleProps {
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
}

export const DashboardModule: React.FC<DashboardModuleProps> = ({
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
}) => {
  const [editing, setEditing] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const checkedInToday = wallet?.lastCheckIn === today;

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
            <p className="text-xs text-[#94A3B8]">보유 포인트</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-[#F1F5F9]">
              {(wallet?.points ?? 0).toLocaleString()} P
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">레벨</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-[#F1F5F9]">
              Lv. {wallet?.level ?? 1}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">경험치</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-[#F1F5F9]">
              {(wallet?.xp ?? 0).toLocaleString()} XP
            </p>
          </div>
          <div>
            <p className="text-xs text-[#94A3B8]">실시간 접속</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-[#818CF8]">
              {onlineCount}명
            </p>
          </div>
        </div>
      );
    } else if (w.id === 'chat') {
      body = (
        <div className="space-y-3 pt-2">
          <p className="text-sm text-[#CBD5E1] leading-relaxed">
            실시간 공개 광장과 크리에이터 채널에서 메시지를 주고받고 반응을 남길 수 있습니다.
          </p>
          <button
            onClick={() => onNavigate('chat')}
            className="inline-flex items-center gap-2 text-sm text-[#818CF8] hover:text-[#A5B4FC] transition-colors"
          >
            <MessageSquare className="w-4 h-4" />
            채팅 열기
          </button>
        </div>
      );
    } else if (w.id === 'games') {
      const safeGames = Array.isArray(games) ? games : [];
      body = safeGames.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          {safeGames.slice(0, 2).map((g) => (
            <button
              key={g.id}
              onClick={() => onNavigate('games')}
              className="group flex items-center gap-3 p-2 rounded-lg bg-[#0B111E] hover:bg-[#191D25] transition-colors text-left"
            >
              <SafeImage
                src={g.thumbnail}
                alt={g.title}
                className="w-16 h-12 rounded-md object-cover shrink-0"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F5F9] truncate">{g.title}</p>
                <p className="text-xs text-[#94A3B8] tabular-nums">
                  {g.genre} · 플레이 {g.plays}
                </p>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-2 pt-2">
          <p className="text-sm text-[#94A3B8]">Game Center에서 내장 게임과 랭킹을 바로 즐기실 수 있습니다.</p>
          <button
            onClick={() => onNavigate('games')}
            className="inline-flex items-center gap-2 text-sm text-[#818CF8] hover:text-[#A5B4FC] transition-colors"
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
              <p className="text-sm font-medium text-[#F1F5F9]">{ev.title}</p>
              <p className="text-xs text-[#94A3B8] mt-1">{ev.condition}</p>
            </div>
            <span className="text-xs text-[#818CF8] whitespace-nowrap shrink-0 tabular-nums">
              +{ev.rewardPoints}P
            </span>
          </div>
          <button
            onClick={() => onNavigate('events')}
            className="inline-flex items-center gap-2 text-sm text-[#818CF8] hover:text-[#A5B4FC] transition-colors"
          >
            <Calendar className="w-4 h-4" />
            이벤트 확인
          </button>
        </div>
      ) : (
        <p className="text-sm text-[#94A3B8] pt-2">진행 중인 이벤트가 없습니다.</p>
      );
    } else if (w.id === 'notices') {
      const safeNotices = Array.isArray(notices) ? notices : [];
      body = safeNotices.length > 0 ? (
        <div className="divide-y divide-[#1F2D45] pt-1">
          {safeNotices.slice(0, 3).map((n) => (
            <div key={n.id} className="py-2.5">
              <p className="text-sm text-[#E5E7EB] font-medium">{n.title}</p>
              <p className="text-xs text-[#94A3B8] mt-0.5 line-clamp-1">{n.body}</p>
              <p className="text-xs text-[#6B7280] mt-1">
                {n.createdBy} · {formatKoreanDate(n.createdAt)}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-[#94A3B8] pt-2">등록된 공지사항이 없습니다.</p>
      );
    } else if (w.id === 'quick') {
      const items: { id: ModuleId; label: string; icon: React.ReactNode }[] = [
        { id: 'ai', label: 'AI 도구', icon: <Sparkles className="w-4 h-4" /> },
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
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#0B111E] hover:bg-[#191D25] text-sm text-[#D1D5DB] transition-colors text-left"
            >
              <span className="text-[#818CF8]">{it.icon}</span>
              <span className="truncate">{it.label}</span>
            </button>
          ))}
        </div>
      );
    }

    return (
      <section
        key={w.id}
        className={`${spanClass} bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 flex flex-col justify-between ${
          !w.visible ? 'opacity-50' : ''
        }`}
      >
        <div>
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1A263B]">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">{w.label}</h2>
            {editing && (
              <div className="flex items-center gap-1">
                <button
                  onClick={() => moveWidget(widgets.indexOf(w), -1)}
                  title="위로 이동"
                  className="p-1.5 rounded text-[#94A3B8] hover:text-white hover:bg-[#172033]"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => moveWidget(widgets.indexOf(w), 1)}
                  title="아래로 이동"
                  className="p-1.5 rounded text-[#94A3B8] hover:text-white hover:bg-[#172033]"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => toggleSize(w.id)}
                  title="크기 전환"
                  className="p-1.5 rounded text-[#94A3B8] hover:text-white hover:bg-[#172033]"
                >
                  {w.size === 'wide' ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  onClick={() => toggleVisible(w.id)}
                  className="px-2 py-1 text-xs rounded bg-[#172033] text-[#D1D5DB] hover:bg-[#24344E]"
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
      <div className="relative rounded-2xl overflow-hidden border border-[#1F2D45] min-h-[240px] flex items-end">
        <SafeImage
          src="/src/assets/images/onebase_hero_backdrop_1797854529294.jpg"
          alt="One.base 통합 디지털 공간"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#080C14]/95 via-[#080C14]/60 to-[#080C14]/25" />
        <div className="relative z-10 w-full p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-xl space-y-2">
            <p className="text-xs text-[#818CF8] font-medium tracking-wide">
              Everything Starts Here.
            </p>
            <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
              {isSignedIn ? `${userName}님의 One.base 워크스페이스` : '하나의 기반에서 연결되는 모든 서비스'}
            </h1>
            <p className="text-sm text-[#CBD2DC] leading-relaxed">
              채팅, 게임, 다운로드, 개인 클라우드, 커뮤니티, 이벤트, AI 도구, 포인트 상점, 런처와 포털을 한곳에서 이용하세요.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={handleCheckIn}
              disabled={checkingIn || checkedInToday}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                checkedInToday
                  ? 'bg-[#172033] text-[#94A3B8] cursor-default'
                  : 'bg-[#F1F5F9] text-[#080C14] hover:bg-white'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              {checkedInToday ? '오늘 출석 완료' : checkingIn ? '처리 중...' : '출석 체크 +50P'}
            </button>
            <button
              onClick={() => setEditing((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#151E2E]/90 border border-[#2A3C5A] text-[#E5E7EB] hover:bg-[#1A263B] transition-colors whitespace-nowrap shrink-0"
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5">
          <div className="flex items-start gap-3">
            <Bell className="w-5 h-5 text-[#818CF8] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-[#F1F5F9]">계정을 연결하고 모든 데이터를 동기화하세요</p>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                로그인하면 개인 클라우드, 링크, 대시보드 구성, 포인트 내역과 포털이 안전하게 저장됩니다.
              </p>
            </div>
          </div>
          <button
            onClick={onOpenAuth}
            className="px-4 py-2 text-sm font-medium bg-[#818CF8] text-[#080C14] rounded-lg hover:bg-[#93A0FA] transition-colors whitespace-nowrap shrink-0"
          >
            로그인 / 회원가입
          </button>
        </div>
      )}
    </div>
  );
};

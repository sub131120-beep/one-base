import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  Bell,
  Calendar,
  Cloud,
  Download,
  ExternalLink,
  Gamepad2,
  Globe,
  Grid,
  Home,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Search,
  Shield,
  ShieldAlert,
  ShoppingBag,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { BgmPlayer } from './components/BgmPlayer';
import { AppErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { auth, db, testFirestoreConnection } from './lib/firebase';
import { fetchWalletFromFirestore, performDailyCheckInInFirestore } from './lib/wallet';
import {
  apiFetch,
  type DashboardWidgetConfig,
  type EventEntry,
  type GameEntry,
  type ModuleId,
  type NoticeItem,
  type PointTx,
  type WalletAccount,
} from './lib/types';
import { AdminAuthGate, AdminConsoleView, SecurityConsoleView } from './modules/AdminSecurityModules';
import { AuthModal } from './modules/AuthModal';
import { ChatModule } from './modules/ChatModule';
import { CloudModule } from './modules/CloudModule';
import { CommunityModule } from './modules/CommunityModule';
import { DashboardModule } from './modules/DashboardModule';
import { DownloadsModule } from './modules/DownloadsModule';
import { GamesModule } from './modules/GamesModule';
import { LauncherModule, PortalModule } from './modules/LauncherPortalModule';
import { LinksModule } from './modules/LinksModule';
import { ProfileModule } from './modules/ProfileModule';
import { ShopPointsModule } from './modules/ShopPointsModule';
import { EventsModule, WorldModule } from './modules/WorldEventsModule';

const DEFAULT_WIDGETS: DashboardWidgetConfig[] = [
  { id: 'summary', label: '활동 및 포인트 요약', visible: true, size: 'wide' },
  { id: 'chat', label: '채팅 광장', visible: true, size: 'normal' },
  { id: 'games', label: '추천 게임', visible: true, size: 'normal' },
  { id: 'events', label: '진행 중 이벤트', visible: true, size: 'normal' },
  { id: 'quick', label: '빠른 실행', visible: true, size: 'normal' },
  { id: 'notices', label: '공지 및 알림', visible: true, size: 'wide' },
];

const BUILTIN_FALLBACK_GAMES: GameEntry[] = [
  {
    id: 'game-cube-match',
    title: '큐브 매치 아케이드',
    genre: '아케이드',
    description: '빛나는 타일을 빠르게 눌러 연속 점수를 기록하는 내장 웹게임입니다.',
    creatorName: 'One.base Studio',
    creatorId: 'onebase-system',
    version: '1.2.0',
    thumbnail: '/src/assets/images/onebase_game_arcade_1797854531650.jpg',
    builtinType: 'cube_match',
    plays: 0,
    favorites: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'game-obsidian-drift',
    title: '옵시디언 드리프트',
    genre: '레이싱',
    description: '장애물을 피해 최대한 멀리 주행하는 반응형 아케이드 레이싱 게임입니다.',
    creatorName: 'One.base Studio',
    creatorId: 'onebase-system',
    version: '1.1.0',
    thumbnail: '/src/assets/images/onebase_game_drift_1797854530618.jpg',
    builtinType: 'obsidian_drift',
    plays: 0,
    favorites: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'game-signal-grid',
    title: '시그널 그리드',
    genre: '퍼즐',
    description: '기억력을 활용해 불빛 패턴을 순서대로 맞추는 퍼즐 게임입니다.',
    creatorName: 'One.base Studio',
    creatorId: 'onebase-system',
    version: '1.0.0',
    thumbnail: '/src/assets/images/onebase_world_hub_1797854530590.jpg',
    builtinType: 'signal_grid',
    plays: 0,
    favorites: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const NAV_ITEMS: { id: ModuleId; label: string; group: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: '홈 대시보드', group: '기본', icon: <Home className="w-4 h-4" /> },
  { id: 'launcher', label: '통합 런처', group: '기본', icon: <Grid className="w-4 h-4" /> },
  { id: 'world', label: 'NEX 월드', group: '기본', icon: <Globe className="w-4 h-4" /> },
  { id: 'chat', label: '채팅', group: '소통', icon: <MessageSquare className="w-4 h-4" /> },
  { id: 'community', label: '커뮤니티', group: '소통', icon: <Users className="w-4 h-4" /> },
  { id: 'events', label: '이벤트', group: '소통', icon: <Calendar className="w-4 h-4" /> },
  { id: 'games', label: 'Game Center', group: '콘텐츠', icon: <Gamepad2 className="w-4 h-4" /> },
  { id: 'downloads', label: 'Download', group: '콘텐츠', icon: <Download className="w-4 h-4" /> },
  { id: 'cloud', label: 'Cloud', group: '콘텐츠', icon: <Cloud className="w-4 h-4" /> },
  { id: 'shop', label: '포인트 상점', group: '도구', icon: <ShoppingBag className="w-4 h-4" /> },
  { id: 'links', label: '링크 관리', group: '도구', icon: <ExternalLink className="w-4 h-4" /> },
  { id: 'portal', label: '개인 포털', group: '도구', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'profile', label: '내 프로필', group: '계정', icon: <UserIcon className="w-4 h-4" /> },
  { id: 'admin', label: '관리자', group: '운영', icon: <Shield className="w-4 h-4" /> },
  { id: 'security', label: '보안 콘솔', group: '운영', icon: <ShieldAlert className="w-4 h-4" /> },
];

function OnebaseApp() {
  const initialModule: ModuleId =
    window.location.pathname === '/security' ? 'security' : 'dashboard';
  const [active, setActive] = useState<ModuleId>(initialModule);
  const [user, setUser] = useState<User | null>(null);
  const [displayName, setDisplayName] = useState('게스트');
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [showNotif, setShowNotif] = useState(false);
  const [toast, setToast] = useState('');
  const [lockdownBanner, setLockdownBanner] = useState<string | null>(null);
  const [onlineCount, setOnlineCount] = useState(1);

  const [wallet, setWallet] = useState<WalletAccount | null>(null);
  const [transactions, setTransactions] = useState<PointTx[]>([]);
  const [games, setGames] = useState<GameEntry[]>([]);
  const [events, setEvents] = useState<EventEntry[]>([]);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [widgets, setWidgets] = useState<DashboardWidgetConfig[]>(DEFAULT_WIDGETS);
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3800);
  };

  const refreshGlobal = async () => {
    const [gRes, eRes, nRes, hRes] = await Promise.all([
      apiFetch<{ games: GameEntry[] }>('/api/games').catch(() => ({ games: BUILTIN_FALLBACK_GAMES })),
      apiFetch<{ events: EventEntry[] }>('/api/events').catch(() => ({ events: [] })),
      apiFetch<{ notices: NoticeItem[] }>('/api/notices').catch(() => ({ notices: [] })),
      apiFetch<{ onlineCount: number; lockdown: boolean }>('/api/health').catch(() => ({ onlineCount: 1, lockdown: false })),
    ]);
    setGames(Array.isArray(gRes?.games) && gRes.games.length > 0 ? gRes.games : BUILTIN_FALLBACK_GAMES);
    setEvents(Array.isArray(eRes?.events) ? eRes.events : []);
    setNotices(Array.isArray(nRes?.notices) ? nRes.notices : []);
    setOnlineCount(typeof hRes?.onlineCount === 'number' ? hRes.onlineCount : 1);
    setLockdownBanner(hRes?.lockdown ? '긴급 보안 잠금이 활성화되어 일부 요청이 제한됩니다.' : null);
  };

  const refreshWallet = async (uid?: string, name?: string) => {
    const id = uid || user?.uid;
    if (!id) return;
    try {
      const { wallet: fbWallet, transactions: fbTx } = await fetchWalletFromFirestore(
        id,
        name || displayName,
      );
      setWallet(fbWallet);
      setTransactions(fbTx);
    } catch {
      // keep existing wallet state on transient error
    }
  };

  useEffect(() => {
    testFirestoreConnection().catch(() => {});
    refreshGlobal().catch(() => {});

    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        const name = u.displayName || u.email?.split('@')[0] || '멤버';
        setDisplayName(name);
        await refreshWallet(u.uid, name);
        try {
          const privSnap = await getDoc(doc(db, 'usersPrivate', u.uid));
          if (privSnap.exists()) {
            const data = privSnap.data();
            if (Array.isArray(data.dashboardWidgets) && data.dashboardWidgets.length > 0) {
              setWidgets(data.dashboardWidgets as DashboardWidgetConfig[]);
            }
          } else if (u.email) {
            await setDoc(doc(db, 'usersPrivate', u.uid), {
              uid: u.uid,
              email: u.email,
              dashboardWidgets: DEFAULT_WIDGETS,
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // ignore if profile not yet created
        }
      } else {
        setDisplayName('게스트');
        setWallet(null);
        setTransactions([]);
        setAdminToken(null);
      }
    });

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    ws.onmessage = (ev) => {
      try {
        const packet = JSON.parse(ev.data) as { event: string; payload: any };
        if (packet.event === 'security:lockdown') {
          setLockdownBanner(packet.payload.lockdown ? `긴급 보안 잠금 활성화: ${packet.payload.reason}` : null);
        } else if (packet.event === 'notice:published') {
          setNotices((prev) => [packet.payload as NoticeItem, ...prev]);
        } else if (packet.event === 'presence:update' && Array.isArray(packet.payload)) {
          setOnlineCount(Math.max(1, packet.payload.length));
        }
      } catch {
        // ignore
      }
    };
    return () => {
      unsub();
      ws.close();
    };
  }, []);

  const handleSaveWidgets = async (next: DashboardWidgetConfig[]) => {
    setWidgets(next);
    if (user?.uid && user.email) {
      await setDoc(
        doc(db, 'usersPrivate', user.uid),
        { uid: user.uid, email: user.email, dashboardWidgets: next, updatedAt: serverTimestamp() },
        { merge: true },
      ).catch(() => {});
    }
  };

  const handleCheckIn = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    try {
      const result = await performDailyCheckInInFirestore(user.uid, displayName);
      setWallet(result.wallet);
      if (result.alreadyCheckedIn) {
        notify('오늘 이미 출석 체크를 완료했습니다.');
        return;
      }
      await refreshWallet(user.uid, displayName);
      notify('오늘 출석 보상으로 +50P가 지급되었습니다.');
    } catch (err) {
      notify(err instanceof Error ? err.message : '출석 체크 처리에 실패했습니다.');
    }
  };

  const handleSearchJump = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalSearch.trim().toLowerCase();
    if (!q) return;
    const hit = NAV_ITEMS.find((n) => n.label.toLowerCase().includes(q) || n.id.includes(q));
    if (hit) {
      setActive(hit.id);
      setGlobalSearch('');
    } else {
      setActive('launcher');
    }
  };

  const userId = user?.uid || 'guest';
  const navGroups = Array.from(new Set(NAV_ITEMS.map((i) => i.group)));

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#0F172A] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[240px] lg:shrink-0 lg:flex-col border-r border-[#E2E8F0] bg-[#FFFFFF] sticky top-0 h-screen">
        <div className="px-5 h-16 flex items-center border-b border-[#E2E8F0]">
          <button
            onClick={() => setActive('dashboard')}
            className="text-lg font-semibold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            One.base
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((group) => (
            <div key={group} className="space-y-1">
              <p className="px-3 text-[11px] font-medium text-[#64748B]">{group}</p>
              {NAV_ITEMS.filter((i) => i.group === group).map((item) => (
                <button
                  key={item.id}
                  onClick={() => setActive(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap ${
                    active === item.id
                      ? 'bg-[#EEF2FF] text-[#4338CA] font-medium'
                      : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                  }`}
                >
                  <span className={active === item.id ? 'text-[#4F46E5]' : 'opacity-80'}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 w-64 bg-[#FFFFFF] border-r border-[#E2E8F0] p-4 flex flex-col h-full overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0]">
              <span className="text-lg font-semibold text-[#0F172A]">One.base</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-[#475569]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="pt-4 space-y-1 flex-1">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setActive(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg ${
                    active === item.id ? 'bg-[#EEF2FF] text-[#4338CA] font-medium' : 'text-[#475569]'
                  }`}
                >
                  <span className={active === item.id ? 'text-[#4F46E5]' : ''}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
            <div className="pt-4 mt-4 border-t border-[#E2E8F0]">
              <PWAInstallButton variant="drawer" onAfterAction={() => setMobileMenuOpen(false)} />
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 border-b border-[#E2E8F0] bg-[#FFFFFF]/90 backdrop-blur flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#475569] hover:text-[#0F172A]"
              aria-label="메뉴 열기"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              onClick={() => setActive('dashboard')}
              className="lg:hidden text-base font-semibold text-[#0F172A] whitespace-nowrap shrink-0"
            >
              One.base
            </button>
            <form onSubmit={handleSearchJump} className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg">
              <Search className="w-3.5 h-3.5 text-[#475569]" />
              <input
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="서비스 검색 (예: 게임, 채팅, 클라우드)"
                className="bg-transparent text-xs text-[#0F172A] focus:outline-none w-52"
              />
            </form>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {user && (
              <button
                onClick={() => setActive('shop')}
                className="hidden sm:inline-flex items-center text-xs text-[#4F46E5] tabular-nums whitespace-nowrap shrink-0 hover:text-[#4338CA]"
              >
                Lv.{wallet?.level ?? 1} · {(wallet?.points ?? 0).toLocaleString()} P
              </button>
            )}
            <PWAInstallButton variant="header" />
            <BgmPlayer userId={userId} isAdmin={Boolean(adminToken)} onNotify={notify} />
            <div className="relative">
              <button
                onClick={() => setShowNotif((v) => !v)}
                className="p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
                aria-label="알림"
              >
                <Bell className="w-4 h-4" />
              </button>
              {showNotif && (
                <div className="absolute right-0 mt-2 w-72 bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-2 z-50 shadow-lg shadow-slate-900/5">
                  <p className="text-xs font-semibold text-[#0F172A]">공지 및 알림</p>
                  {notices.slice(0, 3).map((n) => (
                    <div key={n.id} className="text-xs pt-2 border-t border-[#E9EEF6]">
                      <p className="text-[#0F172A] font-medium">{n.title}</p>
                      <p className="text-[#475569] line-clamp-2 mt-0.5">{n.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {user ? (
              <button
                onClick={() => setActive('profile')}
                className="px-3 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] rounded-lg hover:bg-[#E9EEF6] whitespace-nowrap shrink-0 max-w-[120px] truncate"
              >
                {displayName}
              </button>
            ) : (
              <button
                onClick={() => setAuthOpen(true)}
                className="px-3.5 py-2 text-xs font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] whitespace-nowrap shrink-0"
              >
                로그인
              </button>
            )}
          </div>
        </header>

        {lockdownBanner && (
          <div className="bg-red-50 border-b border-red-200 px-4 sm:px-6 py-2.5 text-xs text-red-700 flex items-center justify-between gap-2">
            <span>{lockdownBanner}</span>
            <button onClick={() => setActive('security')} className="underline whitespace-nowrap">
              보안 콘솔 확인
            </button>
          </div>
        )}

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-10">
          {active === 'dashboard' && (
            <DashboardModule
              userId={userId}
              userName={displayName}
              isSignedIn={Boolean(user)}
              wallet={wallet}
              games={games}
              events={events}
              notices={notices}
              onlineCount={onlineCount}
              widgets={widgets}
              onSaveWidgets={handleSaveWidgets}
              onCheckIn={handleCheckIn}
              onNavigate={setActive}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'launcher' && <LauncherModule onNavigate={setActive} />}
          {active === 'world' && <WorldModule onNavigate={setActive} />}
          {active === 'chat' && (
            <ChatModule
              userId={userId}
              userName={displayName}
              isSignedIn={Boolean(user)}
              isAdmin={Boolean(adminToken)}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'community' && (
            <CommunityModule
              userId={userId}
              userName={displayName}
              isSignedIn={Boolean(user)}
              isAdmin={Boolean(adminToken)}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'games' && (
            <GamesModule
              games={games}
              userId={userId}
              userName={displayName}
              isSignedIn={Boolean(user)}
              isAdmin={Boolean(adminToken)}
              adminToken={adminToken}
              onRefresh={refreshGlobal}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'downloads' && (
            <DownloadsModule
              userId={userId}
              userName={displayName}
              isSignedIn={Boolean(user)}
              isAdmin={Boolean(adminToken)}
              adminToken={adminToken}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'cloud' && (
            <CloudModule
              userId={userId}
              isSignedIn={Boolean(user)}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'events' && (
            <EventsModule
              events={events}
              userId={userId}
              userName={displayName}
              isSignedIn={Boolean(user)}
              onRefresh={async () => {
                await refreshGlobal();
                await refreshWallet();
              }}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'shop' && (
            <ShopPointsModule
              userId={userId}
              userName={displayName}
              isSignedIn={Boolean(user)}
              isAdmin={Boolean(adminToken)}
              wallet={wallet}
              transactions={transactions}
              onRefreshWallet={refreshWallet}
              onCheckIn={handleCheckIn}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'links' && (
            <LinksModule
              userId={userId}
              isSignedIn={Boolean(user)}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'portal' && (
            <PortalModule
              userId={userId}
              isSignedIn={Boolean(user)}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'profile' && (
            <ProfileModule
              userId={userId}
              email={user?.email || ''}
              userName={displayName}
              isSignedIn={Boolean(user)}
              wallet={wallet}
              onNameChange={setDisplayName}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            />
          )}
          {active === 'admin' && (
            <AdminAuthGate
              userId={userId}
              email={user?.email || ''}
              isSignedIn={Boolean(user)}
              adminToken={adminToken}
              onSetAdminToken={setAdminToken}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            >
              <AdminConsoleView
                adminToken={adminToken || ''}
                onNotify={notify}
                onLogoutAdmin={() => setAdminToken(null)}
                onRefreshGlobal={refreshGlobal}
              />
            </AdminAuthGate>
          )}
          {active === 'security' && (
            <AdminAuthGate
              userId={userId}
              email={user?.email || ''}
              isSignedIn={Boolean(user)}
              adminToken={adminToken}
              onSetAdminToken={setAdminToken}
              onOpenAuth={() => setAuthOpen(true)}
              onNotify={notify}
            >
              <SecurityConsoleView adminToken={adminToken || ''} onNotify={notify} />
            </AdminAuthGate>
          )}
        </main>

        {/* Mobile Bottom Navigation (Android Galaxy S24 optimized) */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-[#FFFFFF]/95 backdrop-blur border-t border-[#E2E8F0] grid grid-cols-5">
          {[
            { id: 'dashboard' as ModuleId, label: '홈', icon: <Home className="w-5 h-5" /> },
            { id: 'chat' as ModuleId, label: '채팅', icon: <MessageSquare className="w-5 h-5" /> },
            { id: 'games' as ModuleId, label: '게임', icon: <Gamepad2 className="w-5 h-5" /> },
            { id: 'shop' as ModuleId, label: '상점', icon: <ShoppingBag className="w-5 h-5" /> },
            { id: 'launcher' as ModuleId, label: '전체', icon: <Grid className="w-5 h-5" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActive(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] ${
                active === tab.id ? 'text-[#4F46E5]' : 'text-[#475569]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </div>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} onNotify={notify} />
      <OfflineIndicator />

      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 max-w-sm bg-white border border-[#E2E8F0] text-sm text-[#0F172A] px-4 py-3 rounded-xl shadow-lg shadow-slate-900/10">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <OnebaseApp />
    </AppErrorBoundary>
  );
}

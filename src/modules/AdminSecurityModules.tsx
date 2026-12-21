import React, { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  Activity,
  Ban,
  Database,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  Unlock,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { apiFetch, formatKoreanDate, type WalletAccount } from '../lib/types';

interface AdminGateProps {
  userId: string;
  email: string;
  isSignedIn: boolean;
  adminToken: string | null;
  onSetAdminToken: (token: string | null) => void;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
  children: React.ReactNode;
}

export const AdminAuthGate: React.FC<AdminGateProps> = ({
  userId,
  email,
  isSignedIn,
  adminToken,
  onSetAdminToken,
  onOpenAuth,
  onNotify,
  children,
}) => {
  const [setupRequired, setSetupRequired] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    apiFetch<{ setupRequired: boolean; authenticated: boolean }>('/api/admin/status', {}, adminToken)
      .then((res) => {
        setSetupRequired(res.setupRequired);
        if (!res.authenticated && adminToken) onSetAdminToken(null);
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [adminToken]);

  if (adminToken) return <>{children}</>;

  if (!isSignedIn) {
    return (
      <div className="bg-[#0F1623] border border-[#1F2D45] rounded-2xl p-10 text-center space-y-3">
        <Shield className="w-7 h-7 text-[#818CF8] mx-auto" />
        <h1 className="text-xl font-semibold text-white">관리자 인증 필요</h1>
        <p className="text-sm text-[#94A3B8]">먼저 이메일/Google 계정으로 로그인한 뒤 관리자 인증 코드를 입력하세요.</p>
        <button onClick={onOpenAuth} className="px-5 py-2.5 text-sm font-medium bg-[#6366F1] text-white rounded-lg">
          로그인하기
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const endpoint = setupRequired ? '/api/admin/setup' : '/api/admin/verify';
      const res = await apiFetch<{ token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ uid: userId, email, code: code.trim() }),
      });
      onSetAdminToken(res.token);
      setCode('');
      onNotify(setupRequired ? '최초 관리자 인증 코드가 설정되었습니다.' : '관리자 권한이 확인되었습니다.');
    } catch (err) {
      setError(err instanceof Error ? err.message : '인증 실패');
    }
  };

  return (
    <div className="max-w-md mx-auto bg-[#0F1623] border border-[#1F2D45] rounded-2xl p-6 space-y-5">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold text-white flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#818CF8]" />
          {setupRequired ? '최초 관리자 인증 코드 설정' : '관리자 인증 코드 확인'}
        </h1>
        <p className="text-xs text-[#94A3B8] leading-relaxed">
          {setupRequired
            ? '현재 서버 환경변수(ONEBASE_ADMIN_CODE)가 비어 있습니다. 최초 관리자 인증 코드를 안전하게 등록(scrypt 해시 저장)하세요.'
            : `계정 ${email}의 관리자 권한을 서버에서 검증합니다.`}
        </p>
      </div>
      {checking ? (
        <p className="text-xs text-[#94A3B8]">상태 확인 중...</p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={setupRequired ? '새 관리자 코드 (6자 이상)' : '관리자 인증 코드 입력'}
            required
            className="w-full px-3.5 py-2.5 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
          />
          {error && <p className="text-xs text-red-400">{error}</p>}
          <button
            type="submit"
            className="w-full py-2.5 text-sm font-medium bg-[#6366F1] text-white rounded-lg hover:bg-[#4F46E5]"
          >
            {setupRequired ? '코드 등록 및 관리자 진입' : '서버 검증 및 진입'}
          </button>
        </form>
      )}
    </div>
  );
};

interface AdminOverview {
  users: WalletAccount[];
  admins: { uid: string; email: string; role: string }[];
  notices: { id: string; title: string; createdBy: string }[];
  events: { id: string; title: string; status: string }[];
  games: { id: string; title: string; genre: string; creatorName: string; plays: number }[];
  downloads: { id: string; name: string; category: string; creatorName: string }[];
  downloadCategories: string[];
  gamesCount: number;
  downloadsCount: number;
  messagesCount: number;
  auditLogs: { id: string; actorEmail: string; action: string; target: string; detail: string; createdAt: string }[];
}

export const AdminConsoleView: React.FC<{
  adminToken: string;
  onNotify: (msg: string) => void;
  onLogoutAdmin: () => void;
  onRefreshGlobal: () => void;
}> = ({ adminToken, onNotify, onLogoutAdmin, onRefreshGlobal }) => {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [communityPosts, setCommunityPosts] = useState<{ id: string; title: string; board: string; authorName: string }[]>([]);
  const [newCategory, setNewCategory] = useState('');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [eventDesc, setEventDesc] = useState('');
  const [adjustUid, setAdjustUid] = useState('');
  const [adjustAmount, setAdjustAmount] = useState(100);
  const [adjustReason, setAdjustReason] = useState('운영 보상');

  const load = async () => {
    const res = await apiFetch<AdminOverview>('/api/admin/overview', {}, adminToken);
    setData(res);
    try {
      const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(40));
      const snap = await getDocs(q);
      setCommunityPosts(
        snap.docs.map((d) => {
          const v = d.data() as { title?: string; board?: string; authorName?: string };
          return {
            id: d.id,
            title: v.title || '(제목 없음)',
            board: v.board || 'free',
            authorName: v.authorName || '멤버',
          };
        }),
      );
    } catch {
      setCommunityPosts([]);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [adminToken]);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategory.trim()) return;
    try {
      await apiFetch(
        '/api/admin/download-categories',
        { method: 'POST', body: JSON.stringify({ name: newCategory.trim() }) },
        adminToken,
      );
      setNewCategory('');
      onNotify('다운로드 카테고리가 추가되었습니다.');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '카테고리 추가 실패');
    }
  };

  const handleDeleteCategory = async (name: string) => {
    try {
      await apiFetch(`/api/admin/download-categories/${encodeURIComponent(name)}`, { method: 'DELETE' }, adminToken);
      onNotify(`"${name}" 카테고리가 삭제되었습니다.`);
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '카테고리 삭제 실패');
    }
  };

  const handleDeleteServerContent = async (kind: 'downloads' | 'games' | 'notices' | 'events', id: string) => {
    try {
      await apiFetch(`/api/admin/${kind}/${id}`, { method: 'DELETE' }, adminToken);
      onNotify('선택한 항목이 삭제되었습니다.');
      onRefreshGlobal();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '삭제 실패');
    }
  };

  const handleDeletePost = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'posts', id));
      setCommunityPosts((prev) => prev.filter((p) => p.id !== id));
      onNotify('커뮤니티 게시물이 삭제되었습니다.');
    } catch {
      onNotify('게시물 삭제 권한을 확인해 주세요.');
    }
  };

  const publishNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/notices', {
        method: 'POST',
        body: JSON.stringify({ title: noticeTitle, body: noticeBody }),
      }, adminToken);
      setNoticeTitle('');
      setNoticeBody('');
      onNotify('전체 공지가 발송되었습니다.');
      onRefreshGlobal();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '공지 발송 실패');
    }
  };

  const createEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/events', {
        method: 'POST',
        body: JSON.stringify({
          title: eventTitle,
          description: eventDesc,
          condition: '활동 3회 완료',
          rewardPoints: 300,
          rewardBadge: '이벤트 참여자',
          goalCount: 3,
        }),
      }, adminToken);
      setEventTitle('');
      setEventDesc('');
      onNotify('새 이벤트가 생성되었습니다.');
      onRefreshGlobal();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '이벤트 생성 실패');
    }
  };

  const handleAdjustPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustUid) return;
    try {
      await apiFetch(`/api/admin/users/${adjustUid}/points`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(adjustAmount), reason: adjustReason }),
      }, adminToken);
      onNotify('포인트가 조정되고 감사 로그에 기록되었습니다.');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '포인트 조정 실패');
    }
  };

  const setUserStatus = async (uid: string, status: WalletAccount['status']) => {
    try {
      await apiFetch(`/api/admin/users/${uid}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, reason: status === 'active' ? '정상 복구' : '운영 정책 위반' }),
      }, adminToken);
      onNotify('사용자 상태가 변경되었습니다.');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '상태 변경 실패');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">One.base Admin</h1>
          <p className="text-sm text-[#94A3B8] mt-1">기존 게시물 삭제, 다운로드 카테고리 관리, 사용자 및 공지를 통합 제어합니다.</p>
        </div>
        <button onClick={onLogoutAdmin} className="px-3.5 py-2 text-xs bg-[#172033] text-[#F1F5F9] rounded-lg hover:bg-[#1F2D45]">
          관리자 세션 잠금
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: '등록 계정', value: data?.users.length ?? 0 },
          { label: '게임 콘텐츠', value: data?.gamesCount ?? 0 },
          { label: '다운로드 항목', value: data?.downloadsCount ?? 0 },
          { label: '채팅 메시지', value: data?.messagesCount ?? 0 },
        ].map((k) => (
          <div key={k.label} className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-4">
            <p className="text-xs text-[#94A3B8]">{k.label}</p>
            <p className="text-2xl font-semibold tabular-nums text-white mt-1">{k.value}</p>
          </div>
        ))}
      </div>

      {/* Download Category Manager */}
      <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">다운로드 카테고리 관리</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">추가하거나 삭제한 카테고리는 Download Center에 즉시 반영됩니다.</p>
          </div>
          <form onSubmit={handleAddCategory} className="flex items-center gap-2">
            <input
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="새 카테고리 이름"
              className="px-3 py-1.5 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white w-44"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#6366F1] text-white rounded-lg hover:bg-[#4F46E5]"
            >
              <Plus className="w-3.5 h-3.5" />
              추가
            </button>
          </form>
        </div>
        <div className="flex flex-wrap gap-2">
          {(data?.downloadCategories || []).map((cat) => (
            <div key={cat} className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#080C14] border border-[#23324B] rounded-lg text-xs text-[#F1F5F9]">
              <span>{cat}</span>
              <button
                onClick={() => handleDeleteCategory(cat)}
                className="text-[#94A3B8] hover:text-red-400"
                title={`${cat} 삭제`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Existing Content Deletion Management */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">기존 커뮤니티 게시물 관리</h2>
          {communityPosts.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">등록된 커뮤니티 게시물이 없습니다.</p>
          ) : (
            <div className="divide-y divide-[#1F2D45] max-h-56 overflow-y-auto">
              {communityPosts.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="text-white truncate">{p.title}</p>
                    <p className="text-[#94A3B8]">{p.board} · {p.authorName}</p>
                  </div>
                  <button
                    onClick={() => handleDeletePost(p.id)}
                    className="px-2.5 py-1 rounded bg-red-950/60 text-red-300 hover:bg-red-900/70 shrink-0"
                  >
                    삭제
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">공지 · 다운로드 · 게임 · 이벤트 삭제</h2>
          <div className="divide-y divide-[#1F2D45] max-h-56 overflow-y-auto text-xs">
            {(data?.notices || []).map((n) => (
              <div key={n.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#E2E8F0] truncate">공지 · {n.title}</span>
                <button
                  onClick={() => handleDeleteServerContent('notices', n.id)}
                  className="px-2.5 py-1 rounded bg-red-950/60 text-red-300 shrink-0"
                >
                  삭제
                </button>
              </div>
            ))}
            {(data?.downloads || []).map((d) => (
              <div key={d.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#E2E8F0] truncate">다운로드 · {d.name} ({d.category})</span>
                <button
                  onClick={() => handleDeleteServerContent('downloads', d.id)}
                  className="px-2.5 py-1 rounded bg-red-950/60 text-red-300 shrink-0"
                >
                  삭제
                </button>
              </div>
            ))}
            {(data?.games || []).map((g) => (
              <div key={g.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#E2E8F0] truncate">게임 · {g.title}</span>
                <button
                  onClick={() => handleDeleteServerContent('games', g.id)}
                  className="px-2.5 py-1 rounded bg-red-950/60 text-red-300 shrink-0"
                >
                  삭제
                </button>
              </div>
            ))}
            {(data?.events || []).map((ev) => (
              <div key={ev.id} className="py-2 flex items-center justify-between gap-2">
                <span className="text-[#E2E8F0] truncate">이벤트 · {ev.title}</span>
                <button
                  onClick={() => handleDeleteServerContent('events', ev.id)}
                  className="px-2.5 py-1 rounded bg-red-950/60 text-red-300 shrink-0"
                >
                  삭제
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={publishNotice} className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">전체 공지 발송</h2>
          <input
            value={noticeTitle}
            onChange={(e) => setNoticeTitle(e.target.value)}
            placeholder="공지 제목"
            required
            className="w-full px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
          />
          <textarea
            value={noticeBody}
            onChange={(e) => setNoticeBody(e.target.value)}
            placeholder="공지 내용"
            required
            rows={2}
            className="w-full px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
          />
          <button type="submit" className="px-4 py-2 text-xs font-medium bg-[#6366F1] text-white rounded-lg">
            공지 발행
          </button>
        </form>

        <form onSubmit={createEvent} className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">이벤트 생성</h2>
          <input
            value={eventTitle}
            onChange={(e) => setEventTitle(e.target.value)}
            placeholder="이벤트 이름"
            required
            className="w-full px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
          />
          <textarea
            value={eventDesc}
            onChange={(e) => setEventDesc(e.target.value)}
            placeholder="이벤트 설명"
            required
            rows={2}
            className="w-full px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
          />
          <button type="submit" className="px-4 py-2 text-xs font-medium bg-[#6366F1] text-white rounded-lg">
            이벤트 등록
          </button>
        </form>
      </div>

      {/* User Management & Point Adjust */}
      <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">사용자 관리 및 포인트 조정</h2>
        <form onSubmit={handleAdjustPoints} className="flex flex-wrap gap-2">
          <input
            value={adjustUid}
            onChange={(e) => setAdjustUid(e.target.value)}
            placeholder="대상 UID"
            className="px-3 py-1.5 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white flex-1 min-w-[160px]"
          />
          <input
            type="number"
            value={adjustAmount}
            onChange={(e) => setAdjustAmount(Number(e.target.value))}
            className="px-3 py-1.5 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white w-28"
          />
          <input
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
            placeholder="사유"
            className="px-3 py-1.5 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white w-40"
          />
          <button type="submit" className="px-3.5 py-1.5 text-xs font-medium bg-[#6366F1] text-white rounded-lg">
            포인트 반영
          </button>
        </form>

        <div className="divide-y divide-[#1F2D45]">
          {(data?.users || []).map((u) => (
            <div key={u.uid} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="text-white font-medium">
                  {u.displayName} <span className="text-[#64748B]">({u.uid.slice(0, 12)})</span>
                </p>
                <p className="text-[#94A3B8] tabular-nums">
                  {u.points} P · Lv.{u.level} · 상태: {u.status}
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={() => setAdjustUid(u.uid)}
                  className="px-2.5 py-1 rounded bg-[#172033] text-[#CBD5E1]"
                >
                  선택
                </button>
                <button
                  onClick={() => setUserStatus(u.uid, 'suspended_temp')}
                  className="px-2.5 py-1 rounded bg-amber-950/60 text-amber-300"
                >
                  임시 정지
                </button>
                <button
                  onClick={() => setUserStatus(u.uid, 'active')}
                  className="px-2.5 py-1 rounded bg-[#172033] text-[#818CF8]"
                >
                  복구
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Audit Logs */}
      <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F2D45]">
          <h2 className="text-sm font-semibold text-white">관리자 감사 로그</h2>
        </div>
        <div className="divide-y divide-[#1F2D45] max-h-64 overflow-y-auto">
          {(data?.auditLogs || []).map((log) => (
            <div key={log.id} className="px-5 py-2.5 text-xs flex flex-wrap justify-between gap-2">
              <span className="text-[#E2E8F0]">
                {log.action} · {log.target} · {log.detail}
              </span>
              <span className="text-[#64748B] tabular-nums">
                {log.actorEmail} · {formatKoreanDate(log.createdAt)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

interface SecurityStatus {
  uptimeSec: number;
  cpuLoad: number;
  cpuCount: number;
  memoryUsedMb: number;
  systemMemPercent: number;
  nodeVersion: string;
  lockdown: boolean;
  lockdownReason: string;
  blockedIps: string[];
  allowedIps: string[];
  rateLimitPerMin: number;
  requestCount: number;
  errorCount: number;
  blockedCount: number;
  wsConnections: number;
  lastBackupAt: string | null;
  events: { id: string; severity: string; category: string; ip: string; message: string; blocked: boolean; createdAt: string }[];
}

export const SecurityConsoleView: React.FC<{
  adminToken: string;
  onNotify: (msg: string) => void;
}> = ({ adminToken, onNotify }) => {
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [ipInput, setIpInput] = useState('');
  const [lockReason, setLockReason] = useState('비정상 요청 급증 탐지로 인한 긴급 보호');
  const [rateLimit, setRateLimit] = useState(180);

  const load = async () => {
    const res = await apiFetch<SecurityStatus>('/api/security/status', {}, adminToken);
    setStatus(res);
    setRateLimit(res.rateLimitPerMin);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [adminToken]);

  const toggleLockdown = async (active: boolean) => {
    try {
      await apiFetch('/api/security/lockdown', {
        method: 'POST',
        body: JSON.stringify({ active, reason: lockReason }),
      }, adminToken);
      onNotify(active ? '긴급 보안 잠금이 활성화되었습니다.' : '긴급 보안 잠금이 해제되었습니다.');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '잠금 처리 실패');
    }
  };

  const firewallAction = async (action: 'block' | 'unblock' | 'allow' | 'rate_limit', ip?: string) => {
    try {
      await apiFetch('/api/security/firewall', {
        method: 'POST',
        body: JSON.stringify(action === 'rate_limit' ? { action, rateLimitPerMin: rateLimit } : { action, ip }),
      }, adminToken);
      setIpInput('');
      onNotify('방화벽 정책이 서버에 즉시 반영되었습니다.');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '정책 반영 실패');
    }
  };

  const triggerBackup = async () => {
    try {
      await apiFetch('/api/security/backup', { method: 'POST' }, adminToken);
      onNotify('데이터베이스 스냅샷 백업이 완료되었습니다.');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '백업 실패');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">One.base Security Console</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            다층 서버 보안(권한 검증·방화벽·속도 제한·업로드 검사·긴급 잠금)을 실시간으로 제어합니다.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs bg-[#172033] text-white rounded-lg"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            새로고침
          </button>
          <button
            onClick={triggerBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs bg-[#172033] text-[#818CF8] rounded-lg"
          >
            <Database className="w-3.5 h-3.5" />
            백업 실행
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: '서버 가동 시간', value: `${status?.uptimeSec ?? 0}s` },
          { label: 'CPU 부하 / 코어', value: `${status?.cpuLoad ?? 0} / ${status?.cpuCount ?? 1}` },
          { label: '메모리 사용', value: `${status?.memoryUsedMb ?? 0} MB (${status?.systemMemPercent ?? 0}%)` },
          { label: '누적 API 요청 / 차단', value: `${status?.requestCount ?? 0} / ${status?.blockedCount ?? 0}` },
          { label: 'WebSocket 연결', value: `${status?.wsConnections ?? 0}개` },
        ].map((m) => (
          <div key={m.label} className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-4">
            <p className="text-xs text-[#94A3B8]">{m.label}</p>
            <p className="text-base font-semibold tabular-nums text-white mt-1">{m.value}</p>
          </div>
        ))}
      </div>

      <section
        className={`rounded-xl border p-5 space-y-3 ${
          status?.lockdown ? 'bg-red-950/30 border-red-700' : 'bg-[#0F1623] border-[#1F2D45]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className={`w-5 h-5 ${status?.lockdown ? 'text-red-400' : 'text-[#818CF8]'}`} />
            <h2 className="text-sm font-semibold text-white">
              긴급 보안 잠금 {status?.lockdown ? '(활성화됨)' : '(대기)'}
            </h2>
          </div>
          {status?.lockdown ? (
            <button
              onClick={() => toggleLockdown(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-white text-[#080C14] rounded-lg"
            >
              <Unlock className="w-3.5 h-3.5" />
              잠금 해제 및 복구
            </button>
          ) : (
            <button
              onClick={() => toggleLockdown(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-red-600 text-white rounded-lg hover:bg-red-500"
            >
              <Lock className="w-3.5 h-3.5" />
              긴급 잠금 실행
            </button>
          )}
        </div>
        <input
          value={lockReason}
          onChange={(e) => setLockReason(e.target.value)}
          className="w-full px-3 py-2 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white"
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Ban className="w-4 h-4 text-[#818CF8]" />
            IP 방화벽 관리
          </h2>
          <div className="flex gap-2">
            <input
              value={ipInput}
              onChange={(e) => setIpInput(e.target.value)}
              placeholder="예: 203.0.113.10"
              className="flex-1 px-3 py-2 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white"
            />
            <button
              onClick={() => ipInput.trim() && firewallAction('block', ipInput.trim())}
              className="px-3 py-2 text-xs bg-red-950/70 text-red-200 rounded-lg"
            >
              차단
            </button>
            <button
              onClick={() => ipInput.trim() && firewallAction('allow', ipInput.trim())}
              className="px-3 py-2 text-xs bg-[#172033] text-[#818CF8] rounded-lg"
            >
              허용
            </button>
          </div>
          <div className="space-y-1 text-xs text-[#94A3B8]">
            <p>차단 IP: {(status?.blockedIps || []).join(', ') || '없음'}</p>
            <p>허용 IP: {(status?.allowedIps || []).join(', ') || '없음'}</p>
          </div>
        </section>

        <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#818CF8]" />
            요청 속도 제한 (분당 최대 요청)
          </h2>
          <div className="flex items-center gap-3">
            <input
              type="number"
              min={10}
              max={2000}
              value={rateLimit}
              onChange={(e) => setRateLimit(Number(e.target.value))}
              className="w-28 px-3 py-2 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white tabular-nums"
            />
            <button
              onClick={() => firewallAction('rate_limit')}
              className="px-4 py-2 text-xs font-medium bg-[#6366F1] text-white rounded-lg"
            >
              적용
            </button>
          </div>
          <p className="text-xs text-[#64748B] tabular-nums">
            최근 백업: {status?.lastBackupAt ? formatKoreanDate(status.lastBackupAt) : '기록 없음'}
          </p>
        </section>
      </div>

      <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F2D45]">
          <h2 className="text-sm font-semibold text-white">보안 이벤트 로그</h2>
        </div>
        <div className="divide-y divide-[#1F2D45] max-h-64 overflow-y-auto">
          {(status?.events || []).map((ev) => (
            <div key={ev.id} className="px-5 py-2.5 text-xs flex flex-wrap justify-between gap-2">
              <span className={ev.blocked ? 'text-amber-300' : 'text-[#CBD5E1]'}>
                [{ev.severity}] {ev.category} · {ev.ip} · {ev.message}
              </span>
              <span className="text-[#64748B] tabular-nums">{formatKoreanDate(ev.createdAt)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

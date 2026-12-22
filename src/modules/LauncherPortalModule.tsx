import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { ArrowRight, Globe, Plus, Search, Star, Trash2 } from 'lucide-react';
import { db } from '../lib/firebase';
import type { ModuleId, UserPortalBlock } from '../lib/types';

const SERVICES: { id: ModuleId; name: string; cat: string; desc: string }[] = [
  { id: 'dashboard', name: '대시보드', cat: '핵심', desc: '위젯 편집 및 활동 요약' },
  { id: 'chat', name: '채팅', cat: '소통', desc: '실시간 채널·그룹·1:1 대화' },
  { id: 'games', name: 'Game Center', cat: '콘텐츠', desc: '웹게임 플레이 및 HTML5 등록' },
  { id: 'downloads', name: 'Download Center', cat: '콘텐츠', desc: '파일 공유 및 코드 인증 다운로드' },
  { id: 'cloud', name: 'Cloud', cat: '보관함', desc: '비공개 개인 클라우드 및 공유 링크' },
  { id: 'world', name: 'NEX 월드', cat: '공간', desc: '6개 통합 서비스 가상 공간 허브' },
  { id: 'events', name: 'Events', cat: '활동', desc: '실시간 이벤트 참여 및 보상' },
  { id: 'community', name: 'Community', cat: '소통', desc: '6개 게시판 및 댓글 소통' },
  { id: 'ai', name: 'AI 도구', cat: '도구', desc: '채팅·요약·번역·코드 설명' },
  { id: 'shop', name: 'Point Shop', cat: '경제', desc: '포인트 내역 및 디지털 상점' },
  { id: 'links', name: 'Links', cat: '도구', desc: '무료 외부 링크 관리' },
  { id: 'portal', name: 'Portal', cat: '제작', desc: '나만의 개인 시작 페이지 제작' },
  { id: 'profile', name: 'Profile', cat: '계정', desc: '프로필, 배지, 칭호, 공개 범위' },
  { id: 'admin', name: 'Admin', cat: '운영', desc: '관리자 인증 및 플랫폼 관리' },
  { id: 'security', name: 'Security Console', cat: '보안', desc: '별도 보안 대시보드 및 긴급 잠금' },
];

export const LauncherModule: React.FC<{ onNavigate: (m: ModuleId) => void }> = ({ onNavigate }) => {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('전체');
  const [favs, setFavs] = useState<ModuleId[]>(['chat', 'games', 'ai', 'cloud']);

  const cats = ['전체', '핵심', '소통', '콘텐츠', '보관함', '도구', '경제', '제작', '운영', '보안'];
  const filtered = SERVICES.filter((s) => (cat === '전체' || s.cat === cat) && s.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Launcher</h1>
          <p className="text-sm text-[#475569] mt-1">모든 서비스와 도구를 검색하고 즉시 실행하세요.</p>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg">
          <Search className="w-4 h-4 text-[#475569]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="서비스 검색"
            className="bg-transparent text-sm text-[#0F172A] focus:outline-none w-48"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1 bg-[#FFFFFF] p-1 rounded-lg border border-[#E2E8F0]">
        {cats.map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={`px-3 py-1.5 text-xs rounded-md ${cat === c ? 'bg-[#E2E8F0] text-[#0F172A]' : 'text-[#475569] hover:text-[#0F172A]'}`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((s) => {
          const isFav = favs.includes(s.id);
          return (
            <div key={s.id} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#475569]">{s.cat}</span>
                  <button
                    onClick={() => setFavs((prev) => (prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]))}
                    className={isFav ? 'text-[#4F46E5]' : 'text-[#64748B] hover:text-[#0F172A]'}
                  >
                    <Star className="w-4 h-4" />
                  </button>
                </div>
                <h2 className="text-base font-semibold text-[#0F172A] mt-1">{s.name}</h2>
                <p className="text-xs text-[#475569] mt-1">{s.desc}</p>
              </div>
              <button
                onClick={() => onNavigate(s.id)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] hover:text-[#4338CA]"
              >
                실행
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface PortalRow {
  id: string;
  ownerId: string;
  name: string;
  description?: string;
  theme: 'obsidian' | 'slate' | 'bronze';
  visibility: 'public' | 'private';
  blocks: UserPortalBlock[];
}

export const PortalModule: React.FC<{
  userId: string;
  isSignedIn: boolean;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}> = ({ userId, isSignedIn, onOpenAuth, onNotify }) => {
  const [portals, setPortals] = useState<PortalRow[]>([]);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [theme, setTheme] = useState<PortalRow['theme']>('obsidian');
  const [visibility, setVisibility] = useState<PortalRow['visibility']>('public');
  const [blocks, setBlocks] = useState<UserPortalBlock[]>([
    { id: 'b-1', kind: 'intro', title: '환영합니다', body: '나만의 One.base 시작 페이지입니다.' },
  ]);
  const [blockTitle, setBlockTitle] = useState('');
  const [blockBody, setBlockBody] = useState('');

  const load = async () => {
    try {
      const q = query(collection(db, 'portals'), where('visibility', '==', 'public'), limit(20));
      const snap = await getDocs(q);
      setPortals(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PortalRow, 'id'>) })));
    } catch {
      setPortals([]);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await addDoc(collection(db, 'portals'), {
        ownerId: userId,
        name: name.trim().slice(0, 80),
        description: desc.trim().slice(0, 300),
        theme,
        visibility,
        blocks,
        updatedAt: serverTimestamp(),
      });
      setName('');
      setDesc('');
      onNotify('개인 포털이 저장되었습니다.');
      await load();
    } catch {
      onNotify('포털 저장 실패');
    }
  };

  const handleDelete = async (id: string) => {
    await deleteDoc(doc(db, 'portals', id)).catch(() => {});
    setPortals((prev) => prev.filter((p) => p.id !== id));
    onNotify('포털이 삭제되었습니다.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Portal</h1>
        <p className="text-sm text-[#475569] mt-1">원하는 블록과 테마로 나만의 시작 페이지를 제작하고 공유하세요.</p>
      </div>

      <form onSubmit={handleSave} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="포털 이름"
            required
            className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
          <select
            value={theme}
            onChange={(e) => setTheme(e.target.value as PortalRow['theme'])}
            className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          >
            <option value="obsidian">옵시디언 테마</option>
            <option value="slate">슬레이트 테마</option>
            <option value="bronze">브론즈 테마</option>
          </select>
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as PortalRow['visibility'])}
            className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          >
            <option value="public">공개</option>
            <option value="private">비공개</option>
          </select>
        </div>
        <input
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="포털 소개"
          className="w-full px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
        />

        <div className="border-t border-[#E2E8F0] pt-3 space-y-2">
          <p className="text-xs text-[#334155]">구성 블록 ({blocks.length})</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {blocks.map((b) => (
              <div key={b.id} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-3 flex justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#0F172A] truncate">{b.title}</p>
                  <p className="text-xs text-[#475569] truncate">{b.body}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setBlocks((prev) => prev.filter((x) => x.id !== b.id))}
                  className="text-[#64748B] hover:text-red-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={blockTitle}
              onChange={(e) => setBlockTitle(e.target.value)}
              placeholder="새 블록 제목"
              className="px-3 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <input
              value={blockBody}
              onChange={(e) => setBlockBody(e.target.value)}
              placeholder="블록 내용"
              className="flex-1 px-3 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <button
              type="button"
              onClick={() => {
                if (!blockTitle.trim()) return;
                setBlocks((prev) => [
                  ...prev,
                  { id: `b-${Date.now()}`, kind: 'content', title: blockTitle.trim(), body: blockBody.trim() },
                ]);
                setBlockTitle('');
                setBlockBody('');
              }}
              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs bg-[#EEF2F7] text-[#0F172A] rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              블록 추가
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" className="px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg">
            포털 저장 및 발행
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {portals.map((p) => (
          <article key={p.id} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-[#4F46E5] inline-flex items-center gap-1">
                  <Globe className="w-3 h-3" />
                  {p.theme} · {p.visibility}
                </p>
                <h3 className="text-base font-semibold text-[#0F172A] mt-0.5">{p.name}</h3>
              </div>
              {p.ownerId === userId && (
                <button onClick={() => handleDelete(p.id)} className="text-[#64748B] hover:text-red-700">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            {p.description && <p className="text-xs text-[#475569]">{p.description}</p>}
            <div className="grid grid-cols-2 gap-2">
              {p.blocks.map((b) => (
                <div key={b.id} className="bg-[#FFFFFF] rounded-lg p-2.5">
                  <p className="text-xs font-medium text-[#0F172A] truncate">{b.title}</p>
                  <p className="text-[11px] text-[#475569] line-clamp-2">{b.body}</p>
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};

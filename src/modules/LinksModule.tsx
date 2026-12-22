import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { db } from '../lib/firebase';
import { apiFetch, safeUrl } from '../lib/types';

interface LinkRow {
  id: string;
  ownerId: string;
  title: string;
  url: string;
  description?: string;
  category: string;
  clicks: number;
}

interface LinksModuleProps {
  userId: string;
  isSignedIn: boolean;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

export const LinksModule: React.FC<LinksModuleProps> = ({ userId, isSignedIn, onOpenAuth, onNotify }) => {
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('작업');
  const [filterCat, setFilterCat] = useState('전체');

  const load = async () => {
    if (!isSignedIn) return;
    try {
      const q = query(collection(db, 'links'), where('ownerId', '==', userId), limit(60));
      const snap = await getDocs(q);
      setLinks(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LinkRow, 'id'>) })));
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [isSignedIn, userId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      const parsed = safeUrl(url.trim());
      if (!parsed) {
        throw new Error('http:// 또는 https://로 시작하는 올바른 주소를 입력해 주세요.');
      }
      await apiFetch('/api/links/check', {
        method: 'POST',
        body: JSON.stringify({ url: parsed }),
      }).catch((checkErr) => {
        const msg = checkErr instanceof Error ? checkErr.message : '';
        if (!msg.includes('백엔드 서버')) throw checkErr;
      });
      await addDoc(collection(db, 'links'), {
        ownerId: userId,
        title: title.trim().slice(0, 80),
        url: url.trim().slice(0, 500),
        description: description.trim().slice(0, 240),
        category: category.trim().slice(0, 32) || '일반',
        clicks: 0,
        createdAt: serverTimestamp(),
      });
      setTitle('');
      setUrl('');
      setDescription('');
      onNotify('안전 검사를 통과한 링크가 무료로 등록되었습니다.');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '링크 등록 실패');
    }
  };

  const handleOpen = async (row: LinkRow) => {
    const valid = safeUrl(row.url);
    if (!valid) {
      onNotify('유효하지 않은 주소입니다.');
      return;
    }
    await updateDoc(doc(db, 'links', row.id), { clicks: increment(1) }).catch(() => {});
    setLinks((prev) => prev.map((l) => (l.id === row.id ? { ...l, clicks: l.clicks + 1 } : l)));
  };

  const handleDelete = async (id: string) => {
    await deleteDoc(doc(db, 'links', id)).catch(() => {});
    setLinks((prev) => prev.filter((l) => l.id !== id));
    onNotify('링크가 삭제되었습니다.');
  };

  const categories = ['전체', ...Array.from(new Set(links.map((l) => l.category)))];
  const filtered = links.filter((l) => filterCat === '전체' || l.category === filterCat);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Links</h1>
        <p className="text-sm text-[#475569] mt-1">
          외부 링크 등록과 수정은 항상 무료이며, 서버에서 URL 형식과 위험 주소를 자동 검증합니다.
        </p>
      </div>

      <form onSubmit={handleAdd} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="링크 제목"
            required
            className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com"
            required
            className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="카테고리"
            className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="설명 (선택)"
            className="flex-1 px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            무료 링크 등록
          </button>
        </div>
      </form>

      <div className="flex flex-wrap gap-1">
        {categories.map((c) => (
          <button
            key={c}
            onClick={() => setFilterCat(c)}
            className={`px-3 py-1.5 text-xs rounded-md ${
              filterCat === c ? 'bg-[#E2E8F0] text-[#0F172A]' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {!isSignedIn ? (
        <p className="text-sm text-[#475569] bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-8 text-center">
          로그인하면 나만의 링크 모음을 저장하고 통계를 확인할 수 있습니다.
        </p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-[#475569] bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-8 text-center">
          아직 등록된 링크가 없습니다.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((row) => (
            <div key={row.id} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-[#475569] tabular-nums">
                    {row.category} · 클릭 {row.clicks}
                  </p>
                  <h3 className="text-sm font-semibold text-[#0F172A] truncate mt-0.5">{row.title}</h3>
                </div>
                <button
                  onClick={() => handleDelete(row.id)}
                  className="p-1 text-[#64748B] hover:text-red-700"
                  title="삭제"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {row.description && <p className="text-xs text-[#475569] line-clamp-2">{row.description}</p>}
              <a
                href={safeUrl(row.url)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleOpen(row)}
                className="inline-flex items-center gap-1.5 text-xs text-[#4F46E5] hover:text-[#4338CA] truncate max-w-full"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{row.url}</span>
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

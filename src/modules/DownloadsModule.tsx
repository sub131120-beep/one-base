import React, { useEffect, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Download, Flag, Heart, KeyRound, Lock, Plus, Search, Trash2 } from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import { db } from '../lib/firebase';
import { apiFetch, safeUrl, type DownloadEntry } from '../lib/types';

interface DownloadsModuleProps {
  userId: string;
  userName: string;
  isSignedIn: boolean;
  isAdmin?: boolean;
  adminToken?: string | null;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

export const DownloadsModule: React.FC<DownloadsModuleProps> = ({
  userId,
  userName,
  isSignedIn,
  isAdmin = false,
  adminToken = null,
  onOpenAuth,
  onNotify,
}) => {
  const [items, setItems] = useState<DownloadEntry[]>([]);
  const [categories, setCategories] = useState<string[]>([
    '일반 파일',
    '사진',
    '동영상',
    '문서',
    '웹게임',
    '프로그램',
    'Minecraft 리소스팩',
    'Minecraft 행동팩',
  ]);
  const [comments, setComments] = useState<Record<string, { id: string; author: string; text: string }[]>>({});
  const [category, setCategory] = useState<string>('전체');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<DownloadEntry | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [newCode, setNewCode] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [showUpload, setShowUpload] = useState(false);

  const [upName, setUpName] = useState('');
  const [upCategory, setUpCategory] = useState<string>('프로그램');
  const [upDesc, setUpDesc] = useState('');
  const [upVersion, setUpVersion] = useState('1.0.0');
  const [upMode, setUpMode] = useState<'free' | 'code'>('free');
  const [upCode, setUpCode] = useState('');
  const [upUrl, setUpUrl] = useState('https://example.com/onebase-package');

  const load = async () => {
    const res = await apiFetch<{
      items: DownloadEntry[];
      comments: Record<string, { id: string; author: string; text: string }[]>;
      categories: string[];
    }>('/api/downloads');
    setItems(Array.isArray(res?.items) ? res.items : []);
    setComments(res?.comments && typeof res.comments === 'object' ? res.comments : {});
    if (Array.isArray(res?.categories) && res.categories.length > 0) {
      setCategories(res.categories);
      if (!res.categories.includes(upCategory)) setUpCategory(res.categories[0]);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleDownload = async (item: DownloadEntry) => {
    try {
      const res = await apiFetch<{ ok: boolean; downloadUrl: string; fileName: string; downloads: number }>(
        `/api/downloads/${item.id}/request`,
        {
          method: 'POST',
          body: JSON.stringify({ code: item.mode === 'code' ? codeInput.trim() : undefined }),
        },
      );
      const valid = safeUrl(res.downloadUrl);
      onNotify(
        valid
          ? `다운로드 인증 완료: ${res.fileName} (원본 URL 확인됨)`
          : `다운로드 인증 완료: ${res.fileName}`,
      );
      setCodeInput('');
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, downloads: res.downloads } : x)));
      if (selected?.id === item.id) {
        setSelected({ ...item, downloads: res.downloads });
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '다운로드 인증에 실패했습니다.');
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await apiFetch('/api/downloads', {
        method: 'POST',
        body: JSON.stringify({
          name: upName.trim(),
          category: upCategory,
          description: upDesc.trim(),
          version: upVersion.trim() || '1.0.0',
          mode: upMode,
          downloadCode: upMode === 'code' ? upCode.trim() : undefined,
          payloadUrl: upUrl.trim(),
          creatorId: userId,
          creatorName: userName,
          fileName: `${upName.trim().replace(/\s+/g, '-')}.txt`,
        }),
      });
      setUpName('');
      setUpDesc('');
      setUpCode('');
      setShowUpload(false);
      await load();
      onNotify('콘텐츠가 업로드되었습니다. (+30P)');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '업로드 실패');
    }
  };

  const handleDeleteDownload = async (id: string) => {
    if (!adminToken) return;
    try {
      await apiFetch(`/api/admin/downloads/${id}`, { method: 'DELETE' }, adminToken);
      setSelected(null);
      await load();
      onNotify('다운로드 게시물이 삭제되었습니다.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '삭제 실패');
    }
  };

  const handleUpdateCode = async (itemId: string) => {
    try {
      await apiFetch(`/api/downloads/${itemId}/update-code`, {
        method: 'POST',
        body: JSON.stringify({ requesterId: userId, newCode }),
      });
      setNewCode('');
      onNotify('다운로드 코드가 서버에서 안전하게 변경되었습니다.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '코드 변경 실패');
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !commentDraft.trim()) return;
    try {
      await apiFetch(`/api/downloads/${selected.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ author: userName, text: commentDraft.trim() }),
      });
      setCommentDraft('');
      await load();
    } catch {
      onNotify('댓글 작성 실패');
    }
  };

  const handleLike = async (item: DownloadEntry) => {
    try {
      const res = await apiFetch<{ likes: number }>(`/api/downloads/${item.id}/like`, { method: 'POST' });
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, likes: res.likes } : x)));
    } catch {
      // ignore
    }
  };

  const handleReport = async (id: string) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    await addDoc(collection(db, 'reports'), {
      reporterId: userId,
      targetType: 'download',
      targetId: id,
      reason: '다운로드 콘텐츠 신고',
      status: 'open',
      createdAt: serverTimestamp(),
    }).catch(() => {});
    onNotify('신고가 접수되었습니다.');
  };

  const filtered = items
    .filter((i) => category === '전체' || i.category === category)
    .filter((i) => !search.trim() || i.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F1F5F9]">One.base Download Center</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            프로그램, 문서, 웹게임 및 리소스팩을 무료 또는 서버 검증 코드 방식으로 안전하게 공유하세요.
          </p>
        </div>
        <button
          onClick={() => setShowUpload((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#6366F1] text-white rounded-lg hover:bg-[#4F46E5] transition-colors"
        >
          <Plus className="w-4 h-4" />
          파일 업로드
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-[#0F1623] p-1 rounded-lg border border-[#1F2D45]">
          {['전체', ...categories].map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                category === c ? 'bg-[#1E2B42] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 bg-[#0F1623] border border-[#1F2D45] rounded-lg">
          <Search className="w-3.5 h-3.5 text-[#94A3B8]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="자료 검색"
            className="bg-transparent text-xs text-white focus:outline-none w-40"
          />
        </div>
      </div>

      {showUpload && (
        <form onSubmit={handleUpload} className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={upName}
              onChange={(e) => setUpName(e.target.value)}
              placeholder="콘텐츠 이름"
              required
              className="px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
            />
            <select
              value={upCategory}
              onChange={(e) => setUpCategory(e.target.value)}
              className="px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              value={upVersion}
              onChange={(e) => setUpVersion(e.target.value)}
              placeholder="버전"
              className="px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
            />
          </div>
          <textarea
            value={upDesc}
            onChange={(e) => setUpDesc(e.target.value)}
            placeholder="설명, 사용 방법, 설치 방법"
            required
            rows={3}
            className="w-full px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={upMode}
              onChange={(e) => setUpMode(e.target.value as 'free' | 'code')}
              className="px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
            >
              <option value="free">무료 다운로드</option>
              <option value="code">다운로드 코드 인증</option>
            </select>
            {upMode === 'code' && (
              <input
                value={upCode}
                onChange={(e) => setUpCode(e.target.value)}
                placeholder="다운로드 코드 (4자 이상)"
                required
                className="px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
              />
            )}
            <input
              value={upUrl}
              onChange={(e) => setUpUrl(e.target.value)}
              placeholder="원본 파일 URL (https://...)"
              required
              className="px-3 py-2 text-sm bg-[#080C14] border border-[#23324B] rounded-lg text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowUpload(false)} className="px-4 py-2 text-sm text-[#94A3B8]">
              취소
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium bg-[#6366F1] text-white rounded-lg">
              업로드
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 content-start">
          {filtered.length === 0 ? (
            <p className="sm:col-span-2 p-8 text-sm text-[#94A3B8] bg-[#0F1623] border border-[#1F2D45] rounded-xl text-center">
              해당 카테고리에 등록된 자료가 없습니다.
            </p>
          ) : (
            filtered.map((item) => (
              <article
                key={item.id}
                onClick={() => setSelected(item)}
                className={`bg-[#0F1623] border rounded-xl overflow-hidden cursor-pointer transition-colors ${
                  selected?.id === item.id ? 'border-[#818CF8]' : 'border-[#1F2D45] hover:border-[#364B6E]'
                }`}
              >
                <SafeImage src={item.previewImage} alt={item.name} className="w-full h-40 object-cover" />
                <div className="p-4 space-y-2">
                  <p className="text-xs text-[#94A3B8] tabular-nums">
                    {item.category} · v{item.version} · {item.fileSizeLabel}
                  </p>
                  <h3 className="text-base font-semibold text-[#F1F5F9] flex items-center gap-1.5">
                    {item.mode === 'code' && <Lock className="w-3.5 h-3.5 text-[#818CF8] shrink-0" />}
                    <span className="truncate">{item.name}</span>
                  </h3>
                  <p className="text-xs text-[#94A3B8] line-clamp-2">{item.description}</p>
                  <div className="flex items-center justify-between pt-2 text-xs text-[#94A3B8] tabular-nums">
                    <span>{item.creatorName}</span>
                    <span>다운로드 {item.downloads} · 좋아요 {item.likes}</span>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>

        <aside className="bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5 space-y-4 h-fit">
          {selected ? (
            <>
              <div>
                <p className="text-xs text-[#818CF8]">
                  {selected.category} · v{selected.version}
                </p>
                <h2 className="text-lg font-semibold text-white mt-1">{selected.name}</h2>
                <p className="text-sm text-[#CBD5E1] mt-2 leading-relaxed">{selected.description}</p>
                {selected.installGuide && (
                  <p className="text-xs text-[#94A3B8] mt-2">설치 안내: {selected.installGuide}</p>
                )}
              </div>

              {selected.mode === 'code' && (
                <div className="space-y-2 bg-[#080C14] border border-[#23324B] rounded-lg p-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#818CF8]">
                    <KeyRound className="w-3.5 h-3.5" />
                    서버 검증 다운로드 코드가 필요합니다.
                  </div>
                  <input
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="다운로드 코드 입력 (예: BASE2026)"
                    className="w-full px-3 py-2 text-xs bg-[#0F1623] border border-[#23324B] rounded-lg text-white"
                  />
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleDownload(selected)}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#6366F1] text-white rounded-lg hover:bg-[#4F46E5]"
                >
                  <Download className="w-4 h-4" />
                  {selected.mode === 'code' ? '코드 확인 후 다운로드' : '무료 다운로드'}
                </button>
                <button
                  onClick={() => handleLike(selected)}
                  className="p-2.5 rounded-lg bg-[#172033] text-[#CBD5E1] hover:text-[#818CF8]"
                  title="좋아요"
                >
                  <Heart className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleReport(selected.id)}
                  className="p-2.5 rounded-lg bg-[#172033] text-[#CBD5E1] hover:text-amber-400"
                  title="신고"
                >
                  <Flag className="w-4 h-4" />
                </button>
                {isAdmin && (
                  <button
                    onClick={() => handleDeleteDownload(selected.id)}
                    className="p-2.5 rounded-lg bg-red-950/60 text-red-300 hover:bg-red-900/70"
                    title="관리자 삭제"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {(selected.creatorId === userId || isAdmin) && (
                <div className="pt-3 border-t border-[#1F2D45] flex gap-2">
                  <input
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="새 다운로드 코드 설정"
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white"
                  />
                  <button
                    onClick={() => handleUpdateCode(selected.id)}
                    className="px-3 py-1.5 text-xs bg-[#172033] text-white rounded-lg shrink-0"
                  >
                    변경
                  </button>
                </div>
              )}

              <div className="pt-3 border-t border-[#1F2D45] space-y-2.5">
                <p className="text-xs font-medium text-[#94A3B8]">
                  댓글 ({(comments[selected.id] || []).length})
                </p>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {(comments[selected.id] || []).map((c) => (
                    <div key={c.id} className="bg-[#080C14] rounded-lg p-2.5">
                      <p className="text-xs font-medium text-[#F1F5F9]">{c.author}</p>
                      <p className="text-xs text-[#94A3B8] mt-0.5">{c.text}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleComment} className="flex gap-2">
                  <input
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    placeholder="댓글 작성"
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#080C14] border border-[#23324B] rounded-lg text-white"
                  />
                  <button type="submit" className="px-3 py-1.5 text-xs bg-[#6366F1] text-white rounded-lg">
                    등록
                  </button>
                </form>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#94A3B8]">콘텐츠를 선택하면 상세 정보와 다운로드 옵션이 표시됩니다.</p>
          )}
        </aside>
      </div>
    </div>
  );
};

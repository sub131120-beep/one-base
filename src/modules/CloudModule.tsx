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
  updateDoc,
  where,
} from 'firebase/firestore';
import { FileText, FolderPlus, Link2, Lock, Search, Trash2, Upload } from 'lucide-react';
import { db } from '../lib/firebase';

interface CloudRow {
  id: string;
  ownerId: string;
  name: string;
  kind: 'file' | 'folder' | 'image' | 'video' | 'document';
  sizeBytes: number;
  visibility: 'private' | 'link' | 'public';
  shareToken?: string;
  shareExpiresAt?: string;
}

interface CloudModuleProps {
  userId: string;
  isSignedIn: boolean;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

const QUOTA_BYTES = 500 * 1024 * 1024; // 500 MB

export const CloudModule: React.FC<CloudModuleProps> = ({ userId, isSignedIn, onOpenAuth, onNotify }) => {
  const [items, setItems] = useState<CloudRow[]>([]);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'size'>('name');
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<CloudRow['kind']>('folder');

  const load = async () => {
    if (!isSignedIn) return;
    try {
      const q = query(collection(db, 'cloudItems'), where('ownerId', '==', userId), limit(60));
      const snap = await getDocs(q);
      setItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CloudRow, 'id'>) })));
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [isSignedIn, userId]);

  const handleAdd = async (name: string, kind: CloudRow['kind'], sizeBytes = 0) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await addDoc(collection(db, 'cloudItems'), {
        ownerId: userId,
        name: name.slice(0, 120),
        kind,
        sizeBytes,
        visibility: 'private',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewName('');
      onNotify(`${kind === 'folder' ? '폴더' : '파일'}가 비공개 보관함에 저장되었습니다.`);
      await load();
    } catch {
      onNotify('저장에 실패했습니다. 이메일 인증 상태를 확인해 주세요.');
    }
  };

  const handleShareToggle = async (item: CloudRow) => {
    const nextVis: CloudRow['visibility'] = item.visibility === 'private' ? 'link' : 'private';
    const token = nextVis === 'link' ? crypto.randomUUID().slice(0, 12) : '';
    const expires =
      nextVis === 'link' ? new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString().slice(0, 10) : '';
    try {
      await updateDoc(doc(db, 'cloudItems', item.id), {
        visibility: nextVis,
        shareToken: token,
        shareExpiresAt: expires,
        updatedAt: serverTimestamp(),
      });
      onNotify(
        nextVis === 'link'
          ? `공유 링크 생성됨 (만료: ${expires}): /cloud/share/${token}`
          : '공유 링크가 삭제되고 비공개로 전환되었습니다.',
      );
      await load();
    } catch {
      onNotify('공유 설정 변경 실패');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'cloudItems', id));
      setItems((prev) => prev.filter((i) => i.id !== id));
      onNotify('항목이 삭제되었습니다.');
    } catch {
      onNotify('삭제 실패');
    }
  };

  const totalBytes = items.reduce((acc, i) => acc + (i.sizeBytes || 0), 0);
  const pct = Math.min(100, Math.round((totalBytes / QUOTA_BYTES) * 100));

  const filtered = items
    .filter((i) => !search.trim() || i.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (sortBy === 'size' ? b.sizeBytes - a.sizeBytes : a.name.localeCompare(b.name)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Cloud</h1>
          <p className="text-sm text-[#475569] mt-1">
            모든 파일은 기본 비공개로 저장되며, 원할 때만 만료 기간이 있는 공유 링크를 생성합니다.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] cursor-pointer">
          <Upload className="w-4 h-4" />
          파일 업로드
          <input
            type="file"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const kind: CloudRow['kind'] = f.type.startsWith('image/')
                ? 'image'
                : f.type.startsWith('video/')
                  ? 'video'
                  : 'document';
              handleAdd(f.name, kind, f.size);
            }}
          />
        </label>
      </div>

      {/* Quota bar */}
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-2.5">
        <div className="flex items-center justify-between text-xs text-[#334155] tabular-nums">
          <span>저장 공간 사용량</span>
          <span>
            {(totalBytes / 1024 / 1024).toFixed(2)} MB / 500 MB ({pct}%)
          </span>
        </div>
        <div className="h-2 bg-[#E9EEF6] rounded-full overflow-hidden">
          <div className="h-full bg-[#4F46E5] rounded-full transition-all" style={{ width: `${Math.max(pct, 2)}%` }} />
        </div>
      </div>

      {!isSignedIn ? (
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-10 text-center space-y-3">
          <Lock className="w-6 h-6 text-[#4F46E5] mx-auto" />
          <p className="text-sm text-[#0F172A]">개인 클라우드 보관함은 로그인 후 이용할 수 있습니다.</p>
          <button
            onClick={onOpenAuth}
            className="px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg"
          >
            로그인하기
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newName.trim()) handleAdd(newName.trim(), newKind, newKind === 'folder' ? 0 : 1024 * 120);
              }}
              className="flex items-center gap-2"
            >
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="새 폴더 또는 메모 이름"
                className="px-3 py-2 text-xs bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg text-[#0F172A] w-52"
              />
              <select
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as CloudRow['kind'])}
                className="px-3 py-2 text-xs bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg text-[#0F172A]"
              >
                <option value="folder">폴더</option>
                <option value="document">문서</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EEF2F7] text-[#0F172A] rounded-lg"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                추가
              </button>
            </form>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 px-3 py-1.5 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg">
                <Search className="w-3.5 h-3.5 text-[#475569]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="파일 검색"
                  className="bg-transparent text-xs text-[#0F172A] focus:outline-none w-36"
                />
              </div>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'name' | 'size')}
                className="px-3 py-1.5 text-xs bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg text-[#0F172A]"
              >
                <option value="name">이름순</option>
                <option value="size">용량순</option>
              </select>
            </div>
          </div>

          <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl divide-y divide-[#E9EEF6]">
            {filtered.length === 0 ? (
              <p className="p-8 text-sm text-[#475569] text-center">보관함이 비어 있습니다.</p>
            ) : (
              filtered.map((item) => (
                <div key={item.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-4 h-4 text-[#4F46E5] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm text-[#0F172A] truncate">{item.name}</p>
                      <p className="text-xs text-[#475569] tabular-nums">
                        {item.kind} · {(item.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                        {item.visibility === 'private'
                          ? '비공개'
                          : `링크 공유 (만료 ${item.shareExpiresAt || '-'})`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleShareToggle(item)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg bg-[#EEF2F7] text-[#334155] hover:text-[#0F172A]"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      {item.visibility === 'private' ? '공유 링크' : '비공개 전환'}
                    </button>
                    <button
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-lg text-[#475569] hover:text-red-700"
                      title="삭제"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
};

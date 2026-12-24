import React, { useEffect, useRef, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  Download,
  FileArchive,
  FileAudio,
  FileCode,
  FileText,
  Flag,
  FolderCog,
  Heart,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import {
  addDownloadComment,
  DEFAULT_DOWNLOAD_CATEGORIES,
  deleteDownloadComment,
  deleteDownloadItemFromFirestore,
  fetchDownloadCategories,
  fetchDownloadComments,
  fetchDownloadItems,
  formatBytes,
  getFileExtension,
  hashDownloadCode,
  incrementDownloadCounter,
  incrementDownloadLike,
  MAX_DOWNLOAD_BYTES,
  MAX_DOWNLOAD_CATEGORIES,
  saveDownloadCategories,
  triggerBrowserFileDownload,
  updateDownloadItemCode,
  uploadDownloadItemToFirestore,
  validateDownloadFile,
  type DownloadCommentRecord,
  type DownloadItemRecord,
} from '../lib/downloads';
import { db } from '../lib/firebase';
import { compressImageToDataUrl } from '../lib/imageUpload';

interface DownloadsModuleProps {
  userId: string;
  userName: string;
  isSignedIn: boolean;
  isAdmin?: boolean;
  adminToken?: string | null;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

function getFileIcon(fileName: string, mimeType: string) {
  const ext = getFileExtension(fileName);
  if (mimeType.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
    return ImageIcon;
  }
  if (mimeType.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv'].includes(ext)) {
    return Video;
  }
  if (mimeType.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(ext)) {
    return FileAudio;
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'mcpack', 'mcaddon', 'mcworld'].includes(ext)) {
    return FileArchive;
  }
  if (['pdf', 'txt', 'md', 'doc', 'docx', 'hwp', 'ppt', 'pptx', 'xls', 'xlsx', 'csv'].includes(ext)) {
    return FileText;
  }
  if (['html', 'htm', 'js', 'ts', 'json', 'css', 'py', 'java'].includes(ext)) {
    return FileCode;
  }
  return Package;
}

function formatError(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'permission-denied') {
    return '권한이 없습니다. 로그인 및 이메일 인증 상태를 확인해 주세요.';
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export const DownloadsModule: React.FC<DownloadsModuleProps> = ({
  userId,
  userName,
  isSignedIn,
  isAdmin = false,
  onOpenAuth,
  onNotify,
}) => {
  const [items, setItems] = useState<DownloadItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<string[]>([...DEFAULT_DOWNLOAD_CATEGORIES]);
  const [category, setCategory] = useState<string>('전체');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<DownloadItemRecord | null>(null);
  const [comments, setComments] = useState<Record<string, DownloadCommentRecord[]>>({});
  const [commentsLoading, setCommentsLoading] = useState(false);

  const [codeInput, setCodeInput] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [newCode, setNewCode] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Admin category management
  const [showCategoriesPanel, setShowCategoriesPanel] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [savingCategories, setSavingCategories] = useState(false);

  // Upload form state
  const [showUpload, setShowUpload] = useState(false);
  const [upFile, setUpFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [upName, setUpName] = useState('');
  const [upCategory, setUpCategory] = useState<string>(DEFAULT_DOWNLOAD_CATEGORIES[0]);
  const [upDesc, setUpDesc] = useState('');
  const [upVersion, setUpVersion] = useState('1.0.0');
  const [upMode, setUpMode] = useState<'free' | 'code'>('free');
  const [upCode, setUpCode] = useState('');
  const [upPreview, setUpPreview] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [fetchedCats, fetchedItems] = await Promise.all([
        fetchDownloadCategories(),
        fetchDownloadItems(isAdmin),
      ]);
      setCategories(fetchedCats);
      setUpCategory((prev) => (fetchedCats.includes(prev) ? prev : fetchedCats[0]));
      setCategory((prev) => (prev === '전체' || fetchedCats.includes(prev) ? prev : '전체'));
      setItems(fetchedItems);
      setSelected((prev) => (prev ? fetchedItems.find((x) => x.id === prev.id) || null : null));
    } catch (err) {
      onNotify(formatError(err, '다운로드 목록을 불러오지 못했습니다.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [isAdmin]);

  useEffect(() => {
    if (!selected) return;
    setConfirmDeleteId(null);
    setCodeInput('');
    setNewCode('');
    let cancelled = false;
    setCommentsLoading(true);
    fetchDownloadComments(selected.id)
      .then((list) => {
        if (!cancelled) {
          setComments((prev) => ({ ...prev, [selected.id]: list }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCommentsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected?.id]);

  const handleSelectFile = (file: File | null) => {
    if (!file) return;
    const error = validateDownloadFile(file);
    if (error) {
      onNotify(error);
      return;
    }
    setUpFile(file);
    if (!upName.trim()) {
      const base = file.name.replace(/\.[^/.]+$/, '').slice(0, 80);
      setUpName(base || file.name.slice(0, 80));
    }
  };

  const handleSelectPreview = async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, {
        maxWidth: 800,
        maxHeight: 500,
      });
      setUpPreview(dataUrl);
    } catch (err) {
      onNotify(formatError(err, '미리보기 이미지를 처리하지 못했습니다.'));
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !isSignedIn) {
      onNotify('관리자만 카테고리를 추가할 수 있습니다.');
      return;
    }
    const trimmed = newCategoryName.trim().slice(0, 30);
    if (!trimmed) {
      onNotify('카테고리 이름을 입력해 주세요.');
      return;
    }
    if (categories.includes(trimmed)) {
      onNotify('이미 존재하는 카테고리입니다.');
      return;
    }
    if (categories.length >= MAX_DOWNLOAD_CATEGORIES) {
      onNotify(`카테고리는 최대 ${MAX_DOWNLOAD_CATEGORIES}개까지 등록할 수 있습니다.`);
      return;
    }
    setSavingCategories(true);
    try {
      const updated = await saveDownloadCategories([...categories, trimmed], userId);
      setCategories(updated);
      setNewCategoryName('');
      onNotify(`'${trimmed}' 카테고리를 추가했습니다.`);
    } catch (err) {
      onNotify(formatError(err, '카테고리 추가에 실패했습니다.'));
    } finally {
      setSavingCategories(false);
    }
  };

  const handleDeleteCategory = async (target: string) => {
    if (!isAdmin || !isSignedIn) {
      onNotify('관리자만 카테고리를 삭제할 수 있습니다.');
      return;
    }
    if (categories.length <= 1) {
      onNotify('최소 1개 이상의 카테고리는 남겨 두어야 합니다.');
      return;
    }
    setSavingCategories(true);
    try {
      const next = categories.filter((c) => c !== target);
      const updated = await saveDownloadCategories(next, userId);
      setCategories(updated);
      if (category === target) setCategory('전체');
      if (upCategory === target) setUpCategory(updated[0]);
      onNotify(`'${target}' 카테고리를 삭제했습니다.`);
    } catch (err) {
      onNotify(formatError(err, '카테고리 삭제에 실패했습니다.'));
    } finally {
      setSavingCategories(false);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (!upFile) {
      onNotify('업로드할 파일을 먼저 선택해 주세요.');
      return;
    }
    if (upMode === 'code' && !upCode.trim()) {
      onNotify('비밀코드 다운로드에는 코드를 입력해 주세요.');
      return;
    }
    setUploading(true);
    setUploadProgress(5);
    try {
      const created = await uploadDownloadItemToFirestore({
        file: upFile,
        name: upName,
        category: upCategory,
        description: upDesc,
        version: upVersion,
        mode: upMode,
        code: upCode,
        previewImage: upPreview,
        creatorId: userId,
        creatorName: userName,
        onProgress: setUploadProgress,
      });
      setItems((prev) => [created, ...prev]);
      setSelected(created);
      setShowUpload(false);
      setUpFile(null);
      setUpName('');
      setUpDesc('');
      setUpVersion('1.0.0');
      setUpMode('free');
      setUpCode('');
      setUpPreview('');
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (previewInputRef.current) previewInputRef.current.value = '';
      onNotify(`'${created.name}' 파일을 업로드했습니다.`);
    } catch (err) {
      onNotify(formatError(err, '파일 업로드에 실패했습니다.'));
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (item: DownloadItemRecord) => {
    if (item.mode === 'code') {
      const inputHash = await hashDownloadCode(codeInput);
      if (!codeInput.trim() || inputHash !== item.codeHash) {
        onNotify('비밀코드가 일치하지 않습니다.');
        return;
      }
    }
    setDownloadingId(item.id);
    try {
      await triggerBrowserFileDownload(item);
      setCodeInput('');
      if (isSignedIn) {
        incrementDownloadCounter(item.id).catch(() => {});
        const nextCount = item.downloads + 1;
        setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, downloads: nextCount } : x)));
        if (selected?.id === item.id) {
          setSelected({ ...item, downloads: nextCount });
        }
      }
      onNotify(`다운로드 시작: ${item.fileName}`);
    } catch (err) {
      onNotify(formatError(err, '파일 다운로드에 실패했습니다.'));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleLike = async (item: DownloadItemRecord) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await incrementDownloadLike(item.id);
      const nextLikes = item.likes + 1;
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, likes: nextLikes } : x)));
      if (selected?.id === item.id) {
        setSelected({ ...item, likes: nextLikes });
      }
    } catch (err) {
      onNotify(formatError(err, '좋아요 처리에 실패했습니다.'));
    }
  };

  const handleUpdateCode = async (item: DownloadItemRecord, mode: 'free' | 'code') => {
    try {
      if (mode === 'code' && !newCode.trim()) {
        onNotify('새 비밀코드를 입력해 주세요.');
        return;
      }
      const nextHash = await updateDownloadItemCode(item.id, mode, newCode);
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, mode, codeHash: nextHash } : x)),
      );
      if (selected?.id === item.id) {
        setSelected({ ...item, mode, codeHash: nextHash });
      }
      setNewCode('');
      onNotify(mode === 'free' ? '무료 다운로드로 전환했습니다.' : '비밀코드를 변경했습니다.');
    } catch (err) {
      onNotify(formatError(err, '다운로드 설정 변경에 실패했습니다.'));
    }
  };

  const handleDelete = async (item: DownloadItemRecord) => {
    try {
      await deleteDownloadItemFromFirestore(item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      if (selected?.id === item.id) setSelected(null);
      setConfirmDeleteId(null);
      onNotify(`'${item.name}' 파일을 삭제했습니다.`);
    } catch (err) {
      onNotify(formatError(err, '파일 삭제에 실패했습니다.'));
    }
  };

  const handleAddComment = async (item: DownloadItemRecord) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (!commentDraft.trim()) return;
    try {
      const added = await addDownloadComment(item.id, userId, userName, commentDraft);
      setComments((prev) => ({
        ...prev,
        [item.id]: [...(prev[item.id] || []), added],
      }));
      setCommentDraft('');
    } catch (err) {
      onNotify(formatError(err, '댓글 작성에 실패했습니다.'));
    }
  };

  const handleDeleteComment = async (itemId: string, commentId: string) => {
    try {
      await deleteDownloadComment(itemId, commentId);
      setComments((prev) => ({
        ...prev,
        [itemId]: (prev[itemId] || []).filter((c) => c.id !== commentId),
      }));
    } catch (err) {
      onNotify(formatError(err, '댓글 삭제에 실패했습니다.'));
    }
  };

  const handleReport = async (item: DownloadItemRecord) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await addDoc(collection(db, 'reports'), {
        targetType: 'download',
        targetId: item.id,
        reason: `다운로드 신고: ${item.name}`.slice(0, 300),
        reporterId: userId,
        status: 'open',
        createdAt: serverTimestamp(),
      });
      onNotify('신고가 접수되었습니다.');
    } catch (err) {
      onNotify(formatError(err, '신고 접수에 실패했습니다.'));
    }
  };

  const filtered = items.filter((item) => {
    if (category !== '전체' && item.category !== category) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.fileName.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  });

  const canManageSelected = selected ? isAdmin || selected.creatorId === userId : false;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">다운로드 센터</h1>
          <p className="text-sm text-[#475569]">
            파일을 직접 올려 공유하고 바로 다운로드할 수 있습니다 (최대 {formatBytes(MAX_DOWNLOAD_BYTES)}).
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowCategoriesPanel((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
                showCategoriesPanel
                  ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5]'
                  : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]'
              }`}
            >
              <FolderCog className="h-3.5 w-3.5" />
              카테고리 관리
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!isSignedIn) {
                onOpenAuth();
                return;
              }
              setShowUpload((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#4338CA]"
          >
            <Plus className="h-4 w-4" />
            파일 업로드
          </button>
        </div>
      </div>

      {/* Admin Category Management Panel */}
      {isAdmin && showCategoriesPanel && (
        <div className="rounded-xl border border-[#CBD5E1] bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">카테고리 관리 (관리자 전용)</h2>
              <p className="text-xs text-[#64748B]">
                추가하거나 삭제한 카테고리는 모든 사용자에게 바로 반영됩니다 ({categories.length}/{MAX_DOWNLOAD_CATEGORIES}).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCategoriesPanel(false)}
              className="rounded-md p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              aria-label="카테고리 관리 닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form onSubmit={handleAddCategory} className="mb-3 flex gap-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              maxLength={30}
              placeholder="새 카테고리 이름 (예: 사운드, 폰트, 과제 자료)"
              className="flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#4F46E5] focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingCategories || !newCategoryName.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#4338CA] disabled:opacity-50"
            >
              {savingCategories ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              추가
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <span
                key={cat}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-medium text-[#334155]"
              >
                {cat}
                <button
                  type="button"
                  disabled={savingCategories || categories.length <= 1}
                  onClick={() => handleDeleteCategory(cat)}
                  className="rounded p-0.5 text-[#64748B] transition hover:bg-[#FEE2E2] hover:text-[#DC2626] disabled:opacity-40"
                  title={`${cat} 카테고리 삭제`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Direct File Upload Form */}
      {showUpload && (
        <form onSubmit={handleUpload} className="space-y-4 rounded-xl border border-[#CBD5E1] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F172A]">새 파일 업로드</h2>
            <button
              type="button"
              onClick={() => setShowUpload(false)}
              className="rounded-md p-1 text-[#64748B] hover:bg-[#F1F5F9]"
              aria-label="업로드 창 닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Drag & Drop File Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0] || null;
              handleSelectFile(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
              isDragging
                ? 'border-[#4F46E5] bg-[#EEF2FF]'
                : upFile
                ? 'border-[#4F46E5]/50 bg-[#F8FAFC]'
                : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#4F46E5]/60 hover:bg-[#EEF2FF]/40'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
            />
            {upFile ? (
              <div className="flex w-full max-w-md items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-left">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
                    {React.createElement(getFileIcon(upFile.name, upFile.type), { className: 'h-4 w-4' })}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#0F172A]">{upFile.name}</div>
                    <div className="text-xs text-[#64748B]">{formatBytes(upFile.size)}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setUpFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="rounded-md p-1 text-[#64748B] hover:bg-[#FEE2E2] hover:text-[#DC2626]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#EEF2FF] text-[#4F46E5]">
                  <Upload className="h-5 w-5" />
                </div>
                <div className="text-sm font-semibold text-[#0F172A]">클릭하거나 파일을 여기에 끌어다 놓으세요</div>
                <div className="mt-1 text-xs text-[#64748B]">
                  ZIP, PDF, 이미지, 문서, 음악, 영상, mcpack 등 · 최대 {formatBytes(MAX_DOWNLOAD_BYTES)} (실행 파일 차단)
                </div>
              </>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#334155]">표시 이름</span>
              <input
                type="text"
                value={upName}
                onChange={(e) => setUpName(e.target.value)}
                maxLength={80}
                placeholder="파일을 선택하면 자동 입력됩니다"
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#334155]">카테고리</span>
              <select
                value={upCategory}
                onChange={(e) => setUpCategory(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#334155]">버전</span>
              <input
                type="text"
                value={upVersion}
                onChange={(e) => setUpVersion(e.target.value)}
                maxLength={24}
                placeholder="1.0.0"
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#334155]">다운로드 방식</span>
              <select
                value={upMode}
                onChange={(e) => setUpMode(e.target.value === 'code' ? 'code' : 'free')}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
              >
                <option value="free">무료 다운로드 (누구나 가능)</option>
                <option value="code">비밀코드 다운로드</option>
              </select>
            </label>
          </div>

          {upMode === 'code' && (
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#334155]">비밀코드 설정</span>
              <input
                type="text"
                value={upCode}
                onChange={(e) => setUpCode(e.target.value)}
                maxLength={40}
                placeholder="다운로드할 때 입력할 비밀코드"
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#334155]">설명 (선택)</span>
            <textarea
              value={upDesc}
              onChange={(e) => setUpDesc(e.target.value)}
              rows={2}
              maxLength={1000}
              placeholder="파일 내용이나 사용 방법을 간단히 적어주세요"
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
            />
          </label>

          {/* Optional Thumbnail Preview Picker */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <div className="flex items-center gap-3">
              {upPreview ? (
                <SafeImage src={upPreview} alt="미리보기" className="h-12 w-16 rounded-md border border-[#E2E8F0] object-cover" />
              ) : (
                <div className="flex h-12 w-16 items-center justify-center rounded-md border border-dashed border-[#CBD5E1] bg-white text-[#94A3B8]">
                  <ImageIcon className="h-4 w-4" />
                </div>
              )}
              <div>
                <div className="text-xs font-semibold text-[#334155]">미리보기 이미지 (선택)</div>
                <div className="text-[11px] text-[#64748B]">카드에 표시할 썸네일 이미지</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={previewInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleSelectPreview(e.target.files?.[0] || null)}
              />
              <button
                type="button"
                onClick={() => previewInputRef.current?.click()}
                className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9]"
              >
                이미지 선택
              </button>
              {upPreview && (
                <button
                  type="button"
                  onClick={() => {
                    setUpPreview('');
                    if (previewInputRef.current) previewInputRef.current.value = '';
                  }}
                  className="rounded-lg border border-[#FECACA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                >
                  제거
                </button>
              )}
            </div>
          </div>

          {uploading && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-medium text-[#4F46E5]">
                <span>파일 업로드 중...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                <div
                  className="h-full bg-[#4F46E5] transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => setShowUpload(false)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={uploading || !upFile}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-5 py-2 text-xs font-semibold text-white hover:bg-[#4338CA] disabled:opacity-50"
            >
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              업로드하기
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Filter */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {['전체', ...categories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                category === cat
                  ? 'bg-[#4F46E5] text-white'
                  : 'border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <div className="relative w-full md:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="파일명·카테고리 검색"
            className="w-full rounded-lg border border-[#CBD5E1] bg-white py-2 pl-9 pr-3 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#4F46E5] focus:outline-none"
          />
        </div>
      </div>

      {/* Main Grid + Detail Sidebar */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_340px]">
        <div>
          {loading ? (
            <div className="flex items-center justify-center rounded-xl border border-[#E2E8F0] bg-white py-16 text-sm text-[#64748B]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#4F46E5]" />
              목록을 불러오는 중입니다...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white py-16 text-center">
              <Package className="mb-2 h-8 w-8 text-[#94A3B8]" />
              <div className="text-sm font-semibold text-[#334155]">등록된 파일이 없습니다</div>
              <p className="mt-1 text-xs text-[#64748B]">
                오른쪽 위 ‘파일 업로드’ 버튼으로 첫 파일을 올려보세요.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((item) => {
                const Icon = getFileIcon(item.fileName, item.mimeType);
                const isSelected = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelected(item)}
                    className={`flex flex-col overflow-hidden rounded-xl border bg-white text-left transition ${
                      isSelected
                        ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/15'
                        : 'border-[#E2E8F0] hover:border-[#CBD5E1] hover:shadow-sm'
                    }`}
                  >
                    <div className="relative h-32 w-full bg-[#F8FAFC]">
                      {item.previewImage ? (
                        <SafeImage src={item.previewImage} alt={item.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#EEF2FF]/60 text-[#4F46E5]">
                          <Icon className="h-8 w-8" />
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#4338CA]">
                            {getFileExtension(item.fileName) || 'FILE'}
                          </span>
                        </div>
                      )}
                      {item.mode === 'code' && (
                        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-[#0F172A]/80 px-2 py-0.5 text-[10px] font-semibold text-white">
                          <Lock className="h-3 w-3" />
                          코드 필요
                        </span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate rounded bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-semibold text-[#475569]">
                          {item.category}
                        </span>
                        <span className="shrink-0 text-[10px] font-medium text-[#64748B]">
                          {formatBytes(item.sizeBytes)}
                        </span>
                      </div>
                      <h3 className="line-clamp-1 text-sm font-bold text-[#0F172A]">{item.name}</h3>
                      <p className="line-clamp-1 text-xs text-[#64748B]">{item.fileName}</p>
                      <div className="mt-auto flex items-center justify-between pt-2 text-[11px] text-[#64748B]">
                        <span className="truncate">{item.creatorName}</span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="inline-flex items-center gap-0.5">
                            <Download className="h-3 w-3" />
                            {item.downloads}
                          </span>
                          <span className="inline-flex items-center gap-0.5">
                            <Heart className="h-3 w-3" />
                            {item.likes}
                          </span>
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Detail Sidebar */}
        <aside className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          {!selected ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center text-[#64748B]">
              <Download className="mb-2 h-7 w-7 text-[#94A3B8]" />
              <div className="text-sm font-semibold text-[#334155]">파일을 선택해 주세요</div>
              <p className="mt-1 text-xs">상세 정보와 다운로드, 댓글을 볼 수 있습니다.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {selected.previewImage ? (
                <SafeImage
                  src={selected.previewImage}
                  alt={selected.name}
                  className="h-40 w-full rounded-lg border border-[#E2E8F0] object-cover"
                />
              ) : (
                <div className="flex h-28 w-full items-center justify-center rounded-lg bg-[#EEF2FF]/70 text-[#4F46E5]">
                  {React.createElement(getFileIcon(selected.fileName, selected.mimeType), { className: 'h-10 w-10' })}
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-semibold text-[#4F46E5]">
                    {selected.category}
                  </span>
                  <span className="rounded bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                    v{selected.version}
                  </span>
                </div>
                <h2 className="mt-1.5 text-base font-bold text-[#0F172A]">{selected.name}</h2>
                <p className="mt-0.5 break-all text-xs text-[#64748B]">
                  {selected.fileName} · {formatBytes(selected.sizeBytes)}
                </p>
                {selected.description && (
                  <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[#334155]">
                    {selected.description}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-center text-xs">
                <div>
                  <div className="text-[10px] text-[#64748B]">업로더</div>
                  <div className="truncate font-semibold text-[#0F172A]">{selected.creatorName}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#64748B]">다운로드</div>
                  <div className="font-semibold text-[#0F172A]">{selected.downloads}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#64748B]">좋아요</div>
                  <div className="font-semibold text-[#0F172A]">{selected.likes}</div>
                </div>
              </div>

              {/* Code input if locked */}
              {selected.mode === 'code' && (
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1 text-xs font-semibold text-[#334155]">
                    <KeyRound className="h-3.5 w-3.5 text-[#4F46E5]" />
                    비밀코드 입력
                  </label>
                  <input
                    type="text"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="공유받은 비밀코드"
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#4F46E5] focus:outline-none"
                  />
                </div>
              )}

              {/* Primary Download & Secondary Actions */}
              <button
                type="button"
                disabled={downloadingId === selected.id}
                onClick={() => handleDownload(selected)}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#4338CA] disabled:opacity-60"
              >
                {downloadingId === selected.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {downloadingId === selected.id ? '파일 준비 중...' : '파일 다운로드'}
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleLike(selected)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                >
                  <Heart className="h-3.5 w-3.5" />
                  좋아요
                </button>
                <button
                  type="button"
                  onClick={() => handleReport(selected)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#64748B] hover:bg-[#F8FAFC]"
                >
                  <Flag className="h-3.5 w-3.5" />
                  신고
                </button>
              </div>

              {/* Creator / Admin Management */}
              {canManageSelected && (
                <div className="space-y-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <div className="text-[11px] font-bold text-[#334155]">파일 관리</div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newCode}
                      onChange={(e) => setNewCode(e.target.value)}
                      maxLength={40}
                      placeholder="새 비밀코드"
                      className="min-w-0 flex-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs focus:border-[#4F46E5] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdateCode(selected, 'code')}
                      className="shrink-0 rounded-md bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1E293B]"
                    >
                      코드 설정
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {selected.mode === 'code' ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateCode(selected, 'free')}
                        className="rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9]"
                      >
                        무료로 전환
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#64748B]">현재 무료 공개 중</span>
                    )}
                    {confirmDeleteId === selected.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDelete(selected)}
                          className="rounded-md bg-[#DC2626] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#B91C1C]"
                        >
                          삭제 확인
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md border border-[#CBD5E1] bg-white px-2 py-1.5 text-[11px] text-[#475569]"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selected.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#FECACA] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3 w-3" />
                        삭제
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Comments */}
              <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
                <div className="text-xs font-bold text-[#0F172A]">
                  댓글 ({(comments[selected.id] || []).length})
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddComment(selected);
                      }
                    }}
                    maxLength={500}
                    placeholder="댓글을 입력하세요"
                    className="min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs focus:border-[#4F46E5] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddComment(selected)}
                    className="shrink-0 rounded-lg bg-[#4F46E5] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4338CA]"
                  >
                    등록
                  </button>
                </div>
                {commentsLoading ? (
                  <div className="py-3 text-center text-[11px] text-[#64748B]">댓글 불러오는 중...</div>
                ) : (comments[selected.id] || []).length === 0 ? (
                  <div className="py-2 text-center text-[11px] text-[#94A3B8]">아직 댓글이 없습니다.</div>
                ) : (
                  <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                    {(comments[selected.id] || []).map((c) => (
                      <div key={c.id} className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#0F172A]">{c.authorName}</span>
                          {(isAdmin || c.authorId === userId) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteComment(selected.id, c.id)}
                              className="text-[#94A3B8] hover:text-[#DC2626]"
                              title="댓글 삭제"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap text-[#334155]">{c.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  Download,
  FileText,
  Loader2,
  Mic,
  Play,
  Video,
  X,
} from 'lucide-react';
import {
  formatDuration,
  formatFileSize,
  loadChatFileUrl,
  type ChatAttachmentKind,
} from '../lib/chatMedia';

interface ChatAttachmentViewProps {
  fileId: string;
  name: string;
  kind: ChatAttachmentKind;
  mimeType: string;
  sizeBytes?: number;
  durationSec?: number;
}

export const ChatAttachmentView: React.FC<ChatAttachmentViewProps> = ({
  fileId,
  name,
  kind,
  mimeType,
  sizeBytes,
  durationSec,
}) => {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lightbox, setLightbox] = useState(false);

  const fetchUrl = async (): Promise<string | null> => {
    if (url) return url;
    setLoading(true);
    setError('');
    try {
      const loaded = await loadChatFileUrl(fileId, mimeType);
      setUrl(loaded);
      return loaded;
    } catch (err) {
      setError(err instanceof Error ? err.message : '첨부 파일을 불러오지 못했습니다.');
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setUrl(null);
    setError('');
    // Auto-load images and voice memos for seamless inline preview/playback.
    // Videos and arbitrary files load on click to conserve Firestore read quota.
    if (kind === 'image' || kind === 'voice') {
      fetchUrl().catch(() => {});
    }
  }, [fileId, kind, mimeType]);

  const handleDownload = async () => {
    const targetUrl = await fetchUrl();
    if (!targetUrl) return;
    const a = document.createElement('a');
    a.href = targetUrl;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (error) {
    return (
      <div className="mt-1.5 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#FFFFFF] border border-red-200 text-xs text-red-700">
        <span>{name}</span>
        <span>·</span>
        <span>{error}</span>
      </div>
    );
  }

  if (kind === 'image') {
    return (
      <>
        <div className="mt-2 inline-block max-w-full">
          {loading || !url ? (
            <div className="w-48 h-32 rounded-xl bg-[#FFFFFF] border border-[#E2E8F0] flex items-center justify-center gap-2 text-xs text-[#475569]">
              <Loader2 className="w-4 h-4 animate-spin text-[#4F46E5]" />
              이미지 불러오는 중...
            </div>
          ) : (
            <div className="group relative inline-block rounded-xl overflow-hidden border border-[#CBD5E1] bg-[#F4F6FA]">
              <button
                type="button"
                onClick={() => setLightbox(true)}
                className="block focus:outline-none"
                title="크게 보기"
              >
                <img
                  src={url}
                  alt={name}
                  className="max-h-64 max-w-[min(360px,72vw)] object-contain"
                />
              </button>
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#FFFFFF]/95 border-t border-[#E2E8F0] text-[11px] text-[#334155]">
                <span className="truncate max-w-[200px]">{name}</span>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 text-[#4F46E5] hover:text-[#4338CA] shrink-0"
                >
                  <Download className="w-3 h-3" />
                  저장
                </button>
              </div>
            </div>
          )}
        </div>

        {lightbox && url && (
          <div
            className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
            onClick={() => setLightbox(false)}
          >
            <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setLightbox(false)}
                className="self-end p-2 rounded-lg bg-[#0F1623] border border-[#23324B] text-white hover:bg-[#172033]"
                aria-label="닫기"
              >
                <X className="w-4 h-4" />
              </button>
              <img src={url} alt={name} className="max-h-[76vh] max-w-full rounded-xl object-contain" />
              <div className="flex items-center gap-3 text-xs text-[#CBD5E1]">
                <span>{name}</span>
                <span className="text-[#64748B]">{formatFileSize(sizeBytes)}</span>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#6366F1] text-white hover:bg-[#4F46E5]"
                >
                  <Download className="w-3.5 h-3.5" />
                  다운로드
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  if (kind === 'voice') {
    return (
      <div className="mt-2 max-w-sm bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-[#4F46E5] font-medium truncate">
            <Mic className="w-3.5 h-3.5 shrink-0" />
            음성 메시지
            {durationSec ? ` · ${formatDuration(durationSec)}` : ''}
          </span>
          <span className="text-[#64748B] tabular-nums shrink-0">{formatFileSize(sizeBytes)}</span>
        </div>
        {loading || !url ? (
          <div className="flex items-center gap-2 text-xs text-[#475569] py-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4F46E5]" />
            음성 불러오는 중...
          </div>
        ) : (
          <audio controls preload="metadata" src={url} className="w-full h-9" />
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 text-[11px] text-[#475569] hover:text-[#0F172A]"
          >
            <Download className="w-3 h-3" />
            음성 저장
          </button>
        </div>
      </div>
    );
  }

  if (kind === 'video') {
    return (
      <div className="mt-2 max-w-md bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-[#0F172A] truncate">
            <Video className="w-3.5 h-3.5 text-[#4F46E5] shrink-0" />
            <span className="truncate">{name}</span>
          </span>
          <span className="text-[#64748B] tabular-nums shrink-0">{formatFileSize(sizeBytes)}</span>
        </div>
        {url ? (
          <video controls preload="metadata" src={url} className="w-full max-h-64 rounded-lg bg-black" />
        ) : (
          <button
            type="button"
            onClick={fetchUrl}
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-xs text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-60"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4F46E5]" /> : <Play className="w-3.5 h-3.5 text-[#4F46E5]" />}
            {loading ? '동영상 불러오는 중...' : '동영상 불러오기 / 재생'}
          </button>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleDownload}
            disabled={loading}
            className="inline-flex items-center gap-1 text-[11px] text-[#4F46E5] hover:text-[#4338CA]"
          >
            <Download className="w-3 h-3" />
            다운로드
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2 inline-flex items-center gap-3 max-w-full bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl px-3.5 py-2.5">
      <FileText className="w-5 h-5 text-[#4F46E5] shrink-0" />
      <div className="min-w-0">
        <p className="text-xs font-medium text-[#0F172A] truncate max-w-[200px] sm:max-w-[260px]">{name}</p>
        <p className="text-[11px] text-[#64748B] tabular-nums">{formatFileSize(sizeBytes)}</p>
      </div>
      <button
        type="button"
        onClick={handleDownload}
        disabled={loading}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-xs text-[#4F46E5] hover:bg-[#E2E8F0] shrink-0 disabled:opacity-60"
      >
        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
        저장
      </button>
    </div>
  );
};

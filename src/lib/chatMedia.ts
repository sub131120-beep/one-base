import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';

export const MAX_CHAT_FILE_BYTES = 3_670_016; // 3.5 MiB binary
export const MAX_VOICE_SECONDS = 120;
const CHUNK_CHAR_SIZE = 280_000; // safely below 350,000 rule limit & 1 MiB doc cap
const MAX_CHUNKS = 20;

const BLOCKED_EXTENSIONS = ['.exe', '.bat', '.cmd', '.scr', '.vbs', '.ps1', '.msi', '.dll', '.sh'];

export type ChatAttachmentKind = 'image' | 'video' | 'file' | 'voice';

export interface UploadedChatFileMeta {
  id: string;
  name: string;
  kind: ChatAttachmentKind;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  durationSec?: number;
}

const blobUrlCache = new Map<string, string>();
const inFlightLoads = new Map<string, Promise<string>>();

export function detectAttachmentKind(mimeType: string, fileName: string): ChatAttachmentKind {
  const lowerMime = mimeType.toLowerCase();
  const lowerName = fileName.toLowerCase();
  if (lowerMime.includes('svg') || lowerName.endsWith('.svg')) {
    return 'file';
  }
  if (lowerMime.startsWith('image/')) return 'image';
  if (lowerMime.startsWith('video/')) return 'video';
  if (lowerMime.startsWith('audio/')) return 'voice';
  return 'file';
}

export function validateChatFileName(fileName: string): { ok: boolean; reason?: string } {
  const lower = fileName.toLowerCase();
  if (BLOCKED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return { ok: false, reason: '보안상 실행 가능한 위험 파일(.exe, .bat, .sh 등)은 업로드할 수 없습니다.' };
  }
  return { ok: true };
}

export function sanitizeFileName(raw: string): string {
  const cleaned = raw.trim().replace(/[\r\n]/g, '') || 'file';
  if (cleaned.length <= 115) return cleaned;
  const dot = cleaned.lastIndexOf('.');
  if (dot > 0 && cleaned.length - dot <= 12) {
    const ext = cleaned.slice(dot);
    return `${cleaned.slice(0, 115 - ext.length)}${ext}`;
  }
  return cleaned.slice(0, 115);
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '0:00';
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function pickVoiceMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

export function voiceExtensionForMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('mp4')) return 'm4a';
  if (m.includes('ogg')) return 'ogg';
  return 'webm';
}

function normalizeMime(mime: string): string {
  const base = (mime || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  return (base || 'application/octet-stream').slice(0, 95);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('파일 데이터를 읽는 데 실패했습니다.'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

async function compressImageIfNeeded(blob: Blob, mimeType: string): Promise<{ blob: Blob; mimeType: string }> {
  const isCompressible =
    (mimeType === 'image/jpeg' || mimeType === 'image/png' || mimeType === 'image/webp') &&
    blob.size > 700_000;
  if (!isCompressible) return { blob, mimeType };

  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve({ blob, mimeType });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (out) => {
            URL.revokeObjectURL(url);
            if (out && out.size < blob.size) {
              resolve({ blob: out, mimeType: 'image/webp' });
            } else {
              resolve({ blob, mimeType });
            }
          },
          'image/webp',
          0.82,
        );
      } catch {
        URL.revokeObjectURL(url);
        resolve({ blob, mimeType });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ blob, mimeType });
    };
    img.src = url;
  });
}

function makeSafeId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)
      : `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${raw}`;
}

export async function uploadChatFileToFirestore(params: {
  channelId: string;
  ownerId: string;
  blob: Blob;
  name: string;
  mimeType: string;
  kind?: ChatAttachmentKind;
  durationSec?: number;
  onProgress?: (done: number, total: number) => void;
}): Promise<UploadedChatFileMeta> {
  const safeName = sanitizeFileName(params.name);
  const nameCheck = validateChatFileName(safeName);
  if (!nameCheck.ok) {
    throw new Error(nameCheck.reason || '허용되지 않는 파일 형식입니다.');
  }

  let workingBlob = params.blob;
  let workingMime = normalizeMime(params.mimeType);
  const kind = params.kind || detectAttachmentKind(workingMime, safeName);

  if (kind === 'image') {
    const compressed = await compressImageIfNeeded(workingBlob, workingMime);
    workingBlob = compressed.blob;
    workingMime = normalizeMime(compressed.mimeType);
  }

  if (workingBlob.size <= 0) {
    throw new Error('빈 파일은 업로드할 수 없습니다.');
  }
  if (workingBlob.size > MAX_CHAT_FILE_BYTES) {
    throw new Error(`첨부 파일은 최대 ${formatFileSize(MAX_CHAT_FILE_BYTES)}까지 업로드할 수 있습니다.`);
  }

  const base64 = await blobToBase64(workingBlob);
  const chunks: string[] = [];
  for (let offset = 0; offset < base64.length; offset += CHUNK_CHAR_SIZE) {
    chunks.push(base64.slice(offset, offset + CHUNK_CHAR_SIZE));
  }
  if (chunks.length === 0 || chunks.length > MAX_CHUNKS) {
    throw new Error('파일 크기가 허용 한도를 초과했습니다.');
  }

  const fileId = makeSafeId('cf');
  const fileRef = doc(db, 'chatFiles', fileId);

  const metaPayload: Record<string, unknown> = {
    channelId: params.channelId,
    ownerId: params.ownerId,
    name: safeName,
    mimeType: workingMime,
    kind,
    sizeBytes: workingBlob.size,
    chunkCount: chunks.length,
    createdAt: serverTimestamp(),
  };
  if (typeof params.durationSec === 'number' && Number.isFinite(params.durationSec)) {
    metaPayload.durationSec = Math.min(180, Math.max(0, Math.round(params.durationSec)));
  }

  await setDoc(fileRef, metaPayload);

  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const chunkRef = doc(db, 'chatFiles', fileId, 'chunks', `c-${i}`);
      await setDoc(chunkRef, {
        fileId,
        ownerId: params.ownerId,
        index: i,
        data: chunks[i],
        createdAt: serverTimestamp(),
      });
      params.onProgress?.(i + 1, chunks.length);
    }
  } catch (err) {
    // Best-effort cleanup of partially written file metadata/chunks
    await deleteChatFileFromFirestore(fileId, chunks.length).catch(() => {});
    throw err;
  }

  // Pre-warm local object URL cache so sender sees image/audio instantly without re-downloading
  try {
    const url = URL.createObjectURL(workingBlob);
    blobUrlCache.set(fileId, url);
  } catch {
    // ignore cache error
  }

  return {
    id: fileId,
    name: safeName,
    kind,
    mimeType: workingMime,
    sizeBytes: workingBlob.size,
    chunkCount: chunks.length,
    durationSec: typeof params.durationSec === 'number' ? Math.round(params.durationSec) : undefined,
  };
}

export async function loadChatFileUrl(fileId: string, mimeType: string): Promise<string> {
  const cached = blobUrlCache.get(fileId);
  if (cached) return cached;

  const existingPromise = inFlightLoads.get(fileId);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const q = query(collection(db, 'chatFiles', fileId, 'chunks'), orderBy('index', 'asc'));
    const snap = await getDocs(q);
    if (snap.empty) {
      throw new Error('첨부 파일 데이터를 찾을 수 없습니다.');
    }
    const base64 = snap.docs.map((d) => String(d.data().data || '')).join('');
    const blob = base64ToBlob(base64, mimeType);
    const url = URL.createObjectURL(blob);
    blobUrlCache.set(fileId, url);
    return url;
  })();

  inFlightLoads.set(fileId, task);
  try {
    return await task;
  } finally {
    inFlightLoads.delete(fileId);
  }
}

export async function deleteChatFileFromFirestore(fileId: string, chunkCount?: number): Promise<void> {
  const cached = blobUrlCache.get(fileId);
  if (cached) {
    URL.revokeObjectURL(cached);
    blobUrlCache.delete(fileId);
  }
  if (chunkCount && chunkCount > 0) {
    for (let i = 0; i < chunkCount; i += 1) {
      await deleteDoc(doc(db, 'chatFiles', fileId, 'chunks', `c-${i}`)).catch(() => {});
    }
  } else {
    const snap = await getDocs(collection(db, 'chatFiles', fileId, 'chunks')).catch(() => null);
    if (snap) {
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
    }
  }
  await deleteDoc(doc(db, 'chatFiles', fileId)).catch(() => {});
}

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';

export const DOWNLOAD_CATEGORIES_DOC_ID = 'downloadCategories';
export const MAX_DOWNLOAD_BYTES = 20_971_520; // 20 MiB binary
export const DOWNLOAD_RAW_CHUNK_BYTES = 480_000; // multiple of 3 -> 640,000 base64 chars per chunk
export const DOWNLOAD_CHUNK_CHAR_SIZE = 640_000;
export const MAX_DOWNLOAD_CHUNKS = 50;
export const MAX_DOWNLOAD_CATEGORIES = 30;
const UPLOAD_CONCURRENCY = 3;

export const DEFAULT_DOWNLOAD_CATEGORIES: string[] = [
  '일반 파일',
  '사진',
  '동영상',
  '문서',
  '웹게임',
  '프로그램',
  'Minecraft 리소스팩',
  'Minecraft 행동팩',
];

const BLOCKED_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'scr',
  'vbs',
  'ps1',
  'msi',
  'dll',
  'sh',
  'com',
  'pif',
]);

export interface DownloadItemRecord {
  id: string;
  name: string;
  category: string;
  description: string;
  version: string;
  creatorId: string;
  creatorName: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  mode: 'free' | 'code';
  codeHash: string;
  previewImage: string;
  downloads: number;
  likes: number;
  active: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DownloadCommentRecord {
  id: string;
  itemId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAtMs: number;
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

function toMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot === -1 || dot === fileName.length - 1) return '';
  return fileName.slice(dot + 1).toLowerCase();
}

export function validateDownloadFile(file: File): string | null {
  const ext = getFileExtension(file.name);
  if (ext && BLOCKED_EXTENSIONS.has(ext)) {
    return `보안상 .${ext} 실행 파일은 업로드할 수 없습니다.`;
  }
  if (file.size <= 0) {
    return '비어 있는 파일은 업로드할 수 없습니다.';
  }
  if (file.size > MAX_DOWNLOAD_BYTES) {
    return `파일 크기는 최대 ${formatBytes(MAX_DOWNLOAD_BYTES)}까지 업로드할 수 있습니다.`;
  }
  return null;
}

export async function hashDownloadCode(code: string): Promise<string> {
  const normalized = code.trim();
  if (!normalized) return '';
  const data = new TextEncoder().encode(`attic-room-dl:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function uint8ToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, i + step);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function mapDownloadItemDoc(id: string, data: Record<string, unknown>): DownloadItemRecord {
  return {
    id,
    name: typeof data.name === 'string' ? data.name : '파일',
    category: typeof data.category === 'string' ? data.category : DEFAULT_DOWNLOAD_CATEGORIES[0],
    description: typeof data.description === 'string' ? data.description : '',
    version: typeof data.version === 'string' ? data.version : '1.0.0',
    creatorId: typeof data.creatorId === 'string' ? data.creatorId : '',
    creatorName: typeof data.creatorName === 'string' ? data.creatorName : '회원',
    fileName: typeof data.fileName === 'string' ? data.fileName : 'download',
    mimeType: typeof data.mimeType === 'string' ? data.mimeType : 'application/octet-stream',
    sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : 0,
    chunkCount: typeof data.chunkCount === 'number' ? data.chunkCount : 0,
    mode: data.mode === 'code' ? 'code' : 'free',
    codeHash: typeof data.codeHash === 'string' ? data.codeHash : '',
    previewImage: typeof data.previewImage === 'string' ? data.previewImage : '',
    downloads: typeof data.downloads === 'number' ? data.downloads : 0,
    likes: typeof data.likes === 'number' ? data.likes : 0,
    active: data.active !== false,
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

export async function fetchDownloadCategories(): Promise<string[]> {
  try {
    const snap = await getDoc(doc(db, 'siteConfig', DOWNLOAD_CATEGORIES_DOC_ID));
    if (!snap.exists()) return [...DEFAULT_DOWNLOAD_CATEGORIES];
    const data = snap.data();
    if (Array.isArray(data.categories)) {
      const cleaned = data.categories
        .filter((c): c is string => typeof c === 'string')
        .map((c) => c.trim().slice(0, 30))
        .filter((c) => c.length > 0);
      if (cleaned.length > 0) return Array.from(new Set(cleaned)).slice(0, MAX_DOWNLOAD_CATEGORIES);
    }
    return [...DEFAULT_DOWNLOAD_CATEGORIES];
  } catch {
    return [...DEFAULT_DOWNLOAD_CATEGORIES];
  }
}

export async function saveDownloadCategories(categories: string[], adminUid: string): Promise<string[]> {
  const cleaned = Array.from(
    new Set(categories.map((c) => c.trim().slice(0, 30)).filter((c) => c.length > 0)),
  ).slice(0, MAX_DOWNLOAD_CATEGORIES);
  if (cleaned.length === 0) {
    throw new Error('최소 1개 이상의 카테고리가 필요합니다.');
  }
  await setDoc(doc(db, 'siteConfig', DOWNLOAD_CATEGORIES_DOC_ID), {
    categories: cleaned,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  });
  return cleaned;
}

export async function fetchDownloadItems(isAdmin = false): Promise<DownloadItemRecord[]> {
  const colRef = collection(db, 'downloadItems');
  let snap;
  if (isAdmin) {
    try {
      snap = await getDocs(colRef);
    } catch {
      snap = await getDocs(query(colRef, where('active', '==', true)));
    }
  } else {
    snap = await getDocs(query(colRef, where('active', '==', true)));
  }
  const items = snap.docs.map((d) => mapDownloadItemDoc(d.id, d.data() as Record<string, unknown>));
  return items.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export interface UploadDownloadParams {
  file: File;
  name: string;
  category: string;
  description: string;
  version: string;
  mode: 'free' | 'code';
  code?: string;
  previewImage?: string;
  creatorId: string;
  creatorName: string;
  onProgress?: (percent: number) => void;
}

export async function uploadDownloadItemToFirestore(
  params: UploadDownloadParams,
): Promise<DownloadItemRecord> {
  const validationError = validateDownloadFile(params.file);
  if (validationError) throw new Error(validationError);

  const safeName = (params.name.trim() || params.file.name).slice(0, 80);
  const safeCategory = params.category.trim().slice(0, 40) || DEFAULT_DOWNLOAD_CATEGORIES[0];
  const safeDesc = params.description.trim().slice(0, 1000);
  const safeVersion = params.version.trim().slice(0, 24) || '1.0.0';
  const safeCreatorName = (params.creatorName.trim() || '회원').slice(0, 40);
  const safeFileName = params.file.name.trim().slice(0, 120) || 'file';
  const safeMimeType = (params.file.type || 'application/octet-stream').slice(0, 100);
  const safePreview =
    params.previewImage && /^data:image\/(webp|jpeg|png);base64,/.test(params.previewImage) && params.previewImage.length <= 350000
      ? params.previewImage
      : '';

  if (params.mode === 'code' && !(params.code || '').trim()) {
    throw new Error('비밀코드 다운로드에는 코드를 입력해 주세요.');
  }

  const codeHash = params.mode === 'code' ? await hashDownloadCode(params.code || '') : '';

  const rawBytes = new Uint8Array(await params.file.arrayBuffer());
  const chunkCount = Math.ceil(rawBytes.length / DOWNLOAD_RAW_CHUNK_BYTES);
  if (chunkCount <= 0 || chunkCount > MAX_DOWNLOAD_CHUNKS) {
    throw new Error('파일 크기가 분할 저장 한도를 초과했습니다.');
  }

  const itemId = makeId('dl');
  const itemRef = doc(db, 'downloadItems', itemId);
  const payload: Record<string, unknown> = {
    name: safeName,
    category: safeCategory,
    description: safeDesc,
    version: safeVersion,
    creatorId: params.creatorId,
    creatorName: safeCreatorName,
    fileName: safeFileName,
    mimeType: safeMimeType,
    sizeBytes: params.file.size,
    chunkCount,
    mode: params.mode,
    codeHash,
    previewImage: safePreview,
    downloads: 0,
    likes: 0,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(itemRef, payload);
  params.onProgress?.(5);

  const writtenChunkIds: string[] = [];
  let completed = 0;
  try {
    for (let start = 0; start < chunkCount; start += UPLOAD_CONCURRENCY) {
      const batchIndices: number[] = [];
      for (let i = start; i < Math.min(start + UPLOAD_CONCURRENCY, chunkCount); i++) {
        batchIndices.push(i);
      }
      await Promise.all(
        batchIndices.map(async (i) => {
          const offset = i * DOWNLOAD_RAW_CHUNK_BYTES;
          const slice = rawBytes.subarray(offset, Math.min(offset + DOWNLOAD_RAW_CHUNK_BYTES, rawBytes.length));
          const encoded = uint8ToBase64(slice);
          const chunkId = `chunk-${String(i).padStart(3, '0')}`;
          await setDoc(doc(db, 'downloadItems', itemId, 'chunks', chunkId), {
            itemId,
            ownerId: params.creatorId,
            index: i,
            data: encoded,
            createdAt: serverTimestamp(),
          });
          writtenChunkIds.push(chunkId);
          completed += 1;
          params.onProgress?.(5 + Math.round((completed / chunkCount) * 95));
        }),
      );
    }
  } catch (err) {
    // Clean up partial upload so broken items don't remain
    await Promise.allSettled([
      ...writtenChunkIds.map((cid) => deleteDoc(doc(db, 'downloadItems', itemId, 'chunks', cid))),
      deleteDoc(itemRef),
    ]);
    throw err;
  }

  const now = Date.now();
  return {
    id: itemId,
    name: safeName,
    category: safeCategory,
    description: safeDesc,
    version: safeVersion,
    creatorId: params.creatorId,
    creatorName: safeCreatorName,
    fileName: safeFileName,
    mimeType: safeMimeType,
    sizeBytes: params.file.size,
    chunkCount,
    mode: params.mode,
    codeHash,
    previewImage: safePreview,
    downloads: 0,
    likes: 0,
    active: true,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export async function triggerBrowserFileDownload(item: DownloadItemRecord): Promise<void> {
  const chunksSnap = await getDocs(
    query(collection(db, 'downloadItems', item.id, 'chunks'), orderBy('index', 'asc')),
  );
  if (chunksSnap.empty) {
    throw new Error('저장된 파일 데이터를 찾을 수 없습니다.');
  }
  const rawChunks = chunksSnap.docs
    .map((d) => {
      const data = d.data();
      return typeof data.data === 'string' ? data.data : '';
    })
    .filter((s) => s.length > 0);

  if (rawChunks.length === 0) {
    throw new Error('파일 데이터를 복원하지 못했습니다.');
  }

  // Decode each aligned chunk straight into a BlobPart to avoid giant string spikes on mobile
  const allAligned = rawChunks.slice(0, -1).every((s) => s.length % 4 === 0);
  const blobParts: BlobPart[] = allAligned
    ? rawChunks.map((s) => {
        const bytes = base64ToUint8(s);
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      })
    : [
        (() => {
          const bytes = base64ToUint8(rawChunks.join(''));
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        })(),
      ];

  const blob = new Blob(blobParts, {
    type: item.mimeType || 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = item.fileName || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}

export async function incrementDownloadCounter(itemId: string): Promise<void> {
  await updateDoc(doc(db, 'downloadItems', itemId), {
    downloads: increment(1),
    updatedAt: serverTimestamp(),
  });
}

export async function incrementDownloadLike(itemId: string): Promise<void> {
  await updateDoc(doc(db, 'downloadItems', itemId), {
    likes: increment(1),
    updatedAt: serverTimestamp(),
  });
}

export async function updateDownloadItemCode(
  itemId: string,
  newMode: 'free' | 'code',
  newCode?: string,
): Promise<string> {
  const codeHash = newMode === 'code' ? await hashDownloadCode(newCode || '') : '';
  if (newMode === 'code' && !codeHash) {
    throw new Error('새 비밀코드를 입력해 주세요.');
  }
  await updateDoc(doc(db, 'downloadItems', itemId), {
    mode: newMode,
    codeHash,
    updatedAt: serverTimestamp(),
  });
  return codeHash;
}

export async function deleteDownloadItemFromFirestore(itemId: string): Promise<void> {
  const [chunksSnap, commentsSnap] = await Promise.all([
    getDocs(collection(db, 'downloadItems', itemId, 'chunks')),
    getDocs(collection(db, 'downloadItems', itemId, 'comments')),
  ]);
  await Promise.allSettled([
    ...chunksSnap.docs.map((d) => deleteDoc(d.ref)),
    ...commentsSnap.docs.map((d) => deleteDoc(d.ref)),
  ]);
  await deleteDoc(doc(db, 'downloadItems', itemId));
}

export async function fetchDownloadComments(itemId: string): Promise<DownloadCommentRecord[]> {
  const snap = await getDocs(
    query(collection(db, 'downloadItems', itemId, 'comments'), orderBy('createdAt', 'asc')),
  );
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      itemId: typeof data.itemId === 'string' ? data.itemId : itemId,
      authorId: typeof data.authorId === 'string' ? data.authorId : '',
      authorName: typeof data.authorName === 'string' ? data.authorName : '회원',
      text: typeof data.text === 'string' ? data.text : '',
      createdAtMs: toMs(data.createdAt),
    };
  });
}

export async function addDownloadComment(
  itemId: string,
  authorId: string,
  authorName: string,
  text: string,
): Promise<DownloadCommentRecord> {
  const trimmed = text.trim().slice(0, 500);
  if (!trimmed) throw new Error('댓글 내용을 입력해 주세요.');
  const commentId = makeId('c');
  const safeAuthor = (authorName.trim() || '회원').slice(0, 40);
  await setDoc(doc(db, 'downloadItems', itemId, 'comments', commentId), {
    itemId,
    authorId,
    authorName: safeAuthor,
    text: trimmed,
    createdAt: serverTimestamp(),
  });
  return {
    id: commentId,
    itemId,
    authorId,
    authorName: safeAuthor,
    text: trimmed,
    createdAtMs: Date.now(),
  };
}

export async function deleteDownloadComment(itemId: string, commentId: string): Promise<void> {
  await deleteDoc(doc(db, 'downloadItems', itemId, 'comments', commentId));
}

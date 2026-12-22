import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';

export const MAX_IMAGE_DATA_CHARS = 280_000;
const MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10 MiB before compression

const ALLOWED_INPUT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export interface GameOverride {
  gameId: string;
  hidden: boolean;
  thumbnailData?: string;
}

export interface CompressOptions {
  maxWidth: number;
  maxHeight: number;
  maxChars?: number;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('이미지 파일을 불러오지 못했습니다.'));
    };
    img.src = url;
  });
}

function exportCanvas(canvas: HTMLCanvasElement, mime: string, quality: number): string {
  try {
    const out = canvas.toDataURL(mime, quality);
    if (out.startsWith(`data:${mime};base64,`)) return out;
  } catch {
    // fallback handled by caller
  }
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Validates and compresses a user-selected raster image into a compact
 * WebP (or JPEG fallback) data URL safe to store inside a Firestore document.
 * Blocks SVG to prevent script injection.
 */
export async function compressImageToDataUrl(file: File, options: CompressOptions): Promise<string> {
  const lowerName = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (mime.includes('svg') || lowerName.endsWith('.svg')) {
    throw new Error('보안상 SVG 이미지는 업로드할 수 없습니다. PNG, JPG, WebP 파일을 선택해 주세요.');
  }
  if (!ALLOWED_INPUT_TYPES.has(mime) && !/\.(png|jpe?g|webp|gif)$/i.test(lowerName)) {
    throw new Error('PNG, JPG, WebP, GIF 이미지 파일만 업로드할 수 있습니다.');
  }
  if (file.size <= 0) {
    throw new Error('빈 파일은 업로드할 수 없습니다.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('원본 이미지는 최대 10MB까지 선택할 수 있습니다.');
  }

  const maxChars = options.maxChars ?? MAX_IMAGE_DATA_CHARS;
  const img = await loadImageElement(file);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('브라우저에서 이미지를 처리할 수 없습니다.');
  }

  let scale = Math.min(1, options.maxWidth / img.naturalWidth, options.maxHeight / img.naturalHeight);
  const qualities = [0.84, 0.72, 0.58, 0.45];

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualities) {
      const dataUrl = exportCanvas(canvas, 'image/webp', q);
      if (dataUrl.length <= maxChars) {
        return dataUrl;
      }
    }
    scale *= 0.78;
  }

  throw new Error('이미지를 적정 크기로 줄이지 못했습니다. 더 작은 이미지를 선택해 주세요.');
}

// --- Game Overrides (hidden built-in games & custom thumbnails for any game) ---

let cachedGameOverrides: Record<string, GameOverride> = {};

export function getCachedGameOverrides(): Record<string, GameOverride> {
  return { ...cachedGameOverrides };
}

export async function fetchGameOverrides(): Promise<Record<string, GameOverride>> {
  try {
    const snap = await getDocs(
      query(collection(db, 'gameOverrides'), where('hidden', 'in', [true, false]), limit(50)),
    );
    const map: Record<string, GameOverride> = {};
    snap.docs.forEach((d) => {
      const v = d.data() as Partial<GameOverride>;
      map[d.id] = {
        gameId: d.id,
        hidden: Boolean(v.hidden),
        thumbnailData: typeof v.thumbnailData === 'string' && v.thumbnailData.startsWith('data:image/')
          ? v.thumbnailData
          : undefined,
      };
    });
    cachedGameOverrides = map;
    return { ...map };
  } catch (err) {
    console.error('fetchGameOverrides failed:', err);
    return { ...cachedGameOverrides };
  }
}

export async function saveGameOverrideThumbnail(
  gameId: string,
  thumbnailData: string,
  updatedBy: string,
  currentHidden = false,
): Promise<void> {
  await setDoc(doc(db, 'gameOverrides', gameId), {
    gameId,
    hidden: Boolean(currentHidden),
    thumbnailData,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  cachedGameOverrides = {
    ...cachedGameOverrides,
    [gameId]: { gameId, hidden: Boolean(currentHidden), thumbnailData },
  };
}

export async function setGameOverrideHidden(
  gameId: string,
  hidden: boolean,
  updatedBy: string,
  existingThumbnail?: string,
): Promise<void> {
  const payload: Record<string, unknown> = {
    gameId,
    hidden: Boolean(hidden),
    updatedBy,
    updatedAt: serverTimestamp(),
  };
  if (existingThumbnail && existingThumbnail.startsWith('data:image/')) {
    payload.thumbnailData = existingThumbnail;
  }
  await setDoc(doc(db, 'gameOverrides', gameId), payload);
  cachedGameOverrides = {
    ...cachedGameOverrides,
    [gameId]: {
      gameId,
      hidden: Boolean(hidden),
      thumbnailData: existingThumbnail,
    },
  };
}

export async function clearGameOverrideThumbnail(
  gameId: string,
  updatedBy: string,
  currentHidden = false,
): Promise<void> {
  if (!currentHidden) {
    await deleteDoc(doc(db, 'gameOverrides', gameId)).catch(() => {});
    const next = { ...cachedGameOverrides };
    delete next[gameId];
    cachedGameOverrides = next;
    return;
  }
  await setDoc(doc(db, 'gameOverrides', gameId), {
    gameId,
    hidden: true,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  cachedGameOverrides = {
    ...cachedGameOverrides,
    [gameId]: { gameId, hidden: true },
  };
}

export async function deleteGameOverride(gameId: string): Promise<void> {
  await deleteDoc(doc(db, 'gameOverrides', gameId)).catch(() => {});
  const next = { ...cachedGameOverrides };
  delete next[gameId];
  cachedGameOverrides = next;
}

// --- Personal Dashboard Hero Banner ---

function bannerCacheKey(userId: string): string {
  return `onebase_hero_banner_${userId}`;
}

export function getCachedUserBanner(userId: string): string | null {
  try {
    const val = localStorage.getItem(bannerCacheKey(userId));
    return val && val.startsWith('data:image/') ? val : null;
  } catch {
    return null;
  }
}

export async function fetchUserBanner(userId: string): Promise<string | null> {
  if (!userId || userId === 'guest') return null;
  try {
    const snap = await getDoc(doc(db, 'userBanners', userId));
    if (snap.exists()) {
      const data = snap.data()?.data;
      if (typeof data === 'string' && data.startsWith('data:image/')) {
        try {
          localStorage.setItem(bannerCacheKey(userId), data);
        } catch {
          // ignore storage quota
        }
        return data;
      }
    }
    try {
      localStorage.removeItem(bannerCacheKey(userId));
    } catch {
      // ignore
    }
    return null;
  } catch {
    return getCachedUserBanner(userId);
  }
}

export async function saveUserBanner(userId: string, dataUrl: string): Promise<void> {
  await setDoc(doc(db, 'userBanners', userId), {
    uid: userId,
    data: dataUrl,
    updatedAt: serverTimestamp(),
  });
  try {
    localStorage.setItem(bannerCacheKey(userId), dataUrl);
  } catch {
    // ignore storage quota
  }
}

export async function deleteUserBanner(userId: string): Promise<void> {
  await deleteDoc(doc(db, 'userBanners', userId));
  try {
    localStorage.removeItem(bannerCacheKey(userId));
  } catch {
    // ignore
  }
}

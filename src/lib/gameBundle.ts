import JSZip from 'jszip';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';

export const MAX_GAME_BYTES = 4_194_304; // 4 MiB assembled HTML payload limit
const CHUNK_CHAR_SIZE = 260_000;
export const MAX_GAME_CHUNKS = 20;

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  json: 'application/json',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  html: 'text/html',
  htm: 'text/html',
};

const htmlCache = new Map<string, string>();

function normalizePath(raw: string): string {
  const cleaned = raw.split('?')[0].split('#')[0].replace(/\\/g, '/').trim();
  const parts = cleaned.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/').toLowerCase();
}

function resolveRelative(baseDir: string, ref: string): string {
  if (/^(https?:|data:|blob:|mailto:|javascript:|#)/i.test(ref.trim())) return '';
  if (ref.trim().startsWith('/')) return normalizePath(ref.trim().slice(1));
  return normalizePath(baseDir ? `${baseDir}/${ref}` : ref);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

function getExt(path: string): string {
  const clean = path.split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx + 1).toLowerCase() : '';
}

function isSafeGameId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export interface PackedGameResult {
  html: string;
  sourceKind: 'single_html' | 'zip_bundle';
  fileName: string;
  sizeBytes: number;
  inlinedCount: number;
}

export async function packGameFile(file: File): Promise<PackedGameResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    const html = await file.text();
    const sizeBytes = new TextEncoder().encode(html).byteLength;
    if (sizeBytes < 1) throw new Error('빈 HTML 파일입니다.');
    if (sizeBytes > MAX_GAME_BYTES) {
      throw new Error('단일 HTML 게임 파일은 최대 4MB까지 업로드할 수 있습니다.');
    }
    return {
      html,
      sourceKind: 'single_html',
      fileName: file.name.slice(0, 120),
      sizeBytes,
      inlinedCount: 0,
    };
  }

  if (lower.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(file);
    const entries = new Map<string, JSZip.JSZipObject>();
    const htmlCandidates: string[] = [];

    zip.forEach((relativePath, entry) => {
      if (entry.dir) return;
      if (relativePath.includes('__MACOSX/')) return;
      const norm = normalizePath(relativePath);
      if (!norm) return;
      entries.set(norm, entry);
      if (norm.endsWith('.html') || norm.endsWith('.htm')) {
        htmlCandidates.push(norm);
      }
    });

    if (htmlCandidates.length === 0) {
      throw new Error('통합 ZIP 파일 안에 실행할 HTML 파일(index.html 등)이 없습니다.');
    }

    htmlCandidates.sort((a, b) => {
      const aIsIndex = a.endsWith('index.html') || a.endsWith('index.htm');
      const bIsIndex = b.endsWith('index.html') || b.endsWith('index.htm');
      if (aIsIndex !== bIsIndex) return aIsIndex ? -1 : 1;
      return a.split('/').length - b.split('/').length;
    });

    const entryPath = htmlCandidates[0];
    const entryDir = entryPath.includes('/') ? entryPath.slice(0, entryPath.lastIndexOf('/')) : '';
    let html = await entries.get(entryPath)!.async('text');
    let inlinedCount = 0;

    const getDataUri = async (normPath: string): Promise<string | null> => {
      const entry = entries.get(normPath);
      if (!entry) return null;
      const ext = getExt(normPath);
      const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
      const bytes = await entry.async('uint8array');
      inlinedCount += 1;
      return `data:${mime};base64,${bytesToBase64(bytes)}`;
    };

    const inlineCssUrls = async (cssText: string, cssDir: string): Promise<string> => {
      const urlRegex = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
      const matches = [...cssText.matchAll(urlRegex)];
      let nextCss = cssText;
      for (const m of matches) {
        const ref = m[2];
        const norm = resolveRelative(cssDir, ref);
        if (!norm || !entries.has(norm)) continue;
        const dataUri = await getDataUri(norm);
        if (dataUri) {
          nextCss = nextCss.replace(m[0], `url("${dataUri}")`);
        }
      }
      return nextCss;
    };

    // Inline <link rel="stylesheet" href="...">
    const linkRegex = /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>|<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["'][^>]*\/?>/gi;
    for (const m of [...html.matchAll(linkRegex)]) {
      const ref = m[1] || m[2];
      const norm = resolveRelative(entryDir, ref);
      const entry = norm ? entries.get(norm) : undefined;
      if (!entry) continue;
      const cssDir = norm.includes('/') ? norm.slice(0, norm.lastIndexOf('/')) : '';
      const rawCss = await entry.async('text');
      const inlinedCss = await inlineCssUrls(rawCss, cssDir);
      html = html.replace(m[0], `<style>${inlinedCss}</style>`);
      inlinedCount += 1;
    }

    // Inline <script src="..."></script>
    const scriptRegex = /<script\b([^>]*?)src=["']([^"']+)["']([^>]*)>\s*<\/script>/gi;
    for (const m of [...html.matchAll(scriptRegex)]) {
      const ref = m[2];
      const norm = resolveRelative(entryDir, ref);
      const entry = norm ? entries.get(norm) : undefined;
      if (!entry) continue;
      const rawJs = await entry.async('text');
      const safeJs = rawJs.replace(/<\/script>/gi, '<\\/script>');
      const attrs = `${m[1]} ${m[3]}`.replace(/\bsrc=["'][^"']*["']/gi, '').trim();
      html = html.replace(m[0], `<script ${attrs}>${safeJs}</script>`);
      inlinedCount += 1;
    }

    // Inline local src="..." (images, audio, etc.)
    const srcRegex = /\b(src|poster)=["']([^"']+)["']/gi;
    for (const m of [...html.matchAll(srcRegex)]) {
      const attr = m[1];
      const ref = m[2];
      const norm = resolveRelative(entryDir, ref);
      if (!norm || !entries.has(norm)) continue;
      const ext = getExt(norm);
      if (!MIME_BY_EXT[ext] || ext === 'html' || ext === 'htm') continue;
      const dataUri = await getDataUri(norm);
      if (dataUri) {
        html = html.replace(m[0], `${attr}="${dataUri}"`);
      }
    }

    const sizeBytes = new TextEncoder().encode(html).byteLength;
    if (sizeBytes > MAX_GAME_BYTES) {
      throw new Error(
        `통합된 게임 용량이 너무 큽니다 (${(sizeBytes / 1024 / 1024).toFixed(2)}MB). 최대 4MB까지 지원합니다.`,
      );
    }

    return {
      html,
      sourceKind: 'zip_bundle',
      fileName: file.name.slice(0, 120),
      sizeBytes,
      inlinedCount,
    };
  }

  throw new Error('단일 .html 파일 또는 여러 파일이 들어있는 .zip 통합 파일만 업로드할 수 있습니다.');
}

export async function uploadCustomGameToFirestore(params: {
  title: string;
  genre: '아케이드' | '퍼즐' | '레이싱' | '전략' | '사용자 제작';
  description: string;
  version: string;
  creatorId: string;
  creatorName: string;
  packed: PackedGameResult;
  onProgress?: (pct: number) => void;
}): Promise<string> {
  const base64 = utf8ToBase64(params.packed.html);
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += CHUNK_CHAR_SIZE) {
    chunks.push(base64.slice(i, i + CHUNK_CHAR_SIZE));
  }
  if (chunks.length === 0 || chunks.length > MAX_GAME_CHUNKS) {
    throw new Error('게임 파일 크기가 허용 한도를 초과했습니다.');
  }

  const gameRef = doc(collection(db, 'customGames'));
  const gameId = gameRef.id;
  if (!isSafeGameId(gameId)) throw new Error('유효하지 않은 게임 ID입니다.');

  await setDoc(gameRef, {
    title: params.title.trim().slice(0, 80),
    genre: params.genre,
    description: params.description.trim().slice(0, 400),
    version: (params.version.trim() || '1.0.0').slice(0, 24),
    creatorId: params.creatorId,
    creatorName: params.creatorName.trim().slice(0, 40) || '관리자',
    sourceKind: params.packed.sourceKind,
    fileName: params.packed.fileName.slice(0, 120),
    sizeBytes: params.packed.sizeBytes,
    chunkCount: chunks.length,
    plays: 0,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (let i = 0; i < chunks.length; i++) {
    const chunkId = String(i).padStart(3, '0');
    await setDoc(doc(db, 'customGames', gameId, 'chunks', chunkId), {
      gameId,
      ownerId: params.creatorId,
      index: i,
      data: chunks[i],
      createdAt: serverTimestamp(),
    });
    params.onProgress?.(Math.round(((i + 1) / chunks.length) * 100));
  }

  htmlCache.set(gameId, params.packed.html);
  return gameId;
}

export async function loadCustomGameHtml(gameId: string): Promise<string> {
  const cached = htmlCache.get(gameId);
  if (cached) return cached;

  const snap = await getDocs(
    query(collection(db, 'customGames', gameId, 'chunks'), orderBy('index', 'asc')),
  );
  if (snap.empty) {
    throw new Error('게임 파일 데이터를 찾을 수 없습니다.');
  }
  const b64 = snap.docs.map((d) => String((d.data() as { data?: string }).data || '')).join('');
  const html = base64ToUtf8(b64);
  htmlCache.set(gameId, html);
  return html;
}

export async function deleteCustomGameFromFirestore(gameId: string): Promise<void> {
  const snap = await getDocs(collection(db, 'customGames', gameId, 'chunks'));
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  if (!snap.empty) {
    await batch.commit();
  }
  await deleteDoc(doc(db, 'customGames', gameId));
  htmlCache.delete(gameId);
}

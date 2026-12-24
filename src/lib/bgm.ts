import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';

export const MAX_BGM_BYTES = 3_670_016; // 3.5 MiB
const BGM_CHUNK_CHAR_SIZE = 260_000;
const MAX_BGM_CHUNKS = 20;
export const SITE_BGM_DOC_ID = 'current';

export type BuiltinBgmPreset = 'attic_piano' | 'warm_pad';
export type BgmTrackSelection = 'custom' | BuiltinBgmPreset;

export interface SiteBgmMeta {
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
}

const ALLOWED_AUDIO_EXT = /\.(mp3|wav|ogg|m4a|webm|aac|flac)$/i;

let cachedCustomUrl: { key: string; url: string } | null = null;

function normalizeAudioMime(file: File): string {
  const base = (file.type || '').split(';')[0].trim().toLowerCase();
  if (base.startsWith('audio/')) return base.slice(0, 64);
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.flac')) return 'audio/flac';
  return '';
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('오디오 파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'audio/mpeg' });
}

export async function fetchSiteBgmMeta(): Promise<SiteBgmMeta | null> {
  try {
    const snap = await getDoc(doc(db, 'siteBgm', SITE_BGM_DOC_ID));
    if (!snap.exists()) return null;
    const d = snap.data() as Partial<SiteBgmMeta>;
    if (
      typeof d.title !== 'string' ||
      typeof d.mimeType !== 'string' ||
      typeof d.chunkCount !== 'number' ||
      d.chunkCount < 1
    ) {
      return null;
    }
    return {
      title: d.title,
      fileName: d.fileName || 'bgm.mp3',
      mimeType: d.mimeType,
      sizeBytes: typeof d.sizeBytes === 'number' ? d.sizeBytes : 0,
      chunkCount: d.chunkCount,
    };
  } catch {
    return null;
  }
}

export async function loadSiteBgmUrl(meta: SiteBgmMeta): Promise<string> {
  const cacheKey = `${meta.fileName}:${meta.sizeBytes}:${meta.chunkCount}`;
  if (cachedCustomUrl && cachedCustomUrl.key === cacheKey) {
    return cachedCustomUrl.url;
  }
  const snap = await getDocs(
    query(collection(db, 'siteBgm', SITE_BGM_DOC_ID, 'chunks'), orderBy('index', 'asc')),
  );
  if (snap.empty) {
    throw new Error('배경음악 데이터를 찾을 수 없습니다.');
  }
  const b64 = snap.docs.map((d) => String((d.data() as { data?: string }).data || '')).join('');
  const blob = base64ToBlob(b64, meta.mimeType);
  if (cachedCustomUrl) {
    URL.revokeObjectURL(cachedCustomUrl.url);
  }
  const url = URL.createObjectURL(blob);
  cachedCustomUrl = { key: cacheKey, url };
  return url;
}

async function clearExistingBgmChunks(): Promise<void> {
  const snap = await getDocs(collection(db, 'siteBgm', SITE_BGM_DOC_ID, 'chunks')).catch(() => null);
  if (!snap || snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

export async function uploadSiteBgmToFirestore(
  file: File,
  title: string,
  adminUid: string,
  onProgress?: (pct: number) => void,
): Promise<SiteBgmMeta> {
  const mimeType = normalizeAudioMime(file);
  if (!mimeType || (!file.type.startsWith('audio/') && !ALLOWED_AUDIO_EXT.test(file.name))) {
    throw new Error('MP3, WAV, OGG, M4A 등 오디오 파일만 업로드할 수 있습니다.');
  }
  if (file.size <= 0) {
    throw new Error('빈 오디오 파일은 업로드할 수 없습니다.');
  }
  if (file.size > MAX_BGM_BYTES) {
    throw new Error('배경음악 파일은 최대 3.5MB까지 업로드할 수 있습니다.');
  }

  const base64 = await fileToBase64(file);
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += BGM_CHUNK_CHAR_SIZE) {
    chunks.push(base64.slice(i, i + BGM_CHUNK_CHAR_SIZE));
  }
  if (chunks.length === 0 || chunks.length > MAX_BGM_CHUNKS) {
    throw new Error('오디오 파일 크기가 허용 한도를 초과했습니다.');
  }

  const cleanTitle = (title.trim() || file.name.replace(ALLOWED_AUDIO_EXT, '')).slice(0, 60) || '배경음악';
  const cleanFileName = file.name.slice(0, 120);

  await clearExistingBgmChunks().catch(() => {});

  await setDoc(doc(db, 'siteBgm', SITE_BGM_DOC_ID), {
    title: cleanTitle,
    fileName: cleanFileName,
    mimeType,
    sizeBytes: file.size,
    chunkCount: chunks.length,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  });

  for (let i = 0; i < chunks.length; i += 1) {
    const chunkId = String(i).padStart(3, '0');
    await setDoc(doc(db, 'siteBgm', SITE_BGM_DOC_ID, 'chunks', chunkId), {
      trackId: SITE_BGM_DOC_ID,
      ownerId: adminUid,
      index: i,
      data: chunks[i],
      createdAt: serverTimestamp(),
    });
    onProgress?.(Math.round(((i + 1) / chunks.length) * 100));
  }

  if (cachedCustomUrl) {
    URL.revokeObjectURL(cachedCustomUrl.url);
    cachedCustomUrl = null;
  }
  const url = URL.createObjectURL(file);
  cachedCustomUrl = { key: `${cleanFileName}:${file.size}:${chunks.length}`, url };

  return {
    title: cleanTitle,
    fileName: cleanFileName,
    mimeType,
    sizeBytes: file.size,
    chunkCount: chunks.length,
  };
}

export async function deleteSiteBgmFromFirestore(): Promise<void> {
  await clearExistingBgmChunks();
  await deleteDoc(doc(db, 'siteBgm', SITE_BGM_DOC_ID));
  if (cachedCustomUrl) {
    URL.revokeObjectURL(cachedCustomUrl.url);
    cachedCustomUrl = null;
  }
}

/**
 * Lightweight, royalty-free Web Audio API ambient generator for ATTIC ROOM.
 * Works instantly offline with zero external audio assets.
 */
export class AmbientBgmEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private timerId: number | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private volume = 0.35;
  private running = false;

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.45, this.ctx.currentTime, 0.08);
    }
  }

  async start(preset: BuiltinBgmPreset): Promise<boolean> {
    this.stop();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') {
      await ctx.close().catch(() => {});
      return false;
    }

    const master = ctx.createGain();
    master.gain.value = this.volume * 0.45;
    master.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = master;
    this.running = true;

    if (preset === 'attic_piano') {
      this.runAtticPianoLoop(ctx, master);
    } else {
      this.runWarmPadLoop(ctx, master);
    }
    return true;
  }

  private runAtticPianoLoop(ctx: AudioContext, dest: AudioNode) {
    // Cozy lo-fi progression: Cmaj7 - Am7 - Fmaj7 - G6
    const chords = [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 329.63],
    ];
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1150;
    filter.connect(dest);

    let step = 0;
    const playChord = () => {
      if (!this.running || !this.ctx) return;
      const chord = chords[step % chords.length];
      const now = ctx.currentTime;
      chord.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        const startAt = now + i * 0.24;
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(i === 0 ? 0.16 : 0.085, startAt + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 3.4);
        osc.connect(gain);
        gain.connect(filter);
        osc.start(startAt);
        osc.stop(startAt + 3.6);
      });
      // Soft high sparkle note on alternating chords
      if (step % 2 === 0) {
        const top = ctx.createOscillator();
        const tg = ctx.createGain();
        top.type = 'sine';
        top.frequency.value = chord[chord.length - 1] * 2;
        const ts = now + 1.45;
        tg.gain.setValueAtTime(0.0001, ts);
        tg.gain.exponentialRampToValueAtTime(0.05, ts + 0.06);
        tg.gain.exponentialRampToValueAtTime(0.0001, ts + 1.9);
        top.connect(tg);
        tg.connect(filter);
        top.start(ts);
        top.stop(ts + 2.0);
      }
      step += 1;
    };

    playChord();
    this.timerId = window.setInterval(playChord, 3800);
  }

  private runWarmPadLoop(ctx: AudioContext, dest: AudioNode) {
    // Gentle filtered rain-like noise bed
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i += 1) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 1.4;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 650;
    rainFilter.Q.value = 0.7;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.08;

    noise.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(dest);
    noise.start();
    this.noiseSource = noise;

    // Slow warm pad chords
    const chords = [
      [196.0, 246.94, 293.66],
      [164.81, 196.0, 246.94],
      [174.61, 220.0, 261.63],
      [196.0, 261.63, 329.63],
    ];
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 520;
    padFilter.connect(dest);

    let step = 0;
    const playPad = () => {
      if (!this.running || !this.ctx) return;
      const chord = chords[step % chords.length];
      const now = ctx.currentTime;
      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.11, now + 1.8);
        g.gain.linearRampToValueAtTime(0.0001, now + 6.4);
        osc.connect(g);
        g.connect(padFilter);
        osc.start(now);
        osc.stop(now + 6.6);
      });
      step += 1;
    };

    playPad();
    this.timerId = window.setInterval(playPad, 6000);
  }

  stop() {
    this.running = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.noiseSource) {
      try {
        this.noiseSource.stop();
      } catch {
        // ignore
      }
      this.noiseSource = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
  }
}

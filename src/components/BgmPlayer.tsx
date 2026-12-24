import React, { useEffect, useRef, useState } from 'react';
import {
  Music,
  Pause,
  Play,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AmbientBgmEngine,
  deleteSiteBgmFromFirestore,
  fetchSiteBgmMeta,
  loadSiteBgmUrl,
  uploadSiteBgmToFirestore,
  type BgmTrackSelection,
  type SiteBgmMeta,
} from '../lib/bgm';

interface BgmPlayerProps {
  userId: string;
  isAdmin: boolean;
  onNotify: (msg: string) => void;
}

const PREF_KEY = 'onebase_bgm_prefs_v1';

interface BgmPrefs {
  enabled: boolean;
  volume: number;
  track: BgmTrackSelection;
}

function loadPrefs(): BgmPrefs {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return { enabled: false, volume: 0.4, track: 'attic_piano' };
    const parsed = JSON.parse(raw) as Partial<BgmPrefs>;
    return {
      enabled: Boolean(parsed.enabled),
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.4,
      track:
        parsed.track === 'custom' || parsed.track === 'attic_piano' || parsed.track === 'warm_pad'
          ? parsed.track
          : 'attic_piano',
    };
  } catch {
    return { enabled: false, volume: 0.4, track: 'attic_piano' };
  }
}

function savePrefs(next: BgmPrefs) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

const TRACK_LABELS: Record<'attic_piano' | 'warm_pad', string> = {
  attic_piano: '다락방 피아노 (기본)',
  warm_pad: '잔잔한 비 · 패드 (기본)',
};

export const BgmPlayer: React.FC<BgmPlayerProps> = ({ userId, isAdmin, onNotify }) => {
  const initialPrefs = useRef<BgmPrefs>(loadPrefs());
  const [open, setOpen] = useState(false);
  const [customMeta, setCustomMeta] = useState<SiteBgmMeta | null>(null);
  const [track, setTrack] = useState<BgmTrackSelection>(initialPrefs.current.track);
  const [volume, setVolume] = useState(initialPrefs.current.volume);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const synthRef = useRef<AmbientBgmEngine | null>(null);
  const playingDesiredRef = useRef(initialPrefs.current.enabled);

  // Close popover on outside click
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  // Cleanup audio & synth on unmount
  useEffect(() => {
    synthRef.current = new AmbientBgmEngine();
    return () => {
      synthRef.current?.stop();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  // Load admin-uploaded BGM metadata from Firestore
  useEffect(() => {
    let active = true;
    fetchSiteBgmMeta().then((meta) => {
      if (!active) return;
      setCustomMeta(meta);
      if (meta && !localStorage.getItem(PREF_KEY)) {
        setTrack('custom');
      } else if (!meta && track === 'custom') {
        setTrack('attic_piano');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Sync volume & mute to both engines
  useEffect(() => {
    const effective = muted ? 0 : volume;
    synthRef.current?.setVolume(effective);
    if (audioRef.current) {
      audioRef.current.volume = effective;
    }
  }, [volume, muted]);

  const stopAll = () => {
    synthRef.current?.stop();
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setPlaying(false);
  };

  const startPlayback = async (targetTrack: BgmTrackSelection, metaOverride?: SiteBgmMeta | null) => {
    const effectiveVol = muted ? 0 : volume;
    const activeMeta = metaOverride !== undefined ? metaOverride : customMeta;

    if (targetTrack === 'custom' && activeMeta) {
      synthRef.current?.stop();
      setLoadingAudio(true);
      try {
        const url = await loadSiteBgmUrl(activeMeta);
        if (!audioRef.current) {
          audioRef.current = new Audio();
          audioRef.current.loop = true;
        }
        const el = audioRef.current;
        if (el.src !== url) {
          el.src = url;
        }
        el.volume = effectiveVol;
        await el.play();
        setPlaying(true);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('NotAllowedError') || msg.includes('interact')) {
          setPlaying(false);
          return false;
        }
        onNotify('배경음악을 재생하지 못해 기본 음악으로 전환합니다.');
        setTrack('attic_piano');
        const ok = await synthRef.current?.start('attic_piano');
        setPlaying(Boolean(ok));
        return Boolean(ok);
      } finally {
        setLoadingAudio(false);
      }
    }

    if (audioRef.current) {
      audioRef.current.pause();
    }
    const preset = targetTrack === 'warm_pad' ? 'warm_pad' : 'attic_piano';
    synthRef.current?.setVolume(effectiveVol);
    const ok = await synthRef.current?.start(preset);
    setPlaying(Boolean(ok));
    return Boolean(ok);
  };

  // Resume playback on first user gesture if user previously left BGM enabled
  useEffect(() => {
    if (!playingDesiredRef.current || playing) return;
    const resume = () => {
      if (!playingDesiredRef.current) return;
      startPlayback(track).then((ok) => {
        if (ok) {
          window.removeEventListener('pointerdown', resume);
          window.removeEventListener('keydown', resume);
        }
      });
    };
    window.addEventListener('pointerdown', resume, { once: true });
    window.addEventListener('keydown', resume, { once: true });
    return () => {
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
    };
  }, [track, customMeta, playing]);

  const togglePlay = async () => {
    if (playing) {
      playingDesiredRef.current = false;
      stopAll();
      savePrefs({ enabled: false, volume, track });
      return;
    }
    playingDesiredRef.current = true;
    savePrefs({ enabled: true, volume, track });
    const ok = await startPlayback(track);
    if (!ok) {
      onNotify('브라우저 정책으로 재생이 대기 중입니다. 다시 한 번 눌러 주세요.');
    }
  };

  const handleSelectTrack = async (nextTrack: BgmTrackSelection) => {
    setTrack(nextTrack);
    savePrefs({ enabled: playingDesiredRef.current, volume, track: nextTrack });
    if (playing) {
      await startPlayback(nextTrack);
    }
  };

  const handleVolumeChange = (nextVol: number) => {
    setVolume(nextVol);
    if (nextVol > 0 && muted) setMuted(false);
    savePrefs({ enabled: playingDesiredRef.current, volume: nextVol, track });
  };

  const handleUploadBgm = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isAdmin) return;
    setUploadPct(0);
    try {
      const meta = await uploadSiteBgmToFirestore(file, uploadTitle, userId, setUploadPct);
      setCustomMeta(meta);
      setUploadTitle('');
      setTrack('custom');
      savePrefs({ enabled: true, volume, track: 'custom' });
      playingDesiredRef.current = true;
      await startPlayback('custom', meta);
      onNotify(`배경음악 "${meta.title}"이(가) 업로드되었습니다.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '배경음악 업로드에 실패했습니다.');
    } finally {
      setUploadPct(null);
    }
  };

  const handleDeleteCustomBgm = async () => {
    if (!isAdmin || !customMeta) return;
    try {
      await deleteSiteBgmFromFirestore();
      setCustomMeta(null);
      if (track === 'custom') {
        setTrack('attic_piano');
        if (playing) {
          await startPlayback('attic_piano', null);
        }
      }
      onNotify('업로드된 배경음악이 삭제되었습니다.');
    } catch {
      onNotify('배경음악 삭제 권한을 확인해 주세요.');
    }
  };

  const currentLabel =
    track === 'custom' && customMeta ? customMeta.title : TRACK_LABELS[track === 'warm_pad' ? 'warm_pad' : 'attic_piano'];

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 p-2 sm:px-2.5 sm:py-1.5 rounded-lg border text-xs transition-colors ${
          playing
            ? 'bg-[#EEF2FF] border-[#C7D2FE] text-[#4338CA]'
            : 'bg-transparent border-transparent text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC]'
        }`}
        aria-label="배경음악"
        title="배경음악 설정"
      >
        <Music className={`w-4 h-4 ${playing ? 'animate-pulse' : ''}`} />
        <span className="hidden md:inline font-medium">{playing ? 'BGM ON' : 'BGM'}</span>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-4 z-50 shadow-lg shadow-slate-900/10">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0F172A] truncate">배경음악</p>
              <p className="text-[11px] text-[#475569] truncate">
                {loadingAudio ? '오디오 불러오는 중...' : currentLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={togglePlay}
              disabled={loadingAudio}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:bg-[#4338CA] shrink-0 disabled:opacity-60"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? '정지' : '재생'}
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMuted((v) => !v)}
              className="p-1.5 rounded-lg text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              aria-label={muted ? '음소거 해제' : '음소거'}
            >
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="flex-1 accent-[#4F46E5] cursor-pointer"
              aria-label="배경음악 음량"
            />
            <span className="text-[11px] text-[#475569] tabular-nums w-8 text-right">
              {muted ? '0%' : `${Math.round(volume * 100)}%`}
            </span>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-[#64748B]">재생할 음악 선택</p>
            {customMeta && (
              <button
                type="button"
                onClick={() => handleSelectTrack('custom')}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs rounded-lg border text-left transition-colors ${
                  track === 'custom'
                    ? 'bg-[#EEF2FF] border-[#C7D2FE] text-[#4338CA] font-medium'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#334155] hover:bg-[#F1F5F9]'
                }`}
              >
                <span className="truncate">{customMeta.title}</span>
                <span className="text-[10px] text-[#64748B] shrink-0">업로드 곡</span>
              </button>
            )}
            {(['attic_piano', 'warm_pad'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleSelectTrack(preset)}
                className={`w-full px-3 py-2 text-xs rounded-lg border text-left transition-colors ${
                  track === preset
                    ? 'bg-[#EEF2FF] border-[#C7D2FE] text-[#4338CA] font-medium'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#334155] hover:bg-[#F1F5F9]'
                }`}
              >
                {TRACK_LABELS[preset]}
              </button>
            ))}
          </div>

          {isAdmin && (
            <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
              <p className="text-[11px] font-medium text-[#64748B]">관리자 · 배경음악 파일 업로드</p>
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="곡 이름 (선택)"
                maxLength={60}
                className="w-full px-2.5 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
              />
              <div className="flex items-center gap-2">
                <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] hover:bg-[#EEF2FF] cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#4F46E5]" />
                  {uploadPct !== null ? `업로드 중 ${uploadPct}%` : '오디오 선택 (.mp3 등)'}
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm,.aac,.flac"
                    onChange={handleUploadBgm}
                    disabled={uploadPct !== null}
                    className="hidden"
                  />
                </label>
                {customMeta && (
                  <button
                    type="button"
                    onClick={handleDeleteCustomBgm}
                    className="p-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50"
                    title="업로드된 음악 삭제"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[10px] text-[#64748B]">
                MP3, WAV, OGG, M4A · 최대 3.5MB · 모든 방문자에게 공유됩니다.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

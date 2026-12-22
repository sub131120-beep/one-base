import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  FileArchive,
  FileCode2,
  Flag,
  Heart,
  ImagePlus,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import { db } from '../lib/firebase';
import {
  deleteCustomGameFromFirestore,
  loadCustomGameHtml,
  packGameFile,
  uploadCustomGameToFirestore,
  type PackedGameResult,
} from '../lib/gameBundle';
import {
  clearGameOverrideThumbnail,
  compressImageToDataUrl,
  deleteGameOverride,
  fetchGameOverrides,
  getCachedGameOverrides,
  saveGameOverrideThumbnail,
  setGameOverrideHidden,
  type GameOverride,
} from '../lib/imageUpload';
import { apiFetch, type GameEntry } from '../lib/types';

interface GamesModuleProps {
  games: GameEntry[];
  userId: string;
  userName: string;
  isSignedIn: boolean;
  isAdmin?: boolean;
  adminToken?: string | null;
  onRefresh: () => void;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

interface ScoreRow {
  id: string;
  playerName: string;
  score: number;
}

function CubeMatchGame({ onScore }: { onScore: (s: number) => void }) {
  const [grid, setGrid] = useState<boolean[]>(() => Array.from({ length: 16 }, (_, i) => i % 3 === 0));
  const [moves, setMoves] = useState(0);
  const [cleared, setCleared] = useState(false);

  const toggle = (idx: number) => {
    if (cleared) return;
    const r = Math.floor(idx / 4);
    const c = idx % 4;
    const next = [...grid];
    const flip = (rr: number, cc: number) => {
      if (rr >= 0 && rr < 4 && cc >= 0 && cc < 4) next[rr * 4 + cc] = !next[rr * 4 + cc];
    };
    flip(r, c);
    flip(r - 1, c);
    flip(r + 1, c);
    flip(r, c - 1);
    flip(r, c + 1);
    setGrid(next);
    const nextMoves = moves + 1;
    setMoves(nextMoves);
    if (next.every(Boolean)) {
      setCleared(true);
      onScore(Math.max(100, 1200 - nextMoves * 40));
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 py-6">
      <p className="text-sm text-[#334155]">모든 타일을 밝게 점등하세요 · 이동 횟수 {moves}</p>
      <div className="grid grid-cols-4 gap-2">
        {grid.map((on, i) => (
          <button
            key={i}
            onClick={() => toggle(i)}
            className={`w-16 h-16 rounded-lg transition-colors border ${
              on
                ? 'bg-[#4F46E5] border-[#4338CA]'
                : 'bg-[#F8FAFC] border-[#CBD5E1] hover:bg-[#E9EEF6]'
            }`}
          />
        ))}
      </div>
      {cleared && <p className="text-sm font-medium text-[#4F46E5]">클리어! 점수가 기록되었습니다.</p>}
      <button
        onClick={() => {
          setGrid(Array.from({ length: 16 }, (_, i) => (i * 7) % 3 === 0));
          setMoves(0);
          setCleared(false);
        }}
        className="px-4 py-2 text-xs bg-[#EEF2F7] text-[#0F172A] rounded-lg"
      >
        다시 시작
      </button>
    </div>
  );
}

function SignalGridGame({ onScore }: { onScore: (s: number) => void }) {
  const [target, setTarget] = useState<number>(() => Math.floor(Math.random() * 9));
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(15);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(t);
          setPlaying(false);
          onScore(score);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [playing, score, onScore]);

  const hit = (i: number) => {
    if (!playing) return;
    if (i === target) {
      setScore((s) => s + 100);
      setTarget(Math.floor(Math.random() * 9));
    } else {
      setScore((s) => Math.max(0, s - 30));
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 py-6">
      <p className="text-sm text-[#334155] tabular-nums">
        남은 시간 {timeLeft}초 · 점수 {score}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 9 }).map((_, i) => (
          <button
            key={i}
            onClick={() => hit(i)}
            className={`w-20 h-20 rounded-xl border transition-colors ${
              playing && i === target
                ? 'bg-[#4F46E5] border-[#4338CA]'
                : 'bg-[#F8FAFC] border-[#CBD5E1] hover:bg-[#E9EEF6]'
            }`}
          />
        ))}
      </div>
      {!playing && (
        <button
          onClick={() => {
            setScore(0);
            setTimeLeft(15);
            setTarget(Math.floor(Math.random() * 9));
            setPlaying(true);
          }}
          className="px-5 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg"
        >
          15초 도전 시작
        </button>
      )}
    </div>
  );
}

function ObsidianDriftGame({ onScore }: { onScore: (s: number) => void }) {
  const [lane, setLane] = useState(1);
  const [obsLane, setObsLane] = useState(0);
  const [obsRow, setObsRow] = useState(0);
  const [score, setScore] = useState(0);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      setObsRow((r) => {
        if (r >= 4) {
          if (obsLane === lane) {
            setRunning(false);
            onScore(score);
            return 0;
          }
          setScore((s) => s + 50);
          setObsLane(Math.floor(Math.random() * 3));
          return 0;
        }
        return r + 1;
      });
    }, 340);
    return () => clearInterval(t);
  }, [running, obsLane, lane, score, onScore]);

  return (
    <div className="flex flex-col items-center gap-4 py-6">
      <p className="text-sm text-[#334155] tabular-nums">점수 {score}</p>
      <div className="grid grid-cols-3 gap-2 w-64">
        {Array.from({ length: 15 }).map((_, idx) => {
          const r = Math.floor(idx / 3);
          const c = idx % 3;
          const isPlayer = r === 4 && c === lane;
          const isObs = r === obsRow && c === obsLane;
          return (
            <div
              key={idx}
              className={`h-10 rounded-md border ${
                isPlayer
                  ? 'bg-[#4F46E5] border-[#4338CA]'
                  : isObs
                    ? 'bg-red-500/70 border-red-400'
                    : 'bg-[#F1F5F9] border-[#E2E8F0]'
              }`}
            />
          );
        })}
      </div>
      <div className="flex gap-2">
        {[0, 1, 2].map((l) => (
          <button
            key={l}
            onClick={() => setLane(l)}
            className={`px-4 py-2 text-xs rounded-lg border ${
              lane === l ? 'bg-[#4F46E5] text-white border-[#4F46E5]' : 'bg-[#EEF2F7] text-[#0F172A] border-[#CBD5E1]'
            }`}
          >
            {l === 0 ? '좌' : l === 1 ? '중' : '우'}
          </button>
        ))}
      </div>
      {!running && (
        <button
          onClick={() => {
            setScore(0);
            setObsRow(0);
            setObsLane(Math.floor(Math.random() * 3));
            setRunning(true);
          }}
          className="px-5 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg"
        >
          주행 시작
        </button>
      )}
    </div>
  );
}

const GENRES = ['전체', '아케이드', '퍼즐', '레이싱', '전략', '사용자 제작'] as const;

export const GamesModule: React.FC<GamesModuleProps> = ({
  games,
  userId,
  userName,
  isSignedIn,
  isAdmin = false,
  adminToken = null,
  onRefresh,
  onOpenAuth,
  onNotify,
}) => {
  const [genre, setGenre] = useState<string>('전체');
  const [search, setSearch] = useState('');
  const [firestoreGames, setFirestoreGames] = useState<GameEntry[]>([]);
  const [overrides, setOverrides] = useState<Record<string, GameOverride>>(() =>
    getCachedGameOverrides(),
  );
  const [activeGame, setActiveGame] = useState<GameEntry | null>(null);
  const [loadedHtml, setLoadedHtml] = useState<string>('');
  const [loadingGame, setLoadingGame] = useState(false);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);

  // Admin file-upload game submission state (single .html or integrated .zip bundle)
  const [showSubmit, setShowSubmit] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formGenre, setFormGenre] = useState<GameEntry['genre']>('사용자 제작');
  const [formDesc, setFormDesc] = useState('');
  const [formVersion, setFormVersion] = useState('1.0.0');
  const [formThumb, setFormThumb] = useState<string | null>(null);
  const [packedFile, setPackedFile] = useState<PackedGameResult | null>(null);
  const [packing, setPacking] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [fileError, setFileError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [updatingThumbId, setUpdatingThumbId] = useState<string | null>(null);

  const loadCustomGames = async () => {
    try {
      const q = isAdmin
        ? query(collection(db, 'customGames'), orderBy('createdAt', 'desc'), limit(50))
        : query(collection(db, 'customGames'), where('active', '==', true), limit(50));
      const snap = await getDocs(q);
      const list: GameEntry[] = snap.docs.map((d) => {
        const v = d.data() as {
          title?: string;
          genre?: GameEntry['genre'];
          description?: string;
          version?: string;
          creatorId?: string;
          creatorName?: string;
          sourceKind?: 'single_html' | 'zip_bundle';
          fileName?: string;
          plays?: number;
        };
        return {
          id: d.id,
          title: v.title || '업로드 게임',
          genre: v.genre || '사용자 제작',
          description: v.description || '',
          version: v.version || '1.0.0',
          creatorId: v.creatorId || 'admin',
          creatorName: v.creatorName || '관리자',
          thumbnail: '/src/assets/images/onebase_game_arcade_1797854531650.jpg',
          builtinType: 'custom_html',
          sourceKind: v.sourceKind,
          fileName: v.fileName,
          isFirestoreGame: true,
          plays: typeof v.plays === 'number' ? v.plays : 0,
          favorites: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      });
      setFirestoreGames(list);
    } catch {
      setFirestoreGames([]);
    }
  };

  const loadOverrides = async () => {
    const map = await fetchGameOverrides();
    setOverrides(map);
  };

  useEffect(() => {
    loadCustomGames().catch(() => {});
    loadOverrides().catch(() => {});
  }, [isAdmin]);

  const loadLeaderboard = async (gameId: string) => {
    try {
      const q = query(
        collection(db, 'gameScores'),
        where('gameId', '==', gameId),
        orderBy('score', 'desc'),
        limit(10),
      );
      const snap = await getDocs(q);
      setScores(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScoreRow, 'id'>) })));
    } catch {
      setScores([]);
    }
  };

  const openGame = async (g: GameEntry) => {
    setActiveGame(g);
    setLoadedHtml('');
    if (g.isFirestoreGame) {
      setLoadingGame(true);
      try {
        const html = await loadCustomGameHtml(g.id);
        setLoadedHtml(html);
        if (isSignedIn) {
          updateDoc(doc(db, 'customGames', g.id), {
            plays: increment(1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '게임 파일을 불러오지 못했습니다.');
      } finally {
        setLoadingGame(false);
      }
    } else {
      await apiFetch(`/api/games/${g.id}/play`, { method: 'POST' }).catch(() => {});
      onRefresh();
    }
    loadLeaderboard(g.id).catch(() => {});
  };

  const recordScore = async (score: number) => {
    if (!activeGame) return;
    if (!isSignedIn) {
      onNotify(`점수 ${score}점 달성! 로그인하면 랭킹에 기록됩니다.`);
      return;
    }
    try {
      await addDoc(collection(db, 'gameScores'), {
        gameId: activeGame.id,
        playerId: userId,
        playerName: userName.slice(0, 40),
        score,
        createdAt: serverTimestamp(),
      });
      onNotify(`랭킹에 ${score}점이 기록되었습니다.`);
      loadLeaderboard(activeGame.id).catch(() => {});
    } catch {
      onNotify(`점수 ${score}점 달성!`);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setFileError('');
    setPackedFile(null);
    if (!file) return;
    setPacking(true);
    try {
      const packed = await packGameFile(file);
      setPackedFile(packed);
      if (!formTitle.trim()) {
        setFormTitle(file.name.replace(/\.(html|htm|zip)$/i, '').slice(0, 80));
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : '파일을 분석하지 못했습니다.');
    } finally {
      setPacking(false);
      e.target.value = '';
    }
  };

  const handleFormThumbChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, {
        maxWidth: 800,
        maxHeight: 450,
      });
      setFormThumb(dataUrl);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '대표 이미지를 처리하지 못했습니다.');
    }
  };

  const handleSubmitGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onNotify('관리자 권한이 필요합니다.');
      return;
    }
    if (!packedFile) {
      setFileError('단일 .html 파일 또는 통합 .zip 파일을 먼저 선택해 주세요.');
      return;
    }
    setUploadPct(0);
    try {
      const newGameId = await uploadCustomGameToFirestore({
        title: formTitle.trim(),
        genre: formGenre,
        description: formDesc.trim(),
        version: formVersion.trim() || '1.0.0',
        creatorId: userId,
        creatorName: userName,
        packed: packedFile,
        onProgress: setUploadPct,
      });
      if (formThumb) {
        await saveGameOverrideThumbnail(newGameId, formThumb, userId, false).catch(() => {});
      }
      setFormTitle('');
      setFormDesc('');
      setFormVersion('1.0.0');
      setFormThumb(null);
      setPackedFile(null);
      setShowSubmit(false);
      await Promise.all([loadCustomGames(), loadOverrides()]);
      onNotify('게임 파일이 업로드되어 Game Center에 추가되었습니다.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '게임 업로드에 실패했습니다.');
    } finally {
      setUploadPct(null);
    }
  };

  const handleDeleteGame = async (g: GameEntry) => {
    if (!isAdmin) return;
    try {
      if (g.isFirestoreGame) {
        await deleteCustomGameFromFirestore(g.id);
        await deleteGameOverride(g.id);
        setFirestoreGames((prev) => prev.filter((item) => item.id !== g.id));
        setOverrides((prev) => {
          const next = { ...prev };
          delete next[g.id];
          return next;
        });
      } else {
        if (adminToken && adminToken !== 'firebase-admin') {
          await apiFetch(`/api/admin/games/${g.id}`, { method: 'DELETE' }, adminToken).catch(() => {});
        }
        const existingThumb = overrides[g.id]?.thumbnailData;
        await setGameOverrideHidden(g.id, true, userId, existingThumb);
        setOverrides((prev) => ({
          ...prev,
          [g.id]: {
            gameId: g.id,
            hidden: true,
            thumbnailData: existingThumb,
          },
        }));
      }
      if (activeGame?.id === g.id) {
        setActiveGame(null);
        setLoadedHtml('');
      }
      setConfirmDeleteId(null);
      onNotify(`"${g.title}" 게임이 삭제되었습니다.`);
    } catch {
      onNotify('게임 삭제 권한을 확인해 주세요.');
    }
  };

  const handleRestoreBuiltinGame = async (g: GameEntry) => {
    if (!isAdmin) return;
    try {
      const existingThumb = overrides[g.id]?.thumbnailData;
      if (existingThumb) {
        await setGameOverrideHidden(g.id, false, userId, existingThumb);
        setOverrides((prev) => ({
          ...prev,
          [g.id]: { gameId: g.id, hidden: false, thumbnailData: existingThumb },
        }));
      } else {
        await deleteGameOverride(g.id);
        setOverrides((prev) => {
          const next = { ...prev };
          delete next[g.id];
          return next;
        });
      }
      onNotify(`"${g.title}" 게임이 복구되었습니다.`);
    } catch {
      onNotify('게임 복구에 실패했습니다.');
    }
  };

  const handleCardThumbnailChange = async (
    g: GameEntry,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSignedIn || !(isAdmin || g.creatorId === userId)) {
      onNotify('게임 제작자 또는 관리자만 이미지를 변경할 수 있습니다.');
      return;
    }
    setUpdatingThumbId(g.id);
    try {
      const dataUrl = await compressImageToDataUrl(file, {
        maxWidth: 800,
        maxHeight: 450,
      });
      const currentHidden = Boolean(overrides[g.id]?.hidden);
      await saveGameOverrideThumbnail(g.id, dataUrl, userId, currentHidden);
      setOverrides((prev) => ({
        ...prev,
        [g.id]: {
          gameId: g.id,
          hidden: currentHidden,
          thumbnailData: dataUrl,
        },
      }));
      onNotify(`"${g.title}" 대표 이미지가 변경되었습니다.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '이미지 변경에 실패했습니다.');
    } finally {
      setUpdatingThumbId(null);
    }
  };

  const handleCardThumbnailReset = async (g: GameEntry) => {
    if (!isSignedIn || !(isAdmin || g.creatorId === userId)) return;
    setUpdatingThumbId(g.id);
    try {
      const currentHidden = Boolean(overrides[g.id]?.hidden);
      await clearGameOverrideThumbnail(g.id, userId, currentHidden);
      setOverrides((prev) => {
        const next = { ...prev };
        if (currentHidden) {
          next[g.id] = { gameId: g.id, hidden: true };
        } else {
          delete next[g.id];
        }
        return next;
      });
      onNotify(`"${g.title}" 대표 이미지가 기본으로 복구되었습니다.`);
    } catch {
      onNotify('이미지 복구에 실패했습니다.');
    } finally {
      setUpdatingThumbId(null);
    }
  };

  const handleReport = async (gameId: string) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: userId,
        targetType: 'game',
        targetId: gameId,
        reason: '게임 콘텐츠 신고',
        status: 'open',
        createdAt: serverTimestamp(),
      });
      onNotify('게임 신고가 접수되었습니다.');
    } catch {
      onNotify('신고 접수 실패');
    }
  };

  const allGamesRaw = [...firestoreGames, ...games].map((g) => ({
    ...g,
    thumbnail: overrides[g.id]?.thumbnailData || g.thumbnail,
  }));
  const hiddenBuiltinGames = games.filter((g) => overrides[g.id]?.hidden);
  const allGames = allGamesRaw.filter((g) => !overrides[g.id]?.hidden);
  const filtered = allGames
    .filter((g) => genre === '전체' || g.genre === genre)
    .filter((g) => !search.trim() || g.title.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Game Center</h1>
          <p className="text-sm text-[#475569] mt-1">
            웹게임을 즉시 실행하고, 관리자는 단일 .html 파일이나 통합 .zip 파일로 새 게임을 추가·삭제할 수 있습니다.
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => {
              setShowSubmit((v) => !v);
              setFileError('');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA]"
          >
            <Plus className="w-4 h-4" />
            게임 추가 (파일 업로드)
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-[#FFFFFF] p-1 rounded-lg border border-[#E2E8F0]">
          {GENRES.map((g) => (
            <button
              key={g}
              onClick={() => setGenre(g)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                genre === g ? 'bg-[#EEF2FF] text-[#4338CA]' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg">
          <Search className="w-3.5 h-3.5 text-[#475569]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="게임 검색"
            className="bg-transparent text-xs text-[#0F172A] focus:outline-none w-40"
          />
        </div>
      </div>

      {isAdmin && showSubmit && (
        <form onSubmit={handleSubmitGame} className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs text-[#4F46E5]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            업로드한 게임 파일은 격리된 샌드박스(iframe sandbox)에서 실행되며 One.base 계정·쿠키에 접근할 수 없습니다.
          </div>

          <label className="flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-[#CBD5E1] rounded-xl bg-[#F4F6FA] hover:bg-[#EEF2FF]/60 cursor-pointer transition-colors">
            <Upload className="w-6 h-6 text-[#4F46E5]" />
            <div className="text-center">
              <p className="text-sm font-medium text-[#0F172A]">
                {packing ? '파일 분석 및 통합 중...' : '게임 파일 선택 (.html 또는 통합 .zip)'}
              </p>
              <p className="text-xs text-[#475569] mt-0.5">
                단일 .html 파일 또는 HTML·JS·CSS·이미지·오디오가 들어있는 .zip 파일 (최대 4MB)
              </p>
            </div>
            <input
              type="file"
              accept=".html,.htm,.zip"
              onChange={handleFileChange}
              disabled={packing || uploadPct !== null}
              className="hidden"
            />
          </label>

          {packedFile && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#EEF2FF] border border-[#CBD5E1] text-xs text-[#0F172A]">
              <div className="flex items-center gap-2 min-w-0">
                {packedFile.sourceKind === 'zip_bundle' ? (
                  <FileArchive className="w-4 h-4 text-[#4F46E5] shrink-0" />
                ) : (
                  <FileCode2 className="w-4 h-4 text-[#4F46E5] shrink-0" />
                )}
                <span className="truncate font-medium">{packedFile.fileName}</span>
                <span className="text-[#475569] shrink-0 tabular-nums">
                  {packedFile.sourceKind === 'zip_bundle'
                    ? `통합 ZIP · 리소스 ${packedFile.inlinedCount}개 내장`
                    : '단일 HTML'}{' '}
                  · {(packedFile.sizeBytes / 1024).toFixed(1)} KB
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPackedFile(null)}
                className="text-red-700 hover:underline shrink-0"
              >
                제거
              </button>
            </div>
          )}

          {fileError && <p className="text-xs text-red-700">{fileError}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="게임 이름"
              required
              maxLength={80}
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <select
              value={formGenre}
              onChange={(e) => setFormGenre(e.target.value as GameEntry['genre'])}
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              {GENRES.filter((x) => x !== '전체').map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <input
              value={formVersion}
              onChange={(e) => setFormVersion(e.target.value)}
              placeholder="버전 (예: 1.0.0)"
              maxLength={24}
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
          <input
            value={formDesc}
            onChange={(e) => setFormDesc(e.target.value)}
            placeholder="게임 설명"
            required
            maxLength={400}
            className="w-full px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />

          <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-[#F4F6FA] border border-[#E2E8F0]">
            {formThumb ? (
              <img
                src={formThumb}
                alt="대표 이미지 미리보기"
                className="w-24 h-14 rounded-md object-cover border border-[#CBD5E1]"
              />
            ) : (
              <div className="w-24 h-14 rounded-md bg-[#E2E8F0] flex items-center justify-center text-[#64748B]">
                <ImagePlus className="w-5 h-5" />
              </div>
            )}
            <div className="flex-1 min-w-[180px]">
              <p className="text-xs font-medium text-[#0F172A]">대표 이미지 (선택)</p>
              <p className="text-[11px] text-[#475569]">PNG, JPG, WebP 파일을 업로드하면 자동 최적화됩니다.</p>
            </div>
            <div className="flex items-center gap-2">
              <label className="px-3 py-1.5 text-xs font-medium bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] rounded-lg hover:bg-[#EEF2FF] cursor-pointer">
                이미지 선택
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleFormThumbChange}
                  disabled={uploadPct !== null}
                  className="hidden"
                />
              </label>
              {formThumb && (
                <button
                  type="button"
                  onClick={() => setFormThumb(null)}
                  className="text-xs text-red-700 hover:underline"
                >
                  제거
                </button>
              )}
            </div>
          </div>

          {uploadPct !== null && (
            <div className="space-y-1">
              <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                <div className="h-full bg-[#4F46E5] transition-all" style={{ width: `${uploadPct}%` }} />
              </div>
              <p className="text-xs text-[#475569] tabular-nums">업로드 중... {uploadPct}%</p>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowSubmit(false);
                setPackedFile(null);
                setFormThumb(null);
                setFileError('');
              }}
              className="px-4 py-2 text-sm text-[#475569]"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={!packedFile || uploadPct !== null}
              className="px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] disabled:opacity-50"
            >
              {uploadPct !== null ? '저장 중...' : '게임 업로드'}
            </button>
          </div>
        </form>
      )}

      {activeGame && (
        <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">{activeGame.title}</h2>
              <p className="text-xs text-[#475569]">
                {activeGame.creatorName} · v{activeGame.version} · {activeGame.genre}
                {activeGame.sourceKind === 'zip_bundle' ? ' · 통합 파일' : activeGame.sourceKind === 'single_html' ? ' · 단일 HTML' : ''}
              </p>
            </div>
            <button onClick={() => setActiveGame(null)} className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A]">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px]">
            <div className="bg-[#F4F6FA] min-h-[420px] flex items-center justify-center p-4">
              {activeGame.builtinType === 'cube_match' && <CubeMatchGame onScore={recordScore} />}
              {activeGame.builtinType === 'signal_grid' && <SignalGridGame onScore={recordScore} />}
              {activeGame.builtinType === 'obsidian_drift' && <ObsidianDriftGame onScore={recordScore} />}
              {activeGame.builtinType === 'custom_html' && (
                loadingGame ? (
                  <p className="text-sm text-[#475569]">게임 파일을 불러오는 중...</p>
                ) : (
                  <iframe
                    title={activeGame.title}
                    sandbox="allow-scripts allow-pointer-lock"
                    srcDoc={activeGame.isFirestoreGame ? loadedHtml : activeGame.customHtml || ''}
                    className="w-full h-[460px] rounded-lg border border-[#E2E8F0] bg-white"
                  />
                )
              )}
            </div>
            <div className="p-5 border-t lg:border-t-0 lg:border-l border-[#E2E8F0] space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                <Trophy className="w-4 h-4 text-[#4F46E5]" />
                게임 랭킹
              </div>
              {scores.length === 0 ? (
                <p className="text-xs text-[#475569]">아직 기록된 점수가 없습니다.</p>
              ) : (
                <ol className="space-y-2 text-xs">
                  {scores.map((s, idx) => (
                    <li key={s.id} className="flex items-center justify-between text-[#334155] tabular-nums">
                      <span>
                        {idx + 1}. {s.playerName}
                      </span>
                      <span className="text-[#4F46E5] font-medium">{s.score}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      )}

      {isAdmin && hiddenBuiltinGames.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE]">
          <p className="text-xs text-[#3730A3] font-medium">
            삭제(숨김)된 기본 게임 {hiddenBuiltinGames.length}개
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {hiddenBuiltinGames.map((bg) => (
              <button
                key={bg.id}
                onClick={() => handleRestoreBuiltinGame(bg)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-white border border-[#C7D2FE] text-[#4338CA] hover:bg-[#F8FAFC]"
              >
                <RotateCcw className="w-3 h-3" />
                {bg.title} 복구
              </button>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-10 text-center text-sm text-[#475569]">
          표시할 게임이 없습니다.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((g) => {
            const isFav = favorites.includes(g.id);
            const canDelete = isAdmin;
            const canEditImage = isSignedIn && (isAdmin || g.creatorId === userId);
            const hasCustomThumb = Boolean(overrides[g.id]?.thumbnailData);
            const isBusyThumb = updatingThumbId === g.id;
            return (
              <article
                key={g.id}
                className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl overflow-hidden flex flex-col"
              >
                <div className="relative">
                  <SafeImage src={g.thumbnail} alt={g.title} className="w-full h-44 object-cover" />
                  {canEditImage && (
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                      <label
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-slate-950/70 hover:bg-slate-950/90 text-white border border-white/25 backdrop-blur-sm cursor-pointer transition-colors ${
                          isBusyThumb ? 'opacity-60 pointer-events-none' : ''
                        }`}
                        title="게임 대표 이미지 업로드"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        {isBusyThumb ? '변경 중...' : '이미지 변경'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={(e) => handleCardThumbnailChange(g, e)}
                          disabled={isBusyThumb}
                          className="hidden"
                        />
                      </label>
                      {hasCustomThumb && (
                        <button
                          type="button"
                          disabled={isBusyThumb}
                          onClick={() => handleCardThumbnailReset(g)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-lg bg-slate-950/70 hover:bg-slate-950/90 text-slate-200 border border-white/25 backdrop-blur-sm transition-colors disabled:opacity-60"
                          title="기본 이미지로 복구"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#475569] tabular-nums">
                      {g.genre} · v{g.version} · 플레이 {g.plays}
                      {g.sourceKind === 'zip_bundle' ? ' · ZIP 통합' : g.sourceKind === 'single_html' ? ' · HTML' : ''}
                    </p>
                    <h3 className="text-base font-semibold text-[#0F172A] mt-1">{g.title}</h3>
                    <p className="text-sm text-[#475569] mt-1.5 line-clamp-2">{g.description}</p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E9EEF6]">
                    <button
                      onClick={() => openGame(g)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA]"
                    >
                      <Play className="w-3.5 h-3.5" />
                      실행
                    </button>
                    <div className="flex items-center gap-1.5">
                      {canDelete && (
                        confirmDeleteId === g.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => handleDeleteGame(g)}
                              className="px-2 py-1 text-xs rounded bg-red-600 text-white hover:bg-red-500"
                            >
                              확인
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs rounded bg-[#EEF2F7] text-[#475569]"
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(g.id)}
                            className="p-2 rounded-lg text-red-700 hover:bg-red-50"
                            title="게임 삭제"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      )}
                      <button
                        onClick={() =>
                          setFavorites((prev) =>
                            prev.includes(g.id) ? prev.filter((id) => id !== g.id) : [...prev, g.id],
                          )
                        }
                        className={`p-2 rounded-lg ${isFav ? 'text-[#4F46E5]' : 'text-[#475569] hover:text-[#0F172A]'}`}
                        title="즐겨찾기"
                      >
                        <Heart className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleReport(g.id)}
                        className="p-2 rounded-lg text-[#475569] hover:text-amber-700"
                        title="신고"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

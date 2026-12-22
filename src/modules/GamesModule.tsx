import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { Flag, Heart, Play, Plus, Search, ShieldCheck, Trophy, X } from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import { db } from '../lib/firebase';
import { apiFetch, type GameEntry } from '../lib/types';

interface GamesModuleProps {
  games: GameEntry[];
  userId: string;
  userName: string;
  isSignedIn: boolean;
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
  onRefresh,
  onOpenAuth,
  onNotify,
}) => {
  const [genre, setGenre] = useState<string>('전체');
  const [search, setSearch] = useState('');
  const [activeGame, setActiveGame] = useState<GameEntry | null>(null);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [showSubmit, setShowSubmit] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formGenre, setFormGenre] = useState<GameEntry['genre']>('사용자 제작');
  const [formDesc, setFormDesc] = useState('');
  const [formVersion, setFormVersion] = useState('1.0.0');
  const [formHtml, setFormHtml] = useState(
    '<!doctype html><html><body style="background:#F4F6FA;color:#0F172A;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center"><h2>One.base 샌드박스 게임</h2><button id="b" style="padding:10px 20px;margin-top:12px;background:#c8a97e;border:0;border-radius:8px;cursor:pointer">클릭: 0</button></div><script>let n=0;b.onclick=()=>b.textContent="클릭: "+(++n);</script></body></html>',
  );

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
    await apiFetch(`/api/games/${g.id}/play`, { method: 'POST' }).catch(() => {});
    onRefresh();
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

  const handleSubmitGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await apiFetch('/api/games', {
        method: 'POST',
        body: JSON.stringify({
          title: formTitle.trim(),
          genre: formGenre,
          description: formDesc.trim(),
          version: formVersion.trim() || '1.0.0',
          creatorId: userId,
          creatorName: userName,
          customHtml: formHtml,
        }),
      });
      setFormTitle('');
      setFormDesc('');
      setShowSubmit(false);
      onRefresh();
      onNotify('사용자 HTML5 게임이 등록되었습니다. (+40P)');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '게임 등록 실패');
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

  const filtered = games
    .filter((g) => genre === '전체' || g.genre === genre)
    .filter((g) => !search.trim() || g.title.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Game Center</h1>
          <p className="text-sm text-[#475569] mt-1">
            웹게임을 즉시 실행하고 HTML5 창작 게임을 안전한 샌드박스에서 배포하세요.
          </p>
        </div>
        <button
          onClick={() => setShowSubmit((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA]"
        >
          <Plus className="w-4 h-4" />
          게임 제출
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-[#FFFFFF] p-1 rounded-lg border border-[#E2E8F0]">
          {GENRES.map((g) => (
            <button
              key={g}
              onClick={() => setGenre(g)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                genre === g ? 'bg-[#E2E8F0] text-[#0F172A]' : 'text-[#475569] hover:text-[#0F172A]'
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

      {showSubmit && (
        <form onSubmit={handleSubmitGame} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs text-[#4F46E5]">
            <ShieldCheck className="w-4 h-4" />
            제출된 HTML5 게임은 격리된 iframe sandbox(allow-scripts)에서 실행되며 One.base 계정·관리자 영역에 접근할 수 없습니다.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="게임 이름"
              required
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
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
          <input
            value={formDesc}
            onChange={(e) => setFormDesc(e.target.value)}
            placeholder="게임 설명"
            required
            className="w-full px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
          <textarea
            value={formHtml}
            onChange={(e) => setFormHtml(e.target.value)}
            rows={5}
            className="w-full px-3 py-2 text-xs font-mono bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#334155]"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowSubmit(false)} className="px-4 py-2 text-sm text-[#475569]">
              취소
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg">
              등록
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
              </p>
            </div>
            <button onClick={() => setActiveGame(null)} className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A]">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px]">
            <div className="bg-[#F4F6FA] min-h-[380px] flex items-center justify-center p-4">
              {activeGame.builtinType === 'cube_match' && <CubeMatchGame onScore={recordScore} />}
              {activeGame.builtinType === 'signal_grid' && <SignalGridGame onScore={recordScore} />}
              {activeGame.builtinType === 'obsidian_drift' && <ObsidianDriftGame onScore={recordScore} />}
              {activeGame.builtinType === 'custom_html' && (
                <iframe
                  title={activeGame.title}
                  sandbox="allow-scripts"
                  srcDoc={activeGame.customHtml || ''}
                  className="w-full h-[380px] rounded-lg border border-[#E2E8F0] bg-[#F4F6FA]"
                />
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((g) => {
          const isFav = favorites.includes(g.id);
          return (
            <article
              key={g.id}
              className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl overflow-hidden flex flex-col"
            >
              <SafeImage src={g.thumbnail} alt={g.title} className="w-full h-44 object-cover" />
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-xs text-[#475569] tabular-nums">
                    {g.genre} · v{g.version} · 플레이 {g.plays}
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
                  <div className="flex items-center gap-2">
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
    </div>
  );
};

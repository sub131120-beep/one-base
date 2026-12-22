import React, { useState } from 'react';
import { ArrowRight, Award, Calendar, CheckCircle2, Globe } from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import { apiFetch, type EventEntry, type ModuleId } from '../lib/types';

const WORLD_ZONES: { id: ModuleId; name: string; desc: string; countLabel: string }[] = [
  { id: 'chat', name: '채팅 광장', desc: '실시간 채널과 공개 대화가 이어지는 중앙 라운지', countLabel: '실시간 대화' },
  { id: 'games', name: '게임 공간', desc: '웹게임 플레이, 점수 랭킹, 샌드박스 창작 게임 존', countLabel: '게임 실행' },
  { id: 'downloads', name: '다운로드 공간', desc: 'Minecraft 리소스, 프로그램, 창작 자료 공유 구역', countLabel: '코드 인증' },
  { id: 'community', name: '커뮤니티 공간', desc: '자유 토론, Q&A, 제작 노하우 게시판', countLabel: '게시판 6종' },
  { id: 'portal', name: '제작자 공간', desc: '개인 포털과 창작 아카이브를 전시하는 공간', countLabel: '포털 제작' },
  { id: 'events', name: '이벤트 공간', desc: '시즌 미션과 실시간 보상 프로그램이 열리는 무대', countLabel: '보상 지급' },
];

export const WorldModule: React.FC<{ onNavigate: (m: ModuleId) => void }> = ({ onNavigate }) => {
  const [selectedZone, setSelectedZone] = useState(WORLD_ZONES[0]);
  return (
    <div className="space-y-6">
      <div className="relative rounded-2xl overflow-hidden border border-[#E2E8F0] min-h-[260px] flex items-end">
        <SafeImage
          src="/src/assets/images/onebase_world_hub_1797854530590.jpg"
          alt="NEX 월드 허브"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent" />
        <div className="relative z-10 p-6 sm:p-8 space-y-2 max-w-2xl">
          <p className="text-xs text-indigo-200 font-medium">NEX 월드</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-white">One.base World</h1>
          <p className="text-sm text-slate-200">
            플랫폼의 주요 서비스를 6개의 연결된 공간으로 탐색하고 즉시 이동하세요.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {WORLD_ZONES.map((z) => (
          <div
            key={z.id}
            onClick={() => setSelectedZone(z)}
            className={`bg-[#FFFFFF] border rounded-xl p-5 space-y-3 cursor-pointer transition-colors ${
              selectedZone.id === z.id ? 'border-[#4F46E5]' : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#4F46E5]" />
                {z.countLabel}
              </span>
            </div>
            <h2 className="text-base font-semibold text-[#0F172A]">{z.name}</h2>
            <p className="text-sm text-[#475569] leading-relaxed">{z.desc}</p>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onNavigate(z.id);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] hover:text-[#4338CA]"
            >
              공간 이동
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

interface EventsModuleProps {
  events: EventEntry[];
  userId: string;
  userName: string;
  isSignedIn: boolean;
  onRefresh: () => void;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

export const EventsModule: React.FC<EventsModuleProps> = ({
  events,
  userId,
  userName,
  isSignedIn,
  onRefresh,
  onOpenAuth,
  onNotify,
}) => {
  const handleJoin = async (id: string) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await apiFetch(`/api/events/${id}/join`, {
        method: 'POST',
        body: JSON.stringify({ uid: userId, name: userName }),
      });
      onNotify('이벤트 활동 진행도가 서버에 기록되었습니다.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '참여 실패');
    }
  };

  const handleClaim = async (id: string) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await apiFetch(`/api/events/${id}/claim`, {
        method: 'POST',
        body: JSON.stringify({ uid: userId, name: userName }),
      });
      onNotify('이벤트 보상이 지급되었습니다.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '보상 수령 실패');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Events</h1>
        <p className="text-sm text-[#475569] mt-1">실제 서버 데이터를 기반으로 진행도와 보상을 검증합니다.</p>
      </div>

      <div className="space-y-4">
        {events.map((ev) => {
          const mine = ev.participants[userId];
          const progress = mine?.progress || 0;
          const pct = Math.min(100, Math.round((progress / ev.goalCount) * 100));
          const participantCount = Object.keys(ev.participants).length;
          return (
            <article key={ev.id} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl overflow-hidden">
              <div className="relative h-48">
                <SafeImage src={ev.image} alt={ev.title} className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent" />
                <div className="absolute bottom-4 left-5 right-5">
                  <p className="text-xs text-indigo-200 tabular-nums">
                    {ev.status} · 참여자 {participantCount}명 · 보상 +{ev.rewardPoints}P
                  </p>
                  <h2 className="text-xl font-semibold text-white mt-1">{ev.title}</h2>
                </div>
              </div>
              <div className="p-5 space-y-4">
                <p className="text-sm text-[#334155] leading-relaxed">{ev.description}</p>
                <div className="flex flex-wrap gap-6 text-xs text-[#475569]">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    조건: {ev.condition}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-[#4F46E5]" />
                    한정 보상: {ev.rewardBadge}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-[#334155] tabular-nums">
                    <span>내 진행도</span>
                    <span>
                      {progress} / {ev.goalCount} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-[#E9EEF6] rounded-full overflow-hidden">
                    <div className="h-full bg-[#4F46E5] rounded-full transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => handleJoin(ev.id)}
                    disabled={mine?.claimed || progress >= ev.goalCount}
                    className="px-4 py-2 text-sm font-medium bg-[#EEF2F7] text-[#0F172A] rounded-lg hover:bg-[#CBD5E1] disabled:opacity-50"
                  >
                    {mine ? '활동 1회 기록하기' : '이벤트 참여하기'}
                  </button>
                  <button
                    onClick={() => handleClaim(ev.id)}
                    disabled={!mine || mine.claimed || progress < ev.goalCount}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] disabled:opacity-40"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {mine?.claimed ? '보상 수령 완료' : '보상 수령'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

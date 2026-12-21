import React, { useEffect, useState } from 'react';
import { Code2, FileText, Languages, MessageCircle, PenTool, Send, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/types';

type AiMode =
  | 'chat'
  | 'write'
  | 'summarize'
  | 'translate'
  | 'code'
  | 'qa'
  | 'chat_summary'
  | 'reply_suggest';

const TOOLS: { id: AiMode; label: string; placeholder: string; icon: React.ReactNode }[] = [
  { id: 'chat', label: 'AI 채팅', placeholder: '무엇이든 질문하세요...', icon: <MessageCircle className="w-4 h-4" /> },
  { id: 'write', label: '글 작성 보조', placeholder: '작성할 글의 주제, 대상, 톤을 입력하세요...', icon: <PenTool className="w-4 h-4" /> },
  { id: 'summarize', label: '문서 요약', placeholder: '요약할 긴 문서나 텍스트를 붙여넣으세요...', icon: <FileText className="w-4 h-4" /> },
  { id: 'translate', label: '번역', placeholder: '번역할 문장을 입력하세요...', icon: <Languages className="w-4 h-4" /> },
  { id: 'code', label: '코드 설명', placeholder: '설명이 필요한 코드를 붙여넣으세요...', icon: <Code2 className="w-4 h-4" /> },
  { id: 'qa', label: '질문 답변', placeholder: '궁금한 개념이나 문제를 입력하세요...', icon: <Sparkles className="w-4 h-4" /> },
  { id: 'chat_summary', label: '채팅 요약', placeholder: '요약할 대화 기록을 붙여넣으세요...', icon: <MessageCircle className="w-4 h-4" /> },
  { id: 'reply_suggest', label: '답장 추천', placeholder: '받은 메시지나 상황을 입력하세요...', icon: <Send className="w-4 h-4" /> },
];

export const AiModule: React.FC = () => {
  const [mode, setMode] = useState<AiMode>('chat');
  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState<boolean | null>(null);

  useEffect(() => {
    apiFetch<{ connected: boolean }>('/api/ai/status')
      .then((res) => setConnected(res.connected))
      .catch(() => setConnected(false));
  }, []);

  const currentTool = TOOLS.find((t) => t.id === mode) || TOOLS[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = prompt.trim();
    if (!text || busy) return;
    setError('');
    setBusy(true);
    const nextHistory = mode === 'chat' ? [...turns] : [];
    setTurns((prev) => [...prev, { role: 'user', text }]);
    setPrompt('');
    try {
      const res = await apiFetch<{ output: string }>('/api/ai/run', {
        method: 'POST',
        body: JSON.stringify({ mode, prompt: text, history: nextHistory }),
      });
      setTurns((prev) => [...prev, { role: 'assistant', text: res.output }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 응답을 가져오지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F1F5F9]">One.base AI</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            서버에 안전하게 연결된 Gemini 기반 도구입니다.
            {connected === false ? ' (API 키가 연결되지 않아 실행이 제한됩니다.)' : ''}
          </p>
        </div>
        {turns.length > 0 && (
          <button
            onClick={() => {
              setTurns([]);
              setError('');
            }}
            className="px-3 py-1.5 text-xs bg-[#172033] text-[#D1D5DB] rounded-lg hover:bg-[#24344E]"
          >
            대화 비우기
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 bg-[#0F1623] p-1.5 rounded-xl border border-[#1F2D45]">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setMode(t.id);
              setError('');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              mode === t.id ? 'bg-[#1E2B42] text-white' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <span className="text-[#818CF8]">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      <div className="bg-[#0F1623] border border-[#1F2D45] rounded-2xl flex flex-col min-h-[460px] overflow-hidden">
        <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[500px]">
          {turns.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Sparkles className="w-6 h-6 text-[#818CF8] mx-auto opacity-80" />
              <p className="text-sm text-[#D1D5DB]">{currentTool.label}</p>
              <p className="text-xs text-[#94A3B8]">아래 입력창에 요청 내용을 입력해 실행하세요.</p>
            </div>
          ) : (
            turns.map((turn, idx) => (
              <div
                key={idx}
                className={`max-w-3xl rounded-xl p-4 text-sm leading-relaxed whitespace-pre-wrap ${
                  turn.role === 'user'
                    ? 'ml-auto bg-[#172033] text-white'
                    : 'mr-auto bg-[#0B111E] border border-[#1F2D45] text-[#E5E7EB]'
                }`}
              >
                {turn.text}
              </div>
            ))
          )}
          {busy && <p className="text-xs text-[#94A3B8]">응답 생성 중...</p>}
          {error && (
            <p className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded-lg p-3">
              {error}
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-4 border-t border-[#1F2D45] flex items-end gap-2">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={currentTool.placeholder}
            rows={2}
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-[#080C14] border border-[#23324B] rounded-xl text-white focus:outline-none focus:border-[#818CF8]"
          />
          <button
            type="submit"
            disabled={busy || connected === false}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#F1F5F9] text-[#080C14] rounded-xl hover:bg-white disabled:opacity-40 shrink-0"
          >
            <Send className="w-4 h-4" />
            실행
          </button>
        </form>
      </div>
    </div>
  );
};

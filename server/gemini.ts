import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export type AiToolMode =
  | 'chat'
  | 'write'
  | 'summarize'
  | 'translate'
  | 'code'
  | 'qa'
  | 'chat_summary'
  | 'reply_suggest';

const MODE_INSTRUCTIONS: Record<AiToolMode, string> = {
  chat: '당신은 One.base 플랫폼의 AI 도구입니다. 한국어로 명확하고 정중하며 실용적으로 답변하세요.',
  write: '당신은 글 작성 보조 도구입니다. 사용자가 요청한 목적과 톤에 맞게 구조화되고 자연스러운 한국어 초안을 작성하세요.',
  summarize: '당신은 문서 요약 도구입니다. 핵심 내용, 주요 근거, 실행 항목을 간결한 글머리 기호로 정리하세요.',
  translate: '당신은 번역 도구입니다. 원문의 뉘앙스와 문맥을 정확하게 유지하여 자연스럽게 번역하세요. 한국어는 영어로, 다른 언어는 한국어로 번역하되 사용자가 언어를 지정하면 해당 언어를 따르세요.',
  code: '당신은 코드 설명 및 리뷰 도구입니다. 동작 원리, 시간 복잡도, 주의할 점, 개선 제안을 명확하게 설명하세요.',
  qa: '당신은 질문 답변 도구입니다. 정확하고 검증 가능한 설명을 단계별로 제시하세요.',
  chat_summary: '당신은 채팅 내용 요약 도구입니다. 대화의 핵심 안건, 합의된 결정, 남은 할 일을 간결하게 정리하세요.',
  reply_suggest: '당신은 답장 추천 도구입니다. 대화 맥락에 어울리는 서로 다른 톤(공손함, 간결함, 친근함)의 답장 3가지를 제시하세요.',
};

export async function runOnebaseAi(
  mode: AiToolMode,
  prompt: string,
  history?: { role: 'user' | 'assistant'; text: string }[],
): Promise<string> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('AI API 키가 설정되지 않았습니다. Settings > Secrets 패널에서 GEMINI_API_KEY를 확인해 주세요.');
  }

  const systemInstruction = MODE_INSTRUCTIONS[mode] || MODE_INSTRUCTIONS.chat;

  const inputPayload =
    history && history.length > 0
      ? [
          ...history.slice(-10).map((turn) => ({
            type: turn.role === 'user' ? ('user_input' as const) : ('model_output' as const),
            content: [{ type: 'text' as const, text: turn.text }],
          })),
          { type: 'user_input' as const, content: [{ type: 'text' as const, text: prompt }] },
        ]
      : prompt;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputPayload,
    system_instruction: systemInstruction,
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('AI 응답이 비어 있습니다. 다시 시도해 주세요.');
  }
  return text;
}

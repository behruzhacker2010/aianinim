import { GoogleGenAI } from '@google/genai';
import type { MessageChannel, ReplyRulesConfig, ReplyTone } from '../src/types/bot.ts';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

const TONE_LABELS: Record<ReplyTone, string> = {
  friendly: "Do'stona, samimiy va iliq ohangda javob ber.",
  formal: "Rasmiy, madaniyatli va professional ohangda javob ber.",
  concise: "Qisqa, lo'nda va aniq (1-3 gap) javob ber.",
  detailed: "Batafsil, tushunarli va to'liq misollar bilan javob ber.",
};

function extractReadableAiError(err: unknown): { message: string; transient: boolean } {
  if (!err || typeof err !== 'object') {
    return { message: String(err || 'AI xizmatida xatolik'), transient: false };
  }
  const anyErr = err as {
    status?: number;
    message?: string;
    error?: { code?: number; status?: string; message?: string };
    data$?: {
      httpMeta?: { response?: { status?: number } };
      error?: { code?: number; status?: string; message?: string };
    };
  };

  const nestedError = anyErr.data$?.error ?? anyErr.error;
  const code = nestedError?.code ?? anyErr.status ?? anyErr.data$?.httpMeta?.response?.status;
  const rawMessage = nestedError?.message ?? anyErr.message ?? 'AI xizmatida xatolik yuz berdi';

  const transient =
    code === 503 ||
    code === 429 ||
    code === 500 ||
    rawMessage.includes('503') ||
    rawMessage.includes('UNAVAILABLE') ||
    rawMessage.includes('high demand') ||
    rawMessage.includes('RESOURCE_EXHAUSTED');

  return { message: rawMessage, transient };
}

export async function generateBotReply(params: {
  userMessage: string;
  channel: MessageChannel;
  rules: ReplyRulesConfig;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  isWaitingFallback?: boolean;
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const ai = getAiClient();
  if (!ai) {
    return {
      ok: false,
      error: "GEMINI_API_KEY sozlanmagan. Iltimos, Settings > Secrets bo'limida tekshiring.",
    };
  }

  const channelContext =
    params.channel === 'anonymous'
      ? params.isWaitingFallback
        ? "Hozir foydalanuvchi anonim suhbatdosh kutish navbatida turibdi. Uning xabariga qisqa va qiziqarli avtomatik javob ber, suhbatdosh topilguncha zeriktirma."
        : "Bu xabar anonim chat ichidan keldi. Qoidalarga ko'ra foydali va neytral avtomatik javob ber, shaxsiy ma'lumotlarni oshkor qilma."
      : "Bu xabar botga shaxsiy (direct) chat orqali keldi.";

  const systemInstruction = [
    "Siz Telegram botning avtomatik javob beruvchi AI tizimisiz.",
    `Akaunt egasi belgilagan javob berish tartibi:\n"""\n${params.rules.systemPrompt}\n"""`,
    `Javob uslubi: ${TONE_LABELS[params.rules.tone]}`,
    channelContext,
    "Javobni tabiiy matnda yoz (Telegram uchun qulay, ortiqcha markdown belgilarsiz).",
  ].join('\n\n');

  const recentHistory = params.history.slice(-8);
  const contextTranscript =
    recentHistory.length > 0
      ? recentHistory
          .map((turn) => `${turn.role === 'user' ? 'Foydalanuvchi' : 'Bot'}: ${turn.text}`)
          .join('\n') + `\nFoydalanuvchi: ${params.userMessage}`
      : params.userMessage;

  const maxAttempts = 3;
  let lastErrorMsg = 'AI xizmatida xatolik yuz berdi';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: contextTranscript,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const replyText = interaction.output_text?.trim();
      if (!replyText) {
        return { ok: false, error: "AI bo'sh javob qaytardi." };
      }
      return { ok: true, text: replyText };
    } catch (err) {
      const parsed = extractReadableAiError(err);
      lastErrorMsg = parsed.message;
      console.warn(`Gemini attempt ${attempt}/${maxAttempts} failed: ${parsed.message}`);

      if (!parsed.transient || attempt === maxAttempts) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 900));
    }
  }

  return { ok: false, error: lastErrorMsg };
}

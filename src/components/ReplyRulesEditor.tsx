import { Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { KeywordRule, ReplyRulesConfig, ReplyTone, RuleScope } from '../types/bot';

interface ReplyRulesEditorProps {
  rules: ReplyRulesConfig | null;
  onSaved: (next: ReplyRulesConfig) => void;
}

const TONE_OPTIONS: Array<{ value: ReplyTone; label: string }> = [
  { value: 'friendly', label: "Do'stona" },
  { value: 'formal', label: 'Rasmiy' },
  { value: 'concise', label: 'Qisqa' },
  { value: 'detailed', label: 'Batafsil' },
];

const PROMPT_PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Shaxsiy yordamchi',
    prompt:
      "Sen mening shaxsiy Telegram yordamchimsan. Menga kelgan xabarlarga o'zbek tilida xushmuomala va aniq javob ber. Agar muhim masala bo'lsa, tez orada o'zim javob yozishimni bildir.",
  },
  {
    label: 'Biznes / Mijozlar',
    prompt:
      "Sen mijozlar bilan ishlovchi yordamchisan. Barcha savollarga muloyim, aniq va qisqa javob ber. Narx yoki buyurtma so'ralsa, kerakli ma'lumotlarni so'rab qol.",
  },
  {
    label: 'Anonim chat moderatori',
    prompt:
      "Foydalanuvchilar bilan samimiy muloqot qil. Anonim chatda odob-axloq qoidalarini eslatib tur va savollarga qiziqarli javob qaytar.",
  },
];

export function ReplyRulesEditor({ rules, onSaved }: ReplyRulesEditorProps) {
  const [systemPrompt, setSystemPrompt] = useState('');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [autoReplyPrivate, setAutoReplyPrivate] = useState(true);
  const [autoReplyAnonymous, setAutoReplyAnonymous] = useState(false);
  const [aiFallbackWhenNoPartner, setAiFallbackWhenNoPartner] = useState(true);
  const [tone, setTone] = useState<ReplyTone>('friendly');
  const [keywordRules, setKeywordRules] = useState<KeywordRule[]>([]);

  const [newTrigger, setNewTrigger] = useState('');
  const [newResponse, setNewResponse] = useState('');
  const [newScope, setNewScope] = useState<RuleScope>('both');

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!rules) return;
    setSystemPrompt(rules.systemPrompt);
    setWelcomeMessage(rules.welcomeMessage);
    setAutoReplyPrivate(rules.autoReplyPrivate);
    setAutoReplyAnonymous(rules.autoReplyAnonymous);
    setAiFallbackWhenNoPartner(rules.aiFallbackWhenNoPartner);
    setTone(rules.tone);
    setKeywordRules(rules.keywordRules);
  }, [rules]);

  const handleAddKeywordRule = () => {
    const trigger = newTrigger.trim();
    const response = newResponse.trim();
    if (!trigger || !response) return;

    const created: KeywordRule = {
      id: `rule_${Date.now()}`,
      trigger,
      response,
      scope: newScope,
      enabled: true,
    };
    setKeywordRules((prev) => [...prev, created]);
    setNewTrigger('');
    setNewResponse('');
    setStatusMessage(null);
  };

  const handleToggleRule = (id: string) => {
    setKeywordRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
    setStatusMessage(null);
  };

  const handleRemoveRule = (id: string) => {
    setKeywordRules((prev) => prev.filter((r) => r.id !== id));
    setStatusMessage(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemPrompt,
          welcomeMessage,
          autoReplyPrivate,
          autoReplyAnonymous,
          aiFallbackWhenNoPartner,
          tone,
          keywordRules,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage({ type: 'err', text: data.error ?? 'Saqlashda xatolik yuz berdi' });
        return;
      }
      onSaved(data as ReplyRulesConfig);
      setStatusMessage({
        type: 'ok',
        text: 'Prompt va javob berish tartibi saqlandi. Bot endi shu tartibda javob beradi.',
      });
    } catch {
      setStatusMessage({ type: 'err', text: "Server bilan bog'lanishda xatolik." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="tartib" className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            AI Prompt va javob berish tartibi
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Bot qanday javob berishi kerakligini (AI prompt) qo&apos;lda yozing va saqlang.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !rules}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 transition-colors whitespace-nowrap shrink-0"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          {saving ? 'Saqlanmoqda...' : 'Promptni saqlash'}
        </button>
      </div>

      {statusMessage && (
        <div
          role="status"
          className={`border-b px-6 py-3 text-sm font-medium ${
            statusMessage.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left: Main AI Prompt & Keyword Rules */}
        <div className="space-y-6 p-6 lg:col-span-8">
          <div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label
                htmlFor="system-prompt"
                className="block text-sm font-semibold text-slate-900"
              >
                Bot qanday javob berishi kerak? (Asosiy AI Prompt)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {PROMPT_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setSystemPrompt(preset.prompt);
                      setStatusMessage(null);
                    }}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Masalan: kimligingiz, qaysi tilda yozishi, ish vaqti, narxlar yoki foydalanuvchilarga beriladigan aniq javob qoidalari.
            </p>
            <textarea
              id="system-prompt"
              rows={5}
              value={systemPrompt}
              onChange={(e) => {
                setSystemPrompt(e.target.value);
                setStatusMessage(null);
              }}
              placeholder="Bot uchun AI promptni shu yerga yozing..."
              className="mt-2.5 w-full rounded-lg border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="welcome-message"
              className="block text-sm font-semibold text-slate-900"
            >
              Salomlashish xabari (/start buyrug&apos;i uchun)
            </label>
            <textarea
              id="welcome-message"
              rows={3}
              value={welcomeMessage}
              onChange={(e) => {
                setWelcomeMessage(e.target.value);
                setStatusMessage(null);
              }}
              className="mt-2 w-full rounded-lg border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Keyword Rules */}
          <div className="border-t border-slate-200 pt-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Tezkor kalit so&apos;z qoidalari
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Xabarda quyidagi so&apos;z uchrasa, AI kutmasdan siz yozgan tayyor javob yuboriladi.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {keywordRules.length} ta qoida
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <input
                type="text"
                value={newTrigger}
                onChange={(e) => setNewTrigger(e.target.value)}
                placeholder="Kalit so'z (masalan: narx)"
                aria-label="Kalit so'z"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none sm:col-span-3"
              />
              <input
                type="text"
                value={newResponse}
                onChange={(e) => setNewResponse(e.target.value)}
                placeholder="Tayyor javob matni..."
                aria-label="Tayyor javob matni"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none sm:col-span-5"
              />
              <select
                value={newScope}
                onChange={(e) => setNewScope(e.target.value as RuleScope)}
                aria-label="Qo'llanish sohasi"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-700 focus:border-sky-600 focus:outline-none sm:col-span-2"
              >
                <option value="both">Ikkalasida</option>
                <option value="private">Shaxsiy</option>
                <option value="anonymous">Anonim</option>
              </select>
              <button
                type="button"
                onClick={handleAddKeywordRule}
                disabled={!newTrigger.trim() || !newResponse.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap sm:col-span-2"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Qo&apos;shish
              </button>
            </div>

            {keywordRules.length > 0 ? (
              <div className="mt-4 divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {keywordRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-900">
                          {rule.trigger}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {rule.scope === 'both'
                            ? 'Shaxsiy va anonim'
                            : rule.scope === 'private'
                              ? 'Faqat shaxsiy'
                              : 'Faqat anonim'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={rule.enabled ? 'text-emerald-700' : 'text-slate-400'}>
                          {rule.enabled ? 'Faol' : 'O‘chiq'}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-sm text-slate-700">{rule.response}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleRule(rule.id)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        {rule.enabled ? 'O‘chirish' : 'Yoqish'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveRule(rule.id)}
                        aria-label="Qoidani o'chirish"
                        className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">
                Hozircha qo&apos;shimcha kalit so&apos;z qoidalari yo&apos;q. Yuqoridan qo&apos;shishingiz mumkin.
              </p>
            )}
          </div>
        </div>

        {/* Right: Channel Toggles & Tone */}
        <div className="space-y-6 p-6 lg:col-span-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Avto-javob yo&apos;nalishlari</h3>
            <p className="mt-1 text-xs text-slate-500">
              Bot qaysi chat turlarida avtomatik javob berishini tanlang.
            </p>

            <div className="mt-4 space-y-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <div>
                  <span className="block text-sm font-medium text-slate-900">
                    Shaxsiy xabarlarga avto-javob
                  </span>
                  <span className="block text-xs text-slate-500">
                    Botga yoki Telegram Business akkauntga kelgan xabarlarga AI javob beradi.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={autoReplyPrivate}
                  onChange={(e) => {
                    setAutoReplyPrivate(e.target.checked);
                    setStatusMessage(null);
                  }}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-3 border-t border-slate-100 pt-4">
                <div>
                  <span className="block text-sm font-medium text-slate-900">
                    Anonim chatga avto-javob
                  </span>
                  <span className="block text-xs text-slate-500">
                    Anonim juftlik suhbatida ham AI yordamchi prompt asosida javob qaytaradi.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={autoReplyAnonymous}
                  onChange={(e) => {
                    setAutoReplyAnonymous(e.target.checked);
                    setStatusMessage(null);
                  }}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-3 border-t border-slate-100 pt-4">
                <div>
                  <span className="block text-sm font-medium text-slate-900">
                    Navbatda AI suhbatdosh
                  </span>
                  <span className="block text-xs text-slate-500">
                    Anonim suhbatdosh topilguncha AI foydalanuvchi bilan muloqot qilib turadi.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={aiFallbackWhenNoPartner}
                  onChange={(e) => {
                    setAiFallbackWhenNoPartner(e.target.checked);
                    setStatusMessage(null);
                  }}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                />
              </label>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-6">
            <h3 className="text-sm font-semibold text-slate-900">Javob ohangi</h3>
            <p className="mt-1 text-xs text-slate-500">
              Avtomatik javoblarning uslubi va uzunligini belgilang.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
              {TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setTone(opt.value);
                    setStatusMessage(null);
                  }}
                  className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    tone === opt.value
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 text-xs text-slate-500">
            {rules?.updatedAt
              ? `Oxirgi yangilanish: ${new Date(rules.updatedAt).toLocaleString('uz-UZ')}`
              : 'Yuklanmoqda...'}
          </div>
        </div>
      </div>
    </section>
  );
}

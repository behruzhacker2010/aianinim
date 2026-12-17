import { LogOut, RefreshCw, Save, Search, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  BotMessageLog,
  BotUserSummary,
  PublicStats,
  ReplyRulesConfig,
  TelegramDiagnostics,
} from '../types/bot';

interface AdminPanelProps {
  token: string;
  adminLogin: string;
  rules: ReplyRulesConfig | null;
  onRulesSaved: (next: ReplyRulesConfig) => void;
  onClose: () => void;
  onLogout: () => void;
  onStatsUpdate: (stats: PublicStats) => void;
}

type CategoryFilter = 'all' | 'ai_reply' | 'anonymous_chat' | 'private_chat';
type AdminViewTab = 'messages' | 'prompt';

const MODE_LABELS: Record<BotUserSummary['mode'], string> = {
  idle: 'Tayyor',
  waiting: 'Navbatda',
  paired: 'Anonim juftlikda',
  ai_private: 'Shaxsiy AI',
};

export function AdminPanel({
  token,
  adminLogin,
  rules,
  onRulesSaved,
  onClose,
  onLogout,
  onStatsUpdate,
}: AdminPanelProps) {
  const [adminTab, setAdminTab] = useState<AdminViewTab>('messages');
  const [messages, setMessages] = useState<BotMessageLog[]>([]);
  const [users, setUsers] = useState<BotUserSummary[]>([]);
  const [telegram, setTelegram] = useState<TelegramDiagnostics>({
    connected: false,
    username: null,
    maskedToken: null,
    updatesReceived: 0,
    businessConnectionsCount: 0,
    lastUpdateAt: null,
    lastError: null,
  });

  const [category, setCategory] = useState<CategoryFilter>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [streamConnected, setStreamConnected] = useState(false);

  const [botTokenInput, setBotTokenInput] = useState('');
  const [botConnecting, setBotConnecting] = useState(false);
  const [botFeedback, setBotFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Prompt editing inside Admin Panel
  const [promptDraft, setPromptDraft] = useState(rules?.systemPrompt ?? '');
  const [autoPrivateDraft, setAutoPrivateDraft] = useState(rules?.autoReplyPrivate ?? true);
  const [autoAnonDraft, setAutoAnonDraft] = useState(rules?.autoReplyAnonymous ?? false);
  const [promptSaving, setPromptSaving] = useState(false);
  const [promptSavedMsg, setPromptSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!rules) return;
    setPromptDraft(rules.systemPrompt);
    setAutoPrivateDraft(rules.autoReplyPrivate);
    setAutoAnonDraft(rules.autoReplyAnonymous);
  }, [rules]);

  const fetchAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('category', category);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/admin/messages?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      setMessages(data.messages ?? []);
      setUsers(data.users ?? []);
      if (data.telegram) setTelegram(data.telegram);
      if (data.stats) onStatsUpdate(data.stats);
    } catch {
      // ignore transient
    } finally {
      setLoading(false);
    }
  }, [token, category, search, onLogout, onStatsUpdate]);

  useEffect(() => {
    void fetchAdminData();
  }, [fetchAdminData]);

  // Authenticated SSE live stream for real-time incoming messages
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function connectStream() {
      try {
        const res = await fetch('/api/admin/stream', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          setStreamConnected(false);
          return;
        }
        setStreamConnected(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const lines = frame.split('\n');
            let eventName = '';
            let dataLine = '';
            for (const line of lines) {
              if (line.startsWith('event: ')) eventName = line.slice(7).trim();
              if (line.startsWith('data: ')) dataLine = line.slice(6).trim();
            }
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine);
              if (eventName === 'message') {
                const incoming = parsed as BotMessageLog;
                setMessages((prev) => [incoming, ...prev].slice(0, 300));
              } else if (eventName === 'stats') {
                onStatsUpdate(parsed as PublicStats);
              }
            } catch {
              // ignore malformed chunk
            }
          }
        }
      } catch {
        if (active) setStreamConnected(false);
      }
    }

    void connectStream();
    return () => {
      active = false;
      controller.abort();
      setStreamConnected(false);
    };
  }, [token, onStatsUpdate]);

  const handleConnectTelegram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!botTokenInput.trim()) return;
    setBotConnecting(true);
    setBotFeedback(null);
    try {
      const res = await fetch('/api/admin/telegram/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ token: botTokenInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBotFeedback({ type: 'err', text: data.error ?? 'Ulanishda xatolik.' });
        return;
      }
      setBotTokenInput('');
      setTelegram(data.telegram);
      if (data.stats) onStatsUpdate(data.stats);
      setBotFeedback({
        type: 'ok',
        text: `@${data.telegram.username} boti ulandi! Endi Telegram Business orqali akkauntingizga yoki to'g'ridan-to'g'ri botga yozilgan xabarlarga javob beradi.`,
      });
    } catch {
      setBotFeedback({ type: 'err', text: "Server bilan bog'lanishda xatolik." });
    } finally {
      setBotConnecting(false);
    }
  };

  const handleDisconnectTelegram = async () => {
    setBotFeedback(null);
    try {
      const res = await fetch('/api/admin/telegram/disconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setTelegram(data.telegram);
      if (data.stats) onStatsUpdate(data.stats);
      setBotFeedback({ type: 'ok', text: 'Telegram bot ulanishi to‘xtatildi.' });
    } catch {
      setBotFeedback({ type: 'err', text: 'Uzishda xatolik.' });
    }
  };

  const handleSavePromptInAdmin = async () => {
    setPromptSaving(true);
    setPromptSavedMsg(null);
    try {
      const res = await fetch('/api/rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemPrompt: promptDraft,
          autoReplyPrivate: autoPrivateDraft,
          autoReplyAnonymous: autoAnonDraft,
        }),
      });
      if (res.ok) {
        const updated = (await res.json()) as ReplyRulesConfig;
        onRulesSaved(updated);
        setPromptSavedMsg('AI prompt saqlandi.');
      }
    } finally {
      setPromptSaving(false);
    }
  };

  const handleClearMessages = async () => {
    try {
      const res = await fetch('/api/admin/messages', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setMessages([]);
        if (data.stats) onStatsUpdate(data.stats);
      }
    } catch {
      // ignore
    }
  };

  const filteredMessages = messages.filter((m) => {
    if (category !== 'all' && m.category !== category) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        m.userText.toLowerCase().includes(q) ||
        (m.botReply ?? '').toLowerCase().includes(q) ||
        m.senderAlias.toLowerCase().includes(q) ||
        (m.recipientAlias ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Admin boshqaruv paneli"
      className="fixed inset-0 z-50 flex flex-col bg-slate-50"
    >
      {/* Admin Top Header */}
      <header className="flex items-center justify-between gap-6 border-b border-slate-200 bg-white px-6 py-4">
        <div className="flex items-center gap-4 min-w-0">
          <h2 className="font-display text-lg font-bold text-slate-900 whitespace-nowrap">
            Admin Panel
          </h2>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setAdminTab('messages')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                adminTab === 'messages'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Xabarlar oqimi
            </button>
            <button
              type="button"
              onClick={() => setAdminTab('prompt')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                adminTab === 'prompt'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              AI Prompt
            </button>
          </div>
          <span className="hidden text-xs text-slate-500 md:inline whitespace-nowrap">
            {adminLogin}
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            {streamConnected ? 'Jonli oqim faol' : 'Qayta ulanmoqda'}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void fetchAdminData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Yangilash
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Chiqish
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Yopish
          </button>
        </div>
      </header>

      {/* Main Admin Workspace */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 overflow-hidden p-6 lg:grid-cols-12">
        {/* Left: Messages OR Prompt Tab */}
        {adminTab === 'messages' ? (
          <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-8">
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'Barchasi' },
                    { id: 'ai_reply', label: 'AI suhbatlar' },
                    { id: 'anonymous_chat', label: 'Anonim chat' },
                    { id: 'private_chat', label: 'Shaxsiy' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategory(tab.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      category === tab.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1 sm:w-56">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Xabarlarni qidirish..."
                    aria-label="Xabarlarni qidirish"
                    className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleClearMessages}
                  aria-label="Xabarlar tarixini tozalash"
                  className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
              {loading && filteredMessages.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">Xabarlar yuklanmoqda...</div>
              ) : filteredMessages.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-medium text-slate-700">Hozircha xabarlar topilmadi</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Telegram botdan, Telegram Business akkauntingizdan yoki web simulyatordan kelgan barcha AI va anonim suhbatlar shu yerda jonli ko&apos;rinadi.
                  </p>
                </div>
              ) : (
                filteredMessages.map((item) => (
                  <div key={item.id} className="space-y-2 px-5 py-4 hover:bg-slate-50/70">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{item.senderAlias}</span>
                        {item.recipientAlias && (
                          <>
                            <span aria-hidden="true">→</span>
                            <span className="font-semibold text-slate-700">
                              {item.recipientAlias}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{item.source === 'telegram' ? 'Telegram' : 'Simulyator'}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.category === 'ai_reply'
                            ? 'AI Avto-javob'
                            : item.category === 'anonymous_chat'
                              ? 'Anonim xabar'
                              : item.category === 'system'
                                ? 'Tizim'
                                : 'Shaxsiy'}
                        </span>
                        {item.ruleMatched && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-sky-700">Qoida: {item.ruleMatched}</span>
                          </>
                        )}
                      </div>
                      <span className="font-mono tabular-nums text-slate-400">
                        {new Date(item.timestamp).toLocaleTimeString('uz-UZ', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>

                    <p className="text-sm text-slate-900 whitespace-pre-line">{item.userText}</p>

                    {item.botReply && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700 whitespace-pre-line">
                        <span className="mr-1.5 font-semibold text-slate-900">Bot javobi:</span>
                        {item.botReply}
                      </div>
                    )}

                    {item.deliveryError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800">
                        Yuborishda xatolik: {item.deliveryError}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 lg:col-span-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Bot AI Prompti va Avto-Javob Sozlamasi
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Bot qanday javob berishi kerakligini shu yerdan ham darhol tahrirlashingiz mumkin.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSavePromptInAdmin}
                disabled={promptSaving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                {promptSaving ? 'Saqlanmoqda...' : 'Saqlash'}
              </button>
            </div>

            {promptSavedMsg && (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                {promptSavedMsg}
              </div>
            )}

            <div className="mt-5 space-y-5">
              <div>
                <label htmlFor="admin-prompt-textarea" className="block text-xs font-semibold text-slate-800">
                  Asosiy AI Prompt (Javob berish tartibi)
                </label>
                <textarea
                  id="admin-prompt-textarea"
                  rows={7}
                  value={promptDraft}
                  onChange={(e) => {
                    setPromptDraft(e.target.value);
                    setPromptSavedMsg(null);
                  }}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 p-3.5">
                  <span className="text-xs font-medium text-slate-900">
                    Shaxsiy va Business xabarlarga avto-javob
                  </span>
                  <input
                    type="checkbox"
                    checked={autoPrivateDraft}
                    onChange={(e) => setAutoPrivateDraft(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 p-3.5">
                  <span className="text-xs font-medium text-slate-900">
                    Anonim chat xabarlariga avto-javob
                  </span>
                  <input
                    type="checkbox"
                    checked={autoAnonDraft}
                    onChange={(e) => setAutoAnonDraft(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600"
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Right: Telegram Connection, Diagnostics & Active Users */}
        <div className="flex flex-col gap-6 overflow-y-auto lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Telegram Bot Ulanishi
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              1) @BotFather da Business Mode ni yoqing. 2) Telegram Settings → Telegram Business → Chatbots orqali botga javob berish (Reply) ruxsatini bering. 3) Boshqa akkauntdan sizga yozib sinab ko&apos;ring.
            </p>

            <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Bot holati:</span>
                <span
                  className={`font-semibold ${
                    telegram.connected ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {telegram.connected && telegram.username
                    ? `Ulangan (@${telegram.username})`
                    : 'Ulanmagan'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Qabul qilingan yangilanishlar:</span>
                <span className="font-mono text-slate-700 tabular-nums">
                  {telegram.updatesReceived} ta
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Telegram Business ulanishlar:</span>
                <span className="font-mono text-slate-700 tabular-nums">
                  {telegram.businessConnectionsCount} ta
                </span>
              </div>
              {telegram.maskedToken && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Token:</span>
                  <span className="font-mono text-slate-700">{telegram.maskedToken}</span>
                </div>
              )}
              {telegram.lastError && (
                <div className="mt-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                  Telegram xatosi: {telegram.lastError}
                </div>
              )}
            </div>

            {botFeedback && (
              <div
                className={`mt-3 rounded-lg border px-3 py-2 text-xs font-medium ${
                  botFeedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {botFeedback.text}
              </div>
            )}

            <form onSubmit={handleConnectTelegram} className="mt-4 space-y-2.5">
              <input
                type="password"
                value={botTokenInput}
                onChange={(e) => setBotTokenInput(e.target.value)}
                placeholder="123456789:ABCdefGhIJKlmNoPQR..."
                aria-label="Telegram bot tokeni"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={botConnecting || !botTokenInput.trim()}
                  className="flex-1 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
                >
                  {botConnecting ? 'Ulanmoqda...' : telegram.connected ? 'Qayta ulash' : 'Botni ulash'}
                </button>
                {telegram.connected && (
                  <button
                    type="button"
                    onClick={handleDisconnectTelegram}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Uzish
                  </button>
                )}
              </div>
            </form>
          </div>

          <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Foydalanuvchilar
              </h3>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {users.length} ta
              </span>
            </div>
            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
              {users.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">Hali foydalanuvchilar yo&apos;q.</p>
              ) : (
                users.map((u) => (
                  <div key={u.id} className="px-5 py-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">{u.alias}</span>
                      <span className="text-slate-500">{MODE_LABELS[u.mode]}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        {u.source === 'telegram' ? 'Telegram' : 'Simulyator'}
                        {u.partnerAlias ? ` · ${u.partnerAlias}` : ''}
                      </span>
                      <span className="font-mono tabular-nums">
                        {new Date(u.lastSeen).toLocaleTimeString('uz-UZ', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

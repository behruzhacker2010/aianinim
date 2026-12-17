import { RotateCcw, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PublicStats, SimulatorBubble, SimulatorUserState } from '../types/bot';

interface BotSimulatorProps {
  onStatsChange: (stats: PublicStats) => void;
}

type SimTab = 'private' | 'anonymous';

const MODE_TEXT: Record<SimulatorUserState['mode'], string> = {
  idle: 'Tayyor',
  waiting: 'Navbatda (suhbatdosh kutilmoqda)',
  paired: 'Anonim suhbatda',
  ai_private: 'AI yordamchi rejimi',
};

function ChatPane({
  title,
  userState,
  input,
  onInputChange,
  onSend,
  sending,
  quickCommands,
}: {
  title: string;
  userState: SimulatorUserState | undefined;
  input: string;
  onInputChange: (val: string) => void;
  onSend: (text: string) => void;
  sending: boolean;
  quickCommands: Array<{ label: string; cmd: string }>;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [userState?.messages.length]);

  const messages: SimulatorBubble[] = userState?.messages ?? [];

  return (
    <div className="flex h-[460px] flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">
            Holat: {userState ? MODE_TEXT[userState.mode] : 'Yuklanmoqda'}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {quickCommands.map((q) => (
            <button
              key={q.cmd}
              type="button"
              disabled={sending}
              onClick={() => onSend(q.cmd)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-slate-50/60 p-5">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center">
            <p className="max-w-xs text-xs leading-relaxed text-slate-500">
              Sinovni boshlash uchun yuqoridagi tezkor tugmalardan birini bosing yoki quyiga xabar yozing.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isSystem = msg.role === 'system';

            if (isSystem) {
              return (
                <div key={msg.id} className="flex justify-center">
                  <div className="max-w-md rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-center text-xs text-slate-600">
                    <span className="whitespace-pre-line">{msg.text}</span>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                  <span>
                    {isUser
                      ? 'Siz'
                      : msg.role === 'partner'
                        ? 'Anonim suhbatdosh'
                        : 'AnonimAI Bot'}
                  </span>
                  {msg.tag && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{msg.tag}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {new Date(msg.timestamp).toLocaleTimeString('uz-UZ', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div
                  className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                    isUser
                      ? 'bg-sky-600 text-white'
                      : msg.role === 'partner'
                        ? 'border border-slate-200 bg-white text-slate-900'
                        : 'border border-slate-200 bg-slate-100 text-slate-900'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim() || sending) return;
          onSend(input);
          onInputChange('');
        }}
        className="flex items-center gap-2 border-t border-slate-200 bg-white p-3.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder="Xabar yozing..."
          aria-label={`${title} xabar matni`}
          className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          Yuborish
        </button>
      </form>
    </div>
  );
}

export function BotSimulator({ onStatsChange }: BotSimulatorProps) {
  const [tab, setTab] = useState<SimTab>('private');
  const [users, setUsers] = useState<Record<
    'sim_private' | 'sim_anon_a' | 'sim_anon_b',
    SimulatorUserState
  > | null>(null);
  const [inputs, setInputs] = useState({
    sim_private: '',
    sim_anon_a: '',
    sim_anon_b: '',
  });
  const [sendingMap, setSendingMap] = useState<Record<string, boolean>>({});
  const [errorText, setErrorText] = useState<string | null>(null);

  const loadState = async () => {
    try {
      const res = await fetch('/api/simulator/state');
      if (!res.ok) return;
      const data = await res.json();
      setUsers(data.users);
      if (data.stats) onStatsChange(data.stats);
    } catch {
      // ignore initial transient
    }
  };

  useEffect(() => {
    void loadState();
  }, []);

  const sendMessage = async (
    userId: 'sim_private' | 'sim_anon_a' | 'sim_anon_b',
    text: string
  ) => {
    setErrorText(null);
    setSendingMap((prev) => ({ ...prev, [userId]: true }));
    try {
      const res = await fetch('/api/simulator/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, text }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorText(data.error ?? 'Xabar yuborishda xatolik');
        return;
      }
      setUsers(data.users);
      if (data.stats) onStatsChange(data.stats);
    } catch {
      setErrorText("Server bilan bog'lanishda xatolik.");
    } finally {
      setSendingMap((prev) => ({ ...prev, [userId]: false }));
    }
  };

  const handleReset = async () => {
    setErrorText(null);
    try {
      const res = await fetch('/api/simulator/reset', { method: 'POST' });
      const data = await res.json();
      setUsers(data.users);
      if (data.stats) onStatsChange(data.stats);
    } catch {
      setErrorText('Tozalashda xatolik yuz berdi.');
    }
  };

  return (
    <section id="simulator" className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Jonli bot sinovi
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Shaxsiy AI avto-javobni va ikki foydalanuvchi o&apos;rtasidagi anonim chatni shu yerdan sinab ko&apos;ring.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab('private')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'private'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Shaxsiy chat (AI)
            </button>
            <button
              type="button"
              onClick={() => setTab('anonymous')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'anonymous'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Anonim chat (2 kishi)
            </button>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Tozalash
          </button>
        </div>
      </div>

      {errorText && (
        <div className="border-b border-red-200 bg-red-50 px-6 py-2.5 text-xs font-medium text-red-800">
          {errorText}
        </div>
      )}

      {tab === 'private' ? (
        <ChatPane
          title="Shaxsiy chat (Bot bilan to'g'ridan-to'g'ri yozishma)"
          userState={users?.sim_private}
          input={inputs.sim_private}
          onInputChange={(val) => setInputs((p) => ({ ...p, sim_private: val }))}
          onSend={(text) => sendMessage('sim_private', text)}
          sending={Boolean(sendingMap.sim_private)}
          quickCommands={[
            { label: '/start', cmd: '/start' },
            { label: 'salom', cmd: 'salom' },
            { label: '/ai', cmd: '/ai' },
          ]}
        />
      ) : (
        <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <ChatPane
            title="1-foydalanuvchi (Anonim A)"
            userState={users?.sim_anon_a}
            input={inputs.sim_anon_a}
            onInputChange={(val) => setInputs((p) => ({ ...p, sim_anon_a: val }))}
            onSend={(text) => sendMessage('sim_anon_a', text)}
            sending={Boolean(sendingMap.sim_anon_a)}
            quickCommands={[
              { label: '/find', cmd: '/find' },
              { label: '/stop', cmd: '/stop' },
            ]}
          />
          <ChatPane
            title="2-foydalanuvchi (Anonim B)"
            userState={users?.sim_anon_b}
            input={inputs.sim_anon_b}
            onInputChange={(val) => setInputs((p) => ({ ...p, sim_anon_b: val }))}
            onSend={(text) => sendMessage('sim_anon_b', text)}
            sending={Boolean(sendingMap.sim_anon_b)}
            quickCommands={[
              { label: '/find', cmd: '/find' },
              { label: '/stop', cmd: '/stop' },
            ]}
          />
        </div>
      )}
    </section>
  );
}

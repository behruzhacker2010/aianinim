import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminAuthModal } from './components/AdminAuthModal';
import { AdminPanel } from './components/AdminPanel';
import { BotSimulator } from './components/BotSimulator';
import { ReplyRulesEditor } from './components/ReplyRulesEditor';
import { StatsAndCapabilities } from './components/StatsAndCapabilities';
import { TopBar } from './components/TopBar';
import type { PublicStats, ReplyRulesConfig } from './types/bot';

const INITIAL_STATS: PublicStats = {
  totalUsers: 0,
  activeAnonymousPairs: 0,
  waitingInQueue: 0,
  aiRepliesCount: 0,
  anonymousMessagesCount: 0,
  privateMessagesCount: 0,
  totalMessages: 0,
  telegramConnected: false,
  telegramBotUsername: null,
  businessConnectionsCount: 0,
  telegramLastError: null,
};

export default function App() {
  const [stats, setStats] = useState<PublicStats>(INITIAL_STATS);
  const [statsLoading, setStatsLoading] = useState(true);
  const [rules, setRules] = useState<ReplyRulesConfig | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminLogin, setAdminLogin] = useState<string>('');

  // Track pure Ctrl + Shift shortcut without interfering with Ctrl+Shift+I/R/C
  const adminTokenRef = useRef<string | null>(null);
  adminTokenRef.current = adminToken;

  const openAdminEntry = useCallback(() => {
    if (adminTokenRef.current) {
      setAdminOpen(true);
    } else {
      setAuthModalOpen(true);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuthModalOpen(false);
        return;
      }

      if (e.repeat) return;

      const isCtrlShift =
        (e.key === 'Shift' && e.ctrlKey && !e.altKey && !e.metaKey) ||
        (e.key === 'Control' && e.shiftKey && !e.altKey && !e.metaKey) ||
        (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a'));

      if (isCtrlShift) {
        openAdminEntry();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openAdminEntry]);

  // Initial load & live public stats SSE stream
  useEffect(() => {
    Promise.all([
      fetch('/api/stats').then((r) => r.json()),
      fetch('/api/rules').then((r) => r.json()),
    ])
      .then(([statsData, rulesData]) => {
        setStats(statsData as PublicStats);
        setRules(rulesData as ReplyRulesConfig);
      })
      .catch(() => undefined)
      .finally(() => setStatsLoading(false));

    const es = new EventSource('/api/stats/stream');
    es.addEventListener('stats', (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as PublicStats;
        setStats(parsed);
      } catch {
        // ignore
      }
    });

    return () => es.close();
  }, []);

  const handleAuthenticated = (token: string, login: string) => {
    setAdminToken(token);
    setAdminLogin(login);
    setAuthModalOpen(false);
    setAdminOpen(true);
  };

  const handleLogout = useCallback(() => {
    if (adminToken) {
      void fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
    }
    setAdminToken(null);
    setAdminLogin('');
    setAdminOpen(false);
  }, [adminToken]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar />

      <main className="mx-auto max-w-6xl space-y-8 px-6 pb-20">
        <StatsAndCapabilities stats={stats} loading={statsLoading} />
        <ReplyRulesEditor rules={rules} onSaved={(next) => setRules(next)} />
        <BotSimulator onStatsChange={setStats} />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>AnonimAI Bot — Telegram Anonim Chat va Avto-Javob Tizimi</span>
          <span>Admin panel uchun klaviaturada Ctrl + Shift tugmalarini bosing</span>
        </div>
      </footer>

      <AdminAuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      {adminOpen && adminToken && (
        <AdminPanel
          token={adminToken}
          adminLogin={adminLogin}
          rules={rules}
          onRulesSaved={(next) => setRules(next)}
          onClose={() => setAdminOpen(false)}
          onLogout={handleLogout}
          onStatsUpdate={setStats}
        />
      )}
    </div>
  );
}

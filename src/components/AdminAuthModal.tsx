import { Lock, X } from 'lucide-react';
import { useEffect, useState } from 'react';

interface AdminAuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, login: string) => void;
}

export function AdminAuthModal({ open, onClose, onAuthenticated }: AdminAuthModalProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setLoadingStatus(true);

    fetch('/api/admin/status')
      .then((res) => res.json())
      .then((data: { needsSetup: boolean }) => {
        setNeedsSetup(Boolean(data.needsSetup));
      })
      .catch(() => {
        setError("Server holatini tekshirib bo'lmadi.");
      })
      .finally(() => {
        setLoadingStatus(false);
      });
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!login.trim() || !password) {
      setError('Login va parolni kiriting.');
      return;
    }

    if (needsSetup && password !== confirmPassword) {
      setError('Parollar bir-biriga mos kelmadi.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: login.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Kirish amalga oshmadi.');
        return;
      }
      onAuthenticated(data.token, data.login);
    } catch {
      setError("Server bilan bog'lanishda xatolik.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 text-slate-700" aria-hidden="true" />
            <h2 id="admin-auth-title" className="font-display text-base font-semibold text-slate-900">
              {needsSetup ? 'Admin hisobini faollashtirish' : 'Admin panelga kirish'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {loadingStatus ? (
            <p className="py-4 text-center text-sm text-slate-500">Tekshirilmoqda...</p>
          ) : (
            <>
              <p className="text-xs leading-relaxed text-slate-600">
                {needsSetup
                  ? "Birinchi marta kirayotganingiz uchun admin login va parolini o'rnating. Bu ma'lumotlar serverda shifrlangan holda saqlanadi."
                  : "AI suhbatlari va barcha kelgan xabarlarni ko'rish uchun login hamda parolingizni kiriting."}
              </p>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="admin-login" className="block text-xs font-semibold text-slate-700">
                  Login
                </label>
                <input
                  id="admin-login"
                  type="text"
                  autoFocus
                  autoComplete="username"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  placeholder="admin"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Parol
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              {needsSetup && (
                <div>
                  <label
                    htmlFor="admin-confirm"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Parolni tasdiqlang
                  </label>
                  <input
                    id="admin-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {submitting
                    ? 'Tekshirilmoqda...'
                    : needsSetup
                      ? 'Saqlash va kirish'
                      : 'Kirish'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}

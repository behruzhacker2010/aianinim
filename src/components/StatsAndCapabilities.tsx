import type { PublicStats } from '../types/bot';

interface StatsAndCapabilitiesProps {
  stats: PublicStats;
  loading: boolean;
}

export function StatsAndCapabilities({ stats, loading }: StatsAndCapabilitiesProps) {
  const metricItems = [
    {
      label: 'Jami foydalanuvchilar',
      value: stats.totalUsers,
      detail:
        stats.telegramConnected && stats.telegramBotUsername
          ? `Ulangan: @${stats.telegramBotUsername}`
          : 'Telegram ulanmagan (Ctrl+Shift)',
    },
    {
      label: 'Faol anonim suhbatlar',
      value: stats.activeAnonymousPairs,
      detail: `${stats.waitingInQueue} kishi navbatda`,
    },
    {
      label: 'AI avto-javoblar',
      value: stats.aiRepliesCount,
      detail: 'Shaxsiy va anonim chat',
    },
    {
      label: 'Jami xabarlar',
      value: stats.totalMessages,
      detail: `${stats.anonymousMessagesCount} anonim / ${stats.privateMessagesCount} shaxsiy`,
    },
  ];

  const capabilities = [
    {
      index: '01.',
      title: 'Anonim 1-ga-1 suhbat',
      description:
        "Foydalanuvchilar /find orqali bir-birini tanimagan holda tasodifiy suhbatdosh bilan yozishadi.",
    },
    {
      index: '02.',
      title: 'Shaxsiy va Telegram Business avto-javob',
      description:
        "Botga kelgan xabarlarga ham, Telegram Business orqali akkauntingizga ulangan shaxsiy xabarlarga ham AI avtomatik javob beradi.",
    },
    {
      index: '03.',
      title: 'Qo‘lda yoziladigan AI Prompt',
      description:
        "Quyidagi oynadan botning javob berish tartibi va aniq kalit so'zlarni yozib, darhol ishga tushiring.",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Compact Hero + Live Statistics */}
      <section id="statistika" className="pt-6">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl space-y-1.5">
            <p className="text-xs font-medium text-slate-500">
              Telegram Bot Boshqaruv Tizimi
              <span className="mx-2 text-slate-300" aria-hidden="true">/</span>
              {stats.telegramConnected && stats.telegramBotUsername
                ? `Faol bot: @${stats.telegramBotUsername}${
                    stats.businessConnectionsCount > 0
                      ? ` · Biznes akkaunt ulangan (${stats.businessConnectionsCount})`
                      : ''
                  }`
                : 'Botni ulash uchun Ctrl + Shift bosib Admin Panelga kiring'}
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
              Anonim suhbat va aqlli avtomatik javob boti
            </h1>
          </div>
        </div>

        {stats.telegramLastError && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-xs font-medium text-amber-900">
            Telegram ogohlantirishi: {stats.telegramLastError}
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {metricItems.map((item, idx) => (
            <div
              key={item.label}
              className={`px-5 py-4 ${idx >= 2 ? 'sm:border-t sm:border-slate-200 lg:border-t-0' : ''} ${
                idx % 2 === 1 ? 'sm:border-l sm:border-slate-200' : ''
              }`}
            >
              <p className="text-xs font-medium text-slate-500">{item.label}</p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {loading ? '—' : item.value}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Concise Capabilities Div */}
      <section
        id="imkoniyatlar"
        className="rounded-xl border border-slate-200 bg-white px-6 py-5"
      >
        <div className="flex flex-col gap-1 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Bot nimalar qila oladi
          </h2>
          <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
            /start · /find · /stop · /ai
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-3">
          {capabilities.map((cap) => (
            <div key={cap.index} className="space-y-1">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-xs font-semibold text-sky-600 tabular-nums">
                  {cap.index}
                </span>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  {cap.title}
                </h3>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">{cap.description}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

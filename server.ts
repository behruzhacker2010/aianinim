import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { KeywordRule, ReplyRulesConfig, ReplyTone, SimulatorUserState } from './src/types/bot.ts';
import {
  authenticateAdmin,
  getAdminAuthStatus,
  requireAdminAuth,
  revokeSessionToken,
  setupInitialAdmin,
} from './server/auth.ts';
import { processBotMessage } from './server/botEngine.ts';
import { botStore } from './server/store.ts';
import {
  autoBootTelegramFromEnv,
  connectTelegramBot,
  getTelegramConnectionSummary,
  stopTelegramPolling,
} from './server/telegram.ts';

const VALID_TONES: ReplyTone[] = ['friendly', 'formal', 'concise', 'detailed'];

function sanitizeRulesPayload(body: unknown): Partial<ReplyRulesConfig> {
  if (!body || typeof body !== 'object') return {};
  const input = body as Record<string, unknown>;
  const patch: Partial<ReplyRulesConfig> = {};

  if (typeof input.systemPrompt === 'string') {
    patch.systemPrompt = input.systemPrompt.slice(0, 4000).trim();
  }
  if (typeof input.welcomeMessage === 'string') {
    patch.welcomeMessage = input.welcomeMessage.slice(0, 1500).trim();
  }
  if (typeof input.autoReplyPrivate === 'boolean') {
    patch.autoReplyPrivate = input.autoReplyPrivate;
  }
  if (typeof input.autoReplyAnonymous === 'boolean') {
    patch.autoReplyAnonymous = input.autoReplyAnonymous;
  }
  if (typeof input.aiFallbackWhenNoPartner === 'boolean') {
    patch.aiFallbackWhenNoPartner = input.aiFallbackWhenNoPartner;
  }
  if (typeof input.tone === 'string' && VALID_TONES.includes(input.tone as ReplyTone)) {
    patch.tone = input.tone as ReplyTone;
  }
  if (Array.isArray(input.keywordRules)) {
    const cleaned: KeywordRule[] = [];
    for (const item of input.keywordRules.slice(0, 50)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const trigger = typeof r.trigger === 'string' ? r.trigger.trim().slice(0, 120) : '';
      const response = typeof r.response === 'string' ? r.response.trim().slice(0, 1500) : '';
      const scope =
        r.scope === 'private' || r.scope === 'anonymous' || r.scope === 'both' ? r.scope : 'both';
      if (!trigger || !response) continue;
      cleaned.push({
        id: typeof r.id === 'string' && r.id ? r.id.slice(0, 64) : `rule_${Date.now()}_${cleaned.length}`,
        trigger,
        response,
        scope,
        enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
      });
    }
    patch.keywordRules = cleaned;
  }
  return patch;
}

function getSimulatorSnapshot(): Record<'sim_private' | 'sim_anon_a' | 'sim_anon_b', SimulatorUserState> {
  const specs: Array<{ id: 'sim_private' | 'sim_anon_a' | 'sim_anon_b'; alias: string }> = [
    { id: 'sim_private', alias: 'Shaxsiy Mijoz' },
    { id: 'sim_anon_a', alias: 'Anonim A (#101)' },
    { id: 'sim_anon_b', alias: 'Anonim B (#202)' },
  ];

  const result = {} as Record<'sim_private' | 'sim_anon_a' | 'sim_anon_b', SimulatorUserState>;
  for (const spec of specs) {
    const user = botStore.getOrCreateUser(spec.id, 'simulator', spec.alias);
    const partnerAlias = user.partnerId ? botStore.getUser(user.partnerId)?.alias : undefined;
    result[spec.id] = {
      userId: user.id,
      alias: user.alias,
      mode: user.mode,
      partnerAlias,
      messages: user.simBubbles,
    };
  }
  return result;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  // Public Bot Stats
  app.get('/api/stats', (_req, res) => {
    res.json(botStore.getStats());
  });

  // Public live stats stream (SSE without sensitive data)
  app.get('/api/stats/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`event: stats\ndata: ${JSON.stringify(botStore.getStats())}\n\n`);

    const onStats = (stats: unknown) => {
      res.write(`event: stats\ndata: ${JSON.stringify(stats)}\n\n`);
    };

    botStore.events.on('stats', onStats);
    req.on('close', () => {
      botStore.events.off('stats', onStats);
    });
  });

  // Owner Reply Rules (Javob berish tartibi)
  app.get('/api/rules', (_req, res) => {
    res.json(botStore.getRules());
  });

  app.put('/api/rules', (req, res) => {
    const patch = sanitizeRulesPayload(req.body);
    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: "Yaroqli ma'lumot yuborilmadi." });
      return;
    }
    const updated = botStore.updateRules(patch);
    res.json(updated);
  });

  // Interactive Bot Simulator endpoints (connected to real botEngine)
  app.get('/api/simulator/state', (_req, res) => {
    res.json({
      users: getSimulatorSnapshot(),
      stats: botStore.getStats(),
    });
  });

  app.post('/api/simulator/message', async (req, res) => {
    const body = (req.body ?? {}) as { userId?: unknown; text?: unknown };
    const allowedIds = ['sim_private', 'sim_anon_a', 'sim_anon_b'];
    if (typeof body.userId !== 'string' || !allowedIds.includes(body.userId)) {
      res.status(400).json({ error: "Noto'g'ri simulyator foydalanuvchisi." });
      return;
    }
    if (typeof body.text !== 'string' || !body.text.trim()) {
      res.status(400).json({ error: "Xabar matni bo'sh bo'lmasligi kerak." });
      return;
    }

    const aliasMap: Record<string, string> = {
      sim_private: 'Shaxsiy Mijoz',
      sim_anon_a: 'Anonim A (#101)',
      sim_anon_b: 'Anonim B (#202)',
    };

    try {
      await processBotMessage({
        userId: body.userId,
        source: 'simulator',
        text: body.text.slice(0, 1500),
        customAlias: aliasMap[body.userId],
      });
      res.json({
        users: getSimulatorSnapshot(),
        stats: botStore.getStats(),
      });
    } catch (err) {
      console.error('Simulator message error:', err);
      res.status(500).json({ error: "Xabarni qayta ishlashda xatolik yuz berdi." });
    }
  });

  app.post('/api/simulator/reset', (_req, res) => {
    botStore.resetSimulatorUsers();
    res.json({
      users: getSimulatorSnapshot(),
      stats: botStore.getStats(),
    });
  });

  // Admin Authentication endpoints
  app.get('/api/admin/status', (_req, res) => {
    res.json(getAdminAuthStatus());
  });

  app.post('/api/admin/setup', (req, res) => {
    const body = (req.body ?? {}) as { login?: unknown; password?: unknown };
    if (typeof body.login !== 'string' || typeof body.password !== 'string') {
      res.status(400).json({ error: "Login va parol kiritilishi shart." });
      return;
    }
    const result = setupInitialAdmin(body.login, body.password);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ token: result.token, login: result.login });
  });

  app.post('/api/admin/login', (req, res) => {
    const body = (req.body ?? {}) as { login?: unknown; password?: unknown };
    if (typeof body.login !== 'string' || typeof body.password !== 'string') {
      res.status(400).json({ error: "Login va parol kiritilishi shart." });
      return;
    }
    const result = authenticateAdmin(body.login, body.password);
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json({ token: result.token, login: result.login });
  });

  app.post('/api/admin/logout', (req, res) => {
    const authHeader = req.headers.authorization ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) revokeSessionToken(token);
    res.json({ ok: true });
  });

  // Protected Admin Panel Routes
  app.get('/api/admin/messages', requireAdminAuth, (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const channel = typeof req.query.channel === 'string' ? req.query.channel : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 200;

    res.json({
      messages: botStore.getMessages({ category, channel, search, limit }),
      users: botStore.getActiveUsersSummary(),
      stats: botStore.getStats(),
      telegram: getTelegramConnectionSummary(),
    });
  });

  app.delete('/api/admin/messages', requireAdminAuth, (_req, res) => {
    botStore.clearMessages();
    res.json({ ok: true, stats: botStore.getStats() });
  });

  app.get('/api/admin/stream', requireAdminAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const onMessage = (entry: unknown) => {
      res.write(`event: message\ndata: ${JSON.stringify(entry)}\n\n`);
    };
    const onStats = (stats: unknown) => {
      res.write(`event: stats\ndata: ${JSON.stringify(stats)}\n\n`);
    };

    botStore.events.on('message', onMessage);
    botStore.events.on('stats', onStats);

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      botStore.events.off('message', onMessage);
      botStore.events.off('stats', onStats);
    });
  });

  app.post('/api/admin/telegram/connect', requireAdminAuth, async (req, res) => {
    const body = (req.body ?? {}) as { token?: unknown };
    if (typeof body.token !== 'string' || !body.token.trim()) {
      res.status(400).json({ error: "Telegram bot tokenini kiriting." });
      return;
    }
    const result = await connectTelegramBot(body.token);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      telegram: getTelegramConnectionSummary(),
      stats: botStore.getStats(),
    });
  });

  app.post('/api/admin/telegram/disconnect', requireAdminAuth, (_req, res) => {
    stopTelegramPolling();
    res.json({
      ok: true,
      telegram: getTelegramConnectionSummary(),
      stats: botStore.getStats(),
    });
  });

  // Frontend serving (Vite dev middleware in dev, dist/ static in production)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`AnonimAI Bot server running on http://0.0.0.0:${port}`);
    void autoBootTelegramFromEnv();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

import type { TelegramDiagnostics } from '../src/types/bot.ts';
import { type DeliveryResult, processBotMessage, registerTelegramDelivery } from './botEngine.ts';
import { botStore } from './store.ts';

interface TelegramUser {
  id: number;
  first_name?: string;
  username?: string;
}

interface TelegramMessagePayload {
  message_id: number;
  from?: TelegramUser;
  chat: { id: number; type: string };
  text?: string;
  caption?: string;
  business_connection_id?: string;
  sender_business_bot?: TelegramUser;
}

interface TelegramBusinessConnection {
  id: string;
  user: TelegramUser;
  user_chat_id: number;
  is_enabled: boolean;
  can_reply?: boolean;
  rights?: {
    can_reply?: boolean;
  };
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessagePayload;
  business_connection?: TelegramBusinessConnection;
  business_message?: TelegramMessagePayload;
  edited_business_message?: TelegramMessagePayload;
  callback_query?: {
    id: string;
    from: TelegramUser;
    message?: { chat: { id: number } };
    data?: string;
  };
}

let activeToken: string | null = null;
let pollingActive = false;
let pollingAbort: AbortController | null = null;
let lastUpdateOffset = 0;

const disabledBusinessConnections = new Set<string>();

async function callTelegramApi<T>(
  token: string,
  method: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const data = (await res.json()) as {
    ok: boolean;
    result?: T;
    description?: string;
    error_code?: number;
  };
  return data;
}

function extractChatId(userId: string, fallbackChatId?: number): number | null {
  if (typeof fallbackChatId === 'number' && Number.isFinite(fallbackChatId)) {
    return fallbackChatId;
  }
  if (userId.startsWith('tg_biz_')) {
    const idx = userId.lastIndexOf('_');
    const last = idx !== -1 ? Number(userId.slice(idx + 1)) : NaN;
    return Number.isFinite(last) ? last : null;
  }
  if (userId.startsWith('tg_')) {
    const id = Number(userId.replace('tg_', ''));
    return Number.isFinite(id) ? id : null;
  }
  return null;
}

function formatTelegramError(description: string | undefined): string {
  const raw = description ?? 'Noma’lum Telegram API xatosi';
  if (raw.includes('BUSINESS_PEER_INVALID')) {
    return "Telegram Business bot o'zingizning Saqlangan xabarlaringizga (Saved Messages) javob bera olmaydi — boshqa Telegram akkauntdan sizga yozib sinab ko'ring.";
  }
  if (raw.includes('BUSINESS_CONNECTION_INVALID')) {
    return "Eski yoki uzilgan Telegram Business ulanishi. Telegram Business -> Chatbots bo'limida bot ulanishini tekshiring.";
  }
  if (raw.includes('not enough rights')) {
    return "Telegram Business sozlamasida botga 'Javob berish' (Reply to messages) ruxsati berilmagan.";
  }
  return raw;
}

async function sendTelegramMessage(
  userId: string,
  text: string,
  options?: { withMenu?: boolean; businessConnectionId?: string; telegramChatId?: number }
): Promise<DeliveryResult> {
  if (!activeToken) {
    return { ok: false, error: 'Telegram bot tokeni ulanmagan' };
  }
  const chatId = extractChatId(userId, options?.telegramChatId);
  if (chatId === null) {
    return { ok: false, error: 'Chat ID aniqlanmadi' };
  }

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
  };

  if (options?.businessConnectionId) {
    if (disabledBusinessConnections.has(options.businessConnectionId)) {
      return { ok: false, error: 'Eski yoki uzilgan Business ulanishi' };
    }
    payload.business_connection_id = options.businessConnectionId;
  } else if (options?.withMenu) {
    payload.reply_markup = {
      inline_keyboard: [
        [
          { text: 'Anonim suhbatdosh topish', callback_data: '/find' },
          { text: 'AI yordamchi', callback_data: '/ai' },
        ],
        [{ text: "Suhbatni to'xtatish", callback_data: '/stop' }],
      ],
    };
  }

  try {
    const res = await callTelegramApi(activeToken, 'sendMessage', payload);
    if (!res.ok) {
      if (res.description?.includes('BUSINESS_CONNECTION_INVALID') && options?.businessConnectionId) {
        disabledBusinessConnections.add(options.businessConnectionId);
        botStore.businessOwners.delete(options.businessConnectionId);
      }
      const friendly = formatTelegramError(res.description);
      botStore.telegramLastError = friendly;
      botStore.emitStats();
      console.warn('Telegram sendMessage rejected:', res.error_code, res.description);
      return { ok: false, error: friendly };
    }
    botStore.telegramLastError = null;
    botStore.emitStats();
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'sendMessage tarmoq xatosi';
    botStore.telegramLastError = msg;
    botStore.emitStats();
    console.warn('Telegram sendMessage network error:', msg);
    return { ok: false, error: msg };
  }
}

registerTelegramDelivery(sendTelegramMessage);

async function verifyBusinessConnection(
  connId: string
): Promise<{ valid: boolean; ownerId?: number }> {
  if (disabledBusinessConnections.has(connId)) {
    return { valid: false };
  }
  const existing = botStore.businessOwners.get(connId);
  if (existing !== undefined) {
    return { valid: true, ownerId: existing };
  }
  if (!activeToken) return { valid: false };

  try {
    const res = await callTelegramApi<TelegramBusinessConnection>(
      activeToken,
      'getBusinessConnection',
      { business_connection_id: connId }
    );
    if (!res.ok || !res.result) {
      if (res.description?.includes('BUSINESS_CONNECTION_INVALID')) {
        disabledBusinessConnections.add(connId);
      }
      return { valid: false };
    }

    const conn = res.result;
    if (!conn.is_enabled) {
      disabledBusinessConnections.add(conn.id);
      botStore.businessOwners.delete(conn.id);
      return { valid: false };
    }

    botStore.businessOwners.set(conn.id, conn.user.id);
    const canReply = conn.rights?.can_reply ?? conn.can_reply ?? true;
    if (!canReply) {
      botStore.telegramLastError =
        "Telegram Business sozlamasida botga 'Xabarlarga javob berish' ruxsati yoqilmagan.";
    }
    botStore.emitStats();
    return { valid: true, ownerId: conn.user.id };
  } catch {
    return { valid: true };
  }
}

async function handleIncomingTelegramUpdate(update: TelegramUpdate): Promise<void> {
  botStore.telegramUpdatesReceived += 1;
  botStore.telegramLastUpdateAt = new Date().toISOString();

  // 1. Telegram Business account connection event
  if (update.business_connection) {
    const conn = update.business_connection;
    if (conn.is_enabled) {
      disabledBusinessConnections.delete(conn.id);
      botStore.businessOwners.set(conn.id, conn.user.id);
      const canReply = conn.rights?.can_reply ?? conn.can_reply ?? true;
      if (!canReply) {
        botStore.telegramLastError =
          "Telegram Business sozlamasida botga 'Xabarlarga javob berish' ruxsati yoqilmagan.";
      } else {
        botStore.telegramLastError = null;
      }
    } else {
      disabledBusinessConnections.add(conn.id);
      botStore.businessOwners.delete(conn.id);
    }
    botStore.emitStats();
    return;
  }

  // 2. Incoming Telegram Business DM (when bot is connected to a personal Telegram account)
  const bizMsg = update.business_message;
  if (bizMsg) {
    const connId = bizMsg.business_connection_id;
    const msgText = bizMsg.text ?? bizMsg.caption;
    if (!connId || !msgText) return;

    // Skip messages sent by the business bot itself
    if (bizMsg.sender_business_bot) return;

    // Verify connection is active & not a stale/disabled connection
    const connCheck = await verifyBusinessConnection(connId);
    if (!connCheck.valid) return;

    const ownerId = connCheck.ownerId;

    // If owner replied manually to a customer chat (from != chat), do not interrupt
    if (ownerId !== undefined && bizMsg.from?.id === ownerId && bizMsg.chat.id !== ownerId) {
      return;
    }

    const from = bizMsg.from;
    const aliasHint = from?.username
      ? `Biznes @${from.username}`
      : from?.first_name
        ? `Biznes ${from.first_name}`
        : `Biznes #${bizMsg.chat.id}`;

    // Skip Saved Messages with clear notice
    if (ownerId !== undefined && bizMsg.chat.id === ownerId) {
      const savedMsgError =
        "Saqlangan xabarlar (Saved Messages) aniqlandi: Telegram qoidasiga ko'ra Business bot faqat boshqa foydalanuvchilardan kelgan xabarlarga javob bera oladi. Boshqa akkauntdan sizga yozib sinab ko'ring.";
      botStore.telegramLastError = savedMsgError;
      botStore.logMessage({
        source: 'telegram',
        category: 'private_chat',
        channel: 'private',
        senderId: `tg_biz_${connId}_${bizMsg.chat.id}`,
        senderAlias: aliasHint,
        userText: msgText,
        deliveryError: savedMsgError,
      });
      return;
    }

    await processBotMessage({
      userId: `tg_biz_${connId}_${bizMsg.chat.id}`,
      source: 'telegram',
      text: msgText,
      customAlias: aliasHint,
      businessConnectionId: connId,
      telegramChatId: bizMsg.chat.id,
    });
    return;
  }

  // 3. Inline keyboard button clicks
  if (update.callback_query && activeToken) {
    const cb = update.callback_query;
    const tgId = cb.from.id;
    const data = cb.data ?? '';
    await callTelegramApi(activeToken, 'answerCallbackQuery', {
      callback_query_id: cb.id,
    }).catch(() => undefined);

    if (data) {
      const aliasHint = cb.from.username
        ? `TG @${cb.from.username}`
        : cb.from.first_name
          ? `TG ${cb.from.first_name}`
          : undefined;
      await processBotMessage({
        userId: `tg_${tgId}`,
        source: 'telegram',
        text: data,
        customAlias: aliasHint,
        telegramChatId: tgId,
      });
    }
    return;
  }

  // 4. Standard private chat message directly to the bot
  if (update.message && update.message.chat.type === 'private') {
    const msg = update.message;
    const msgText = msg.text ?? msg.caption;
    if (!msgText) return;
    const from = msg.from;
    const tgId = from?.id ?? msg.chat.id;
    const aliasHint = from?.username
      ? `TG @${from.username}`
      : from?.first_name
        ? `TG ${from.first_name}`
        : undefined;

    await processBotMessage({
      userId: `tg_${tgId}`,
      source: 'telegram',
      text: msgText,
      customAlias: aliasHint,
      telegramChatId: msg.chat.id,
    });
  }
}

async function pollLoop(): Promise<void> {
  while (pollingActive && activeToken) {
    const controller = new AbortController();
    pollingAbort = controller;
    try {
      const updatesRes = await callTelegramApi<TelegramUpdate[]>(
        activeToken,
        'getUpdates',
        {
          offset: lastUpdateOffset,
          timeout: 25,
          allowed_updates: [
            'message',
            'callback_query',
            'business_connection',
            'business_message',
            'edited_business_message',
          ],
        },
        controller.signal
      );

      if (!updatesRes.ok) {
        botStore.telegramLastError =
          updatesRes.description ?? `Telegram API xato (${updatesRes.error_code ?? '?'})`;
        botStore.emitStats();
        console.warn('Telegram getUpdates error:', updatesRes.error_code, updatesRes.description);
        await new Promise((resolve) => setTimeout(resolve, 3000));
        continue;
      }

      if (Array.isArray(updatesRes.result)) {
        for (const update of updatesRes.result) {
          lastUpdateOffset = Math.max(lastUpdateOffset, update.update_id + 1);
          try {
            await handleIncomingTelegramUpdate(update);
          } catch (updateErr) {
            console.warn('Telegram update processing error:', updateErr);
          }
        }
      }
    } catch (err) {
      if (!pollingActive) break;
      const msg = err instanceof Error ? err.message : 'Polling tarmoq xatosi';
      if (!msg.includes('abort')) {
        botStore.telegramLastError = msg;
        botStore.emitStats();
      }
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }
}

export async function connectTelegramBot(
  token: string
): Promise<{ ok: true; username: string; firstName: string } | { ok: false; error: string }> {
  const cleanToken = token.trim();
  if (!cleanToken || !cleanToken.includes(':')) {
    return { ok: false, error: "Telegram bot tokeni noto'g'ri formatda." };
  }

  try {
    const me = await callTelegramApi<{ id: number; username: string; first_name: string }>(
      cleanToken,
      'getMe'
    );
    if (!me.ok || !me.result) {
      return { ok: false, error: me.description ?? "Telegram Bot API bilan bog'lanib bo'lmadi." };
    }

    stopTelegramPolling();
    disabledBusinessConnections.clear();

    await callTelegramApi(cleanToken, 'deleteWebhook', { drop_pending_updates: false });
    await callTelegramApi(cleanToken, 'setMyCommands', {
      commands: [
        { command: 'start', description: "Botni ishga tushirish va menyu" },
        { command: 'find', description: "Anonim suhbatdosh topish" },
        { command: 'next', description: "Keyingi anonim suhbatdoshga o'tish" },
        { command: 'stop', description: "Anonim suhbatni to'xtatish" },
        { command: 'ai', description: "Shaxsiy AI yordamchi rejimi" },
      ],
    });

    activeToken = cleanToken;
    pollingActive = true;
    botStore.telegramConnected = true;
    botStore.telegramBotUsername = me.result.username;
    botStore.telegramLastError = null;
    botStore.emitStats();

    void pollLoop();

    return {
      ok: true,
      username: me.result.username,
      firstName: me.result.first_name,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Ulanishda tarmoq xatoligi';
    return { ok: false, error: msg };
  }
}

export function stopTelegramPolling(): void {
  pollingActive = false;
  if (pollingAbort) {
    pollingAbort.abort();
    pollingAbort = null;
  }
  activeToken = null;
  botStore.telegramConnected = false;
  botStore.telegramBotUsername = null;
  botStore.emitStats();
}

export function getTelegramConnectionSummary(): TelegramDiagnostics {
  let maskedToken: string | null = null;
  if (activeToken) {
    const parts = activeToken.split(':');
    maskedToken = parts.length === 2 ? `${parts[0]}:••••${parts[1].slice(-4)}` : '••••';
  }
  return {
    connected: botStore.telegramConnected,
    username: botStore.telegramBotUsername,
    maskedToken,
    updatesReceived: botStore.telegramUpdatesReceived,
    businessConnectionsCount: botStore.businessOwners.size,
    lastUpdateAt: botStore.telegramLastUpdateAt,
    lastError: botStore.telegramLastError,
  };
}

export async function autoBootTelegramFromEnv(): Promise<void> {
  const envToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!envToken) return;
  const res = await connectTelegramBot(envToken);
  if (res.ok) {
    console.log(`Telegram bot connected automatically: @${res.username}`);
  } else {
    console.warn(`Telegram bot auto-connect skipped: ${res.error}`);
  }
}

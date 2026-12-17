import type { KeywordRule, MessageChannel, MessageSource, ReplyRulesConfig } from '../src/types/bot.ts';
import { generateBotReply } from './gemini.ts';
import { botStore, type StoredUser } from './store.ts';

export interface DeliveryResult {
  ok: boolean;
  error?: string;
}

export type DeliveryFn = (
  targetUserId: string,
  text: string,
  options?: {
    withMenu?: boolean;
    tag?: string;
    role?: 'bot' | 'partner' | 'system';
    businessConnectionId?: string;
    telegramChatId?: number;
  }
) => Promise<DeliveryResult>;

let telegramDeliveryHandler: DeliveryFn | null = null;

export function registerTelegramDelivery(fn: DeliveryFn): void {
  telegramDeliveryHandler = fn;
}

async function deliverToUser(
  user: StoredUser,
  text: string,
  options?: {
    withMenu?: boolean;
    tag?: string;
    role?: 'bot' | 'partner' | 'system';
    businessConnectionId?: string;
  }
): Promise<DeliveryResult> {
  if (user.source === 'simulator') {
    botStore.addSimBubble(user.id, {
      id: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: options?.role ?? 'bot',
      text,
      timestamp: new Date().toISOString(),
      tag: options?.tag,
    });
    return { ok: true };
  }

  if (user.source === 'telegram' && telegramDeliveryHandler) {
    return telegramDeliveryHandler(user.id, text, {
      ...options,
      businessConnectionId: options?.businessConnectionId ?? user.businessConnectionId,
      telegramChatId: user.telegramChatId,
    });
  }
  return { ok: false, error: 'Delivery handler ulanmagan' };
}

function matchKeywordRule(
  text: string,
  channel: MessageChannel,
  rules: ReplyRulesConfig
): KeywordRule | undefined {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return undefined;

  return rules.keywordRules.find((rule) => {
    if (!rule.enabled) return false;
    if (rule.scope !== 'both' && rule.scope !== channel) return false;
    const trigger = rule.trigger.trim().toLowerCase();
    if (!trigger) return false;
    return normalized.includes(trigger);
  });
}

function appendUserHistory(user: StoredUser, role: 'user' | 'model', text: string): void {
  user.chatHistory.push({ role, text });
  if (user.chatHistory.length > 16) {
    user.chatHistory = user.chatHistory.slice(-16);
  }
  botStore.saveUser(user);
}

async function disconnectFromPartner(user: StoredUser, notifySelf = false): Promise<void> {
  botStore.removeFromQueue(user.id);

  if (user.mode === 'paired' && user.partnerId) {
    const partner = botStore.getUser(user.partnerId);
    const closedSessionId = user.sessionId;
    user.mode = 'idle';
    user.partnerId = undefined;
    user.sessionId = undefined;
    botStore.saveUser(user);

    if (partner) {
      partner.mode = 'idle';
      partner.partnerId = undefined;
      partner.sessionId = undefined;
      botStore.saveUser(partner);

      await deliverToUser(
        partner,
        "Suhbatdoshingiz anonim chatni yakunladi. Yangi suhbatdosh topish uchun /find buyrug'ini bosing.",
        { withMenu: true, role: 'system', tag: 'Tizim' }
      );
    }

    if (notifySelf) {
      await deliverToUser(
        user,
        "Anonim suhbat yakunlandi. Yangi suhbatdosh qidirish uchun /find, AI bilan yozishish uchun esa istalgan xabar yuboring.",
        { withMenu: true, role: 'system', tag: 'Tizim' }
      );
    }

    botStore.logMessage({
      source: user.source,
      category: 'system',
      channel: 'anonymous',
      senderId: user.id,
      senderAlias: user.alias,
      recipientAlias: partner?.alias,
      sessionId: closedSessionId,
      userText: '/stop (Anonim suhbat yakunlandi)',
    });
    botStore.emitStats();
  } else if (notifySelf) {
    user.mode = 'idle';
    botStore.saveUser(user);
    await deliverToUser(
      user,
      "Siz hozirda navbatda yoki anonim chatda emassiz. /find orqali suhbatdosh topishingiz mumkin.",
      { withMenu: true, role: 'system', tag: 'Tizim' }
    );
  }
}

async function startAnonymousSearch(user: StoredUser): Promise<void> {
  if (user.mode === 'paired' && user.partnerId) {
    await disconnectFromPartner(user, false);
  }

  botStore.removeFromQueue(user.id);
  const queue = botStore.getQueue();

  // Prefer matching within any available waiting user
  const partnerId = queue.find((candidateId) => candidateId !== user.id);

  if (partnerId) {
    botStore.removeFromQueue(partnerId);
    const partner = botStore.getUser(partnerId);
    if (partner) {
      const sessionId = `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      user.mode = 'paired';
      user.partnerId = partner.id;
      user.sessionId = sessionId;
      botStore.saveUser(user);

      partner.mode = 'paired';
      partner.partnerId = user.id;
      partner.sessionId = sessionId;
      botStore.saveUser(partner);

      const pairedNotice =
        "Anonim suhbatdosh topildi! Endi bir-biringizni tanimagan holda yozishingiz mumkin.\nSuhbatni to'xtatish uchun /stop bosing.";

      await deliverToUser(user, pairedNotice, { role: 'system', tag: 'Anonim juftlik' });
      await deliverToUser(partner, pairedNotice, { role: 'system', tag: 'Anonim juftlik' });

      botStore.logMessage({
        source: user.source,
        category: 'system',
        channel: 'anonymous',
        senderId: user.id,
        senderAlias: user.alias,
        recipientAlias: partner.alias,
        sessionId,
        userText: 'Yangi anonim juftlik ulandi',
      });
      botStore.emitStats();
      return;
    }
  }

  user.mode = 'waiting';
  user.partnerId = undefined;
  user.sessionId = undefined;
  botStore.saveUser(user);
  botStore.addToQueue(user.id);

  const rules = botStore.getRules();
  const waitingNotice = rules.aiFallbackWhenNoPartner
    ? "Anonim suhbatdosh qidirilmoqda... Hozircha navbatdasiz. Suhbatdosh topilguncha bu yerga yozsangiz AI yordamchi javob berib turadi. Bekor qilish: /stop"
    : "Anonim suhbatdosh qidirilmoqda... Boshqa foydalanuvchi /find bosganda sizni ulaymiz. Bekor qilish: /stop";

  await deliverToUser(user, waitingNotice, { role: 'system', tag: 'Navbat' });
  botStore.emitStats();
}

export async function processBotMessage(params: {
  userId: string;
  source: MessageSource;
  text: string;
  customAlias?: string;
  businessConnectionId?: string;
  telegramChatId?: number;
}): Promise<{ user: StoredUser }> {
  const cleanText = params.text.trim();
  const user = botStore.getOrCreateUser(params.userId, params.source, params.customAlias);
  if (params.businessConnectionId || params.telegramChatId !== undefined) {
    if (params.businessConnectionId) user.businessConnectionId = params.businessConnectionId;
    if (params.telegramChatId !== undefined) user.telegramChatId = params.telegramChatId;
    botStore.saveUser(user);
  }

  if (params.source === 'simulator') {
    botStore.addSimBubble(user.id, {
      id: `sim_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: cleanText,
      timestamp: new Date().toISOString(),
    });
  }

  if (!cleanText) {
    return { user };
  }

  const rules = botStore.getRules();
  const lower = cleanText.toLowerCase();

  // Command handling
  if (lower === '/start' || lower === 'boshlash') {
    if (user.mode === 'paired') {
      await disconnectFromPartner(user, false);
    } else {
      botStore.removeFromQueue(user.id);
      user.mode = 'idle';
      botStore.saveUser(user);
    }

    await deliverToUser(user, rules.welcomeMessage, {
      withMenu: true,
      role: 'bot',
      tag: 'Menyu',
    });

    botStore.logMessage({
      source: params.source,
      category: 'private_chat',
      channel: 'private',
      senderId: user.id,
      senderAlias: user.alias,
      userText: cleanText,
      botReply: rules.welcomeMessage,
    });
    return { user };
  }

  if (lower === '/find' || lower === '/next' || lower === 'anonim suhbat') {
    await startAnonymousSearch(user);
    return { user };
  }

  if (lower === '/stop' || lower === 'toxtatish' || lower === "to'xtatish") {
    await disconnectFromPartner(user, true);
    return { user };
  }

  if (lower === '/ai' || lower === 'ai yordamchi') {
    if (user.mode === 'paired') {
      await disconnectFromPartner(user, false);
    } else {
      botStore.removeFromQueue(user.id);
    }
    user.mode = 'ai_private';
    botStore.saveUser(user);
    const reply = "Shaxsiy AI avto-javob rejimi yoqildi. Savol yoki xabaringizni yozing:";
    await deliverToUser(user, reply, { role: 'bot', tag: 'AI Rejim' });
    botStore.logMessage({
      source: params.source,
      category: 'private_chat',
      channel: 'private',
      senderId: user.id,
      senderAlias: user.alias,
      userText: cleanText,
      botReply: reply,
    });
    return { user };
  }

  // Case 1: Active Anonymous 1-on-1 Chat
  if (user.mode === 'paired' && user.partnerId) {
    const partner = botStore.getUser(user.partnerId);
    if (!partner) {
      user.mode = 'idle';
      user.partnerId = undefined;
      botStore.saveUser(user);
    } else {
      // Deliver anonymous message to partner without revealing identity
      await deliverToUser(partner, cleanText, {
        role: 'partner',
        tag: 'Anonim suhbatdosh',
      });

      botStore.logMessage({
        source: params.source,
        category: 'anonymous_chat',
        channel: 'anonymous',
        senderId: user.id,
        senderAlias: user.alias,
        recipientAlias: partner.alias,
        sessionId: user.sessionId,
        userText: cleanText,
      });

      // If anonymous auto-reply is enabled by owner, respond via keyword rule or Gemini AI
      if (rules.autoReplyAnonymous) {
        const matched = matchKeywordRule(cleanText, 'anonymous', rules);
        let autoReplyText: string | null = null;
        let matchedName: string | undefined;

        if (matched) {
          autoReplyText = matched.response;
          matchedName = matched.trigger;
        } else {
          const aiRes = await generateBotReply({
            userMessage: cleanText,
            channel: 'anonymous',
            rules,
            history: user.chatHistory,
          });
          if (aiRes.ok) {
            autoReplyText = aiRes.text;
            appendUserHistory(user, 'user', cleanText);
            appendUserHistory(user, 'model', aiRes.text);
          }
        }

        if (autoReplyText) {
          const formatted = `🤖 Avto-javob:\n${autoReplyText}`;
          await deliverToUser(user, formatted, {
            role: 'bot',
            tag: matchedName ? `Qoida: ${matchedName}` : 'Anonim AI Avto-javob',
          });
          await deliverToUser(partner, formatted, {
            role: 'bot',
            tag: matchedName ? `Qoida: ${matchedName}` : 'Anonim AI Avto-javob',
          });

          botStore.logMessage({
            source: params.source,
            category: 'ai_reply',
            channel: 'anonymous',
            senderId: user.id,
            senderAlias: user.alias,
            recipientAlias: partner.alias,
            sessionId: user.sessionId,
            userText: cleanText,
            botReply: autoReplyText,
            ruleMatched: matchedName,
          });
        }
      }

      return { user };
    }
  }

  // Case 2: Waiting in Anonymous Queue
  if (user.mode === 'waiting') {
    const matched = matchKeywordRule(cleanText, 'anonymous', rules);
    if (matched) {
      await deliverToUser(user, matched.response, {
        role: 'bot',
        tag: `Qoida: ${matched.trigger}`,
      });
      botStore.logMessage({
        source: params.source,
        category: 'ai_reply',
        channel: 'anonymous',
        senderId: user.id,
        senderAlias: user.alias,
        userText: cleanText,
        botReply: matched.response,
        ruleMatched: matched.trigger,
      });
      return { user };
    }

    if (rules.autoReplyAnonymous || rules.aiFallbackWhenNoPartner) {
      const aiRes = await generateBotReply({
        userMessage: cleanText,
        channel: 'anonymous',
        rules,
        history: user.chatHistory,
        isWaitingFallback: true,
      });

      if (aiRes.ok) {
        appendUserHistory(user, 'user', cleanText);
        appendUserHistory(user, 'model', aiRes.text);
        await deliverToUser(user, aiRes.text, {
          role: 'bot',
          tag: 'Navbatdagi AI Avto-javob',
        });
        botStore.logMessage({
          source: params.source,
          category: 'ai_reply',
          channel: 'anonymous',
          senderId: user.id,
          senderAlias: user.alias,
          userText: cleanText,
          botReply: aiRes.text,
        });
      } else {
        await deliverToUser(user, `AI javob bera olmadi: ${aiRes.error}`, {
          role: 'system',
          tag: 'Xatolik',
        });
      }
      return { user };
    }

    await deliverToUser(
      user,
      "Suhbatdosh qidirilmoqda. Iltimos kuting yoki /stop buyrug'i bilan chiqing.",
      { role: 'system', tag: 'Navbat' }
    );
    return { user };
  }

  // Case 3: Private Direct Chat with the Bot or Telegram Business DM
  if (rules.autoReplyPrivate) {
    const matched = matchKeywordRule(cleanText, 'private', rules);
    if (matched) {
      const delivery = await deliverToUser(user, matched.response, {
        role: 'bot',
        tag: `Qoida: ${matched.trigger}`,
      });
      botStore.logMessage({
        source: params.source,
        category: 'ai_reply',
        channel: 'private',
        senderId: user.id,
        senderAlias: user.alias,
        userText: cleanText,
        botReply: matched.response,
        ruleMatched: matched.trigger,
        deliveryError: delivery.ok ? undefined : delivery.error,
      });
      return { user };
    }

    const aiRes = await generateBotReply({
      userMessage: cleanText,
      channel: 'private',
      rules,
      history: user.chatHistory,
    });

    if (aiRes.ok) {
      appendUserHistory(user, 'user', cleanText);
      appendUserHistory(user, 'model', aiRes.text);

      const delivery = await deliverToUser(user, aiRes.text, {
        role: 'bot',
        tag: 'AI Avto-javob',
      });

      botStore.logMessage({
        source: params.source,
        category: 'ai_reply',
        channel: 'private',
        senderId: user.id,
        senderAlias: user.alias,
        userText: cleanText,
        botReply: aiRes.text,
        deliveryError: delivery.ok ? undefined : delivery.error,
      });
    } else {
      if (params.source === 'simulator') {
        await deliverToUser(user, `Xatolik: ${aiRes.error}`, {
          role: 'system',
          tag: 'Xatolik',
        });
      }
      botStore.logMessage({
        source: params.source,
        category: 'private_chat',
        channel: 'private',
        senderId: user.id,
        senderAlias: user.alias,
        userText: cleanText,
        deliveryError: aiRes.error,
      });
    }
    return { user };
  }

  // If private auto-reply is turned OFF
  const manualAck =
    "Xabaringiz qabul qilindi va egasiga yuborildi. Anonim suhbat boshlash uchun /find buyrug'ini bosing.";
  await deliverToUser(user, manualAck, { role: 'bot', tag: 'Qabul qilindi' });
  botStore.logMessage({
    source: params.source,
    category: 'private_chat',
    channel: 'private',
    senderId: user.id,
    senderAlias: user.alias,
    userText: cleanText,
    botReply: manualAck,
  });

  return { user };
}

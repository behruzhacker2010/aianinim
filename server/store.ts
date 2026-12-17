import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BotMessageLog,
  BotUserSummary,
  MessageSource,
  PublicStats,
  ReplyRulesConfig,
  SimulatorBubble,
} from '../src/types/bot.ts';

export interface StoredUser {
  id: string;
  alias: string;
  source: MessageSource;
  mode: 'idle' | 'waiting' | 'paired' | 'ai_private';
  partnerId?: string;
  sessionId?: string;
  businessConnectionId?: string;
  telegramChatId?: number;
  lastSeen: string;
  chatHistory: Array<{ role: 'user' | 'model'; text: string }>;
  simBubbles: SimulatorBubble[];
}

export interface AdminCredentialRecord {
  login: string;
  passwordHash: string;
  createdAt: string;
}

interface PersistedData {
  rules: ReplyRulesConfig;
  users: Record<string, StoredUser>;
  queue: string[];
  messages: BotMessageLog[];
  counters: {
    aiRepliesCount: number;
    anonymousMessagesCount: number;
    privateMessagesCount: number;
  };
  adminAuth: AdminCredentialRecord | null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'bot-store.json');

const DEFAULT_RULES: ReplyRulesConfig = {
  systemPrompt:
    "Sen Telegram botning aqlli yordamchisisan. Foydalanuvchilarga o'zbek tilida xushmuomala, aniq va foydali javob ber. Anonim chatda suhbat madaniyatini saqla, shaxsiy ma'lumotlarni so'rama va berilgan ko'rsatmalarga qat'iy amal qil.",
  welcomeMessage:
    "Assalomu alaykum! Men AnonimAI Botman.\n\n1) Anonim suhbatdosh topish uchun /find buyrug'ini bosing.\n2) AI yordamchi bilan yozishish uchun shunchaki xabar yuboring.\n3) Suhbatni to'xtatish uchun /stop buyrug'idan foydalaning.",
  autoReplyPrivate: true,
  autoReplyAnonymous: false,
  aiFallbackWhenNoPartner: true,
  tone: 'friendly',
  keywordRules: [
    {
      id: 'rule-salom',
      trigger: 'salom',
      response:
        "Va alaykum assalom! Sizga qanday yordam bera olaman? Anonim suhbat uchun /find buyrug'ini yuborishingiz mumkin.",
      scope: 'private',
      enabled: true,
    },
    {
      id: 'rule-qoida',
      trigger: 'qoidalar',
      response:
        "Bot qoidalari: Hurmat bilan muloqot qiling, haqoratli so'zlardan foydalanmang va shaxsiy ma'lumotlaringizni begonalarga bermang.",
      scope: 'both',
      enabled: true,
    },
  ],
  updatedAt: new Date().toISOString(),
};

function createInitialData(): PersistedData {
  return {
    rules: DEFAULT_RULES,
    users: {},
    queue: [],
    messages: [],
    counters: {
      aiRepliesCount: 0,
      anonymousMessagesCount: 0,
      privateMessagesCount: 0,
    },
    adminAuth: null,
  };
}

class BotStore {
  private data: PersistedData;
  private writeScheduled = false;
  public readonly events = new EventEmitter();
  public telegramConnected = false;
  public telegramBotUsername: string | null = null;
  public telegramUpdatesReceived = 0;
  public telegramLastUpdateAt: string | null = null;
  public telegramLastError: string | null = null;
  public businessOwners = new Map<string, number>();

  constructor() {
    this.events.setMaxListeners(50);
    this.data = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedData {
    try {
      if (!fs.existsSync(STORE_PATH)) {
        return createInitialData();
      }
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      const initial = createInitialData();
      return {
        rules: { ...initial.rules, ...(parsed.rules ?? {}) },
        users: parsed.users ?? {},
        queue: Array.isArray(parsed.queue) ? parsed.queue : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-1000) : [],
        counters: { ...initial.counters, ...(parsed.counters ?? {}) },
        adminAuth: parsed.adminAuth ?? null,
      };
    } catch {
      return createInitialData();
    }
  }

  private schedulePersist(): void {
    if (this.writeScheduled) return;
    this.writeScheduled = true;
    setTimeout(() => {
      this.writeScheduled = false;
      this.persistNow();
    }, 120);
  }

  public persistNow(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tempPath = `${STORE_PATH}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tempPath, STORE_PATH);
    } catch (err) {
      console.error('Store persistence error:', err);
    }
  }

  public getRules(): ReplyRulesConfig {
    return this.data.rules;
  }

  public updateRules(next: Partial<ReplyRulesConfig>): ReplyRulesConfig {
    this.data.rules = {
      ...this.data.rules,
      ...next,
      updatedAt: new Date().toISOString(),
    };
    this.schedulePersist();
    this.events.emit('rules', this.data.rules);
    return this.data.rules;
  }

  public getOrCreateUser(id: string, source: MessageSource, customAlias?: string): StoredUser {
    let user = this.data.users[id];
    if (!user) {
      const numericSuffix = String(Math.floor(1000 + Math.random() * 9000));
      user = {
        id,
        alias: customAlias ?? `Anonim #${numericSuffix}`,
        source,
        mode: 'idle',
        lastSeen: new Date().toISOString(),
        chatHistory: [],
        simBubbles: [],
      };
      this.data.users[id] = user;
      this.schedulePersist();
      this.emitStats();
    } else {
      user.lastSeen = new Date().toISOString();
    }
    return user;
  }

  public getUser(id: string): StoredUser | undefined {
    return this.data.users[id];
  }

  public saveUser(user: StoredUser): void {
    this.data.users[user.id] = user;
    this.schedulePersist();
  }

  public addSimBubble(userId: string, bubble: SimulatorBubble): void {
    const user = this.data.users[userId];
    if (!user) return;
    user.simBubbles.push(bubble);
    if (user.simBubbles.length > 100) {
      user.simBubbles = user.simBubbles.slice(-100);
    }
    this.schedulePersist();
  }

  public resetSimulatorUsers(): void {
    const simIds = ['sim_private', 'sim_anon_a', 'sim_anon_b'];
    for (const id of simIds) {
      const existing = this.data.users[id];
      if (existing) {
        if (existing.partnerId && this.data.users[existing.partnerId]) {
          this.data.users[existing.partnerId].mode = 'idle';
          this.data.users[existing.partnerId].partnerId = undefined;
          this.data.users[existing.partnerId].sessionId = undefined;
        }
        existing.mode = 'idle';
        existing.partnerId = undefined;
        existing.sessionId = undefined;
        existing.chatHistory = [];
        existing.simBubbles = [];
      }
      this.removeFromQueue(id);
    }
    this.schedulePersist();
    this.emitStats();
  }

  public getQueue(): string[] {
    return this.data.queue;
  }

  public addToQueue(userId: string): void {
    if (!this.data.queue.includes(userId)) {
      this.data.queue.push(userId);
      this.schedulePersist();
      this.emitStats();
    }
  }

  public removeFromQueue(userId: string): void {
    const idx = this.data.queue.indexOf(userId);
    if (idx !== -1) {
      this.data.queue.splice(idx, 1);
      this.schedulePersist();
      this.emitStats();
    }
  }

  public logMessage(entry: Omit<BotMessageLog, 'id' | 'timestamp'>): BotMessageLog {
    const fullEntry: BotMessageLog = {
      ...entry,
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
    };
    this.data.messages.push(fullEntry);
    if (this.data.messages.length > 1000) {
      this.data.messages = this.data.messages.slice(-1000);
    }

    if (entry.category === 'ai_reply') {
      this.data.counters.aiRepliesCount += 1;
    } else if (entry.category === 'anonymous_chat') {
      this.data.counters.anonymousMessagesCount += 1;
    } else if (entry.category === 'private_chat') {
      this.data.counters.privateMessagesCount += 1;
    }

    this.schedulePersist();
    this.events.emit('message', fullEntry);
    this.emitStats();
    return fullEntry;
  }

  public getMessages(options?: {
    category?: string;
    channel?: string;
    search?: string;
    limit?: number;
  }): BotMessageLog[] {
    let list = [...this.data.messages].reverse();
    if (options?.category && options.category !== 'all') {
      list = list.filter((m) => m.category === options.category);
    }
    if (options?.channel && options.channel !== 'all') {
      list = list.filter((m) => m.channel === options.channel);
    }
    if (options?.search?.trim()) {
      const q = options.search.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.userText.toLowerCase().includes(q) ||
          (m.botReply ?? '').toLowerCase().includes(q) ||
          m.senderAlias.toLowerCase().includes(q) ||
          (m.recipientAlias ?? '').toLowerCase().includes(q)
      );
    }
    const limit = Math.min(Math.max(options?.limit ?? 150, 1), 500);
    return list.slice(0, limit);
  }

  public clearMessages(): void {
    this.data.messages = [];
    this.schedulePersist();
    this.emitStats();
  }

  public getStats(): PublicStats {
    const users = Object.values(this.data.users);
    const pairedCount = users.filter((u) => u.mode === 'paired' && u.partnerId).length;
    return {
      totalUsers: users.length,
      activeAnonymousPairs: Math.floor(pairedCount / 2),
      waitingInQueue: this.data.queue.length,
      aiRepliesCount: this.data.counters.aiRepliesCount,
      anonymousMessagesCount: this.data.counters.anonymousMessagesCount,
      privateMessagesCount: this.data.counters.privateMessagesCount,
      totalMessages: this.data.messages.length,
      telegramConnected: this.telegramConnected,
      telegramBotUsername: this.telegramBotUsername,
      businessConnectionsCount: this.businessOwners.size,
      telegramLastError: this.telegramLastError,
    };
  }

  public getActiveUsersSummary(): BotUserSummary[] {
    return Object.values(this.data.users)
      .map((u) => ({
        id: u.id,
        alias: u.alias,
        source: u.source,
        mode: u.mode,
        partnerAlias: u.partnerId ? this.data.users[u.partnerId]?.alias : undefined,
        sessionId: u.sessionId,
        lastSeen: u.lastSeen,
      }))
      .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  }

  public emitStats(): void {
    this.events.emit('stats', this.getStats());
  }

  public getAdminAuth(): AdminCredentialRecord | null {
    return this.data.adminAuth;
  }

  public setAdminAuth(record: AdminCredentialRecord): void {
    this.data.adminAuth = record;
    this.persistNow();
  }
}

export const botStore = new BotStore();

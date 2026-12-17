export type ReplyTone = 'friendly' | 'formal' | 'concise' | 'detailed';

export type RuleScope = 'both' | 'private' | 'anonymous';

export interface KeywordRule {
  id: string;
  trigger: string;
  response: string;
  scope: RuleScope;
  enabled: boolean;
}

export interface ReplyRulesConfig {
  systemPrompt: string;
  welcomeMessage: string;
  autoReplyPrivate: boolean;
  autoReplyAnonymous: boolean;
  aiFallbackWhenNoPartner: boolean;
  tone: ReplyTone;
  keywordRules: KeywordRule[];
  updatedAt: string;
}

export type MessageSource = 'telegram' | 'simulator';

export type MessageCategory = 'ai_reply' | 'anonymous_chat' | 'private_chat' | 'system';

export type MessageChannel = 'private' | 'anonymous';

export interface BotMessageLog {
  id: string;
  timestamp: string;
  source: MessageSource;
  category: MessageCategory;
  channel: MessageChannel;
  senderId: string;
  senderAlias: string;
  recipientAlias?: string;
  sessionId?: string;
  userText: string;
  botReply?: string;
  ruleMatched?: string;
  deliveryError?: string;
}

export interface PublicStats {
  totalUsers: number;
  activeAnonymousPairs: number;
  waitingInQueue: number;
  aiRepliesCount: number;
  anonymousMessagesCount: number;
  privateMessagesCount: number;
  totalMessages: number;
  telegramConnected: boolean;
  telegramBotUsername: string | null;
  businessConnectionsCount: number;
  telegramLastError: string | null;
}

export interface TelegramDiagnostics {
  connected: boolean;
  username: string | null;
  maskedToken: string | null;
  updatesReceived: number;
  businessConnectionsCount: number;
  lastUpdateAt: string | null;
  lastError: string | null;
}

export interface BotUserSummary {
  id: string;
  alias: string;
  source: MessageSource;
  mode: 'idle' | 'waiting' | 'paired' | 'ai_private';
  partnerAlias?: string;
  sessionId?: string;
  lastSeen: string;
}

export interface SimulatorBubble {
  id: string;
  role: 'user' | 'bot' | 'partner' | 'system';
  text: string;
  timestamp: string;
  tag?: string;
}

export interface SimulatorUserState {
  userId: string;
  alias: string;
  mode: 'idle' | 'waiting' | 'paired' | 'ai_private';
  partnerAlias?: string;
  messages: SimulatorBubble[];
}

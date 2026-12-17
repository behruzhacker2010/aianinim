import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { botStore } from './store.ts';

interface AdminSession {
  login: string;
  expiresAt: number;
}

const activeSessions = new Map<string, AdminSession>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function hashWithSalt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function createPasswordHash(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = hashWithSalt(password, salt);
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = Buffer.from(hashWithSalt(password, salt), 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function safeStringCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAdminAuthStatus(): { needsSetup: boolean; envManaged: boolean } {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    return { needsSetup: false, envManaged: true };
  }
  const stored = botStore.getAdminAuth();
  return { needsSetup: !stored, envManaged: false };
}

export function setupInitialAdmin(login: string, password: string): { ok: true; token: string; login: string } | { ok: false; error: string } {
  const status = getAdminAuthStatus();
  if (status.envManaged) {
    return { ok: false, error: "Admin paroli server muhitida (ADMIN_PASSCODE) allaqachon belgilangan." };
  }
  if (!status.needsSetup) {
    return { ok: false, error: "Admin hisobi allaqachon yaratilgan. Login va parol bilan kiring." };
  }

  const cleanLogin = login.trim();
  if (cleanLogin.length < 3 || cleanLogin.length > 32) {
    return { ok: false, error: "Login kamida 3 ta belgidan iborat bo'lishi kerak." };
  }
  if (password.length < 6 || password.length > 128) {
    return { ok: false, error: "Parol kamida 6 ta belgidan iborat bo'lishi kerak." };
  }

  const passwordHash = createPasswordHash(password);
  botStore.setAdminAuth({
    login: cleanLogin,
    passwordHash,
    createdAt: new Date().toISOString(),
  });

  const token = issueSessionToken(cleanLogin);
  return { ok: true, token, login: cleanLogin };
}

export function authenticateAdmin(login: string, password: string): { ok: true; token: string; login: string } | { ok: false; error: string } {
  const cleanLogin = login.trim();
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  const envLogin = process.env.ADMIN_LOGIN?.trim() || 'admin';

  if (envPass) {
    if (safeStringCompare(cleanLogin, envLogin) && safeStringCompare(password, envPass)) {
      return { ok: true, token: issueSessionToken(cleanLogin), login: cleanLogin };
    }
    return { ok: false, error: "Login yoki parol noto'g'ri." };
  }

  const stored = botStore.getAdminAuth();
  if (!stored) {
    return { ok: false, error: "Admin hisobi hali yaratilmagan." };
  }

  if (safeStringCompare(cleanLogin, stored.login) && verifyPasswordHash(password, stored.passwordHash)) {
    return { ok: true, token: issueSessionToken(stored.login), login: stored.login };
  }

  return { ok: false, error: "Login yoki parol noto'g'ri." };
}

function issueSessionToken(login: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, {
    login,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

export function revokeSessionToken(token: string): void {
  activeSessions.delete(token);
}

export function verifySessionToken(token: string | undefined): AdminSession | null {
  if (!token) return null;
  const session = activeSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    return null;
  }
  return session;
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: "Ruxsat berilmadi. Admin sifatida kiring." });
    return;
  }
  next();
}

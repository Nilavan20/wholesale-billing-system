import crypto from 'node:crypto';
import type { NextFunction, Request, Response, Router } from 'express';

const COOKIE_NAME = 'wb_backend_token';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 30 * 1000;

const processSalt = crypto.randomBytes(16).toString('hex');
let cachedPassword = '';
let cachedHash: Buffer | null = null;

const activeTokens = new Map<string, number>();
let failedAttempts = 0;
let lockedUntilMs = 0;

function getConfiguredBackendPassword(): string {
  const backendPassword = (process.env.BACKEND_PASSWORD ?? '').trim();
  const dbPassword = (process.env.DB_PASSWORD ?? '').trim();
  if (!backendPassword) {
    throw new Error('BACKEND_PASSWORD is required in .env to protect backend API access.');
  }
  if (dbPassword && backendPassword === dbPassword) {
    throw new Error('BACKEND_PASSWORD and DB_PASSWORD must be separate, different passwords.');
  }
  if (backendPassword !== cachedPassword || !cachedHash) {
    cachedPassword = backendPassword;
    cachedHash = crypto.scryptSync(backendPassword, processSalt, 64);
  }
  return backendPassword;
}

export function validateBackendSecurityConfig(): void {
  getConfiguredBackendPassword();
}

export function verifyBackendPassword(candidate: string): boolean {
  getConfiguredBackendPassword();
  if (!cachedHash || !candidate) return false;
  const derived = crypto.scryptSync(candidate, processSalt, 64);
  return derived.length === cachedHash.length && crypto.timingSafeEqual(derived, cachedHash);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseCookieToken(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === COOKIE_NAME) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function extractBackendToken(req: Request): string | null {
  const headerToken = req.header('x-backend-token')?.trim();
  if (headerToken) return headerToken;
  return parseCookieToken(req);
}

function isTokenActive(token: string | null): boolean {
  if (!token) return false;
  const h = hashToken(token);
  const expiresAt = activeTokens.get(h);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    activeTokens.delete(h);
    return false;
  }
  return true;
}

function signAppSession(): string {
  getConfiguredBackendPassword();
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = `app.${exp}`;
  const sig = crypto.createHmac('sha256', `${processSalt}:${cachedPassword}`).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function isSignedAppSessionValid(token: string | null): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'app') return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  getConfiguredBackendPassword();
  const expected = crypto
    .createHmac('sha256', `${processSalt}:${cachedPassword}`)
    .update(`${parts[0]}.${parts[1]}`)
    .digest('hex');
  const a = Buffer.from(parts[2], 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function attachBackendSessionCookie(req: Request, res: Response, next: NextFunction): void {
  if (
    req.method === 'GET' &&
    !req.path.startsWith('/api') &&
    (req.path === '/' || req.path === '/index.html' || !pathExt(req.path))
  ) {
    const token = signAppSession();
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      maxAge: SESSION_TTL_MS,
    });
  }
  next();
}

function pathExt(p: string): string {
  const base = p.split('/').pop() ?? '';
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx) : '';
}

export function hasValidBackendSession(req: Request): boolean {
  const token = extractBackendToken(req);
  if (isTokenActive(token) || isSignedAppSessionValid(token)) return true;
  const directPassword = req.header('x-backend-password')?.trim();
  if (directPassword && verifyBackendPassword(directPassword)) {
    return true;
  }
  return false;
}

export function requireBackendAccess(req: Request, res: Response, next: NextFunction): void {
  getConfiguredBackendPassword();
  const p = req.path;
  if (p === '/backend/status' || p === '/backend/unlock' || p === '/backend/lock') {
    next();
    return;
  }
  if (hasValidBackendSession(req)) {
    next();
    return;
  }
  res.status(401).json({
    error: 'Backend access password required.',
    code: 'backend_locked',
  });
}

export function registerBackendAuthRoutes(router: Router): void {
  router.get('/backend/status', (req: Request, res: Response) => {
    getConfiguredBackendPassword();
    res.json({
      protected: true,
      unlocked: hasValidBackendSession(req),
    });
  });

  router.post('/backend/unlock', (req: Request, res: Response) => {
    getConfiguredBackendPassword();
    const now = Date.now();
    if (lockedUntilMs > now) {
      const waitSec = Math.ceil((lockedUntilMs - now) / 1000);
      res.status(429).json({
        error: `Too many failed backend password attempts. Try again in ${waitSec}s.`,
        code: 'backend_rate_limited',
        lockedUntilMs,
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!verifyBackendPassword(password)) {
      failedAttempts += 1;
      if (failedAttempts >= MAX_FAILURES) {
        lockedUntilMs = now + LOCKOUT_MS;
        failedAttempts = 0;
      }
      res.status(401).json({
        error: 'Incorrect backend password.',
        code: 'invalid_backend_password',
      });
      return;
    }

    failedAttempts = 0;
    lockedUntilMs = 0;

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = now + SESSION_TTL_MS;
    activeTokens.set(hashToken(token), expiresAt);

    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    );
    res.json({
      unlocked: true,
      backend_token: token,
      expires_at: new Date(expiresAt).toISOString(),
    });
  });

  router.post('/backend/lock', (req: Request, res: Response) => {
    const token = extractBackendToken(req);
    if (token) {
      activeTokens.delete(hashToken(token));
    }
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    res.json({ unlocked: false });
  });
}

import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { findUserBySessionToken, upsertFirebaseUser } from '../server/auth.ts';
import type { users } from '../db/schema.ts';

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  authUser?: DbUser;
  authToken?: string;
  authKind?: 'session' | 'firebase';
}

async function resolveAuth(req: AuthRequest): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return;

  // First try Postgres-backed opaque session tokens (fast local check for password & eval tokens)
  const sessionRow = await findUserBySessionToken(token);
  if (sessionRow) {
    req.authUser = sessionRow.user;
    req.authToken = token;
    req.authKind = 'session';
    return;
  }

  // Fallback to cryptographic Firebase ID token verification (Google Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (decoded.uid) {
      const user = await upsertFirebaseUser(
        decoded.uid,
        decoded.email ?? `${decoded.uid}@firebase.twiggy.local`,
        typeof decoded.name === 'string' ? decoded.name : undefined,
      );
      if (user) {
        req.authUser = user;
        req.authToken = token;
        req.authKind = 'firebase';
      }
    }
  } catch {
    // Leave unauthenticated; requireAuth will return 401
  }
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    await resolveAuth(req);
    next();
  } catch (error) {
    console.error('Optional auth lookup failed:', error);
    next();
  }
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    await resolveAuth(req);
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
      return;
    }
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(500).json({ error: 'Authentication check failed.' });
  }
};

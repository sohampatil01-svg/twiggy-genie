import crypto from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { sessions, users } from '../db/schema.ts';
import { getCityDefaultLocation, isValidDiet, normalizeAllergens, type Diet } from './rules.ts';

const SESSION_TTL_DAYS = 14;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function createSession(userId: number): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
  });
  return rawToken;
}

export async function findUserBySessionToken(rawToken: string) {
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const rows = await db
    .select({
      user: users,
      sessionId: sessions.id,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  return rows[0] ?? null;
}

export async function deleteSessionByToken(rawToken: string): Promise<void> {
  const tokenHash = hashSessionToken(rawToken);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function upsertFirebaseUser(uid: string, email: string, name?: string) {
  const defaultLoc = getCityDefaultLocation('Bengaluru');
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = (name || cleanEmail.split('@')[0] || 'Twiggy Diner').trim();

  const existing = await db
    .select()
    .from(users)
    .where(eq(users.uid, uid))
    .limit(1);

  if (existing[0]) {
    const updated = await db
      .update(users)
      .set({ email: cleanEmail, updatedAt: new Date() })
      .where(eq(users.id, existing[0].id))
      .returning();
    return updated[0];
  }

  // If email matches an existing local user, link uid atomically; otherwise insert.
  const [row] = await db
    .insert(users)
    .values({
      uid,
      email: cleanEmail,
      name: cleanName,
      address: defaultLoc.label,
      city: defaultLoc.city,
      lat: defaultLoc.lat,
      lng: defaultLoc.lng,
      diet: 'nonveg',
      allergens: [],
      budget: null,
      isEval: false,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        uid,
        updatedAt: new Date(),
      },
    })
    .returning();

  return row;
}

export function sanitizeUser(user: typeof users.$inferSelect) {
  const cityDefault = getCityDefaultLocation(user.city);
  const diet: Diet = isValidDiet(user.diet) ? user.diet : 'nonveg';
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    name: user.name,
    address: user.address || cityDefault.label,
    city: cityDefault.city,
    lat: typeof user.lat === 'number' ? user.lat : null,
    lng: typeof user.lng === 'number' ? user.lng : null,
    effectiveLat: typeof user.lat === 'number' ? user.lat : cityDefault.lat,
    effectiveLng: typeof user.lng === 'number' ? user.lng : cityDefault.lng,
    defaultCityLocation: cityDefault,
    diet,
    allergens: normalizeAllergens(user.allergens),
    budget: user.budget ?? null,
    isEval: user.isEval,
    authProvider: user.passwordHash ? 'password' : user.isEval ? 'eval' : 'google',
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

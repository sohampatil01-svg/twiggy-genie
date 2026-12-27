import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const expectedIdleCodes = new Set([
        '57P01', // terminating connection due to administrator command
        '57P02', // crash shutdown
        '57P03', // cannot connect now
        'ECONNRESET',
        'ETIMEDOUT',
        'EPIPE',
      ]);
      const isExpectedIdleDrop =
        (err?.code && expectedIdleCodes.has(err.code)) ||
        err?.message?.includes('terminating connection due to administrator command') ||
        err?.message?.includes('Connection terminated unexpectedly');

      if (isExpectedIdleDrop) {
        // Pool automatically removes the closed idle client and reconnects on next query.
        return;
      }
      console.error('Unexpected error on idle SQL pool client:', err?.message || err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

export const orm = (db: D1Database) => drizzle(db, { schema });
export const stmt = (db: D1Database, sql: string, ...bindings: (string | number | null)[]) =>
  db.prepare(sql).bind(...bindings);

export function isDomainConstraint(error: unknown, code: 'CS_CONFLICT' | 'CS_CLAIM_LIMIT' = 'CS_CONFLICT') {
  const details = (value: unknown) => value instanceof Error ? value.message : String(value);
  const marker = new RegExp(`\\b${code}\\b`);
  return marker.test(details(error)) || (error instanceof Error && marker.test(details(error.cause)));
}

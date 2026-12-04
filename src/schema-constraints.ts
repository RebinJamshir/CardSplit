import { sql, type SQLWrapper } from 'drizzle-orm';
import { check } from 'drizzle-orm/sqlite-core';
import { MAX_PAISE, MAX_TIME } from './invariants';

export function uuidCheck(name: string, col: SQLWrapper) {
  return check(name, sql`typeof(${col}) = 'text'
    AND length(${col}) = 36 AND length(replace(${col}, '-', '')) = 32
    AND replace(${col}, '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr(${col}, 9, 1) = '-' AND substr(${col}, 14, 2) = '-4'
    AND substr(${col}, 19, 1) = '-' AND substr(${col}, 20, 1) GLOB '[89ab]'
    AND substr(${col}, 24, 1) = '-'`);
}

export function intCheck(name: string, col: SQLWrapper, min: number, max: number) {
  return check(name, sql`typeof(${col}) = 'integer' AND ${col} BETWEEN ${sql.raw(String(min))} AND ${sql.raw(String(max))}`);
}
export const moneyCheck = (name: string, col: SQLWrapper, min = 1) => intCheck(name, col, min, MAX_PAISE);
export function timeCheck(name: string, col: SQLWrapper, nullable = false) {
  return check(name, sql`${nullable ? sql`${col} IS NULL OR` : sql``} (typeof(${col}) = 'integer' AND ${col} BETWEEN 0 AND ${sql.raw(String(MAX_TIME))})`);
}
export function hexCheck(name: string, col: SQLWrapper) {
  return check(name, sql`typeof(${col}) = 'text' AND length(${col}) = 64 AND ${col} NOT GLOB '*[^0-9a-f]*'`);
}

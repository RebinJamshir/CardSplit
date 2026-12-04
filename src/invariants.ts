import { z } from 'zod';

export const MAX_PAISE = 1_000_000_000_000;
export const MAX_BALANCE = Number.MAX_SAFE_INTEGER;
export const MAX_TIME = 8_640_000_000_000_000;
export const MAX_LINES = 64;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const uuid = z.string().regex(UUID_PATTERN);
export const paise = z.number().int().min(1).max(MAX_PAISE);
export const epochMs = z.number().int().min(0).max(MAX_TIME);

export function parseInr(value: string): number {
  if (!/^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,2})?$/.test(value)) {
    throw new RangeError('Invalid INR decimal');
  }
  const [rupees, fraction = ''] = value.split('.');
  return paise.parse(Number(100n * BigInt(rupees) + BigInt(fraction.padEnd(2, '0'))));
}

export function formatInr(amount: number): string {
  const integer = BigInt(paise.parse(amount));
  return `${integer / 100n}.${String(integer % 100n).padStart(2, '0')}`;
}

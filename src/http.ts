import { z, type ZodType } from 'zod';
import { UUID_PATTERN } from './invariants';

export class HttpError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 503, public code: string) {
    super(code);
  }
}

export async function json<T>(request: Request, schema: ZodType<T>, maxBytes = 16_384): Promise<T> {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'json_required');
  }
  const stream = request.body?.getReader();
  if (!stream) throw new HttpError(400, 'body_required');
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      if (length + value.length > maxBytes) {
        void stream.cancel().catch(() => {});
        throw new HttpError(413, 'body_too_large');
      }
      bytes.set(value, length);
      length += value.length;
    }
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
    return schema.parse(parsed);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'invalid_body');
  } finally {
    stream.releaseLock();
  }
}

export function objectId(value: string): string {
  if (!UUID_PATTERN.test(value)) throw new HttpError(404, 'not_found');
  return value;
}

// Screen for long identifier-like runs while allowing dates and typical amounts.
export const label = (max: number) => z.string().trim().min(1).max(max).refine((value) =>
  !/[\p{Cc}\p{Cf}]/u.test(value) && !/(?:\p{Nd}[\p{Z}\p{P}]*){9}/u.test(value) &&
  !/\b(?:otp|cvv|cvc|pin|passcode)\b.{0,12}\p{Nd}/iu.test(value));

export function sameOrigin(request: Request, expected: string): void {
  if (request.headers.get('origin') !== expected) throw new HttpError(403, 'origin_denied');
}

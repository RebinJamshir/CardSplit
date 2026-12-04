import { HttpError } from './http';
import { isDomainConstraint } from './db';

function errorText(error: unknown) {
  return error instanceof Error ? error.message + ' ' + String(error.cause ?? '') : String(error);
}

export const isTransient = (error: unknown) =>
  /Network connection lost|storage caused object to be reset|reset because its code was updated|SQLITE_BUSY|D1.*(?:timed out|overloaded|temporarily unavailable)/i.test(errorText(error));

export async function writeOnce(
  hash: string,
  readHash: () => Promise<string | null>,
  commit: () => Promise<unknown>,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await commit();
      return { replay: false };
    } catch (error) {
      let saved: string | null;
      try {
        saved = await readHash();
      } catch (readError) {
        if (!isTransient(readError)) throw readError;
        throw new HttpError(503, 'outcome_unknown_retry_same_id');
      }
      if (saved !== null) {
        if (saved !== hash) throw new HttpError(409, 'idempotency_conflict');
        return { replay: true };
      }
      if (isDomainConstraint(error) || /(?:UNIQUE|FOREIGN KEY|CHECK) constraint failed/i.test(errorText(error))) {
        throw new HttpError(409, 'write_conflict');
      }
      if (!isTransient(error)) throw error;
      if (attempt === 2) throw new HttpError(503, 'outcome_unknown_retry_same_id');
      const randomness = crypto.getRandomValues(new Uint8Array(1))[0] / 256;
      await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt * (0.5 + randomness)));
    }
  }
  throw new HttpError(503, 'outcome_unknown_retry_same_id');
}

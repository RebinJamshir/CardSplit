import { Hono } from 'hono';
import { finishGoogle, ownerSession, startGoogle, type App } from './auth';
import { TOKEN_PATTERN } from './crypto';
import { isDomainConstraint } from './db';
import type { Env } from './env';
import { HttpError, sameOrigin } from './http';
import { ingestion, processEvents, review } from './ingestion';
import { ownerCss, ownerHtml, ownerJs } from './owner-ui';
import { finance } from './ledger';
import { paymentOwner, publicPayments } from './payments';
import { security } from './security-routes';
import { splits } from './splits';

const app = new Hono<App>();
app.use('*', async (c, next) => {
  c.header('Cache-Control','no-store');
  c.header('Referrer-Policy','no-referrer');
  c.header('X-Content-Type-Options','nosniff');
  c.header('X-Frame-Options','DENY');
  c.header('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
  c.header('Strict-Transport-Security','max-age=31536000');
  if (!TOKEN_PATTERN.test(c.env.APP_HMAC_KEY ?? '') || !c.env.ORIGIN?.startsWith('https://')) {
    throw new HttpError(503,'service_unconfigured');
  }
  if (new URL(c.req.url).origin !== c.env.ORIGIN) throw new HttpError(404,'not_found');
  await next();
});

app.onError((error,c) => {
  if (error instanceof HttpError) {
    if (error.status === 429) c.header('Retry-After','60');
    return c.json({ error: error.code },error.status);
  }
  if (isDomainConstraint(error, 'CS_CLAIM_LIMIT')) return c.json({ error: 'claim_limit_reached' },409);
  if (isDomainConstraint(error)) return c.json({ error: 'write_conflict' },409);
  console.error('cardsplit_internal_error');
  return c.json({ error: 'internal_error' },500);
});
app.notFound((c) => c.json({ error: 'not_found' },404));
app.get('/', (c) => {
  c.header('Vary', 'Accept');
  if (!c.req.header('Accept')?.includes('text/html')) return c.json({ service: 'CardSplit' });
  c.header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
  return c.html(ownerHtml);
});
app.get('/assets/owner.css', (c) => c.body(ownerCss, 200, { 'Content-Type': 'text/css; charset=utf-8' }));
app.get('/assets/owner.js', (c) => c.body(ownerJs, 200, { 'Content-Type': 'text/javascript; charset=utf-8' }));
app.get('/auth/google', startGoogle);
app.get('/auth/google/callback', finishGoogle);
app.route('/ingest',ingestion);
app.route('/pay',publicPayments);

const owner = new Hono<App>();
owner.use('*', async (c,next) => {
  const session = await ownerSession(c);
  if (!['GET','HEAD','OPTIONS'].includes(c.req.method)) sameOrigin(c.req.raw,c.env.ORIGIN);
  c.set('userId',session.user_id);
  c.set('sessionId',session.id);
  await next();
});
owner.route('/',security);
owner.route('/',finance);
owner.route('/',review);
owner.route('/',splits);
owner.route('/',paymentOwner);
app.route('/api',owner);

export default {
  fetch: app.fetch,
  scheduled: async (_event: ScheduledController, env: Env) => {
    try {
      await processEvents(env);
    } catch {
      throw new Error('cardsplit_job_failed');
    }
  },
} satisfies ExportedHandler<Env>;

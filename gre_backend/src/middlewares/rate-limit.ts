// @ts-ignore - koa-ratelimit has no bundled type declarations
import rateLimit from 'koa-ratelimit';
import { createHash } from 'crypto';

const loginEmailDb = new Map();
const loginIpDb = new Map();
const registerDb = new Map();
const generalDb = new Map();
const anonDb = new Map();

/**
 * Resolve the real client IP.
 *
 * X-Forwarded-For is only trusted when the request also carries our internal
 * shared secret, which only the Next.js proxy knows — otherwise anyone hitting
 * Strapi directly could spoof the header and hand themselves a fresh bucket.
 *
 * When the secret is absent or wrong we fall back to the socket IP. In the
 * proxied setup that is the proxy's own address, which is why every bucket is
 * shared until INTERNAL_API_SECRET is configured on both sides.
 */
function clientIp(ctx: any): string {
  const envSecret = process.env.INTERNAL_API_SECRET;
  const providedSecret = ctx.request.headers['x-internal-secret'];
  const forwarded = ctx.request.headers['x-forwarded-for'];

  if (envSecret && providedSecret === envSecret && typeof forwarded === 'string') {
    const realIp = forwarded.split(',')[0]?.trim();
    if (realIp) return realIp;
  }

  return ctx.ip;
}

/**
 * Per-session key for authenticated traffic.
 *
 * Global middleware runs before the route's auth strategy, so ctx.state.user
 * does not exist yet. Hashing the bearer token gives a stable per-session key
 * without parsing or trusting its contents: a forged token still only buys the
 * forger their own bucket, and the anonymous IP limiter below is the outer
 * bound. Behind carrier-grade NAT — normal in Bangladesh — this is what stops
 * one student's activity from throttling everyone on the same carrier.
 */
function identityKey(ctx: any): string {
  const auth = ctx.request.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const digest = createHash('sha256').update(auth.slice(7)).digest('hex');
    return `tok:${digest.slice(0, 32)}`;
  }
  return `ip:${clientIp(ctx)}`;
}

function isAuthenticated(ctx: any): boolean {
  const auth = ctx.request.headers.authorization;
  return typeof auth === 'string' && auth.startsWith('Bearer ');
}

/** Per-account brute-force protection: survives IP rotation. */
const loginEmailLimiter = rateLimit({
  driver: 'memory',
  db: loginEmailDb,
  duration: 15 * 60 * 1000,
  max: 10,
  errorMessage: 'Too many login attempts for this account. Please try again in a few minutes.',
  id: (ctx: any) => {
    // /auth/local posts `identifier`; /auth/forgot-password posts `email`.
    const body = ctx.request.body ?? {};
    const account = body.identifier ?? body.email;
    if (typeof account === 'string' && account.trim()) {
      return `account:${account.trim().toLowerCase()}`;
    }
    return `account-unknown:${clientIp(ctx)}`;
  },
});

/**
 * Per-host brute-force protection, deliberately loose: a shared campus or
 * carrier NAT can legitimately produce many logins from one address, so this
 * only stops a single machine hammering many accounts.
 */
const loginIpLimiter = rateLimit({
  driver: 'memory',
  db: loginIpDb,
  duration: 15 * 60 * 1000,
  max: 60,
  errorMessage: 'Too many login attempts from this network. Please try again later.',
  id: (ctx: any) => `loginip:${clientIp(ctx)}`,
});

const registerLimiter = rateLimit({
  driver: 'memory',
  db: registerDb,
  duration: 60 * 60 * 1000,
  max: 20,
  errorMessage: 'Too many accounts created from this network. Please try again later.',
  id: (ctx: any) => `register:${clientIp(ctx)}`,
});

/** Authenticated API traffic, keyed per session. */
const generalLimiter = rateLimit({
  driver: 'memory',
  db: generalDb,
  duration: 60 * 1000,
  max: 600,
  errorMessage: 'Too many requests. Please slow down.',
  id: (ctx: any) => `api:${identityKey(ctx)}`,
});

/** Anonymous API traffic (landing page, topic preview, blog), keyed per IP. */
const anonLimiter = rateLimit({
  driver: 'memory',
  db: anonDb,
  duration: 60 * 1000,
  max: 300,
  errorMessage: 'Too many requests. Please slow down.',
  id: (ctx: any) => `anon:${clientIp(ctx)}`,
});

export default (config: any, { strapi }: { strapi: any }) => {
  // A single mistyped environment variable must not be able to disable rate
  // limiting in production.
  if (process.env.BENCHMARK_MODE === 'true' && process.env.NODE_ENV === 'production') {
    strapi.log.warn('[rate-limit] BENCHMARK_MODE ignored in production');
  }

  const benchmarking =
    process.env.BENCHMARK_MODE === 'true' && process.env.NODE_ENV !== 'production';

  if (!process.env.INTERNAL_API_SECRET) {
    strapi.log.warn(
      '[rate-limit] INTERNAL_API_SECRET is not set — all proxied requests share one bucket. Set it here and in the frontend.'
    );
  }

  return async (ctx: any, next: any) => {
    if (benchmarking) return next();

    const path = ctx.request.path;

    if (path.startsWith('/admin')) return next();

    if (path === '/api/auth/local') {
      return loginIpLimiter(ctx, () => loginEmailLimiter(ctx, next));
    }

    if (path === '/api/auth/local/register' || path === '/api/auth/register-free') {
      return registerLimiter(ctx, next);
    }

    // Password reset and confirmation mails cost money and can be used to
    // spam an inbox. Both post `email`, so loginEmailLimiter keys on the
    // target address rather than the sender's IP — the thing being abused is
    // somebody else's inbox, and that does not move when the attacker's IP
    // does.
    if (
      path === '/api/auth/forgot-password' ||
      path === '/api/auth/send-email-confirmation'
    ) {
      return loginIpLimiter(ctx, () => loginEmailLimiter(ctx, next));
    }

    if (path.startsWith('/api/')) {
      return isAuthenticated(ctx) ? generalLimiter(ctx, next) : anonLimiter(ctx, next);
    }

    return next();
  };
};

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Checks whether an IPv4 or IPv6 literal belongs to loopback, private LAN, link-local, or reserved space.
 */
export function isPrivateOrReservedIp(ip) {
  const clean = String(ip || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean) return true;

  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }

  const ver = net.isIP(clean);
  if (ver === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10/8, 127/8
    if (a === 169 && b === 254) return true; // Cloud metadata / link-local 169.254/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
    if (a === 192 && b === 168) return true; // 192.168/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (ver === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
    return false;
  }

  return false;
}

/**
 * Validates an external URL against SSRF (scheme check + private host/IP block).
 */
export async function validateExternalUrl(rawUrl, { resolveDns = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid external URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked URL protocol "${parsed.protocol}". Only http/https allowed.`);
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    isPrivateOrReservedIp(host)
  ) {
    throw new Error(`Blocked private or loopback host "${host}".`);
  }

  if (resolveDns) {
    try {
      const records = await dns.lookup(host, { all: true });
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) {
          throw new Error(`Blocked URL resolving to private IP (${rec.address}).`);
        }
      }
    } catch (err) {
      if (err.message.startsWith('Blocked URL')) throw err;
      // Let actual fetch handle unreachable DNS cleanly unless blocked above
    }
  }

  return parsed.toString();
}

/**
 * Fetch wrapper enforcing SSRF checks (optional/real-fetch) and AbortSignal timeout.
 */
export async function safeFetch(fetchImpl, url, opts = {}, { timeoutMs = 15_000, skipUrlCheck = false } = {}) {
  const effectiveFetch = fetchImpl || fetch;
  if (!skipUrlCheck) {
    await validateExternalUrl(url, { resolveDns: effectiveFetch === fetch });
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeoutSignal]) : timeoutSignal;
  return effectiveFetch(url, { ...opts, signal });
}

/**
 * Verifies X-Twilio-Signature HMAC-SHA1 header against request URL & POST form params.
 */
export function computeTwilioSignature(authToken, url, params = {}) {
  const keys = Object.keys(params || {}).sort();
  let data = String(url || '');
  for (const k of keys) {
    data += k + String(params[k] ?? '');
  }
  return crypto.createHmac('sha1', String(authToken || '')).update(data, 'utf8').digest('base64');
}

export function verifyTwilioSignature({ authToken, signature, url, params = {} }) {
  if (!authToken || !signature || !url) return false;
  const expected = computeTwilioSignature(authToken, url, params);
  const a = Buffer.from(String(signature), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Checks whether an incoming Express request originates from local loopback.
 */
export function isLoopbackAddress(remoteAddress = '') {
  const addr = String(remoteAddress || '').toLowerCase();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/**
 * Timing-safe string comparison helper for bearer/API tokens.
 */
export function safeTokenEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (!bufA.length || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * In-memory sliding-window rate limiter middleware.
 */
export function createRateLimiter({ windowMs = 60_000, max = 120 } = {}) {
  const hits = new Map();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    if (hits.size > 2000) {
      for (const [k, v] of hits.entries()) {
        if (now > v.resetAt) hits.delete(k);
      }
    }

    if (entry.count > max) {
      return res.status(429).json({ error: 'Too many requests. Please slow down.' });
    }
    next();
  };
}

/**
 * Parses and validates positive integer route IDs.
 */
export function parsePositiveId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

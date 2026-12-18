import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun2.l.google.com:19302',
];

function parseCommaUrls(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^(stun|stuns|turn|turns):/i.test(u));
}

function readFirebaseProjectId(): string | null {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return typeof parsed.projectId === 'string' ? parsed.projectId : null;
  } catch {
    return null;
  }
}

function extractBearerIdentity(req: Request, expectedProjectId: string | null): {
  uid: string;
} | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson) as {
      aud?: string;
      user_id?: string;
      sub?: string;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && payload.exp <= nowSec) {
      return null;
    }
    if (expectedProjectId && payload.aud !== expectedProjectId) {
      return null;
    }
    const uid = payload.user_id || payload.sub;
    if (!uid || typeof uid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
      return null;
    }
    return { uid };
  } catch {
    return null;
  }
}

function resolvePublicOrigin(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const host = req.get('host') || 'localhost:3000';
  const proto = req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

function injectSeoOrigin(html: string, origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  const withCanonical = html.includes('rel="canonical"')
    ? html.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${safeOrigin}/" />`)
    : html.replace('</head>', `  <link rel="canonical" href="${safeOrigin}/" />\n  </head>`);
  return withCanonical
    .replace('<meta property="og:url" content="/" />', `<meta property="og:url" content="${safeOrigin}/" />`)
    .replace('<meta property="og:image" content="/og-image.jpg" />', `<meta property="og:image" content="${safeOrigin}/og-image.jpg" />`)
    .replace('<meta name="twitter:image" content="/og-image.jpg" />', `<meta name="twitter:image" content="${safeOrigin}/og-image.jpg" />`)
    .replace('"@id": "/#organization"', `"@id": "${safeOrigin}/#organization",\n            "url": "${safeOrigin}/"`)
    .replace('"@id": "/#website"', `"@id": "${safeOrigin}/#website",\n            "url": "${safeOrigin}/"`)
    .replace('"@id": "/#app"', `"@id": "${safeOrigin}/#app",\n            "url": "${safeOrigin}/"`)
    .replace('"url": "/pwa-512x512.png"', `"url": "${safeOrigin}/pwa-512x512.png"`)
    .replace('"screenshot": "/og-image.jpg"', `"screenshot": "${safeOrigin}/og-image.jpg"`);
}

async function createServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const expectedProjectId = readFirebaseProjectId();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, brand: 'CipherLine' });
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const robotsPath = path.join(__dirname, 'public', 'robots.txt');
    let body = fs.existsSync(robotsPath)
      ? fs.readFileSync(robotsPath, 'utf8')
      : 'User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: /sitemap.xml\n';
    body = body
      .replace('Sitemap: /sitemap.xml', `Sitemap: ${origin}/sitemap.xml`)
      .replace('# AI Search Engine Context: /llms.txt', `# AI Search Engine Context: ${origin}/llms.txt`);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(body);
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const sitemapPath = path.join(__dirname, 'public', 'sitemap.xml');
    let xml = fs.existsSync(sitemapPath)
      ? fs.readFileSync(sitemapPath, 'utf8')
      : `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/</loc></url></urlset>`;
    xml = xml
      .replace('<loc>/</loc>', `<loc>${origin}/</loc>`)
      .replace('<image:loc>/og-image.jpg</image:loc>', `<image:loc>${origin}/og-image.jpg</image:loc>`)
      .replace('<image:loc>/pwa-512x512.png</image:loc>', `<image:loc>${origin}/pwa-512x512.png</image:loc>`);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(xml);
  });

  app.get(['/llms.txt', '/llms-full.txt'], (req: Request, res: Response) => {
    const filename = req.path === '/llms-full.txt' ? 'llms-full.txt' : 'llms.txt';
    const filePath = path.join(__dirname, 'public', filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const origin = resolvePublicOrigin(req);
    const content = fs
      .readFileSync(filePath, 'utf8')
      .replace('](/sitemap.xml)', `](${origin}/sitemap.xml)`)
      .replace('](/robots.txt)', `](${origin}/robots.txt)`)
      .replace('](/llms-full.txt)', `](${origin}/llms-full.txt)`);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(content);
  });

  app.get('/api/rtc-config', (req: Request, res: Response) => {
    const stunUrls = parseCommaUrls(process.env.STUN_URLS);
    const activeStun = stunUrls.length > 0 ? stunUrls : DEFAULT_STUN_URLS;
    const iceServers: IceServerConfig[] = [{ urls: activeStun }];

    const turnUrls = parseCommaUrls(process.env.TURN_URLS);
    const turnSharedSecret = (process.env.TURN_SHARED_SECRET || '').trim();
    const staticTurnUser = (process.env.TURN_USERNAME || '').trim();
    const staticTurnPass = (process.env.TURN_CREDENTIAL || '').trim();

    const hasServerTurn =
      turnUrls.length > 0 &&
      (Boolean(turnSharedSecret) || (Boolean(staticTurnUser) && Boolean(staticTurnPass)));

    const caller = extractBearerIdentity(req, expectedProjectId);

    let turnMode: 'ephemeral-hmac' | 'static-env' | 'stun-only' = 'stun-only';

    if (hasServerTurn && caller) {
      if (turnSharedSecret) {
        // RFC-compatible Coturn REST ephemeral credentials (12h TTL)
        const expiry = Math.floor(Date.now() / 1000) + 12 * 3600;
        const username = `${expiry}:${caller.uid}`;
        const credential = crypto
          .createHmac('sha1', turnSharedSecret)
          .update(username)
          .digest('base64');
        iceServers.push({ urls: turnUrls, username, credential });
        turnMode = 'ephemeral-hmac';
      } else if (staticTurnUser && staticTurnPass) {
        iceServers.push({
          urls: turnUrls,
          username: staticTurnUser,
          credential: staticTurnPass,
        });
        turnMode = 'static-env';
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      iceServers,
      hasServerTurn,
      turnMode,
      authenticated: Boolean(caller),
    });
  });

  app.get('/api/monetization/config', (_req: Request, res: Response) => {
    const stripeConfigured = Boolean((process.env.STRIPE_SECRET_KEY || '').trim());
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      stripeConfigured,
      currency: 'USD',
    });
  });

  app.post('/api/checkout/session', async (req: Request, res: Response) => {
    const caller = extractBearerIdentity(req, expectedProjectId);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required to start checkout.' });
      return;
    }

    const body = (req.body || {}) as {
      orderId?: string;
      itemTitle?: string;
      amountUsd?: number;
      billingCycle?: string;
      returnUrl?: string;
    };

    const orderId = typeof body.orderId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(body.orderId)
      ? body.orderId
      : '';
    const itemTitle = typeof body.itemTitle === 'string'
      ? body.itemTitle.trim().slice(0, 120)
      : 'CipherLine Order';
    const rawAmount = Number(body.amountUsd);
    if (!orderId || !Number.isFinite(rawAmount) || rawAmount < 0.5 || rawAmount > 50000) {
      res.status(400).json({ error: 'Valid orderId and amountUsd (0.50 - 50000) are required.' });
      return;
    }

    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      res.json({
        mode: 'manual',
        orderId,
        message: 'Stripe key not configured; order created for UPI / manual admin activation.',
      });
      return;
    }

    // Build safe same-origin or APP_URL redirect URL
    let safeOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (!safeOrigin && typeof body.returnUrl === 'string') {
      try {
        const parsed = new URL(body.returnUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          safeOrigin = parsed.origin;
        }
      } catch {
        // Fallback below
      }
    }
    if (!safeOrigin) {
      const host = req.get('host') || 'localhost:3000';
      const proto = req.protocol === 'https' ? 'https' : 'http';
      safeOrigin = `${proto}://${host}`;
    }

    const successUrl = `${safeOrigin}/?checkout_order=${encodeURIComponent(orderId)}&checkout_session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${safeOrigin}/?checkout_cancelled=${encodeURIComponent(orderId)}`;
    const unitAmountCents = Math.round(rawAmount * 100);

    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', successUrl);
    form.set('cancel_url', cancelUrl);
    form.set('client_reference_id', `${caller.uid}:${orderId}`);
    form.set('line_items[0][price_data][currency]', 'usd');
    form.set('line_items[0][price_data][unit_amount]', String(unitAmountCents));
    form.set('line_items[0][price_data][product_data][name]', itemTitle || 'CipherLine Purchase');
    form.set('line_items[0][quantity]', '1');
    form.set('metadata[orderId]', orderId);
    form.set('metadata[buyerUid]', caller.uid);

    try {
      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const data = (await stripeRes.json()) as {
        id?: string;
        url?: string;
        error?: { message?: string };
      };
      if (!stripeRes.ok || !data.id || !data.url) {
        res.status(502).json({
          error: data.error?.message || 'Unable to initialize Stripe Checkout session.',
        });
        return;
      }
      res.json({
        mode: 'stripe',
        orderId,
        sessionId: data.id,
        url: data.url,
      });
    } catch {
      res.status(502).json({ error: 'Network error connecting to Stripe API.' });
    }
  });

  app.post('/api/checkout/verify', async (req: Request, res: Response) => {
    const caller = extractBearerIdentity(req, expectedProjectId);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required to verify payment.' });
      return;
    }

    const body = (req.body || {}) as { sessionId?: string };
    const sessionId = typeof body.sessionId === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(body.sessionId)
      ? body.sessionId
      : '';
    if (!sessionId) {
      res.status(400).json({ error: 'Valid Stripe checkout sessionId is required.' });
      return;
    }

    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      res.status(400).json({ error: 'Stripe verification is not configured on this server.' });
      return;
    }

    try {
      const stripeRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
        {
          headers: { Authorization: `Bearer ${stripeKey}` },
        },
      );
      const data = (await stripeRes.json()) as {
        id?: string;
        payment_status?: string;
        amount_total?: number;
        metadata?: { orderId?: string; buyerUid?: string };
        error?: { message?: string };
      };
      if (!stripeRes.ok || !data.id) {
        res.status(502).json({ error: data.error?.message || 'Stripe verification lookup failed.' });
        return;
      }
      if (data.metadata?.buyerUid && data.metadata.buyerUid !== caller.uid) {
        res.status(403).json({ error: 'Checkout session belongs to a different account.' });
        return;
      }
      res.json({
        verified: data.payment_status === 'paid',
        paymentStatus: data.payment_status || 'unpaid',
        sessionId: data.id,
        orderId: data.metadata?.orderId || '',
        amountTotalCents: data.amount_total || 0,
      });
    } catch {
      res.status(502).json({ error: 'Unable to verify Stripe payment right now.' });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      const htmlPath = path.join(distDir, 'index.html');
      if (fs.existsSync(htmlPath)) {
        const html = fs.readFileSync(htmlPath, 'utf8');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(injectSeoOrigin(html, resolvePublicOrigin(req)));
        return;
      }
      res.sendFile(htmlPath);
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`CipherLine server listening on http://0.0.0.0:${port}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

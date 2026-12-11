// Tunako ID: node-oidc-provider + a login page + GET /api/users. Plain Node ESM, no framework.
// Everything is in memory (sessions, keys): a restart signs everyone out. See the README's shortcuts.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jwtVerify } from 'jose';
import { loginPage, messagePage } from './pages.mjs';
import { createProvider, RESOURCE } from './provider.mjs';
import { authenticate, USERS } from './users.mjs';

const PORT = Number(process.env.PORT ?? 4100);
const HOST = process.env.HOST ?? '127.0.0.1';
const ISSUER = process.env.OIDC_ISSUER ?? `http://localhost:${PORT}`;
const appUrls = {
  chat: process.env.APP_URL_CHAT ?? 'http://localhost:4101',
  tasks: process.env.APP_URL_TASKS ?? 'http://localhost:4102',
  drive: process.env.APP_URL_DRIVE ?? 'http://localhost:4103',
  hub: process.env.APP_URL_HUB ?? 'http://localhost:4104',
};
const origins = new Set(Object.values(appUrls).map((u) => new URL(u).origin));
const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = { '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const { provider, publicKey } = await createProvider({ issuer: ISSUER, appUrls });
const oidc = provider.callback();

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && origins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  }
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const html = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
};

async function readForm(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

async function handle(req, res) {
  const url = new URL(req.url, ISSUER);
  const path = url.pathname;

  if (path === '/api/health') return json(res, 200, { status: 'ok', app: 'id' });

  if (path === '/api/users') {
    cors(req, res);
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    try {
      if (!token) throw new Error('missing bearer token');
      await jwtVerify(token, publicKey, { issuer: ISSUER, audience: RESOURCE });
    } catch (err) {
      return json(res, 401, { error: 'unauthorized', message: err.message });
    }
    return json(res, 200, USERS);
  }

  if (path.startsWith('/static/')) {
    const file = normalize(join(publicDir, path.slice('/static/'.length)));
    if (file.startsWith(publicDir) && existsSync(file) && statSync(file).isFile()) {
      res.writeHead(200, {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'public, max-age=3600',
      });
      return createReadStream(file).pipe(res);
    }
    return json(res, 404, { error: 'not found' });
  }

  if (path === '/') return html(res, 200, messagePage('Tunako ID', 'The sign-in service of the Tunako POC.'));

  const m = /^\/interaction\/([^/]+)(?:\/(login))?$/.exec(path);
  if (m) {
    const uid = m[1];
    if (req.method === 'GET' && !m[2]) {
      let details;
      try {
        details = await provider.interactionDetails(req, res);
      } catch {
        return html(res, 400, messagePage('Session expired', 'Go back to the app and sign in again.'));
      }
      if (details.prompt.name === 'login') return html(res, 200, loginPage({ uid }));
      // `consent` never shows up (loadExistingGrant grants first-party apps), anything else is unexpected.
      return html(
        res,
        400,
        messagePage('Unexpected step', `Prompt ${details.prompt.name} is not supported.`),
      );
    }
    if (req.method === 'POST' && m[2] === 'login') {
      const form = await readForm(req);
      const user = authenticate(form.get('username'), form.get('password'));
      if (!user) {
        return html(
          res,
          401,
          loginPage({ uid, error: 'Wrong username or password.', username: form.get('username') ?? '' }),
        );
      }
      return provider.interactionFinished(
        req,
        res,
        { login: { accountId: user.id, remember: true } },
        { mergeWithLastSubmission: false },
      );
    }
  }

  // Everything else (authorize, token, jwks, discovery, end_session...) is the provider's.
  return oidc(req, res);
}

createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) json(res, 500, { error: 'internal error' });
    else res.end();
  });
}).listen(PORT, HOST, () => {
  console.log(`[id] listening on http://${HOST}:${PORT} (issuer ${ISSUER})`);
});

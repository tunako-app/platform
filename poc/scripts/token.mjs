#!/usr/bin/env node
// Prints an access token for a demo user, by driving the REAL authorization code + PKCE flow over
// HTTP (no browser, no shortcut on the server): authorize -> login form POST -> redirects -> code ->
// token endpoint, with the `poc-cli` client and resource=urn:tunako:poc:api.
//   node scripts/token.mjs alice            prints the access token (a JWT)
//   node scripts/token.mjs alice --json     prints the whole token response
// Env: OIDC_ISSUER (default http://localhost:4100), DEMO_PASSWORD (default demo, demo-only).
import { createHash, randomBytes } from 'node:crypto';

const user = process.argv[2];
const asJson = process.argv.includes('--json');
if (!user || user.startsWith('--')) {
  console.error('usage: node scripts/token.mjs <alice|bob|carol> [--json]');
  process.exit(2);
}
const ISSUER = process.env.OIDC_ISSUER ?? 'http://localhost:4100';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo';
const CLIENT_ID = 'poc-cli';
const REDIRECT = `${ISSUER}/cli/callback`;
const RESOURCE = 'urn:tunako:poc:api';

const b64url = (buf) => buf.toString('base64url');
const verifier = b64url(randomBytes(32));
const challenge = b64url(createHash('sha256').update(verifier).digest());
const state = b64url(randomBytes(8));

// A minimal cookie jar: name -> { value, path }.
const jar = new Map();
function store(res, url) {
  for (const line of res.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(';').map((s) => s.trim());
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    const path = attrs.find((a) => a.toLowerCase().startsWith('path='))?.slice(5) ?? new URL(url).pathname;
    if (value === '' || /max-age=0|expires=thu, 01 jan 1970/i.test(line)) jar.delete(name);
    else jar.set(name, { value, path });
  }
}
const cookieFor = (url) => {
  const p = new URL(url).pathname;
  return [...jar]
    .filter(([, c]) => p.startsWith(c.path))
    .map(([n, c]) => `${n}=${c.value}`)
    .join('; ');
};

async function request(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    redirect: 'manual',
    headers: { ...init.headers, cookie: cookieFor(url) },
  });
  store(res, url);
  return res;
}

/** Follows redirects by hand until the CLI callback URL (never fetched: nothing listens there). */
async function follow(res, from) {
  for (let hops = 0; hops < 10; hops++) {
    if (res.status < 300 || res.status > 399) return { res };
    const next = new URL(res.headers.get('location'), from).toString();
    if (next.startsWith(REDIRECT)) return { callback: new URL(next) };
    from = next;
    res = await request(next);
  }
  throw new Error('too many redirects');
}

const authUrl = new URL(`${ISSUER}/auth`);
authUrl.search = new URLSearchParams({
  client_id: CLIENT_ID,
  redirect_uri: REDIRECT,
  response_type: 'code',
  scope: 'openid profile email',
  resource: RESOURCE,
  state,
  code_challenge: challenge,
  code_challenge_method: 'S256',
}).toString();

let step = await follow(await request(authUrl), authUrl);

if (!step.callback) {
  // Landed on the login page: submit the form.
  const page = await step.res.text();
  const action = /<form[^>]*action="([^"]+)"/.exec(page)?.[1];
  if (!action || !/name="username"/.test(page)) {
    throw new Error(`expected the login page, got ${step.res.status}: ${page.slice(0, 200)}`);
  }
  const loginUrl = new URL(action, ISSUER).toString();
  const post = await request(loginUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: user, password: PASSWORD }).toString(),
  });
  step = await follow(post, loginUrl);
  if (!step.callback && step.res) {
    // A consent screen would show up here. First-party clients are auto-granted, so this is an error.
    const body = await step.res.text();
    throw new Error(
      `login did not complete (${step.res.status}): ${body
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .slice(0, 200)}`,
    );
  }
}

const cb = step.callback;
if (cb.searchParams.get('error')) {
  throw new Error(
    `authorization error: ${cb.searchParams.get('error')} ${cb.searchParams.get('error_description') ?? ''}`,
  );
}
if (cb.searchParams.get('state') !== state) throw new Error('state mismatch');
const code = cb.searchParams.get('code');

const tokenRes = await fetch(`${ISSUER}/token`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    code,
    redirect_uri: REDIRECT,
    code_verifier: verifier,
    resource: RESOURCE,
  }).toString(),
});
const tokens = await tokenRes.json();
if (!tokenRes.ok) throw new Error(`token endpoint ${tokenRes.status}: ${JSON.stringify(tokens)}`);
console.log(asJson ? JSON.stringify(tokens, null, 2) : tokens.access_token);

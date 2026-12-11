import { USERS } from './users.mjs';

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const shell = (title, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/static/tokens.css">
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--background); color: var(--foreground); font-family: var(--font-sans); font-size: 15px; line-height: 22px; }
  main { width: 360px; max-width: calc(100vw - 32px); padding: 32px; background: var(--card); border-radius: var(--radius-panel); box-shadow: var(--elev-sheet); }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 24px; }
  .brand span { font-weight: 700; font-size: 18px; letter-spacing: -0.01em; }
  h1 { margin: 0 0 16px; font-size: 20px; line-height: 28px; font-weight: 600; }
  label { display: block; margin: 12px 0 4px; font-weight: 500; }
  input { box-sizing: border-box; width: 100%; padding: 8px 10px; font: inherit; color: var(--foreground); background: var(--raised); border: 1px solid var(--input); border-radius: var(--radius-control); }
  button { width: 100%; margin-top: 20px; padding: 9px 14px; font: inherit; font-weight: 600; cursor: pointer; color: var(--on-corail); background: var(--corail); border: 0; border-radius: var(--radius-control); }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .error { margin: 0 0 12px; padding: 8px 10px; background: var(--destructive-soft); color: var(--destructive-soft-foreground); border-radius: var(--radius-control); }
  .hint { margin: 20px 0 0; color: var(--muted-foreground); font-size: 13px; line-height: 18px; }
</style>
</head>
<body>
<main>
<div class="brand"><img src="/static/tunako-mark.svg" alt="" width="32" height="32"><span>Tunako</span></div>
${body}
</main>
</body>
</html>`;

export function loginPage({ uid, error, username = '' }) {
  return shell(
    'Sign in to Tunako',
    `<h1>Sign in to Tunako</h1>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/interaction/${esc(uid)}/login">
  <label for="username">Username</label>
  <input id="username" name="username" autocomplete="username" required autofocus value="${esc(username)}">
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  <button type="submit">Sign in</button>
</form>
<p class="hint">Demo only. Users: ${USERS.map((u) => esc(u.id)).join(', ')}. Password: demo.</p>`,
  );
}

export function logoutPage({ action, secret }) {
  return shell(
    'Sign out of Tunako',
    `<h1>Sign out of Tunako</h1>
<form id="op.logoutForm" method="post" action="${esc(action)}">
  <input type="hidden" name="xsrf" value="${esc(secret)}">
  <input type="hidden" name="logout" value="yes">
  <p>This signs you out of every Tunako app.</p>
  <button type="submit" autofocus>Sign out</button>
</form>
<script>document.getElementById('op.logoutForm').submit();</script>`,
  );
}

export function messagePage(title, text) {
  return shell(title, `<h1>${esc(title)}</h1><p>${esc(text)}</p>`);
}

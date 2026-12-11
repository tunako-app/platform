import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test';

export const URLS = {
  id: 'http://localhost:4100',
  chat: 'http://localhost:4101',
  tasks: 'http://localhost:4102',
  drive: 'http://localhost:4103',
} as const;

export type UserId = 'alice' | 'bob' | 'carol';
export const NAMES: Record<UserId, string> = {
  alice: 'Alice Martin',
  bob: 'Bob Durand',
  carol: 'Carol Petit',
};

/** One word, letters and digits only, so the search index keeps it as a single token. Unique per run. */
export function newRunId(): string {
  return `run${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Fills the Tunako ID login form (the page must already show it). */
export async function fillLogin(page: Page, user: UserId) {
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Password').fill('demo');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** A fresh browser context for one user, signed in through the real login form, parked on Chat. */
export async function openAs(
  browser: Browser,
  user: UserId,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  for (const origin of [URLS.chat, URLS.drive])
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await context.newPage();
  await page.goto(URLS.chat);
  await page.waitForURL(/localhost:4100\/interaction\//);
  await fillLogin(page, user);
  await page.waitForURL(`${URLS.chat}/**`);
  await expect(page.getByTestId('bar-user')).toHaveText(NAMES[user]);
  return { context, page };
}

/** Types in the shared bar's search box until the popover shows results (the index is eventually consistent). */
export async function searchFor(page: Page, term: string, ready: () => Promise<void>) {
  const box = page.getByRole('searchbox', { name: 'Search Tunako' });
  let attempt = 0;
  await expect(async () => {
    await box.fill('');
    await box.fill(attempt++ % 2 ? `${term} ` : term);
    await ready();
  }).toPass({ timeout: 40_000, intervals: [1000, 2000, 3000] });
}

/** The date of the next given weekday (0 = Sunday) after today, as `YYYY-MM-DD` and as a card shows it. */
export function nextWeekday(day: number): { iso: string; label: string } {
  const d = new Date();
  d.setDate(d.getDate() + ((day - d.getDay() + 6) % 7) + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    iso: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    label: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
  };
}

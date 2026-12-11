// Takes the README's screenshots (docs/*.png) by driving the real UI through the four journeys.
// Needs the stack up like the e2e suite: `node scripts/screenshots.mjs` (PW_CHROMIUM_PATH if the browser
// is not in Playwright's cache). Writes at deviceScaleFactor 2 into poc/docs/.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs');
const URLS = {
  chat: 'http://localhost:4101',
  tasks: 'http://localhost:4102',
  drive: 'http://localhost:4103',
};
const RUN = `demo${Date.now().toString(36)}`;
const MESSAGE = `Prepare the quarterly report ${RUN}`;
const FILE_NAME = `Budget ${RUN}.md`;
const FILE_TEXT = `# Budget ${RUN}\n\nHeadcount: 12\nTravel: 8 000 EUR\nTools: 3 200 EUR\n`;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined });

async function openAs(user) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 760 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URLS.drive });
  const page = await context.newPage();
  await page.goto(URLS.chat);
  await page.waitForURL(/localhost:4100\/interaction\//);
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Password').fill('demo');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(`${URLS.chat}/**`);
  await expect(page.getByRole('heading', { name: 'general', level: 1 })).toBeVisible();
  return { context, page };
}
const shot = async (page, name, focus) => {
  await focus?.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, name) });
  console.log(`wrote docs/${name}`);
};
const settled = (page) =>
  expect(page.locator('[data-testid="ref-card"][data-state="loading"]')).toHaveCount(0, { timeout: 20_000 });

const alice = await openAs('alice');
const bob = await openAs('bob');
const carol = await openAs('carol');
const post = async (page, text) => {
  await page.getByLabel('Message #general').fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
};

// Journey 1: message to task, completed by Bob, answered in Chat.
await post(alice.page, MESSAGE);
const message = alice.page.getByTestId('message').filter({ hasText: MESSAGE });
await message.getByRole('button', { name: 'Message actions' }).click();
await message.getByRole('button', { name: 'Create task' }).click();
const taskUrn = await message.getByTestId('created-task').getByTestId('ref-card').getAttribute('data-urn');
const bobTasks = await bob.context.newPage();
await bobTasks.goto(URLS.tasks);
await bobTasks.getByTestId('task-row').filter({ hasText: MESSAGE }).getByRole('button').click();
await expect(bobTasks.getByRole('region', { name: 'Source' }).getByTestId('ref-card')).toHaveAttribute(
  'data-state',
  'ok',
);
await bobTasks.getByRole('checkbox', { name: `Mark done: ${MESSAGE}` }).click();
await expect(bobTasks.getByTestId('task-detail')).toContainText('Done');
const thread = alice.page.locator('li.msg-wrap').filter({ hasText: MESSAGE });
await expect(thread.getByTestId('system-message')).toContainText('Bob Durand completed a task', {
  timeout: 20_000,
});
await alice.page.reload();
await expect(thread.getByTestId('system-message')).toBeVisible();
await settled(alice.page);
await shot(
  alice.page,
  'journey-1-message-to-task.png',
  alice.page.locator('li.msg-wrap').filter({ hasText: MESSAGE }).last(),
);

// Journey 2: a Drive file in Chat, seen by Bob (card) and by Carol (restricted).
const drive = await alice.context.newPage();
await drive.goto(URLS.drive);
await drive.getByRole('button', { name: 'New file' }).click();
await drive.getByLabel('Name').fill(FILE_NAME);
await drive.getByLabel('Text').fill(FILE_TEXT);
await drive.getByRole('button', { name: 'Save file' }).click();
await expect(drive.getByTestId('preview')).toBeVisible();
await drive.getByLabel('Share with').selectOption({ label: 'Bob Durand' });
await drive.getByRole('button', { name: 'Share', exact: true }).click();
await expect(drive.getByText('Shared with Bob Durand')).toBeVisible();
await drive.getByRole('button', { name: 'Copy link' }).click();
const link = await drive.evaluate(() => navigator.clipboard.readText());
const fileUrn = link.replace(`${URLS.drive}/r/`, '');
const linkMessage = `The budget is ready, ${RUN}`; // what the message shows around the link chip
await post(alice.page, `${linkMessage}: ${link}`);
for (const [who, name, state] of [
  [bob, 'journey-2-file-card-bob.png', 'ok'],
  [carol, 'journey-2-file-card-carol.png', 'restricted'],
]) {
  const card = who.page.getByTestId('message').filter({ hasText: linkMessage }).getByTestId('ref-card');
  await expect(card).toHaveAttribute('data-state', state, { timeout: 20_000 });
  await settled(who.page);
  await shot(who.page, name, who.page.getByTestId('message').filter({ hasText: linkMessage }));
}

// Journey 3: unified search as Bob, from the shared bar.
const box = bob.page.getByRole('searchbox', { name: 'Search Tunako' });
await expect(async () => {
  await box.fill('');
  await box.fill(RUN);
  const results = bob.page.getByTestId('search-results');
  for (const urn of [taskUrn, fileUrn])
    await expect(results.locator(`[data-urn="${urn}"]`)).toBeVisible({ timeout: 2500 });
}).toPass({ timeout: 40_000 });
await settled(bob.page);
await shot(bob.page, 'journey-3-search.png');

// Journey 4: the file's Linked panel, as Bob.
const bobDrive = await bob.context.newPage();
await bobDrive.setViewportSize({ width: 1280, height: 640 });
await bobDrive.goto(`${URLS.drive}/r/${fileUrn}`);
await expect(bobDrive.getByTestId('links-incoming').getByTestId('ref-card').first()).toHaveAttribute(
  'data-state',
  'ok',
  { timeout: 20_000 },
);
await settled(bobDrive);
await shot(bobDrive, 'journey-4-links.png');

// Journey 5: the link above is a chip (and its card) in Chat, and `#` opens the list of things to cite.
const aliceBox = alice.page.getByLabel('Message #general');
await aliceBox.fill(`#${MESSAGE}`);
await expect(
  alice.page.getByRole('listbox', { name: 'Suggestions' }).getByRole('option').first(),
).toBeVisible({
  timeout: 20_000,
});
await settled(alice.page);
await shot(alice.page, 'journey-5-chip-and-cite.png');
await aliceBox.fill('');

// Journey 6: `/task ... @Bob Durand thursday` creates a task and posts its card; `@` mentions Bob.
const TITLE = `Sell the pasta ${RUN}`;
await aliceBox.fill(`/task ${TITLE} @Bo`);
await aliceBox.press('Enter');
await alice.page.keyboard.type('thursday');
await alice.page.getByRole('button', { name: 'Send' }).click();
await expect(alice.page.locator('[data-testid="ref-card"]').filter({ hasText: TITLE })).toHaveAttribute(
  'data-state',
  'ok',
  { timeout: 20_000 },
);
await aliceBox.fill(`Bob, can you take a look at ${RUN} @Bob Du`);
await aliceBox.press('Enter');
await alice.page.keyboard.type('please');
await alice.page.getByRole('button', { name: 'Send' }).click();
await expect(alice.page.getByTestId('mention-chip').last()).toHaveText('@Bob Durand');
await settled(alice.page);
await shot(alice.page, 'journey-6-task-from-chat.png');

const bobTasks2 = await bob.context.newPage();
await bobTasks2.goto(URLS.tasks);
await expect(bobTasks2.getByTestId('task-row').filter({ hasText: TITLE })).toContainText('Due');
await shot(bobTasks2, 'journey-6-tasks-due.png');

// Journey 7: Bob's bar counts what is for him, the popover lists it (and opening it reads it).
await expect(bob.page.getByTestId('for-you-count')).toHaveText(/^2/, { timeout: 20_000 });
await shot(bob.page, 'journey-7-for-you-badge.png');
await bob.page.getByTestId('for-you').click();
await expect(bob.page.getByTestId('for-you-items').getByTestId('ref-card').first()).toBeVisible();
await settled(bob.page);
await shot(bob.page, 'journey-7-for-you.png');

await browser.close();

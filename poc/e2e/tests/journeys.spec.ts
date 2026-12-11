import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { NAMES, newRunId, openAs, searchFor, URLS, type UserId } from './helpers';

// The four journeys run as one story, in order, each step building on the previous one. Every title,
// message and file name carries the run id, so the suite does not depend on what is already stored.
test.describe.configure({ mode: 'serial' });

const RUN = newRunId();
const MESSAGE = `Prepare the quarterly report ${RUN}`;
const FILE_NAME = `Budget ${RUN}.md`;
const FILE_TEXT = `Salary envelope ${RUN} is confidential`;
const LINK_MESSAGE = `Here is the budget file ${RUN}`;

const users = {} as Record<UserId, { context: BrowserContext; page: Page }>;
let messageUrn = '';
let taskUrn = '';
let fileUrn = '';
let linkMessageUrn = '';

const card = (page: Page, urn: string): Locator =>
  page.locator(`[data-testid="ref-card"][data-urn="${urn}"]`);

test.beforeAll(async ({ browser }) => {
  for (const u of ['alice', 'bob', 'carol'] as const) users[u] = await openAs(browser, u);
});
test.afterAll(async () => {
  for (const u of Object.values(users)) await u.context.close();
});

async function post(page: Page, text: string) {
  await page.getByLabel('Message #general').fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

test('journey 1: a chat message becomes a task, completing it answers in Chat', async () => {
  const alice = users.alice.page;
  await expect(alice.getByRole('heading', { name: 'general', level: 1 })).toBeVisible();
  await post(alice, MESSAGE);

  const message = alice.getByTestId('message').filter({ hasText: MESSAGE });
  await expect(message).toBeVisible();
  messageUrn = (await message.getAttribute('data-message-urn')) ?? '';
  expect(messageUrn).toMatch(/^urn:tunako:acme:chat:message:/);

  await message.getByRole('button', { name: 'Create task' }).click();
  const created = message.getByTestId('created-task').getByTestId('ref-card');
  await expect(created).toHaveAttribute('data-state', 'ok');
  await expect(created).toContainText(MESSAGE);
  taskUrn = (await created.getAttribute('data-urn')) ?? '';
  expect(taskUrn).toMatch(/^urn:tunako:acme:tasks:task:/);

  // Bob, in Tasks, finds the task, sees its source as a live card, and completes it.
  const bob = await users.bob.context.newPage();
  await bob.goto(URLS.tasks);
  const row = bob.getByTestId('task-row').filter({ hasText: MESSAGE });
  await expect(row).toBeVisible();
  await row.getByRole('button').click();
  const source = bob.getByRole('region', { name: 'Source' }).getByTestId('ref-card');
  await expect(source).toHaveAttribute('data-state', 'ok');
  await expect(source).toContainText(MESSAGE);
  await bob.getByRole('checkbox', { name: `Mark done: ${MESSAGE}` }).click();
  await expect(bob.getByTestId('task-detail')).toContainText('Done');
  await bob.close();

  // Alice's Chat shows, under her message, who completed the task, with the task card.
  const thread = alice
    .locator('li.msg-wrap')
    .filter({ has: alice.locator(`[data-message-urn="${messageUrn}"]`) });
  const system = thread.getByTestId('system-message');
  await expect(system).toContainText('Bob Durand completed a task', { timeout: 20_000 });
  await expect(system.getByTestId('ref-card')).toHaveAttribute('data-state', 'ok');
  await expect(system.getByTestId('ref-card')).toContainText(MESSAGE);
});

test('journey 2: a Drive file shared in Chat renders per reader', async () => {
  const alice = await users.alice.context.newPage();
  await alice.goto(URLS.drive);
  await alice.getByRole('button', { name: 'New file' }).click();
  await alice.getByLabel('Name').fill(FILE_NAME);
  await alice.getByLabel('Text').fill(FILE_TEXT);
  await alice.getByRole('button', { name: 'Save file' }).click();
  await expect(alice.getByRole('heading', { name: FILE_NAME, level: 1 })).toBeVisible();
  await expect(alice.getByTestId('preview')).toContainText(FILE_TEXT);

  await alice.getByLabel('Share with').selectOption({ label: NAMES.bob });
  await alice.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(alice.getByRole('status').filter({ hasText: 'Shared with Bob Durand' })).toBeVisible();

  await alice.getByRole('button', { name: 'Copy link' }).click();
  await expect(alice.getByText('Link copied')).toBeVisible();
  const link = await alice.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/^http:\/\/localhost:4103\/r\/urn:tunako:acme:drive:file:/);
  fileUrn = link.replace(`${URLS.drive}/r/`, '');
  await alice.close();

  const chat = users.alice.page;
  await post(chat, `${LINK_MESSAGE} ${link}`);
  const mine = chat.getByTestId('message').filter({ hasText: LINK_MESSAGE });
  await expect(mine).toBeVisible();
  linkMessageUrn = (await mine.getAttribute('data-message-urn')) ?? '';
  await expect(mine.getByTestId('ref-card')).toHaveAttribute('data-state', 'ok');

  // Bob may read the file: the card carries its name.
  const bobCard = users.bob.page
    .getByTestId('message')
    .filter({ hasText: LINK_MESSAGE })
    .getByTestId('ref-card');
  await expect(bobCard).toHaveAttribute('data-state', 'ok', { timeout: 20_000 });
  await expect(bobCard).toContainText(FILE_NAME);

  // Carol may not: a restricted card, and nothing of the file anywhere in the page.
  const carol = users.carol.page;
  const carolCard = carol.getByTestId('message').filter({ hasText: LINK_MESSAGE }).getByTestId('ref-card');
  await expect(carolCard).toHaveAttribute('data-state', 'restricted', { timeout: 20_000 });
  await expect(carolCard).toContainText('Restricted: you do not have access');
  const html = await carol.content();
  expect(html).not.toContain(FILE_NAME);
  expect(html).not.toContain(FILE_TEXT);
  await expect(carol.getByText(FILE_NAME)).toHaveCount(0);
  await expect(carol.getByText(FILE_TEXT)).toHaveCount(0);
});

test('journey 3: unified search is filtered per person', async () => {
  const results = (page: Page) => page.getByTestId('search-results');

  const bob = users.bob.page;
  await searchFor(bob, RUN, async () => {
    await expect(card(results(bob), messageUrn)).toBeVisible({ timeout: 2500 });
    await expect(card(results(bob), taskUrn)).toBeVisible({ timeout: 2500 });
    await expect(card(results(bob), fileUrn)).toBeVisible({ timeout: 2500 });
  });
  await expect(card(results(bob), fileUrn)).toContainText(FILE_NAME);
  await expect(card(results(bob), fileUrn)).toHaveAttribute('data-state', 'ok');

  const carol = users.carol.page;
  await searchFor(carol, RUN, async () => {
    await expect(card(results(carol), messageUrn)).toBeVisible({ timeout: 2500 });
    await expect(card(results(carol), taskUrn)).toBeVisible({ timeout: 2500 });
  });
  // The three hits above prove the index answered: now the file is absent, not merely late.
  await expect(card(results(carol), fileUrn)).toHaveCount(0);
  await expect(results(carol).getByText(FILE_NAME)).toHaveCount(0);
});

test('journey 4: links between objects show on both ends', async () => {
  const bob = await users.bob.context.newPage();

  // The file: its Linked panel shows Alice's message that cites it.
  await bob.goto(`${URLS.drive}/r/${fileUrn}`);
  await expect(bob.getByRole('heading', { name: FILE_NAME, level: 1 })).toBeVisible();
  const cited = bob.getByTestId('links-panel').getByTestId('links-incoming');
  await expect(card(cited, linkMessageUrn)).toHaveAttribute('data-state', 'ok', { timeout: 20_000 });
  await expect(card(cited, linkMessageUrn)).toContainText(LINK_MESSAGE);

  // The task: its source, and its Linked panel (it cites the message it came from).
  await bob.goto(`${URLS.tasks}/r/${taskUrn}`);
  const detail = bob.getByTestId('task-detail');
  await expect(detail.getByRole('heading', { name: MESSAGE, level: 2 })).toBeVisible();
  await expect(card(bob.getByRole('region', { name: 'Source' }), messageUrn)).toHaveAttribute(
    'data-state',
    'ok',
  );
  const cites = detail.getByTestId('links-panel').getByTestId('links-outgoing');
  await expect(card(cites, messageUrn)).toHaveAttribute('data-state', 'ok', { timeout: 20_000 });
  await bob.close();
});

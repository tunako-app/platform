import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { NAMES, newRunId, nextWeekday, openAs, searchFor, URLS, type UserId } from './helpers';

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

async function post(page: Page, text: string, channel = 'general') {
  await page.getByLabel(`Message #${channel}`).fill(text);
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

  // The "..." is always visible (no hover needed); its menu creates the task.
  await message.getByRole('button', { name: 'Message actions' }).click();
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

// Round 2: links as chips, `#` and `@` pickers, `/task`, "For you", the "..." menu. Same story, same run id.
const channels = (page: Page) => page.getByRole('navigation', { name: 'Channels' });
const SECRET = `Direction only ${RUN}`;
const NEXT_THURSDAY = nextWeekday(4);
let secretUrn = '';

test('journey 5: a pasted link is a chip, never raw text, and its card stays under the message', async () => {
  const alice = users.alice.page;
  // A message of #direction: Alice and Bob may see it, Carol may not.
  await channels(alice).getByRole('link', { name: 'direction' }).click();
  await post(alice, SECRET, 'direction');
  const secret = alice.getByTestId('message').filter({ hasText: SECRET });
  await expect(secret).toBeVisible();
  secretUrn = (await secret.getAttribute('data-message-urn')) ?? '';
  await channels(alice).getByRole('link', { name: 'general' }).click();

  const link = `${URLS.chat}/r/${secretUrn}`;
  await post(alice, `Check ${RUN} ${link} please`);
  const mine = alice.getByTestId('message').filter({ hasText: `Check ${RUN}` });
  await expect(mine.getByTestId('ref-chip')).toHaveAttribute('data-state', 'ok');
  await expect(mine.getByTestId('ref-chip')).toContainText(SECRET);
  await expect(mine.getByTestId('ref-card')).toHaveAttribute('data-state', 'ok');
  const shown = await mine.locator('.msg__text').textContent();
  expect(shown).toContain(`Check ${RUN}`);
  expect(shown).toContain('please');
  expect(shown).not.toContain('urn:tunako');
  expect(shown).not.toContain('localhost');

  // A message that is only a link shows only the card.
  await post(alice, link);
  const only = alice
    .getByTestId('message')
    .filter({ has: alice.locator(`[data-testid="ref-card"][data-urn="${secretUrn}"]`) })
    .last();
  await expect(only.getByTestId('ref-card')).toHaveAttribute('data-state', 'ok');
  await expect(only.locator('.msg__text')).toHaveCount(0);
  await expect(only.getByTestId('ref-chip')).toHaveCount(0);

  // Carol may not see the target: a lock and "Restricted", and nothing of its text anywhere.
  const carol = users.carol.page;
  const hers = carol.getByTestId('message').filter({ hasText: `Check ${RUN}` });
  await expect(hers.getByTestId('ref-chip')).toHaveAttribute('data-state', 'restricted', { timeout: 20_000 });
  await expect(hers.getByTestId('ref-chip')).toHaveText('Restricted');
  await expect(hers.getByTestId('ref-card')).toHaveAttribute('data-state', 'restricted');
  expect(await carol.content()).not.toContain(SECRET);
});

test('journey 6: # cites an object by keyboard or click, and the hub records the link', async () => {
  const alice = users.alice.page;
  const box = alice.getByLabel('Message #general');
  const list = alice.getByRole('listbox', { name: 'Suggestions' });

  await box.fill(`See #${MESSAGE}`);
  await expect(list.getByRole('option').nth(1)).toBeVisible({ timeout: 15_000 });
  await expect(list.getByRole('option').nth(0)).toHaveAttribute('aria-selected', 'true');
  await box.press('ArrowDown');
  await expect(list.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  await box.press('ArrowUp');
  await expect(list.getByRole('option').nth(0)).toHaveAttribute('aria-selected', 'true');
  await box.press('Escape');
  await expect(list).toHaveCount(0);

  await box.fill('');
  await box.fill(`See #${MESSAGE}`);
  await list.getByRole('option', { name: `${MESSAGE} Tasks task` }).click();
  await expect(box).toHaveValue(`See #${MESSAGE} `);
  await alice.keyboard.type('thanks');
  await alice.getByRole('button', { name: 'Send' }).click();

  const message = alice.getByTestId('message').filter({ hasText: MESSAGE }).filter({ hasText: 'thanks' });
  const citing = (await message.getAttribute('data-message-urn')) ?? '';
  await expect(message.getByTestId('ref-chip')).toHaveAttribute('data-state', 'ok');
  await expect(message.getByTestId('ref-chip')).toContainText(MESSAGE);
  await expect(message.locator(`[data-testid="ref-card"][data-urn="${taskUrn}"]`)).toBeVisible();
  expect(await message.locator('.msg__text').textContent()).not.toContain('urn:tunako');

  // The message carries the real URN, so the task's Linked panel lists it.
  const bob = await users.bob.context.newPage();
  await bob.goto(`${URLS.tasks}/r/${taskUrn}`);
  const cited = bob.getByTestId('links-panel').getByTestId('links-incoming');
  await expect(card(cited, citing)).toHaveAttribute('data-state', 'ok', { timeout: 20_000 });
  await bob.close();
});

test('journey 7: the paperclip lists Drive files and inserts one like a citation', async () => {
  const alice = users.alice.page;
  const box = alice.getByLabel('Message #general');
  await alice.getByRole('button', { name: 'Attach a Drive file' }).click();
  await alice.getByRole('listbox', { name: 'Suggestions' }).getByRole('option', { name: FILE_NAME }).click();
  await expect(box).toHaveValue(`#${FILE_NAME} `);
  await alice.keyboard.type(`attached ${RUN}`);
  await alice.getByRole('button', { name: 'Send' }).click();
  const message = alice.getByTestId('message').filter({ hasText: `attached ${RUN}` });
  await expect(message.getByTestId('ref-chip')).toContainText(FILE_NAME);
  await expect(card(message, fileUrn)).toHaveAttribute('data-state', 'ok');
});

/** Opens the bar's "For you" popover (which marks everything read) and closes it again. */
async function clearForYou(page: Page) {
  const button = page.getByTestId('for-you');
  await button.click();
  await expect(page.getByTestId('for-you-items')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('for-you-count')).toHaveCount(0, { timeout: 10_000 });
}

test('journey 8: /task creates a task from Chat, assigned and due, and its card appears', async () => {
  const bobChat = users.bob.page;
  await clearForYou(bobChat);

  const alice = users.alice.page;
  const title = `Sell the pasta ${RUN}`;
  const box = alice.getByLabel('Message #general');
  await box.fill(`/task ${title} @Bo`);
  await expect(alice.getByRole('listbox', { name: 'Suggestions' }).getByRole('option')).toHaveText(
    /Bob Durand/,
  );
  await box.press('Enter'); // picks Bob Durand, does not send
  await expect(box).toHaveValue(`/task ${title} @Bob Durand `);
  await alice.keyboard.type('thursday');
  await alice.getByRole('button', { name: 'Send' }).click();

  // No "/task" text is posted: a message with the task's card is.
  const taskCard = alice.locator('[data-testid="ref-card"]').filter({ hasText: title });
  await expect(taskCard).toHaveAttribute('data-state', 'ok');
  await expect(taskCard).toContainText(`Open, due ${NEXT_THURSDAY.label}`);
  const message = alice.getByTestId('message').filter({ has: taskCard });
  await expect(message.locator('.msg__text')).toHaveCount(0);
  await expect(alice.getByText('/task Sell')).toHaveCount(0);

  // In Tasks: assigned to Bob, due next Thursday.
  const bob = await users.bob.context.newPage();
  await bob.goto(URLS.tasks);
  const row = bob.getByTestId('task-row').filter({ hasText: title });
  await expect(row).toContainText('Bob Durand');
  await expect(row).toContainText(`Due ${NEXT_THURSDAY.label}`);
  await row.getByRole('button').click();
  await expect(bob.getByTestId('task-due')).toHaveText(NEXT_THURSDAY.label);
  await bob.close();

  // And the assignment reaches Bob's "For you".
  await expect(bobChat.getByTestId('for-you-count')).toHaveText(/^1/, { timeout: 15_000 });
  await bobChat.getByTestId('for-you').click();
  const items = bobChat.getByTestId('for-you-items');
  const newest = items.locator('li').first(); // newest first; older, already read items follow
  await expect(newest).toContainText('Alice Martin assigned you a task');
  await expect(newest.getByTestId('ref-card')).toContainText(title);
  await bobChat.keyboard.press('Escape');
});

test('journey 9: @ mentions someone, shown as a chip, and the item opens from the bar', async () => {
  const bobChat = users.bob.page;
  await clearForYou(bobChat);

  const alice = users.alice.page;
  const box = alice.getByLabel('Message #general');
  await box.fill(`Hello ${RUN} @Bob Du`);
  await box.press('Enter');
  await expect(box).toHaveValue(`Hello ${RUN} @Bob Durand `);
  await alice.keyboard.type('can you check');
  await alice.getByRole('button', { name: 'Send' }).click();
  const message = alice.getByTestId('message').filter({ hasText: `Hello ${RUN}` });
  await expect(message.getByTestId('mention-chip')).toHaveText('@Bob Durand');
  expect(await message.locator('.msg__text').textContent()).not.toContain('<@');
  const urn = (await message.getAttribute('data-message-urn')) ?? '';

  await expect(bobChat.getByTestId('for-you-count')).toHaveText(/^1/, { timeout: 15_000 });
  await bobChat.getByTestId('for-you').click();
  const items = bobChat.getByTestId('for-you-items');
  await expect(items.locator('li').first()).toContainText('Alice Martin mentioned you');
  await expect(card(items, urn)).toHaveAttribute('data-state', 'ok');
  await expect(bobChat.getByTestId('for-you-count')).toHaveCount(0, { timeout: 10_000 }); // opening read them

  // Following the card opens the message.
  await card(items, urn).click();
  await bobChat.waitForURL(`**/r/${urn}`);
  await expect(bobChat.locator(`[data-message-urn="${urn}"]`)).toBeVisible();
});

test('journey 10: the "..." menu is always visible and copies the message link', async () => {
  const alice = users.alice.page;
  await alice.goto(`${URLS.chat}/c/general`);
  const mine = alice.getByTestId('message').filter({ hasText: `Hello ${RUN}` });
  await expect(mine.getByRole('button', { name: 'Message actions' })).toBeVisible();
  await mine.getByRole('button', { name: 'Message actions' }).click();
  await mine.getByRole('button', { name: 'Copy link' }).click();
  const urn = (await mine.getAttribute('data-message-urn')) ?? '';
  expect(await alice.evaluate(() => navigator.clipboard.readText())).toBe(`${URLS.chat}/r/${urn}`);
});

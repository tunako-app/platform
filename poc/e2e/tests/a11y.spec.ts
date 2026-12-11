import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { fillLogin, URLS } from './helpers';

// Serious and critical axe violations fail the suite; moderate and minor ones are not gated here.
async function violations(page: import('@playwright/test').Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')) }));
}

test('accessibility: the ID login page', async ({ page }) => {
  await page.goto(URLS.chat);
  await page.waitForURL(/localhost:4100\/interaction\//);
  await expect(page.getByRole('heading', { name: 'Sign in to Tunako' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test.describe('signed in as alice', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(URLS.chat);
    await page.waitForURL(/localhost:4100\/interaction\//);
    await fillLogin(page, 'alice');
    await page.waitForURL(`${URLS.chat}/**`);
  });

  test('accessibility: Chat main screen', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'general', level: 1 })).toBeVisible();
    await expect(page.getByTestId('ref-card').first()).not.toHaveAttribute('data-state', 'loading');
    expect(await violations(page)).toEqual([]);
  });

  test('accessibility: Chat with the @ list and the For you popover open', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'general', level: 1 })).toBeVisible();
    await page.getByLabel('Message #general').fill('hello @');
    await expect(page.getByRole('listbox', { name: 'Suggestions' })).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.getByTestId('for-you').click();
    await expect(page.getByTestId('for-you-items')).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test('accessibility: Tasks main screen', async ({ page }) => {
    await page.goto(URLS.tasks);
    await expect(page.getByTestId('task-row').first()).toBeVisible();
    await page.getByTestId('task-row').first().getByRole('button').click();
    await expect(page.getByTestId('task-detail')).toBeVisible();
    await expect(page.getByTestId('task-detail').getByTestId('ref-card').first()).not.toHaveAttribute(
      'data-state',
      'loading',
    );
    expect(await violations(page)).toEqual([]);
  });

  test('accessibility: Drive main screen', async ({ page }) => {
    await page.goto(URLS.drive);
    await expect(page.getByTestId('file-row').first()).toBeVisible();
    await page.getByTestId('file-row').first().click();
    await expect(page.getByTestId('file-detail')).toBeVisible();
    await expect(page.getByTestId('preview')).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
});

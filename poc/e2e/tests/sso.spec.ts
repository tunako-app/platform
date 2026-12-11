import { expect, test } from '@playwright/test';
import { fillLogin, NAMES, URLS } from './helpers';

test('single sign-on: signing in to Chat signs in to Tasks and Drive', async ({ page }) => {
  let loginSeen = 0;
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame() && /localhost:4100\/interaction\//.test(f.url())) loginSeen++;
  });

  await page.goto(URLS.chat);
  await page.waitForURL(/localhost:4100\/interaction\//);
  await expect(page.getByRole('heading', { name: 'Sign in to Tunako' })).toBeVisible();
  await fillLogin(page, 'alice');
  await page.waitForURL(`${URLS.chat}/**`);
  await expect(page.getByTestId('bar-user')).toHaveText(NAMES.alice);
  expect(loginSeen).toBe(1);

  await page.goto(URLS.tasks);
  await expect(page.getByTestId('bar-user')).toHaveText(NAMES.alice);
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();

  await page.goto(URLS.drive);
  await expect(page.getByTestId('bar-user')).toHaveText(NAMES.alice);
  await expect(page.getByRole('heading', { name: 'Files', level: 1 })).toBeVisible();

  expect(loginSeen, 'the login form must not be shown again').toBe(1);
});

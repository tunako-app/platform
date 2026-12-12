// A session ended in ID is refused by the other apps within seconds, and only that one: the same person's
// other session keeps working. The administrator is used because the journey leaves them in place; each of
// the two sessions has a browser of its own, told apart in ID's list by its browser name.
import { expect, test } from '@playwright/test';
import { api, as, enrolLink, open, tokenOf } from './helpers';

const chrome = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36' };
const firefox = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0' };

test('a session revoked in "Mon compte" is refused by Drive and People, another session of the person is not', async ({
  browser,
}) => {
  // Two sessions of the same person: each is a device with its own passkey, from a fresh link of ID's CLI.
  const tokens = {} as Record<'kept' | 'revoked', { drive: string; people: string }>;
  for (const [key, options] of [
    ['session-kept', chrome],
    ['session-revoked', firefox],
  ] as const) {
    await as(
      browser,
      key,
      async ({ page }) => {
        await page.goto(enrolLink('admin'));
        await page.getByRole('button', { name: 'Créer ma passkey' }).click();
        await page.getByRole('button', { name: /Continuer vers les codes/ }).click();
        await page.getByRole('button', { name: /ouvrir mes applis/ }).click();
        await expect(page).toHaveURL(/\/account\//);
        await open(page, 'drive');
        await expect(page.getByRole('link', { name: 'Fichiers' })).toBeVisible();
        await open(page, 'people');
        await expect(page.getByRole('heading', { name: 'Annuaire' })).toBeVisible();
        tokens[key === 'session-kept' ? 'kept' : 'revoked'] = {
          drive: await tokenOf(page, 'drive'),
          people: await tokenOf(page, 'people'),
        };
      },
      options,
    );
  }
  for (const t of Object.values(tokens)) {
    expect((await api(t.drive, 'drive', '/api/spaces')).status).toBe(200);
    expect((await api(t.people, 'people', '/api/employees')).status).toBe(200);
  }

  // The kept session ends the other one from "Mon compte" > "Sécurité": the row of the Firefox device.
  await as(
    browser,
    'session-kept',
    async ({ page }) => {
      await open(page, 'id', '/account/security');
      const row = page.getByRole('row', { name: /Firefox/ });
      await expect(row).toHaveCount(1);
      await row.getByRole('button', { name: 'Révoquer' }).click();
      await expect(page.getByRole('row', { name: /Firefox/ })).toHaveCount(0);
    },
    chrome,
  );

  // Within a few seconds the revoked session is refused everywhere, the kept one still works.
  await expect(async () => {
    expect((await api(tokens.revoked.drive, 'drive', '/api/spaces')).status).toBe(401);
    expect((await api(tokens.revoked.people, 'people', '/api/employees')).status).toBe(401);
  }).toPass({ timeout: 10_000, intervals: [500] });
  expect((await api(tokens.kept.drive, 'drive', '/api/spaces')).status).toBe(200);
  expect((await api(tokens.kept.people, 'people', '/api/employees')).status).toBe(200);
});

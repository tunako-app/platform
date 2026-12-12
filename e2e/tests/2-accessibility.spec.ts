// An axe pass on the main screen of each app. Serious and critical violations fail the test.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { type App, as, enrolLink, open, registerPasskey } from './helpers';

/** The violations of the page that matter: serious or critical, with the first elements they hit. */
async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.target.join(' ')}`);
}

const screens: Array<{ app: App; path: string; ready: string }> = [
  { app: 'home', path: '/', ready: 'Bonjour' },
  { app: 'people', path: '/', ready: 'Annuaire' },
  { app: 'drive', path: '/', ready: 'Mon Drive' },
  { app: 'id', path: '/account/security', ready: 'Passkeys' },
];

test.describe('axe, serious or critical', () => {
  test.beforeAll(async ({ browser }) => {
    // A session of its own: the link is one more from ID's CLI, so this file does not depend on the journey.
    await as(browser, 'admin-axe', async ({ page }) => {
      await registerPasskey(page, enrolLink('admin'));
    });
  });

  for (const { app, path, ready } of screens) {
    test(`${app}: main screen`, async ({ browser }) => {
      await as(browser, 'admin-axe', async ({ page }) => {
        await open(page, app, path);
        await expect(page.getByText(ready).first()).toBeVisible();
        expect(await seriousViolations(page)).toEqual([]);
      });
    });
  }

  test('id: sign-in page', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'fr-FR' });
    const page = await context.newPage();
    await open(page, 'id', '/sign-in');
    await expect(page.getByRole('button', { name: 'Se connecter avec ma passkey' })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await context.close();
  });
});

// An axe pass on the main screen of each app. Serious and critical violations fail the test.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  type App,
  as,
  createEmployee,
  enrolLink,
  open,
  registerPasskey,
  run,
  setTeamRoles,
  waitForArrival,
} from './helpers';

/** The violations of the page that matter: serious or critical, with the first elements they hit. */
async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.target.join(' ')}`);
}

/** Mail, Chat, Notes, Tasks and the phase 3 apps show a person what was made for them: the axe pass looks at an employee. */
const axel = {
  id: 'axel-axe',
  name: 'Axel Axe',
  email: `axel@${run.org}.test`,
  job: 'Testeur',
  team: 'Accessibilité',
};

const screens: Array<{ app: App; path: string; ready: string; who?: 'employee' }> = [
  { app: 'home', path: '/', ready: 'Bonjour' },
  { app: 'people', path: '/', ready: 'Annuaire' },
  { app: 'drive', path: '/', ready: 'Mon Drive' },
  { app: 'id', path: '/account/security', ready: 'Passkeys' },
  // Phase 2: the main screen of each app, and the one a person opens next.
  { app: 'chat', path: '/', ready: 'Conversations', who: 'employee' },
  { app: 'chat', path: '/directory', ready: 'Annuaire des canaux', who: 'employee' },
  { app: 'tasks', path: '/', ready: 'Mes tâches', who: 'employee' },
  { app: 'tasks', path: '/projects', ready: 'Projets', who: 'employee' },
  { app: 'mail', path: '/', ready: 'Réception', who: 'employee' },
  { app: 'mail', path: '/agenda', ready: 'Calendriers', who: 'employee' },
  { app: 'notes', path: '/', ready: 'Accueil de Notes', who: 'employee' },
  { app: 'notes', path: '/s/-', ready: 'Espaces', who: 'employee' },
  // Phase 3: the main screens of CRM, Docs, Sign and Expenses.
  { app: 'crm', path: '/', ready: 'Tableau de bord commercial', who: 'employee' },
  { app: 'crm', path: '/accounts', ready: 'Comptes et contacts', who: 'employee' },
  { app: 'crm', path: '/pipeline', ready: 'Pipeline', who: 'employee' },
  { app: 'docs', path: '/', ready: 'Nouveau document', who: 'employee' },
  { app: 'docs', path: '/templates', ready: 'Modèles', who: 'employee' },
  { app: 'sign', path: '/', ready: 'Mes demandes', who: 'employee' },
  { app: 'expenses', path: '/', ready: 'Mes dépenses', who: 'employee' },
  { app: 'expenses', path: '/depenses/nouvelle', ready: 'Nouvelle dépense', who: 'employee' },
  { app: 'expenses', path: '/notes', ready: 'Mes notes de frais', who: 'employee' },
];

test.describe('axe, serious or critical', () => {
  test.beforeAll(async ({ browser }) => {
    // A session of its own: the link is one more from ID's CLI, so this file does not depend on the journey.
    await as(browser, 'admin-axe', async ({ page }) => {
      await registerPasskey(page, enrolLink('admin'));
      await open(page, 'people', '/admin/teams');
      await page.getByLabel('Nouvelle équipe').fill(axel.team);
      await page.getByRole('button', { name: 'Créer l’équipe' }).click();
      await expect(page.getByText(axel.team, { exact: true }).first()).toBeVisible();
      // CRM and Sign show nothing to somebody who has no role in them: the team gives Axel a seller's.
      await setTeamRoles(page, axel.team, [
        { app: 'crm', role: 'sales' },
        { app: 'sign', role: 'sender' },
      ]);
      await createEmployee(page, { ...axel, email: axel.email });
      await waitForArrival(page);
    });
    await as(browser, 'employee-axe', async ({ page }) => {
      await registerPasskey(page, enrolLink(axel.id));
    });
  });

  for (const { app, path, ready, who } of screens) {
    test(`${app}${path === '/' ? '' : path}: main screen`, async ({ browser }) => {
      await as(browser, who === 'employee' ? 'employee-axe' : 'admin-axe', async ({ page }) => {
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

// One organisation, one story: each test builds on the people and data the earlier ones made, but keeps
// nothing in memory (see `openPerson`), so a failing test does not stop the ones after it.
import { expect, test } from '@playwright/test';
import {
  api,
  arrivalSummary,
  as,
  claims,
  createEmployee,
  enrolLink,
  fileName,
  idUserOf,
  open,
  people,
  registerPasskey,
  run,
  searchTerm,
  team,
  tokenOf,
  urls,
  waitForArrival,
  workingDay,
} from './helpers';

test('the admin signs in to Home with a passkey', async ({ browser }) => {
  await as(browser, 'admin', async ({ context, page }) => {
    await registerPasskey(page, run.admin.enrolUrl);
    // The ID session ends with the cookies: the next visit has to sign in again, with the passkey.
    await context.clearCookies();
    await page.goto(urls.home);
    await page.getByRole('button', { name: 'Se connecter avec ma passkey' }).click();
    await expect(page.getByText('Bonjour Alice')).toBeVisible();
    // The screen cannot show what the token says about the person.
    const token = claims(await tokenOf(page, 'home'));
    expect(token).toMatchObject({ sub: run.admin.id, role: 'admin', org: run.org, iss: urls.id });
  });
});

test.describe('single sign-on: one sign-in, every app open', () => {
  test('People opens without a new sign-in', async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await page.goto(urls.people);
      await expect(page.getByRole('heading', { name: 'Annuaire' })).toBeVisible();
      await expect(page).not.toHaveURL(/sign-in/);
      const token = await tokenOf(page, 'people');
      expect(claims(token).client_id).toBe('people-web');
      expect((await api(token, 'people', '/api/employees')).status).toBe(200);
    });
  });

  test('ID opens without a new sign-in', async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await page.goto(urls.id);
      await expect(page.getByRole('heading', { name: 'Mon compte' })).toBeVisible();
      await expect(page).not.toHaveURL(/sign-in/);
    });
  });

  // The first visit to Drive after the sign-on callback renders at once: no reload.
  test('Drive opens without a new sign-in', async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await page.goto(urls.drive);
      await expect(page).not.toHaveURL(/sign-in/);
      await expect(page.getByRole('link', { name: 'Fichiers' })).toBeVisible({ timeout: 8_000 });
      await expect(page.getByText('Mon Drive').first()).toBeVisible();
    });
  });
});

test.describe('an arrival, from People to the other apps', () => {
  test('the admin creates an employee in People and validates the arrival', async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await open(page, 'people', '/admin/teams');
      await page.getByLabel('Nouvelle équipe').fill(team);
      await page.getByRole('button', { name: 'Créer l’équipe' }).click();
      await expect(page.getByText(team, { exact: true }).first()).toBeVisible();

      await createEmployee(page, { ...people.employee, job: 'Comptable', team });
      await expect(page.getByRole('heading', { name: `Arrivée de ${people.employee.name}` })).toBeVisible();
      // Every app reports back: the board shows the six done (ID, Mail, Chat, Drive, Notes, Tasks).
      await waitForArrival(page);
      await expect(page.getByText(arrivalSummary)).toBeVisible();

      const { body } = await api(await tokenOf(page, 'people'), 'people', '/api/employees');
      expect(body.map((e: { email: string }) => e.email)).toContain(people.employee.email);
    });
  });

  test('the account appears in ID', async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await page.goto(`${urls.id}/admin/users`);
      const row = page.getByRole('row', { name: new RegExp(people.employee.name) });
      await expect(row).toContainText('Actif');
      await expect(row).toContainText('People');
      expect(await idUserOf(page, people.employee.name)).toBe(people.employee.id);
      await expect(page.getByText('Compte créé depuis People')).toBeVisible();
      await expect(page.getByText('Automatique, équipe People')).toBeVisible();
    });
  });

  test('the employee registers a passkey with the link from ID and lands in Home', async ({ browser }) => {
    await as(browser, 'employee', async ({ page }) => {
      await registerPasskey(page, enrolLink(people.employee.id));
      await open(page, 'home');
      await expect(page.getByText(`Bonjour ${people.employee.first}`)).toBeVisible();
      expect(claims(await tokenOf(page, 'home'))).toMatchObject({ sub: people.employee.id, role: 'member' });
    });
  });

  test('Drive made the personal space and the welcome folder', async ({ browser }) => {
    await as(browser, 'employee', async ({ page }) => {
      await open(page, 'drive');
      await expect(page.getByRole('heading', { name: 'Mon Drive', level: 1 })).toBeVisible();
      await expect(page.getByRole('row', { name: /Bienvenue/ })).toBeVisible();
      const { body } = await api(await tokenOf(page, 'drive'), 'drive', '/api/spaces');
      expect(body).toContainEqual(
        expect.objectContaining({ spaceKind: 'personal', ownerId: people.employee.id }),
      );
    });
  });
});

test.describe('sharing a file', () => {
  test('the employee uploads a file to Drive and shares it with the admin', async ({ browser }) => {
    await as(browser, 'employee', async ({ page }) => {
      await open(page, 'drive');
      await page.getByLabel('Fichiers à téléverser').setInputFiles({
        name: fileName,
        mimeType: 'text/plain',
        buffer: Buffer.from(`Rapport confidentiel ${run.org}\n`),
      });
      const row = page.getByRole('row', { name: new RegExp(fileName) });
      await expect(row).toBeVisible();
      // The upload panel is docked and folds by itself once everything is sent: open it again to read
      // the outcome, then close it.
      const uploads = page.getByRole('complementary', { name: 'Envois et synchronisation' });
      await uploads.getByRole('button', { name: 'Afficher' }).click();
      await expect(uploads.getByText('Envoyé', { exact: true })).toBeVisible();
      await uploads.getByRole('button', { name: 'Fermer' }).click();

      await row.getByRole('button', { name: 'Partager' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Ajouter des personnes, des équipes ou des groupes').fill(people.admin.name);
      await dialog.getByRole('button', { name: 'Inviter' }).click();
      await expect(dialog.getByText(people.admin.name)).toBeVisible();
      await expect(dialog.getByLabel(/^Rôle de/)).toHaveValue('reader');

      const { body } = await api(await tokenOf(page, 'drive'), 'drive', '/api/files');
      expect(body.map((f: { name: string }) => f.name)).toContain(fileName);
    });
  });

  test('the admin sees it in "Partagés avec moi" and finds it through Home search', async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await open(page, 'drive', '/shared');
      await expect(page.getByRole('heading', { name: 'Partagés avec moi' })).toBeVisible();
      await expect(page.getByRole('row', { name: new RegExp(fileName) })).toBeVisible();

      await open(page, 'home', '/search');
      // The bar carries a search box of the same name: the page's own one is told by its id.
      const box = page.locator('#search-q');
      // The file reaches the search index a moment after the upload.
      await expect(async () => {
        await box.fill(searchTerm);
        await box.press('Enter');
        await expect(page.getByTestId('ref-card').getByText(fileName)).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 45_000 });
      await expect(page.getByRole('button', { name: /^Drive · 1/ })).toBeVisible();

      const hits = await api(await tokenOf(page, 'home'), 'hub', `/api/search?q=${searchTerm}`);
      expect(hits.body).toHaveLength(1);
    });
  });

  test('a third person without access cannot find it', async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await createEmployee(page, { ...people.outsider, job: 'Assistant', team });
      await waitForArrival(page);
    });
    await as(browser, 'outsider', async ({ page }) => {
      await registerPasskey(page, enrolLink(people.outsider.id));
      await open(page, 'home', '/search');
      await page.locator('#search-q').fill(searchTerm);
      await page.locator('#search-q').press('Enter');
      await expect(page.getByRole('heading', { name: /^0 résultat/ })).toBeVisible();
      await expect(page.getByText(fileName)).toHaveCount(0);

      const hits = await api(await tokenOf(page, 'home'), 'hub', `/api/search?q=${searchTerm}`);
      expect(hits.body).toEqual([]);
    });
  });
});

test('a leave request by the employee reaches the admin\'s "À faire" and approving it updates People', async ({
  browser,
}) => {
  await as(browser, 'admin', async ({ page }) => {
    await open(page, 'people', '/admin/settings');
    await page.getByRole('button', { name: 'Ajouter les règles génériques' }).click();
    await expect(page.getByRole('row', { name: /Congé sans solde/ })).toBeVisible();
  });
  const day = workingDay(14);
  await as(browser, 'employee', async ({ page }) => {
    await open(page, 'people', '/leave');
    await page.getByLabel('Type de congé').selectOption({ label: 'Congé sans solde' });
    await page.getByLabel('Du', { exact: true }).fill(day);
    await page.getByLabel('Au (inclus)').fill(day);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByRole('row', { name: /Congé sans solde/ })).toContainText(
      'En attente de validation',
    );
  });
  await as(browser, 'admin', async ({ page }) => {
    await open(page, 'home');
    const item = page.getByText(new RegExp(`Valider le congé de ${people.employee.name}`));
    await expect(item).toBeVisible();
    await page.getByRole('button', { name: 'Approuver' }).click();
    await expect(item).toHaveCount(0);
  });
  await as(browser, 'employee', async ({ page }) => {
    await open(page, 'people', '/leave');
    await expect(page.getByRole('row', { name: /Congé sans solde/ })).toContainText('Approuvé');
    const { body } = await api(await tokenOf(page, 'people'), 'people', '/api/leave-requests');
    expect(body).toContainEqual(expect.objectContaining({ status: 'approved' }));
  });
});

test("Home's admin console shows the twelve apps on, ID and Home locked, and the cascade for Drive", async ({
  browser,
}) => {
  await as(browser, 'admin', async ({ page }) => {
    await open(page, 'home', '/admin');
    await expect(page.getByText('12 applis actives sur 16')).toBeVisible();
    for (const app of ['Drive', 'People', 'Mail', 'Chat', 'Notes', 'Tasks']) {
      await expect(page.getByRole('row', { name: new RegExp(`^${app} `) })).toContainText('Active');
    }
    for (const app of ['ID', 'Home']) {
      await expect(page.getByRole('row', { name: new RegExp(`^${app} `) })).toContainText('Toujours active');
    }
    // Phase 3: CRM, Docs, Expenses and Sign are on, and the last three need Drive (so does Mail).
    for (const app of ['CRM', 'Docs', 'Expenses', 'Sign']) {
      await expect(page.getByRole('row', { name: new RegExp(`^${app} `) })).toContainText('Active');
    }
    for (const app of ['Docs', 'Expenses', 'Sign']) {
      await expect(page.getByRole('row', { name: new RegExp(`^${app} `) })).toContainText('Drive');
    }
    await page.getByRole('button', { name: 'Désactiver Drive' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Désactiver Drive ?' })).toBeVisible();
    // The preview counts the apps that run: Mail, Docs, Expenses and Sign need Drive and go with it, and
    // People loses its links to Drive.
    await expect(
      dialog.getByText('4 applis requièrent Drive : elles sont désactivées avec lui.'),
    ).toBeVisible();
    for (const app of ['Mail', 'Docs', 'Expenses', 'Sign'])
      await expect(dialog.getByText(app, { exact: true })).toBeVisible();
    await expect(dialog.getByText('People', { exact: true })).toBeVisible();
    await expect(dialog.getByText('node scripts/apps.mjs disable drive --yes')).toBeVisible();

    const apps = await api(await tokenOf(page, 'home'), 'home', '/api/admin/apps');
    expect(
      apps.body
        .filter((a: { enabled: boolean }) => a.enabled)
        .map((a: { id: string }) => a.id)
        .sort(),
    ).toEqual([
      'chat',
      'crm',
      'docs',
      'drive',
      'expenses',
      'home',
      'id',
      'mail',
      'notes',
      'people',
      'sign',
      'tasks',
    ]);
  });
  await as(browser, 'employee', async ({ page }) => {
    await open(page, 'home');
    expect((await api(await tokenOf(page, 'home'), 'home', '/api/admin/apps')).status).toBe(403);
  });
});

test.describe('an immediate departure', () => {
  test("the admin records it in People and the board shows each app's report", async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await open(page, 'people', '/movements');
      await page
        .getByRole('combobox')
        .filter({ hasText: 'Choisir une personne' })
        .selectOption({ label: people.employee.name });
      await page.getByRole('button', { name: 'Enregistrer un départ' }).click();
      await page.getByLabel('Motif, obligatoire').fill('Départ de test');
      await page.getByLabel('Pour confirmer, saisir le nom de la personne').fill(people.employee.name);
      await page.getByRole('button', { name: 'Couper les accès maintenant' }).click();
      await expect(page.getByText('Accès coupés.')).toBeVisible();
      // ID reports the account closed; Drive reports it could not hand the files over: nobody was named.
      const step = (title: string) => page.locator('.pp-line', { hasText: title });
      await expect(async () => {
        await page.reload();
        await expect(step('Désactiver le compte ID et révoquer les sessions')).toContainText('Fait', {
          timeout: 2_000,
        });
        await expect(step('Transférer les fichiers au successeur')).toContainText('En erreur', {
          timeout: 2_000,
        });
      }).toPass({ timeout: 60_000 });
    });
  });

  test('the account is disabled in ID and the person is refused', async ({ browser }) => {
    await as(browser, 'admin', async ({ page }) => {
      await page.goto(`${urls.id}/admin/users`);
      await expect(page.getByRole('row', { name: new RegExp(people.employee.name) })).toContainText('Parti');
    });
    await as(browser, 'employee', async ({ page }) => {
      // The next request of the person: Drive sends them back to ID, and ID refuses the passkey.
      await page.goto(urls.drive);
      await expect(page).toHaveURL(/\/sign-in/);
      await page.getByRole('button', { name: 'Se connecter avec ma passkey' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(page).toHaveURL(/\/sign-in/);

      // Drive dropped its own token on the way out: the one from Home is as good.
      const token = await tokenOf(page, 'home');
      const me = await api(token, 'id', '/api/me');
      expect(me.status).toBe(401);
      // ID closes the person's sessions when the account goes, so the token is refused as revoked; a
      // still-valid session of a disabled account would say "not active". Either way: refused, and why.
      expect(me.body.message).toMatch(/not active|revoked/);
    });
  });

  // The kit's guard refuses the token of a disabled user or a revoked session, whatever its expiry.
  test('Drive, People and the hub refuse the access token of a person who left', async ({ browser }) => {
    await as(browser, 'employee', async ({ page }) => {
      const token = await tokenOf(page, 'home');
      expect((await api(token, 'drive', '/api/spaces')).status).toBe(401);
      expect((await api(token, 'people', '/api/employees')).status).toBe(401);
      expect((await api(token, 'hub', `/api/search?q=${searchTerm}`)).status).toBe(401);
    });
  });
});

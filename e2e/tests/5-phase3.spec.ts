// Phase 3: CRM, Docs, Sign and Expenses together with the eight apps before them, one story in order. Same rules as the
// journey: each test checks what a person sees, plus one API call where the screen cannot show it, and keeps nothing in
// memory (a person's browser state is saved under .run/people between tests).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, expect, type Page, test } from '@playwright/test';
import {
  api,
  as,
  boardRow,
  call,
  createEmployee,
  e2eDir,
  enrolLink,
  events,
  mailsOf,
  open,
  registerPasskey,
  run,
  setTeamRoles,
  tokenOf,
  urls,
  waitForArrival,
  workingDay,
} from './helpers';

const teams = { sales: 'Commercial', support: 'Support', accounting: 'Comptabilité' };
const person = (first: string, last: string) => ({
  key: first.toLowerCase(),
  id: `${first.toLowerCase()}-${last.toLowerCase()}`,
  name: `${first} ${last}`,
  first,
  email: `${first.toLowerCase()}@${run.org}.test`,
});
/** Julien manages the sales team and takes over from Sophie; Paul is of another team; Clara is the accountant. */
const customer = `Verdier Menuiseries ${run.run}`;
const opportunityName = `Devis Verdier ${run.run}`;
const meetingTitle = `Visite atelier Verdier ${run.run}`;
const julien = person('Julien', 'Martin');
const sophie = person('Sophie', 'Bernard');
const paul = person('Paul', 'Roux');
const clara = person('Clara', 'Faure');

test.describe.configure({ mode: 'serial' });

test.describe('an arrival, from People to CRM and Expenses', () => {
  test('the admin makes the teams, gives each its roles, and validates four arrivals', async ({
    browser,
  }) => {
    await as(browser, 'admin5', async ({ page }) => {
      await registerPasskey(page, enrolLink(run.admin.id));
      await open(page, 'people', '/admin/teams');
      for (const name of Object.values(teams)) {
        await page.getByLabel('Nouvelle équipe').fill(name);
        await page.getByRole('button', { name: 'Créer l’équipe' }).click();
        await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
      }

      // The roles a group gives: sales people are CRM sellers and may send for signature; Support has a CRM seat of its own,
      // so that Paul is refused Sophie's account by the owning team's rule, not for lack of a seat; the accountants hold
      // the accountant role of Expenses. ID's own API: it is the one place every app reads them from.
      await setTeamRoles(page, teams.sales, [
        { app: 'crm', role: 'sales' },
        { app: 'sign', role: 'sender' },
        { app: 'sign', role: 'signatory' },
      ]);
      await setTeamRoles(page, teams.support, [{ app: 'crm', role: 'sales' }]);
      await setTeamRoles(page, teams.accounting, [{ app: 'expenses', role: 'accountant' }]);

      await createEmployee(page, { ...julien, job: 'Responsable commercial', team: teams.sales });
      await waitForArrival(page);
      await createEmployee(page, { ...sophie, job: 'Commerciale', team: teams.sales, manager: julien.name });
      await expect(page.getByRole('heading', { name: `Arrivée de ${sophie.name}` })).toBeVisible();
      await waitForArrival(page);
      await createEmployee(page, { ...paul, job: 'Support client', team: teams.support });
      await waitForArrival(page);
      await createEmployee(page, { ...clara, job: 'Comptable', team: teams.accounting });
      await waitForArrival(page);
    });
  });

  test('the four people register a passkey', async ({ browser }) => {
    for (const p of [julien, sophie, paul, clara]) {
      await as(browser, p.key, async ({ page }) => {
        await registerPasskey(page, enrolLink(p.id));
        await open(page, 'home');
        await expect(page.getByText(`Bonjour ${p.first}`)).toBeVisible();
      });
    }
  });

  test('CRM gave Sophie a seat and Expenses an expense profile whose approver is Julien', async ({
    browser,
  }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'crm');
      await expect(page.getByRole('heading').first()).toBeVisible();
      const config = await api(await tokenOf(page, 'crm'), 'crm', '/api/config');
      expect(config.body.role).toBe('sales');
    });
    await as(browser, 'admin5', async ({ page }) => {
      await open(page, 'expenses', '/settings');
      const profile = await api(
        await tokenOf(page, 'expenses'),
        'expenses',
        `/api/admin/profiles/${sophie.id}`,
      );
      expect(profile.body.approver).toMatchObject({ userId: julien.id, source: 'people' });
    });
  });

  test("People's arrival board shows the report of CRM and Expenses", async ({ browser }) => {
    await as(browser, 'admin5', async ({ page }) => {
      await open(page, 'people', '/movements');
      await page
        .getByRole('link', { name: new RegExp(sophie.name) })
        .first()
        .click();
      for (const app of ['CRM', 'Expenses']) await expect(boardRow(page, app)).toContainText('Fait');
      // Sign has nothing to prepare for a person: People does not wait for it. Docs reports only when it has
      // onboarding templates to copy: none here.
      await expect(boardRow(page, 'Sign')).toHaveCount(0);
    });
  });
});

/** What Sophie's CRM shows for the record she made: found by name, as a person would from the list. */
async function crmRecord(page: Page, kind: 'accounts' | 'opportunities', q: string) {
  const list = await api(
    await tokenOf(page, 'crm'),
    'crm',
    `/api/${kind}?q=${encodeURIComponent(q)}${kind === 'opportunities' ? '&status=all' : ''}`,
  );
  expect(list.status).toBe(200);
  const hit = list.body.items.find((r: { name: string }) => r.name === q);
  expect(hit, `${kind} ${q}`).toBeTruthy();
  return hit as { id: string; urn: string; name: string };
}

test.describe('CRM: an account, a contact, an opportunity', () => {
  test('Sophie creates the account, its contact (the outside signer) and an opportunity with a follow-up', async ({
    browser,
  }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'crm', '/accounts');
      await page.getByRole('button', { name: '+ Nouveau compte' }).click();
      const account = page.getByRole('dialog', { name: 'Nouveau compte' });
      await account.getByLabel('Raison sociale').fill(customer);
      await account.getByLabel('Ville').fill('Lyon');
      await account.getByRole('button', { name: 'Créer le compte' }).click();
      // From the list the dialog closes on the list: the account is there, opened by its name.
      await page.getByRole('link', { name: customer }).click();
      await expect(page.getByRole('heading', { name: customer })).toBeVisible();

      // The contact is the person who will sign: her address is a mailbox the suite can read.
      await open(page, 'crm', '/contacts');
      await page.getByRole('button', { name: '+ Nouveau contact' }).click();
      const contact = page.getByRole('dialog', { name: 'Nouveau contact' });
      await contact.getByLabel('Prénom').fill('Lucie');
      await contact.getByLabel('Nom (obligatoire)').fill('Client');
      await contact.getByLabel('Adresse e-mail').fill(run.externalMail.address);
      await contact.getByLabel('Compte').selectOption({ label: customer });
      await contact.getByRole('button', { name: 'Créer le contact' }).click();
      await expect(page.getByRole('heading', { name: /Lucie Client/ })).toBeVisible();

      await open(page, 'crm', '/opportunities');
      await page.getByRole('button', { name: '+ Nouvelle opportunité' }).first().click();
      const opp = page.getByRole('dialog', { name: 'Nouvelle opportunité' });
      await opp.getByLabel("Nom de l'opportunité").fill(opportunityName);
      await opp.getByLabel('Compte').selectOption({ label: customer });
      await opp.getByLabel('Montant TTC (€)').fill('15350');
      await opp.getByLabel('Clôture prévue').fill(workingDay(30));
      await opp.getByLabel('Prochaine relance').fill(new Date().toISOString().slice(0, 10));
      await opp.getByLabel('Action prévue').selectOption({ label: 'Appeler' });
      await opp.getByRole('button', { name: "Créer l'opportunité" }).click();
      await expect(page.getByRole('heading', { name: opportunityName })).toBeVisible();

      // The contact is on the opportunity: Sign will propose her as the signer.
      await page.getByLabel('Contact à ajouter').selectOption({ label: 'Lucie Client' });
      await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Lucie Client' })).toBeVisible();
      const found = await crmRecord(page, 'opportunities', opportunityName);
      const detail = await api(await tokenOf(page, 'crm'), 'crm', `/api/opportunities/${found.id}`);
      expect(detail.body.contacts.map((c: { email: string }) => c.email)).toEqual([run.externalMail.address]);
    });
  });

  test('the next follow-up is a Tasks task with the source CRM, in "Mes tâches"', async ({ browser }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'tasks');
      // The follow-up is "Appeler <opportunité>"; CRM also makes a task to qualify the opportunity.
      const row = page.getByRole('row').filter({ hasText: `Appeler ${opportunityName}` });
      await expect(row).toBeVisible();
      await expect(row.getByRole('cell', { name: 'CRM', exact: true })).toBeVisible();
      const mine = await api(await tokenOf(page, 'tasks'), 'tasks', '/api/my/tasks');
      const task = [...mine.body.overdue, ...mine.body.today].find(
        (t: { title: string }) => t.title === `Appeler ${opportunityName}`,
      );
      expect(task.source).toMatchObject({ app: 'crm', label: opportunityName });
      expect(task.assigneeId).toBe(sophie.id);
    });
  });
});

test.describe('CRM: Mail, rights and search', () => {
  test('a meeting made in Mail with the contact as a guest shows on the opportunity timeline', async ({
    browser,
  }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'mail', '/agenda?new=1');
      const dialog = page.getByRole('dialog', { name: 'Nouvel événement' });
      await dialog.getByLabel('Titre').fill(meetingTitle);
      const day = workingDay(3);
      await dialog.getByLabel('Début').fill(`${day}T10:00`);
      await dialog.getByLabel('Fin').fill(`${day}T11:00`);
      // An outside guest: an address typed in and confirmed with Enter, as for anybody outside the directory.
      await dialog.getByLabel('Invités').fill(run.externalMail.address);
      await dialog.getByLabel('Invités').press('Enter');
      await dialog.getByRole('button', { name: 'Créer et inviter' }).click();
      await expect(page).toHaveURL(/\/events\//);

      // CRM reads Mail with Sophie's own rights and copies nothing: the meeting is on the timeline.
      const opp = await crmRecord(page, 'opportunities', opportunityName);
      await open(page, 'crm', `/opportunities/${opp.id}`);
      await expect(page.getByRole('heading', { name: opportunityName })).toBeVisible();
      await expect(page.getByRole('link', { name: meetingTitle, exact: true }).first()).toBeVisible();
      const timeline = await api(
        await tokenOf(page, 'crm'),
        'crm',
        `/api/timeline?recordUrn=${encodeURIComponent(opp.urn)}`,
      );
      expect(JSON.stringify(timeline.body)).toContain(meetingTitle);
    });
  });
});

test.describe('CRM: rights and search', () => {
  test('a colleague of another team, with a CRM seat of his own, cannot open the account', async ({
    browser,
  }) => {
    const id = await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'crm');
      return (await crmRecord(page, 'accounts', customer)).id;
    });
    await as(browser, paul.key, async ({ page }) => {
      await open(page, 'crm', `/accounts/${id}`);
      await expect(page.getByText("Ce compte n'est pas accessible.")).toBeVisible();
      await expect(page.getByRole('heading', { name: customer })).toHaveCount(0);
      const token = await tokenOf(page, 'crm');
      expect((await api(token, 'crm', '/api/config')).body.role).toBe('sales');
      expect((await api(token, 'crm', `/api/accounts/${id}`)).status).toBe(403);
      const list = await api(token, 'crm', `/api/accounts?q=${encodeURIComponent(customer)}`);
      expect(list.body.items).toEqual([]);
    });
  });

  test('Home search finds the account for its owner only', async ({ browser }) => {
    // The run's own word: the search index outlives a run, so the name of the customer alone would find old ones.
    const word = run.run;
    const search = async (page: Page) => {
      await open(page, 'home', '/search');
      await page.locator('#search-q').fill(word);
      await page.locator('#search-q').press('Enter');
    };
    await as(browser, sophie.key, async ({ page }) => {
      // The account reaches the search index a moment after it was made.
      await expect(async () => {
        await search(page);
        await expect(page.getByTestId('ref-card').getByText(customer)).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 45_000 });
      await expect(page.getByRole('button', { name: /^CRM · 1/ })).toBeVisible();
      const hits = await api(await tokenOf(page, 'home'), 'hub', `/api/search?q=${word}`);
      expect(hits.body).toContainEqual(
        expect.objectContaining({ app: 'crm', type: 'account', title: customer }),
      );
    });
    await as(browser, paul.key, async ({ page }) => {
      await search(page);
      await expect(page.getByRole('heading', { name: /^0 résultat/ })).toBeVisible();
      const hits = await api(await tokenOf(page, 'home'), 'hub', `/api/search?q=${word}`);
      expect(hits.body).toEqual([]);
    });
  });
});

const docName = `Devis Verdier ${run.run}`;
const docFile = `${docName}.odt`;
/** What Docs names the PDF it freezes for Sign, and so the base of Sign's results. */
const frozenName = `${docName}, pour signature`;
const sentence = `Conditions de paiement : trente jours ${run.run}.`;

/** A Drive file of a person, found by name through Drive's own API (the token of the Docs page works: one issuer). */
async function driveFile(page: Page, name: string) {
  const token = await tokenOf(page, 'docs');
  const found = await api(token, 'drive', `/api/search?q=${encodeURIComponent(name)}`);
  const hit = found.body
    .map((h: { file: { name: string } }) => h.file)
    .find((f: { name: string }) => f.name === name);
  expect(hit, `the Drive file ${name}`).toBeTruthy();
  return { token, file: hit as { id: string; urn: string; name: string; folderId: string; version: number } };
}

test.describe('Docs: a document from a template, edited in Collabora', () => {
  test('Sophie makes a quote from the template and the CRM opportunity: the file is in her Drive', async ({
    browser,
  }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'crm');
      const opp = await crmRecord(page, 'opportunities', opportunityName);
      await open(page, 'docs', '/templates');
      await page
        .getByRole('article')
        .filter({ hasText: 'Devis simple' })
        .getByRole('button', { name: 'Créer depuis une opportunité' })
        .click();
      const dialog = page.getByRole('dialog', { name: 'Créer un document depuis une opportunité' });
      await dialog.getByLabel('Nom du document').fill(docName);
      await dialog.getByLabel('Opportunité du CRM (lien ou URN)').fill(opp.urn);
      await dialog.getByLabel('Opportunité du CRM (lien ou URN)').blur();
      // What the template will take from the opportunity, before anything is made.
      await expect(dialog.getByText('Ce qui sera rempli')).toBeVisible();
      await dialog.getByRole('button', { name: '✓ Créer' }).click();
      await expect(page).toHaveURL(/\/doc\//);

      const { token, file } = await driveFile(page, docFile);
      await leaveDocument(page, file.id);
      const spaces = await api(token, 'drive', '/api/spaces');
      const personal = spaces.body.find((s: { spaceKind: string }) => s.spaceKind === 'personal');
      expect(file.folderId).toBe(personal.id);
      const doc = await api(token, 'docs', `/api/documents/${file.id}`);
      expect(doc.body.originUrn).toBe(opp.urn);
    });
  });
});

/** Leaves the editor the way a person does, by the arrow: the session ends and nobody is editing the document. */
async function leaveDocument(page: Page, fileId: string) {
  const token = await tokenOf(page, 'docs');
  await page.getByRole('link', { name: 'Retour aux documents' }).click();
  await expect
    .poll(async () => (await api(token, 'docs', `/api/documents/${fileId}/editors`)).body.items, {
      timeout: 30_000,
    })
    .toEqual([]);
}

/** The Collabora frame of Docs' editor (Docs frames it as `dc-engine`; the engine's own welcome box is a frame in it). */
async function collabora(page: Page) {
  await expect(page.locator('iframe[name="dc-engine"]')).toBeVisible({ timeout: 30_000 });
  const engine = () => page.frames().find((f) => f.url().includes('cool.html'));
  await expect.poll(() => !!engine(), { timeout: 60_000 }).toBe(true);
  const frame = engine() as NonNullable<ReturnType<typeof engine>>;
  await frame.locator('#document-container').waitFor({ timeout: 60_000 });
  // The engine greets a first visit with a box over the page, in a frame of its own: its close button has no size
  // a click can aim at, so it is pressed from inside.
  await page
    .frames()
    .find((f) => f.url().includes('welcome'))
    ?.evaluate(() => document.getElementById('welcome-close')?.click());
  return frame;
}

test.describe('Docs: editing', () => {
  test('Sophie edits the quote in Collabora, through the Tunako frame: Drive has a new version in her name', async ({
    browser,
  }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'docs');
      const { token, file } = await driveFile(page, docFile);
      await open(page, 'docs', `/doc/${file.id}`);
      await collabora(page);

      // Drive replaces the last version of a person's own save made less than five minutes ago, unless it has a name:
      // naming the version is what a person does before editing a quote that was already sent.
      await page.getByRole('button', { name: 'Versions' }).click();
      const history = page.getByRole('complementary', { name: 'Historique des versions' });
      await history.getByLabel('Nommer la version actuelle').fill('Brouillon');
      await history.getByRole('button', { name: 'Nommer' }).click();
      await expect(history.getByText('« Brouillon »').first()).toBeVisible();
      await history.getByRole('button', { name: 'Fermer' }).click();

      const frame = await collabora(page);
      await frame.locator('#document-container').click({ position: { x: 150, y: 200 } });
      await page.keyboard.type(` ${sentence}`);
      await frame.locator('#save-button').click();

      // The engine saved through Docs' WOPI host, which wrote Sophie as the author through Drive's act-as.
      await expect
        .poll(async () => (await api(token, 'drive', `/api/files/${file.id}/versions`)).body.length, {
          timeout: 60_000,
        })
        .toBe(2);
      const versions = (await api(token, 'drive', `/api/files/${file.id}/versions`)).body;
      expect(versions[0]).toMatchObject({ version: 2, createdBy: sophie.id });

      // Closing the editor ends the session: nobody is editing any more.
      await leaveDocument(page, file.id);

      const bytes = await fetch(`${urls.drive}/api/files/${file.id}/download`, {
        headers: { authorization: `Bearer ${token}` },
      }).then((r) => r.arrayBuffer());
      const dir = mkdtempSync(join(tmpdir(), 'e2e-odt-'));
      writeFileSync(join(dir, 'quote.odt'), Buffer.from(bytes));
      const content = execFileSync('unzip', ['-p', join(dir, 'quote.odt'), 'content.xml'], {
        encoding: 'utf8',
      });
      expect(content).toContain(sentence);
      expect(content).toContain(customer);
    });
  });
});

test.describe('Docs: a colleague who may only comment, and the PDF', () => {
  test('Sophie shares the quote with Julien as a commenter: he opens it read only', async ({ browser }) => {
    const id = await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'docs');
      const { file } = await driveFile(page, docFile);
      await open(page, 'docs', `/doc/${file.id}`);
      await page.getByRole('button', { name: 'Partager' }).click();
      const dialog = page.getByRole('dialog', { name: new RegExp(`Partager « ${docName}`) });
      await dialog.getByLabel('Ajouter une personne (identifiant)').fill(julien.id);
      await dialog.getByLabel('Droit').selectOption({ label: 'Commentateur' });
      await dialog.getByRole('button', { name: 'Inviter' }).click();
      await expect(dialog.getByRole('listitem').filter({ hasText: 'Commentateur' })).toBeVisible();
      await dialog.getByRole('button', { name: '✓ Terminé' }).click();
      await leaveDocument(page, file.id);
      return file.id;
    });
    await as(browser, julien.key, async ({ page }) => {
      await open(page, 'docs', `/doc/${id}`);
      await expect(
        page.getByText('Lecture seule : votre droit sur ce fichier ne permet pas de modifier.'),
      ).toBeVisible();
      await collabora(page);
      const token = await tokenOf(page, 'docs');
      expect((await api(token, 'docs', `/api/documents/${id}`)).body.myRole).toBe('commenter');
      const session = await call(token, 'docs', 'POST', `/api/documents/${id}/sessions`, { mode: 'edit' });
      expect(session.body).toMatchObject({ access: 'comment', reason: 'no-right' });
      await call(token, 'docs', 'DELETE', `/api/sessions/${session.body.id}`);
      // He may comment, not change the file: Drive refuses a new version from him.
      const form = new FormData();
      form.append('file', new Blob(['not allowed']), 'quote.odt');
      const put = await fetch(`${urls.drive}/api/files/${id}/versions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: form,
      });
      expect(put.status).toBe(403);
      // He leaves the document: his session ends, the quote can be sent for signature again.
      await leaveDocument(page, id);
    });
  });

  test('Sophie exports the quote to PDF: the file is in her Drive next to it', async ({ browser }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'docs');
      const { token, file } = await driveFile(page, docFile);
      // Collabora's own "Exporter en PDF" menu goes through the same call; the Tunako frame has no button for it.
      const made = await call(token, 'docs', 'POST', `/api/documents/${file.id}/exports`, { format: 'pdf' });
      expect(made.status).toBe(201);
      await open(page, 'drive');
      await expect(page.getByRole('row', { name: new RegExp(`${docName}\\.pdf`) })).toBeVisible();
      const files = await api(token, 'drive', `/api/files?folderId=${file.folderId}`);
      const pdf = files.body.find((f: { name: string }) => f.name === `${docName}.pdf`);
      expect(pdf.mimeType).toBe('application/pdf');
      expect(pdf.ownerId).toBe(sophie.id);
    });
  });
});

const signerName = 'Lucie Client';

/** The Sign request made from the quote, read through Sign's own API. */
async function signRequest(page: Page) {
  const token = await tokenOf(page, 'sign');
  const list = await api(token, 'sign', '/api/requests?limit=50');
  const items = list.body.items ?? list.body;
  const found = items.find((r: { title: string }) => r.title === docName);
  expect(found, `a Sign request titled ${docName}`).toBeTruthy();
  const detail = await api(token, 'sign', `/api/requests/${found.id}`);
  return { token, request: detail.body };
}

test.describe('Sign: the quote, an outside signer then a colleague', () => {
  test('Sophie sends the quote for signature: Lucie first, then Julien', async ({ browser }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'docs');
      const { file } = await driveFile(page, docFile);
      await open(page, 'docs', `/doc/${file.id}`);
      await page.getByRole('button', { name: 'Envoyer pour signature' }).click();
      const dialog = page.getByRole('dialog', { name: 'Envoyer pour signature' });
      // Sign proposes the contacts of the opportunity the quote was made from, and the sender.
      await expect(dialog.getByText(signerName)).toBeVisible();
      await dialog.getByLabel(new RegExp(sophie.name)).uncheck();
      await dialog.getByRole('button', { name: 'Continuer dans Sign' }).click();
      await expect(page).toHaveURL(/localhost:5115\/requests\//);

      // The draft: the frozen PDF, Lucie in step 1; Julien signs after her.
      await page.getByRole('link', { name: 'Reprendre le brouillon' }).click();
      await page.getByLabel("Depuis l'annuaire").fill('Julien');
      await page
        .locator('li.sg-pick')
        .filter({ hasText: julien.name })
        .getByRole('button', { name: '+ Ajouter' })
        .click();
      await page.getByRole('button', { name: 'Continuer, placer les champs' }).click();
      await page.getByLabel('Champ pour').selectOption({ label: `${julien.name}, signataire` });
      await page.getByRole('button', { name: '⠿ Signature' }).click();
      await page.getByRole('button', { name: 'Continuer, message et envoi' }).click();
      await expect(page.getByText('1. Lucie Client, signataire')).toBeVisible();
      await expect(page.getByText('2. Julien Martin, signataire')).toBeVisible();
      await page.getByRole('button', { name: '✉ Envoyer' }).click();
      await expect(page.getByText('Invitation envoyée')).toBeVisible();

      const { request } = await signRequest(page);
      expect(request.status).toBe('sent');
      expect(request.signers.map((s: { name: string; step: number }) => [s.name, s.step])).toEqual([
        [signerName, 1],
        [julien.name, 2],
      ]);
    });
  });
});

test.describe('Sign: what Drive does while the request is open', () => {
  test('Drive refuses a new version of the frozen PDF: 423, and Docs opens the quote read only', async ({
    browser,
  }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'docs');
      const { token, file } = await driveFile(page, docFile);
      const frozen = await driveFile(page, `${frozenName}.pdf`);
      const newVersion = async (id: string, name: string) => {
        const form = new FormData();
        form.append('file', new Blob(['edited after sending']), name);
        return fetch(`${urls.drive}/api/files/${id}/versions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}` },
          body: form,
        });
      };
      // Even the owner: the version Sophie sent is the one that is signed.
      expect((await newVersion(frozen.file.id, frozen.file.name)).status).toBe(423);
      const locks = await api(token, 'drive', `/api/files/${frozen.file.id}/locks`);
      expect(JSON.stringify(locks.body)).toContain('sign');
      // The quote itself is locked by Docs: read only while the signature is pending.
      await open(page, 'docs', `/doc/${file.id}`);
      await expect(page.getByText('Lecture seule : une signature est en cours.')).toBeVisible();
      const session = await call(token, 'docs', 'POST', `/api/documents/${file.id}/sessions`, {
        mode: 'edit',
      });
      expect(session.body).toMatchObject({ access: 'read', reason: 'signature-pending' });
      await call(token, 'docs', 'DELETE', `/api/sessions/${session.body.id}`);
    });
  });
});

test.describe('Sign: Lucie, outside the organisation, signs first', () => {
  test('Lucie opens her link in a clean browser, gets a one-time code by mail, draws her signature and signs', async ({
    browser,
  }) => {
    // The mails Sign wrote to her, read where they landed: in the Stalwart box of the run's domain.
    const mails = () => mailsOf(run.externalMail.accountId);
    const invitation = await expect
      .poll(async () => (await mails()).find((m) => m.subject === `Demande de signature : ${docName}`), {
        timeout: 60_000,
      })
      .toBeTruthy()
      .then(async () => (await mails()).find((m) => m.subject === `Demande de signature : ${docName}`));
    expect(invitation?.text).toContain('Sophie Bernard vous demande de signer');
    const link = invitation?.text.match(/https?:\/\/\S+/)?.[0] as string;

    // No cookie, no passkey, no account: a clean browser context, as the customer's own computer.
    const context = await browser.newContext({ locale: 'fr-FR' });
    try {
      const page = await context.newPage();
      await page.goto(link);
      await expect(
        page.getByText('Vérifions que c’est bien vous').or(page.getByText("Vérifions que c'est bien vous")),
      ).toBeVisible();
      // The code leaves by mail when the page opens (one mail per visit): the newest "Votre code de signature".
      const codes = async () =>
        (await mails())
          .filter((m) => m.subject === 'Votre code de signature')
          .map((m) => m.text.match(/\b(\d{6})\b/)?.[1]);
      await expect.poll(async () => (await codes()).length, { timeout: 60_000 }).toBeGreaterThan(0);
      await page.getByLabel('Code à 6 chiffres').fill((await codes()).at(-1) as string);
      await page.getByRole('button', { name: 'Valider le code' }).click();

      // The document she signs is the version with Sophie's sentence in it.
      await expect(page.getByRole('heading', { name: docName })).toBeVisible();
      await page.getByLabel(/J'ai lu le document en entier/).check();
      await page.getByRole('button', { name: '✎ Signer' }).click();
      const pad = page.getByRole('dialog').locator('canvas');
      const box = (await pad.boundingBox()) as { x: number; y: number; width: number; height: number };
      await page.mouse.move(box.x + 40, box.y + 120);
      await page.mouse.down();
      await page.mouse.move(box.x + 120, box.y + 40, { steps: 8 });
      await page.mouse.move(box.x + 200, box.y + 150, { steps: 8 });
      await page.mouse.move(box.x + 300, box.y + 60, { steps: 8 });
      await page.mouse.up();
      await page.getByRole('button', { name: 'Appliquer ma signature' }).click();
      await expect(page.getByText('Votre signature est enregistrée.')).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

test.describe('Sign: Julien, a colleague, signs second with his passkey', () => {
  test('the request is in his "À faire" in Home, and he signs with the passkey step-up', async ({
    browser,
  }) => {
    await as(browser, julien.key, async ({ page }) => {
      await open(page, 'home');
      const todo = page.getByRole('region', { name: 'À faire' });
      await expect(todo.getByRole('heading', { name: /^Sign/ })).toBeVisible({ timeout: 60_000 });
      const items = await api(await tokenOf(page, 'home'), 'home', '/api/todo');
      expect(items.body.items).toContainEqual(expect.objectContaining({ app: 'sign' }));
      await todo.getByRole('link', { name: new RegExp(docName) }).click();

      // The request: Lucie's step is done ("Signé le ..."), his is next.
      await expect(page.getByRole('heading', { name: docName })).toBeVisible();
      await expect(page.getByText(/Signé le/)).toBeVisible();
      await page.getByRole('link', { name: 'Signer', exact: true }).click();
      // His consent, his mark, then the passkey of his device.
      await page.getByRole('checkbox').check();
      await page.getByRole('button', { name: '✎ Signer' }).click();
      const dialog = page.getByRole('dialog', { name: 'Signez le document' });
      await dialog
        .getByRole('tab', { name: 'Taper' })
        .or(dialog.getByRole('button', { name: 'Taper' }))
        .click();
      await dialog.getByLabel('Votre nom').fill(julien.name);
      await dialog.getByRole('button', { name: 'Appliquer ma signature' }).click();

      // The step-up: ID checks the passkey of his device, Sign checks ID's token. Both signed: the request is signed.
      const id = page.url().match(/requests\/([^/?#]+)/)?.[1] as string;
      const token = await tokenOf(page, 'sign');
      await expect
        .poll(async () => (await api(token, 'sign', `/api/requests/${id}`)).body.status, { timeout: 60_000 })
        .toBe('signed');
      const done = (await api(token, 'sign', `/api/requests/${id}`)).body;
      expect(done.signers.map((s: { name: string; state: string }) => [s.name, s.state])).toEqual([
        [signerName, 'signed'],
        [julien.name, 'signed'],
      ]);
    });
  });
});

test.describe('Sign: the result, in Drive and everywhere else', () => {
  test('the signed PDF and the proof are in Drive next to the quote, locked', async ({ browser }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'docs');
      const { token, file } = await driveFile(page, docFile);
      const signed = await driveFile(page, `${frozenName} (signé).pdf`);
      const proof = await driveFile(page, `${frozenName} (preuve).pdf`);
      const json = await driveFile(page, `${frozenName} (preuve).json`);
      for (const f of [signed, proof, json]) {
        // Next to the source, in the same folder.
        expect(f.file.folderId).toBe(file.folderId);
        const locks = await api(token, 'drive', `/api/files/${f.file.id}/locks`);
        expect(locks.body).toContainEqual(
          expect.objectContaining({ reason: 'signed-evidence', readOnly: true }),
        );
        const form = new FormData();
        form.append('file', new Blob(['tampered']), f.file.name);
        const put = await fetch(`${urls.drive}/api/files/${f.file.id}/versions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}` },
          body: form,
        });
        expect(put.status).toBe(423);
      }
      await open(page, 'drive');
      for (const name of ['(signé).pdf', '(preuve).pdf', '(preuve).json'])
        await expect(page.getByRole('row').filter({ hasText: `${frozenName} ${name}` })).toBeVisible();
    });
  });

  test('the signed PDF, downloaded from Drive, is intact and validates with the sealer own validator', async ({
    browser,
  }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'docs');
      const { token, file } = await driveFile(page, `${frozenName} (signé).pdf`);
      const bytes = await fetch(`${urls.drive}/api/files/${file.id}/download`, {
        headers: { authorization: `Bearer ${token}` },
      }).then((r) => r.arrayBuffer());
      const dir = mkdtempSync(join(tmpdir(), 'e2e-signed-'));
      writeFileSync(join(dir, 'signed.pdf'), Buffer.from(bytes));
      const signDir = process.env.SIGN_DIR ?? join(e2eDir, '..', '..', 'sign');
      const out = execFileSync(
        join(signDir, 'sealer', '.venv', 'bin', 'python'),
        [join(signDir, 'sealer', 'validate.py'), join(dir, 'signed.pdf')],
        { encoding: 'utf8' },
      );
      const signatures = JSON.parse(out);
      // One PAdES signature of the organisation; self-signed, so "trusted" is false and the bytes are what counts.
      expect(signatures).toHaveLength(1);
      expect(signatures[0]).toMatchObject({ intact: true, valid: true, coverage: 'ENTIRE_FILE' });
      // PAdES is a CAdES detached signature in a PDF.
      expect(signatures[0].subfilter).toBe('/ETSI.CAdES.detached');
    });
  });

  test('the CRM opportunity, Docs and the hub know it is signed', async ({ browser }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'crm');
      const opp = await crmRecord(page, 'opportunities', opportunityName);
      await open(page, 'crm', `/opportunities/${opp.id}`);
      await expect(page.getByRole('heading', { name: opportunityName })).toBeVisible();
      await expect(page.getByText('Devis signé').first()).toBeVisible();
      const timeline = await api(
        await tokenOf(page, 'crm'),
        'crm',
        `/api/timeline?recordUrn=${encodeURIComponent(opp.urn)}`,
      );
      expect(JSON.stringify(timeline.body)).toContain('Devis signé');
      expect(JSON.stringify(timeline.body)).toContain('Demande de signature envoyée');

      // And Docs, which locked the quote while it was out, says who signed.
      await open(page, 'docs');
      const { file } = await driveFile(page, docFile);
      await open(page, 'docs', `/doc/${file.id}`);
      await expect(page.getByText(/Signé le .* par Lucie Client et Julien Martin/)).toBeVisible();
    });
  });
});

// ---- Expenses ----

const merchantName = 'LE BISTROT DE LA GARE';
const yesterday = new Date(Date.now() - 86_400_000);
const receiptDate = yesterday.toISOString().slice(0, 10);
const receiptDateFr = receiptDate.split('-').reverse().join('/');

/**
 * A receipt a person could have photographed: the text of a restaurant ticket, drawn big and black on white. Drive reads
 * it with Tesseract, which is the reading the story depends on, so nothing here is faked.
 */
async function receiptPng(browser: Browser, lines: string[]): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    const b64 = await page.evaluate((ls) => {
      const c = document.createElement('canvas');
      c.width = 1000;
      c.height = 140 + ls.length * 64;
      const g = c.getContext('2d') as CanvasRenderingContext2D;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#000';
      g.font = 'bold 44px monospace';
      for (const [i, l] of ls.entries()) g.fillText(l, 40, 80 + i * 64);
      return c.toDataURL('image/png').split(',')[1];
    }, lines);
    return Buffer.from(b64, 'base64');
  } finally {
    await page.close();
  }
}

const bistroTicket = (browser: Browser) =>
  receiptPng(browser, [
    merchantName,
    '14 rue Felix Poulat',
    '38000 Grenoble',
    '--------------------------',
    `${receiptDateFr}   22:05`,
    '1 Entrecote frites   19,50',
    '1 Verre de vin   6,50',
    '1 Cafe   2,50',
    '--------------------------',
    'TOTAL TTC   28,50 EUR',
    'dont TVA 10 %   2,59',
    'Merci de votre visite',
  ]);

const reportTitle = `Frais de décembre 2026 ${run.run}`;
const taxiTicket = (browser: Browser) =>
  receiptPng(browser, [
    'TAXI G7 LYON',
    `${receiptDateFr}   18:40`,
    'Course Part-Dieu - Verdier',
    '--------------------------',
    'TOTAL TTC   18,00 EUR',
    'dont TVA 10 %   1,64',
    'Merci',
  ]);
const tollTicket = (browser: Browser) =>
  receiptPng(browser, [
    'AUTOROUTES DU SUD',
    `${receiptDateFr}   09:15`,
    'Peage Lyon - Valence',
    '--------------------------',
    'TOTAL TTC   9,70 EUR',
    'dont TVA 20 %   1,62',
  ]);

/** Adds a receipt on the new-expense screen, waits for Drive's reading, and picks the report. */
async function newExpense(page: Page, png: Buffer, name: string, report: string) {
  await open(page, 'expenses', '/depenses/nouvelle');
  await page.getByLabel('Ajouter une page').setInputFiles({ name, mimeType: 'image/png', buffer: png });
  await expect(page.getByText('Rangé dans Drive')).toBeVisible();
  await expect(page.getByText('Lecture terminée')).toBeVisible({ timeout: 90_000 });
  await page.getByLabel('Note de frais').selectOption({ label: report });
}

test.describe('Expenses: a receipt, a report, an approval', () => {
  test('the admin connects Expenses to Invoicerr (the fake one): the connection answers and accepts the key', async ({
    browser,
  }) => {
    await as(browser, 'admin5', async ({ page }) => {
      await open(page, 'expenses', '/reglages');
      await page.getByLabel('Adresse d’Invoicerr').fill(run.fakes.invoicerr);
      await page.getByLabel(/Clé d’API/).fill('e2e-invoicerr-key');
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).last().click();
      await expect(page.getByText('✓ Enregistrée')).toBeVisible();
      await page.getByRole('button', { name: 'Tester la connexion' }).click();
      await expect(page.getByText('✓ Invoicerr répond et accepte la clé.')).toBeVisible();
      // The fake saw the call, with the key the admin typed (stored encrypted, sent as `x-api-key`).
      const seen = await fetch(`${run.fakes.invoicerr}/__fake/state`).then((r) => r.json());
      expect(seen.requests).toContainEqual(
        expect.objectContaining({ path: '/api/clients?page=1', key: 'e2e-invoicerr-key' }),
      );
    });
  });

  test('Sophie opens a draft report', async ({ browser }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'expenses', '/notes');
      await page.getByRole('button', { name: '+ Nouvelle note' }).click();
      await expect(page.getByRole('heading', { name: /^Frais de décembre 2026/, level: 1 })).toBeVisible();
      await page.getByLabel('Titre de la note').fill(reportTitle);
      await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
      await expect(page.getByText('Approbateur désigné dans votre fiche People.')).toBeVisible();
      // The approver is Julien, the manager People has for her.
      await expect(page.getByRole('button', { name: '✓ Soumettre à Julien Martin' })).toBeVisible();
    });
  });

  test('Sophie photographs a receipt: Drive reads it and the form is prefilled with the amount and the date', async ({
    browser,
  }) => {
    const png = await bistroTicket(browser);
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'expenses', '/depenses/nouvelle');
      await page
        .getByLabel('Ajouter une page')
        .setInputFiles({ name: 'recu-bistrot.png', mimeType: 'image/png', buffer: png });
      // The photo is stored in Drive, in her own folder, and read there.
      await expect(page.getByText('Rangé dans Drive')).toBeVisible();
      await expect(page.getByText('Notes de frais / Sophie Bernard /')).toBeVisible();
      await expect(page.getByText('Lecture terminée')).toBeVisible({ timeout: 90_000 });
      await expect(page.getByLabel('Montant TTC')).toHaveValue(/^28,5(0)?$/);
      await expect(page.locator('#date')).toHaveValue(receiptDate);
      await expect(page.getByLabel('Fournisseur')).toHaveValue(/bistrot/i);
      await expect(page.getByText('Lu sur le reçu').first()).toBeVisible();
      await page.getByLabel('Note de frais').selectOption({ label: reportTitle });
      await page.getByRole('button', { name: '✓ Enregistrer' }).click();
      await expect(page).toHaveURL(/localhost:5112\/notes\//);
      await expect(page.getByRole('row', { name: /bistrot/i })).toBeVisible();
    });
  });

  test('Sophie adds the taxi, which she will rebill to the customer', async ({ browser }) => {
    const png = await taxiTicket(browser);
    await as(browser, sophie.key, async ({ page }) => {
      await newExpense(page, png, 'recu-taxi.png', reportTitle);
      await expect(page.getByLabel('Montant TTC')).toHaveValue(/^18(,0+)?$/);
      await page.getByLabel(/Refacturable à un client/).check();
      await page.getByLabel(/^Client/).fill('Verdier');
      await page.getByRole('button', { name: 'Verdier Menuiseries' }).click();
      await expect(page.getByText('Verdier Menuiseries', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: '✓ Enregistrer' }).click();
      await expect(page).toHaveURL(/localhost:5112\/notes\//);
      await expect(page.getByRole('row', { name: /taxi/i })).toBeVisible();
    });
  });
});

const reportTitle2 = `Péage du client ${run.run}`;

test.describe('Expenses: submitting, and the manager approves', () => {
  test('Sophie submits the report to Julien; the receipts are his to read', async ({ browser }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'expenses', '/notes');
      await page.getByRole('link', { name: reportTitle }).click();
      await expect(page.getByRole('heading', { name: reportTitle, level: 1 })).toBeVisible();
      await expect(page.getByText('Vérifié').first()).toBeVisible();
      await page.getByRole('button', { name: '✓ Soumettre à Julien Martin' }).click();
      await expect(page.getByText(/Soumise/).first()).toBeVisible();
      const token = await tokenOf(page, 'expenses');
      const list = await api(token, 'expenses', '/api/reports?scope=mine&limit=100');
      const report = list.body.items.find((r: { title: string }) => r.title === reportTitle);
      expect(report).toMatchObject({ state: 'submitted' });
      expect(report.approverName ?? JSON.stringify(report)).toContain('Julien');
    });
  });

  test('Sophie sends a second report, which stays waiting', async ({ browser }) => {
    const png = await tollTicket(browser);
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'expenses', '/notes');
      await page.getByRole('button', { name: '+ Nouvelle note' }).click();
      await page.getByLabel('Titre de la note').fill(reportTitle2);
      await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
      await expect(page.getByText('Approbateur désigné dans votre fiche People.')).toBeVisible();
      await newExpense(page, png, 'recu-peage.png', reportTitle2);
      await page.getByRole('button', { name: '✓ Enregistrer' }).click();
      await expect(page).toHaveURL(/localhost:5112\/notes\//);
      await page.getByRole('button', { name: '✓ Soumettre à Julien Martin' }).click();
      await expect(page.getByText(/Soumise/).first()).toBeVisible();
    });
  });

  test('Julien sees the report in "À faire" in Home, reads a receipt, and approves it in Expenses', async ({
    browser,
  }) => {
    await as(browser, julien.key, async ({ page }) => {
      await open(page, 'home');
      const todo = page.getByRole('region', { name: 'À faire' });
      await expect(todo.getByRole('heading', { name: /^Expenses/ })).toBeVisible({ timeout: 60_000 });
      await expect(todo.getByRole('link', { name: new RegExp(reportTitle) })).toBeVisible();
      const items = await api(await tokenOf(page, 'home'), 'home', '/api/todo');
      expect(items.body.items).toContainEqual(expect.objectContaining({ app: 'expenses' }));

      await open(page, 'expenses', '/approuver');
      const row = page.getByRole('row', { name: new RegExp(reportTitle) });
      await expect(row).toBeVisible();
      // The receipt is in Sophie's Drive: Expenses gave him read access when the report was submitted.
      const token = await tokenOf(page, 'expenses');
      const reports = await api(token, 'expenses', '/api/reports?scope=to-approve&limit=100');
      const mine = reports.body.items.find((r: { title: string }) => r.title === reportTitle);
      const detail = await api(token, 'expenses', `/api/reports/${mine.id}`);
      const receipt = detail.body.expenses[0].receipts[0];
      const fileId = receipt.fileUrn.split(':').pop();
      expect((await api(token, 'drive', `/api/files/${fileId}`)).status).toBe(200);

      await row.getByRole('checkbox', { name: new RegExp(`Sélectionner ${reportTitle}`) }).check();
      await page.getByRole('button', { name: /✓ Approuver la sélection \(1\)/ }).click();
      await expect(page.getByRole('row', { name: new RegExp(reportTitle) })).toHaveCount(0, {
        timeout: 30_000,
      });
      const after = await api(token, 'expenses', `/api/reports/${mine.id}`);
      expect(after.body.state).toBe('approved');
    });
  });
});

test.describe('Expenses: the accountant', () => {
  test('Clara cannot close the period while a report is still submitted, and the screen says why', async ({
    browser,
  }) => {
    await as(browser, clara.key, async ({ page }) => {
      await open(page, 'expenses', '/comptabilite');
      await page.getByRole('tab', { name: /Périodes/ }).click();
      const close = page.getByRole('button', { name: /Clôturer décembre 2026/ });
      await expect(close).toBeDisabled();
      await expect(
        page.getByText(new RegExp(`la note « ${reportTitle2} » de Sophie Bernard .* est encore soumise`)),
      ).toBeVisible();
      // The server refuses too: the button is not the only guard.
      const token = await tokenOf(page, 'expenses');
      const period = new Date().toISOString().slice(0, 7);
      const refused = await call(token, 'expenses', 'POST', `/api/periods/${period}/close`, {});
      expect(refused.status).toBe(409);
      expect((await api(token, 'expenses', `/api/periods/${period}`)).body.state).toBe('open');
    });
  });

  test('Clara notes that the approved report is reimbursed (nothing is paid from Expenses)', async ({
    browser,
  }) => {
    await as(browser, clara.key, async ({ page }) => {
      await open(page, 'expenses', '/comptabilite');
      const row = page.getByRole('row', { name: new RegExp(reportTitle) });
      await row.getByRole('button', { name: '✓ Marquer remboursée' }).click();
      await expect(
        page
          .getByRole('row', { name: new RegExp(reportTitle) })
          .getByRole('button', { name: '✓ Marquer remboursée' }),
      ).toHaveCount(0);
      const token = await tokenOf(page, 'expenses');
      const list = await api(token, 'expenses', '/api/reports?scope=accounting&limit=100');
      const done = list.body.items.find((r: { title: string }) => r.title === reportTitle);
      expect(done).toMatchObject({ state: 'reimbursed', reimbursedBy: clara.id });
      const sent = await events('expenses.report.reimbursed');
      expect(sent.map((e) => e.data.reportUrn)).toContain(done.urn);
    });
  });

  test('the admin keeps a Comptabilité folder in the company space for the accountants, as the exports need', async ({
    browser,
  }) => {
    await as(browser, 'admin5', async ({ page }) => {
      // Exports go to `Comptabilité / Exports / <period>` written as the accountant: the folder is the admin's to make and
      // to share with the accounting team (editor), as any shared folder.
      await open(page, 'drive');
      const token = await tokenOf(page, 'drive');
      const spaces = await api(token, 'drive', '/api/spaces');
      const company = spaces.body.find((x: { spaceKind: string }) => x.spaceKind === 'company');
      const made = await call(token, 'drive', 'POST', '/api/folders', {
        name: 'Comptabilité',
        parentId: company.id,
      });
      expect(made.status).toBe(201);
      const groups = await api(token, 'id', '/api/teams');
      const accounting = groups.body.find((t: { name: string }) => t.name === teams.accounting);
      const shared = await call(token, 'drive', 'POST', `/api/folders/${made.body.id}/shares`, {
        teamId: accounting.id,
        role: 'editor',
      });
      expect(shared.status).toBe(204);
    });
  });

  test('Clara exports the period: the CSV is in Drive, in Comptabilité / Exports', async ({ browser }) => {
    await as(browser, clara.key, async ({ page }) => {
      await open(page, 'expenses', '/exports');
      await expect(page.getByText('Drive / Comptabilité / Exports /')).toBeVisible();
      await page.getByRole('button', { name: '⬇ Exporter' }).click();
      await expect(page.getByRole('row', { name: /Voir dans Drive|\.csv/ }).first()).toBeVisible();
      const token = await tokenOf(page, 'expenses');
      const history = await api(token, 'expenses', '/api/exports');
      expect(history.body.items?.length ?? history.body.length).toBeGreaterThan(0);
      const name = `comptabilite-${receiptDate.slice(0, 7)}.csv`;
      const found = await api(token, 'drive', `/api/search?q=${name}`);
      const csv = found.body
        .map((h: { file: { name: string } }) => h.file)
        .find((f: { name: string }) => f.name === name);
      expect(csv, `${name} in Drive`).toBeTruthy();
      const text = await fetch(`${urls.drive}/api/files/${csv.id}/download`, {
        headers: { authorization: `Bearer ${token}` },
      }).then((r) => r.text());
      expect(text).toContain('Le Bistrot de la Gare');
      expect(text).toContain('Taxi G7 Lyon');
      expect(text).toContain('Sophie Bernard');
    });
  });

  test('Clara adds the rebillable taxi to a draft invoice: the line reaches the (fake) Invoicerr', async ({
    browser,
  }) => {
    await as(browser, clara.key, async ({ page }) => {
      await open(page, 'expenses', '/exports');
      await page.getByRole('button', { name: '+ Ajouter au brouillon de facture' }).click();
      await expect(page.getByRole('button', { name: '+ Ajouter au brouillon de facture' })).toHaveCount(0);
      const seen = () => fetch(`${run.fakes.invoicerr}/__fake/state`).then((r) => r.json());
      await expect.poll(async () => (await seen()).drafts.length).toBe(1);
      const state = await seen();
      const draft = state.drafts[0];
      expect(draft.data.client).toBe('cus-verdier');
      expect(draft.data.lines).toEqual([
        expect.objectContaining({
          description: expect.stringContaining('Taxi G7 Lyon'),
          unitPrice: 16.36,
          vatRate: '10',
        }),
      ]);
      // The receipt is linked in the notes of the draft, and the expense carries the invoice's reference.
      expect(draft.data.notes).toContain(`${urls.drive}/r/urn:tunako:${run.org}:drive:file:`);
      const token = await tokenOf(page, 'expenses');
      const reports = await api(token, 'expenses', '/api/reports?scope=accounting&limit=100');
      const report = reports.body.items.find((r: { title: string }) => r.title === reportTitle);
      const detail = await api(token, 'expenses', `/api/reports/${report.id}`);
      const taxi = detail.body.expenses.find((e: { merchant: string }) => /taxi/i.test(e.merchant));
      expect(taxi.rebill).toMatchObject({ status: 'billed', invoiceRef: draft.id });
    });
  });
});

const reportTitle3 = `Parking du dernier jour ${run.run}`;
const renewalName = `Renouvellement Verdier ${run.run}`;
const parkingTicket = (browser: Browser) =>
  receiptPng(browser, [
    'PARKING SAINT-JEAN',
    `${receiptDateFr}   17:20`,
    'Stationnement 3 heures',
    '--------------------------',
    'TOTAL TTC   12,00 EUR',
    'dont TVA 20 %   2,00',
  ]);

test.describe('Sophie leaves: her four apps report to People', () => {
  test('before leaving, Sophie has a second opportunity, still open', async ({ browser }) => {
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'crm', '/opportunities');
      await page.getByRole('button', { name: '+ Nouvelle opportunité' }).first().click();
      const opp = page.getByRole('dialog', { name: 'Nouvelle opportunité' });
      await opp.getByLabel("Nom de l'opportunité").fill(renewalName);
      await opp.getByLabel('Compte').selectOption({ label: customer });
      await opp.getByLabel('Montant TTC (€)').fill('4200');
      await opp.getByLabel('Clôture prévue').fill(workingDay(60));
      await opp.getByRole('button', { name: "Créer l'opportunité" }).click();
      await expect(page.getByRole('heading', { name: renewalName })).toBeVisible();
    });
  });

  test('before leaving, Sophie keeps a draft expense report', async ({ browser }) => {
    const png = await parkingTicket(browser);
    await as(browser, sophie.key, async ({ page }) => {
      await open(page, 'expenses', '/notes');
      await page.getByRole('button', { name: '+ Nouvelle note' }).click();
      await page.getByLabel('Titre de la note').fill(reportTitle3);
      await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
      await expect(page.getByText('Approbateur désigné dans votre fiche People.')).toBeVisible();
      await newExpense(page, png, 'recu-parking.png', reportTitle3);
      await page.getByRole('button', { name: '✓ Enregistrer' }).click();
      await expect(page).toHaveURL(/localhost:5112\/notes\//);
      const token = await tokenOf(page, 'expenses');
      const mine = await api(token, 'expenses', '/api/reports?scope=mine&limit=100');
      expect(mine.body.items.find((r: { title: string }) => r.title === reportTitle3)).toMatchObject({
        state: 'draft',
      });
    });
  });

  test('the admin records her departure, immediate: CRM, Expenses and the others report', async ({
    browser,
  }) => {
    await as(browser, 'admin5', async ({ page }) => {
      await open(page, 'people', '/movements');
      await page
        .getByRole('combobox')
        .filter({ hasText: 'Choisir une personne' })
        .selectOption({ label: sophie.name });
      await page.getByRole('button', { name: 'Enregistrer un départ' }).click();
      await page.getByLabel('Motif, obligatoire').fill('Départ de test');
      await page.getByLabel('Pour confirmer, saisir le nom de la personne').fill(sophie.name);
      await page.getByRole('button', { name: 'Couper les accès maintenant' }).click();
      await expect(page.getByText('Accès coupés.')).toBeVisible();
      const token = await tokenOf(page, 'people');
      const id = page.url().match(/\/movements\/([^/?#]+)/)?.[1];
      // No successor was named: People's default is the manager, Julien, for every app.
      await expect(async () => {
        const board = await api(token, 'people', `/api/employees/${id}/lifecycle?phase=departure`);
        const status = Object.fromEntries(
          board.body.map((s: { app: string; status: string }) => [s.app, s.status]),
        );
        expect(status).toMatchObject({ id: 'done', crm: 'done', expenses: 'done' });
      }).toPass({ timeout: 90_000 });
      // The checklist of the departure shows the same, in People's words.
      await page.reload();
      for (const title of ['Réaffecter les comptes CRM', 'Solder les notes de frais'])
        await expect(page.locator('.pp-line', { hasText: title })).toContainText('Fait');
    });
  });

  test("CRM: her accounts, contacts and opportunities are Julien's now", async ({ browser }) => {
    await as(browser, julien.key, async ({ page }) => {
      await open(page, 'crm', '/accounts');
      await expect(page.getByRole('link', { name: customer })).toBeVisible();
      const token = await tokenOf(page, 'crm');
      const acc = await crmRecord(page, 'accounts', customer);
      expect((await api(token, 'crm', `/api/accounts/${acc.id}`)).body.ownerId).toBe(julien.id);
      // The open opportunity goes with her; the one signed, and so won, keeps its owner for the reports.
      const renewal = await crmRecord(page, 'opportunities', renewalName);
      expect((await api(token, 'crm', `/api/opportunities/${renewal.id}`)).body.ownerId).toBe(julien.id);
      const won = await crmRecord(page, 'opportunities', opportunityName);
      expect((await api(token, 'crm', `/api/opportunities/${won.id}`)).body.ownerId).toBe(sophie.id);
      const contacts = await api(token, 'crm', `/api/contacts?accountId=${acc.id}`);
      expect(contacts.body.items.map((c: { ownerId: string }) => c.ownerId)).toEqual([julien.id]);
    });
    // The hand-over is journaled for the administrator, with its reason.
    await as(browser, 'admin5', async ({ page }) => {
      await open(page, 'crm', '/');
      const handed = await api(await tokenOf(page, 'crm'), 'crm', '/api/admin/reassignments');
      expect(JSON.stringify(handed.body)).toContain('departure');
    });
  });

  test('Expenses: her draft report was submitted to Julien, with the mention "départ"', async ({
    browser,
  }) => {
    await as(browser, julien.key, async ({ page }) => {
      await open(page, 'expenses', '/approuver');
      await expect(page.getByRole('row', { name: new RegExp(reportTitle3) })).toBeVisible();
      // The history of the report says why it was sent, in the leaver's name.
      const token = await tokenOf(page, 'expenses');
      const waiting = await api(token, 'expenses', '/api/reports?scope=to-approve&limit=100');
      const report = waiting.body.items.find((r: { title: string }) => r.title === reportTitle3);
      expect(report).toMatchObject({ state: 'submitted', ownerId: sophie.id, approverId: julien.id });
      const history = await api(token, 'expenses', `/api/reports/${report.id}/history`);
      const sent = history.body.find((h: { type: string }) => h.type === 'submitted');
      expect(sent.detail.mention).toBe('départ');
    });
  });
});

// Phase 2: Chat, Mail, Notes and Tasks together with phase 1, one story in order. Same rules as the journey: each test
// checks what a person sees, plus one API call where the screen cannot show it, and keeps nothing in memory.
import { expect, type Page, test } from '@playwright/test';
import {
  api,
  as,
  boardRow,
  createEmployee,
  enrolLink,
  events,
  open,
  registerPasskey,
  run,
  sql,
  tokenOf,
  urls,
  waitForArrival,
  workingDay,
} from './helpers';

const team = 'Ventes';
const otherTeam = 'Compta';
const meetingTitle = `Revue du devis ${run.run}`;
/** A word only the Ventes team's own pages and private channel hold: Home's search must not show it to anyone else. */
const secretWord = `confidentiel${run.run}`;
const marc = {
  key: 'marc',
  id: 'marc-dubois',
  name: 'Marc Dubois',
  first: 'Marc',
  email: `marc@${run.org}.test`,
};
const nora = {
  key: 'nora',
  id: 'nora-lemaire',
  name: 'Nora Lemaire',
  first: 'Nora',
  email: `nora@${run.org}.test`,
};
const hugo = {
  key: 'hugo',
  id: 'hugo-petit',
  name: 'Hugo Petit',
  first: 'Hugo',
  email: `hugo@${run.org}.test`,
};

test.describe.configure({ mode: 'serial' });

test('the admin signs in and creates the teams Ventes and Compta', async ({ browser }) => {
  await as(browser, 'admin4', async ({ page }) => {
    await registerPasskey(page, enrolLink(run.admin.id));
    await open(page, 'people', '/admin/teams');
    await page.getByLabel('Nouvelle équipe').fill(team);
    await page.getByRole('button', { name: 'Créer l’équipe' }).click();
    await expect(page.getByText(team, { exact: true }).first()).toBeVisible();
    await page.getByLabel('Nouvelle équipe').fill(otherTeam);
    await page.getByRole('button', { name: 'Créer l’équipe' }).click();
    await expect(page.getByText(otherTeam, { exact: true }).first()).toBeVisible();
  });
});

test('the admin makes the channel #ventes and says the team Ventes joins it on arrival', async ({
  browser,
}) => {
  await as(browser, 'admin4', async ({ page }) => {
    // The default channels screen asks for the team's id (the People team id is ID's group id).
    await open(page, 'people', '/');
    const teams = await api(await tokenOf(page, 'people'), 'people', '/api/teams');
    const teamId = teams.body.find((t: { name: string }) => t.name === team).id;

    await open(page, 'chat', '/directory');
    await page.getByRole('button', { name: 'Créer un canal' }).click();
    const dialog = page.getByRole('dialog', { name: 'Créer un canal' });
    await dialog.getByLabel('Nom', { exact: true }).fill('ventes');
    await dialog.getByLabel('Description').fill('Le canal de l’équipe Ventes');
    await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
    await expect(page.getByRole('heading', { name: '#ventes', level: 1 })).toBeVisible();

    await open(page, 'chat', '/admin/defaults');
    await page.getByLabel("Identifiant de l'équipe (groupe ID)").fill(teamId);
    await page
      .getByRole('group', { name: "Canaux publics ajoutés à l'arrivée" })
      .getByLabel('#ventes')
      .check();
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('row', { name: /#ventes/ })).toBeVisible();
    const saved = await api(await tokenOf(page, 'chat'), 'chat', '/api/admin/default-channels');
    expect(saved.body).toContainEqual(expect.objectContaining({ teamId }));
  });
});

test.describe('an arrival, from People to Mail, Chat, Tasks and Notes', () => {
  test('the admin validates the arrival of a manager, an employee and a colleague of another team, and every app reports', async ({
    browser,
  }) => {
    await as(browser, 'admin4', async ({ page }) => {
      await createEmployee(page, { ...marc, job: 'Responsable des ventes', team });
      await waitForArrival(page);
      await createEmployee(page, { ...nora, job: 'Commerciale', team, manager: marc.name });
      await expect(page.getByRole('heading', { name: `Arrivée de ${nora.name}` })).toBeVisible();
      await waitForArrival(page);
      await expect(page.getByText('6 applis sur 6 prêtes')).toBeVisible();
      // Each app's own report, in its own words, not just "Fait".
      for (const app of ['Mail', 'Chat', 'Tasks', 'Notes'])
        await expect(boardRow(page, app)).not.toContainText('En erreur');
      // A colleague of another team, who must not find what the Ventes team keeps to itself.
      await createEmployee(page, { ...hugo, job: 'Comptable', team: otherTeam });
      await waitForArrival(page);
    });
  });

  test('Mail made the mailbox: the event, and the address People sees', async ({ browser }) => {
    const provisioned = (await events('mail.mailbox.provisioned')).filter((e) => e.data.employeeUrn);
    expect(provisioned.map((e) => e.data.address)).toEqual(expect.arrayContaining([nora.email, marc.email]));
    await as(browser, 'admin4', async ({ page }) => {
      await open(page, 'mail', '/admin');
      await expect(
        page.getByRole('row', { name: new RegExp(`${run.mailDomain}.*Domaine principal`) }),
      ).toContainText(/\d+ boîtes/);
      await page.getByRole('button', { name: 'Boîtes' }).click();
      await expect(page.getByRole('row', { name: new RegExp(nora.email) })).toBeVisible();
      const mailboxes = await api(await tokenOf(page, 'mail'), 'mail', '/api/admin/mailboxes');
      expect(JSON.stringify(mailboxes.body)).toContain(nora.email);
    });
  });
});

test('the three employees register a passkey', async ({ browser }) => {
  for (const person of [marc, nora, hugo]) {
    await as(browser, person.key, async ({ page }) => {
      await registerPasskey(page, enrolLink(person.id));
      await open(page, 'home');
      await expect(page.getByText(`Bonjour ${person.first}`)).toBeVisible();
    });
  }
});

test.describe('what each app made for the new employee', () => {
  test('Chat: Nora is in #ventes and was welcomed in the Tunako channel', async ({ browser }) => {
    await as(browser, nora.key, async ({ page }) => {
      await open(page, 'chat');
      const sidebar = page.getByRole('complementary', { name: 'Conversations' });
      await expect(sidebar.getByRole('link', { name: 'ventes', exact: true })).toBeVisible();
      await sidebar.getByRole('link', { name: /Tunako/ }).click();
      await expect(page.getByText('Bienvenue ! Vous avez rejoint #ventes.')).toBeVisible();
      const channels = await api(await tokenOf(page, 'chat'), 'chat', '/api/channels');
      expect(channels.body.map((c: { name: string }) => c.name)).toContain('ventes');
    });
  });

  test('Tasks: the arrival project of Nora, made from the template, with her manager owning it', async ({
    browser,
  }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'tasks', '/projects');
      await expect(page.getByRole('link', { name: `Arrivée ${nora.name}` }).first()).toBeVisible();
      await open(page, 'tasks');
      // The manager's own tasks of the template ("Manager" section) land in "Mes tâches".
      await expect(
        page.getByRole('button', { name: 'Accueillir la personne et présenter l’équipe' }),
      ).toBeVisible();
      const token = await tokenOf(page, 'tasks');
      const projects = await api(token, 'tasks', '/api/projects');
      const arrival = projects.body.items.find((p: { name: string }) => p.name === `Arrivée ${nora.name}`);
      expect(arrival).toMatchObject({ ownerId: marc.id });
      const tasks = await api(token, 'tasks', `/api/tasks?projectId=${arrival.id}&limit=50`);
      expect(tasks.body.items).toHaveLength(11);
    });
  });

  test('Notes: Nora has her private space, and the welcome page lists the Tasks tasks', async ({
    browser,
  }) => {
    await as(browser, nora.key, async ({ page }) => {
      await open(page, 'notes');
      await expect(page.getByRole('row', { name: /^Mes notes Privé Nora Lemaire/ })).toContainText(
        'Administration',
      );
      const spaces = await api(await tokenOf(page, 'notes'), 'notes', '/api/spaces');
      expect(spaces.body).toContainEqual(expect.objectContaining({ kind: 'personal', ownerId: nora.id }));
      const company = spaces.body.find((s: { kind: string }) => s.kind === 'company');

      await open(page, 'notes', `/s/${company.id}`);
      await page
        .getByRole('link', { name: `Bienvenue : Arrivée ${nora.name}` })
        .last()
        .click();
      const content = page.getByRole('textbox', { name: 'Contenu de la page' });
      await expect(content.getByRole('heading', { name: 'À faire' })).toBeVisible();
      await expect(content.getByText('Créer le compte Tunako et la messagerie').first()).toBeVisible();
      // One line per task of the project, each carrying the task's URN: the page and Tasks agree.
      const pageId = page.url().split('/p/')[1];
      const body = await api(await tokenOf(page, 'notes'), 'notes', `/api/pages/${pageId}`);
      const lines = (body.body.markdown as string).match(/urn:tunako:[^ ]+:tasks:task:[\w-]+/g) ?? [];
      expect(lines).toHaveLength(11);
    });
  });

  test("People's arrival board carries each app's own report", async ({ browser }) => {
    await as(browser, 'admin4', async ({ page }) => {
      await open(page, 'people', '/movements');
      await page
        .getByRole('link', { name: new RegExp(nora.name) })
        .first()
        .click();
      await expect(page.getByText('6 applis sur 6 prêtes')).toBeVisible();
      for (const app of ['Mail', 'Chat', 'Tasks', 'Notes'])
        await expect(boardRow(page, app)).toContainText('Fait');
    });
  });
});

test.describe('Chat and Tasks', () => {
  test('Marc posts in #ventes and mentions Nora, who sees it, in the channel and in her Home inbox', async ({
    browser,
  }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'chat');
      await page
        .getByRole('complementary', { name: 'Conversations' })
        .getByRole('link', { name: 'ventes', exact: true })
        .click();
      const box = page.getByRole('textbox', { name: 'Écrire dans #ventes' });
      await box.fill('@Nor');
      await page.getByRole('list', { name: 'Mentionner' }).getByRole('button', { name: nora.name }).click();
      await box.pressSequentially(`peux-tu préparer le devis Verdier${run.run} avant jeudi ?`);
      await box.press('Enter');
      await expect(page.getByText(`le devis Verdier${run.run}`)).toBeVisible();
      await expect(page.getByText(`@${nora.name}`).first()).toBeVisible();
    });
  });

  test('Nora is told in Home, opens the message and turns it into a task', async ({ browser }) => {
    await as(browser, nora.key, async ({ page }) => {
      await open(page, 'home');
      await page.getByRole('button', { name: /^Pour vous/ }).click();
      const item = page
        .getByRole('listitem')
        .filter({ hasText: `Verdier${run.run}` })
        .first();
      await expect(item).toContainText(`${marc.name} vous a mentionné`);
      const inbox = await api(await tokenOf(page, 'home'), 'hub', '/api/inbox');
      expect(inbox.body).toContainEqual(expect.objectContaining({ reason: 'mention', actorId: marc.id }));

      await open(page, 'chat');
      await page
        .getByRole('complementary', { name: 'Conversations' })
        .getByRole('link', { name: 'ventes', exact: true })
        .click();
      const message = page.getByRole('article').filter({ hasText: `Verdier${run.run}` });
      await message.hover();
      await message.getByRole('button', { name: 'Transformer en tâche' }).click();
      // Chat answers in the thread of the message, with the task's card.
      await message.getByRole('button', { name: '1 réponse' }).click();
      const thread = page.getByRole('complementary', { name: 'Fil de discussion' });
      await expect(thread.getByText(/Tâche créée : /)).toBeVisible();
      await expect(thread.getByRole('link', { name: /Verdier/ })).toContainText('À faire');
    });
  });

  test('the task is in Nora\'s "Mes tâches" with the source Chat, and finishing it updates the channel live', async ({
    browser,
  }) => {
    const openThread = async (page: Page) => {
      await open(page, 'chat');
      await page
        .getByRole('complementary', { name: 'Conversations' })
        .getByRole('link', { name: 'ventes', exact: true })
        .click();
      await page.getByRole('button', { name: '1 réponse' }).click();
      return page.getByRole('complementary', { name: 'Fil de discussion' });
    };
    await as(browser, marc.key, async (watcher) => {
      // Marc has the thread open on his own screen, Nora has it open in a tab of hers (only the person who made the
      // task may open its card: a task is private to the people it was shared with).
      const marcThread = await openThread(watcher.page);
      await expect(marcThread.getByText(/Tâche créée : /)).toBeVisible();

      await as(browser, nora.key, async (nora1) => {
        const noraThread = await openThread(nora1.page);
        await expect(noraThread.getByRole('link', { name: /Verdier/ })).toContainText('À faire');

        const tasksTab = await nora1.context.newPage();
        await open(tasksTab, 'tasks');
        const row = tasksTab.getByRole('row', { name: new RegExp(`Verdier${run.run}`) });
        await expect(row.getByRole('cell', { name: 'Chat', exact: true })).toBeVisible();
        const mine = await api(await tokenOf(tasksTab, 'tasks'), 'tasks', '/api/my/tasks');
        expect(JSON.stringify(mine.body)).toContain(`Verdier${run.run}`);
        await row.getByRole('checkbox').click();
        await expect(tasksTab.getByRole('row', { name: new RegExp(`Verdier${run.run}`) })).toHaveCount(0);

        // Nobody reloaded the Chat pages: the card follows the task, and Chat adds its line for everyone.
        await expect(noraThread.getByRole('link', { name: /Verdier/ }).first()).toContainText('Terminée');
        await expect(noraThread.getByText(/Tâche terminée : /)).toBeVisible();
      });
      await expect(marcThread.getByText(/Tâche terminée : /)).toBeVisible();
    });
  });
});

test.describe('a direct message, end to end encrypted', () => {
  const secret = `Le prix plancher est 4200 euros ${run.run}`;

  test('Marc and Nora each enrol this browser as a device', async ({ browser }) => {
    for (const person of [marc, nora]) {
      await as(browser, person.key, async ({ page }) => {
        await open(page, 'chat', '/dm/new');
        await page.getByRole('button', { name: 'Activer sur cet appareil' }).click();
        const dialog = page.getByRole('dialog', { name: 'Votre clé de récupération' });
        await expect(dialog).toContainText(/[A-Z0-9]{4}-[A-Z0-9]{4}-/);
        await dialog.getByRole('button', { name: "J'ai noté ma clé" }).click();
        await expect(page.getByRole('heading', { name: 'Nouveau message' })).toBeVisible();
        const devices = await api(await tokenOf(page, 'chat'), 'chat', '/api/e2ee/devices');
        expect(devices.body).toHaveLength(1);
      });
    }
  });

  test('Marc writes to Nora', async ({ browser }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'chat', '/dm/new');
      await page.getByRole('textbox', { name: 'Chercher une personne' }).fill('Nora');
      await page.getByRole('checkbox', { name: nora.name }).check();
      await page.getByRole('button', { name: 'Commencer' }).click();
      const box = page.getByRole('textbox', { name: /^Écrire à .*chiffré de bout en bout/ });
      await box.fill(secret);
      await box.press('Enter');
      await expect(page.getByText(secret)).toBeVisible();
    });
  });

  test('Nora reads it, and the server never held the text', async ({ browser }) => {
    await as(browser, nora.key, async ({ page }) => {
      // The hub only knows that a message came (`conversation.notified`: no text, no message URN).
      await open(page, 'home');
      await page.getByRole('button', { name: /^Pour vous/ }).click();
      await expect(
        page.getByText(`${marc.name} vous a écrit : nouveau message chiffré`).first(),
      ).toBeVisible();
      await expect(page.getByText(secret)).toHaveCount(0);
      const inbox = await api(await tokenOf(page, 'home'), 'hub', '/api/inbox');
      expect(inbox.body).toContainEqual(expect.objectContaining({ reason: 'message', actorId: marc.id }));

      await open(page, 'chat');
      const sidebar = page.getByRole('complementary', { name: 'Conversations' });
      await sidebar
        .getByRole('region', { name: 'Messages directs' })
        .getByRole('link', { name: new RegExp(marc.name) })
        .click();
      await expect(page.getByText(secret)).toBeVisible();
    });
    // The text is nowhere in Chat's database: not as text, not as bytes (a bytea prints as hex).
    const hex = Buffer.from(secret).toString('hex');
    const tables = await sql<{ table_name: string }>(
      'chat',
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
    );
    expect(tables.length).toBeGreaterThan(5);
    for (const { table_name } of tables) {
      const hits = await sql(
        'chat',
        `SELECT 1 FROM "${table_name}" t WHERE t::text ILIKE $1 OR t::text ILIKE $2 LIMIT 1`,
        [`%${run.run}%4200%`, `%${hex}%`],
      );
      expect(hits, `plaintext in chat.${table_name}`).toEqual([]);
    }
    // The server did route an item: the conversation holds ciphertext for Nora's device.
    const items = await sql<{ n: string }>('chat', 'SELECT count(*)::text n FROM conversation_items');
    expect(Number(items[0].n)).toBeGreaterThan(0);
  });
});

test.describe('a call in a channel', () => {
  test('Marc starts a call in #ventes, Nora joins it, and the summary is posted when it ends', async ({
    browser,
  }) => {
    const toChannel = async (page: Page) => {
      await open(page, 'chat');
      await page
        .getByRole('complementary', { name: 'Conversations' })
        .getByRole('link', { name: 'ventes', exact: true })
        .click();
    };
    await as(browser, marc.key, async (host) => {
      await toChannel(host.page);
      await host.page.getByRole('button', { name: 'Lancer un appel' }).click();
      await expect(host.page.getByRole('heading', { name: /^Appel/ })).toBeVisible();
      await expect(host.page.getByText('En cours')).toBeVisible();

      await as(browser, nora.key, async (guest) => {
        await toChannel(guest.page);
        await guest.page.getByRole('link', { name: "Rejoindre l'appel" }).click();
        // Both are in the room: LiveKit told Chat, and the list of participants says so on both screens.
        const people = (page: Page) => page.getByRole('complementary', { name: 'Participants' });
        await expect(people(guest.page)).toContainText('Participants (2)');
        await expect(people(host.page)).toContainText('Participants (2)');
        await expect(people(guest.page)).toContainText(marc.name);
        await expect(people(guest.page)).toContainText(`${nora.name} (vous)`);
        // The media is real (the browsers made up a camera): each side shows a video of the other.
        await expect(guest.page.locator('video').first()).toBeVisible();
        const call = (await api(await tokenOf(host.page, 'chat'), 'chat', '/api/channels')).body.find(
          (c: { name: string }) => c.name === 'ventes',
        ).activeCallUrn;
        expect(call).toMatch(/:chat:call:/);
      });
      // Nora left; Marc ends the call for everyone.
      await host.page.getByRole('button', { name: 'Terminer pour tous' }).click();
    });
    await as(browser, nora.key, async ({ page }) => {
      await toChannel(page);
      const summary = page.getByRole('note').filter({ hasText: 'Appel terminé' });
      await expect(summary).toContainText(/Appel terminé · \d+ min/);
      await expect(summary).toContainText(`${marc.name}, ${nora.name}`);
    });
    const ended = await events('chat.call.ended');
    expect(ended).toHaveLength(1);
    expect(ended[0].data.participants.map((p: { userId: string }) => p.userId).sort()).toEqual([
      marc.id,
      nora.id,
    ]);
  });
});

test.describe('Mail, Drive and Tasks', () => {
  const attachment = `devis${run.run}.txt`;
  const subject = `Devis Verdier ${run.run}`;

  test('Marc puts the quote in his Drive', async ({ browser }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'drive');
      await page.getByLabel('Fichiers à téléverser').setInputFiles({
        name: attachment,
        mimeType: 'text/plain',
        buffer: Buffer.from(`Devis ${run.org}, 4200 euros\n`),
      });
      await expect(page.getByRole('row', { name: new RegExp(attachment) })).toBeVisible();
      const uploads = page.getByRole('complementary', { name: 'Envois et synchronisation' });
      await uploads.getByRole('button', { name: 'Afficher' }).click();
      await expect(uploads.getByText('Envoyé', { exact: true })).toBeVisible();
    });
  });

  test('Marc writes to Nora and attaches the file from Drive: a link, with the right to read', async ({
    browser,
  }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'mail');
      await page.getByRole('button', { name: '+ Écrire' }).click();
      await page.getByRole('textbox', { name: 'À', exact: true }).fill(nora.email);
      await page.getByRole('textbox', { name: 'À', exact: true }).press('Enter');
      await page.getByRole('textbox', { name: 'Objet' }).fill(subject);
      await page
        .getByRole('textbox', { name: 'Message' })
        .fill('Bonjour Nora, voici le devis à relire avant jeudi.');
      const drive = page.getByRole('complementary', { name: 'Joindre depuis Drive' });
      await drive
        .getByRole('listitem')
        .filter({ hasText: attachment })
        .getByRole('button', { name: 'Joindre' })
        .click();
      await expect(page.getByText(`Pièces jointes (1)`)).toBeVisible();
      await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
      await expect(page).not.toHaveURL(/compose/);
    });
  });

  test('Nora reads it, opens the attachment in Drive, and makes a task of the mail', async ({ browser }) => {
    await as(browser, nora.key, async ({ page }) => {
      await open(page, 'mail');
      // The mail arrives through Stalwart (SMTP delivery on the server side), not instantly.
      const thread = page.getByRole('button', { name: new RegExp(`Marc Dubois.*${subject}`) });
      await expect(async () => {
        await page.reload();
        await expect(thread).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await thread.click();
      const link = page.getByRole('link', { name: attachment });
      await expect(link).toBeVisible();
      const href = (await link.getAttribute('href')) as string;
      expect(href).toMatch(/\/r\/urn:tunako:[^:]+:drive:file:/);

      // The link is a Drive reference: Nora can open the file because Mail shared it with her as a reader.
      await page.goto(href);
      await expect(page.getByText(attachment).first()).toBeVisible();
      const files = await api(await tokenOf(page, 'drive'), 'drive', '/api/files');
      expect(files.body.map((f: { name: string }) => f.name)).toContain(attachment);

      await open(page, 'mail');
      await page.getByRole('button', { name: new RegExp(`Marc Dubois.*${subject}`) }).click();
      // Mail calls Tasks from the browser and says nothing: wait for the answer before leaving the page.
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().startsWith(urls.tasks) && r.request().method() === 'POST' && r.ok(),
        ),
        page.getByRole('button', { name: 'Créer une tâche' }).click(),
      ]);
      await open(page, 'tasks');
      const row = page.getByRole('row', { name: new RegExp(subject) });
      await expect(row).toBeVisible();
      await expect(row.getByRole('cell', { name: 'Mail', exact: true })).toBeVisible();
    });
  });
});

test.describe('a meeting: Mail, Chat, Notes and Tasks', () => {
  const title = meetingTitle;
  const day = workingDay(3);
  const dayLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  test('Marc creates the event, invites Nora and adds a Chat call room', async ({ browser }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'mail', '/agenda?new=1');
      const dialog = page.getByRole('dialog', { name: 'Nouvel événement' });
      await dialog.getByLabel('Titre').fill(title);
      await dialog.getByLabel('Début').fill(`${day}T10:00`);
      await dialog.getByLabel('Fin').fill(`${day}T11:00`);
      await dialog.getByLabel('Invités').fill('Nora');
      await dialog.getByRole('option', { name: new RegExp(nora.email) }).click();
      await dialog.getByLabel("Ajouter une salle d'appel Chat").check();
      await dialog.getByRole('button', { name: 'Créer et inviter' }).click();
      await expect(page).toHaveURL(/\/events\//);
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    });
  });

  test('Marc makes the meeting note from the event, in the team space', async ({ browser }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'notes');
      await page.getByRole('button', { name: /Note de réunion/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Note de réunion' });
      await dialog
        .getByLabel('Événement de votre calendrier')
        .selectOption({ label: `${title}, ${dayLabel}` });
      await dialog.getByLabel('Espace').selectOption({ label: team });
      await dialog.getByRole('button', { name: 'Créer la note' }).click();
      await expect(page).toHaveURL(/\/p\//);
      // The note carries the event: its title and, as invitees, the people it was sent to.
      await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toHaveValue(title);
    });
  });

  const action = `${nora.name} doit envoyer le devis signé Verdier${run.run} avant le ${workingDay(5)}`;

  test('Marc writes an action in the note and Notes proposes it; he validates it', async ({ browser }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'notes');
      await page.getByRole('link', { name: title }).first().click();
      const editor = page.getByRole('textbox', { name: 'Contenu de la page' });
      await editor.getByText('Notes prises').click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type(action);
      await page.keyboard.press('Enter');
      await page.keyboard.type(`Le seuil de remise reste ${secretWord}.`);
      // The panel reads the page again every few seconds: after the page is saved, one reload shows the action.
      const proposed = page.locator('.nt-action').filter({ hasText: `Verdier${run.run}` });
      await expect(async () => {
        await page.reload();
        await expect(proposed).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await expect(proposed.getByLabel('Responsable')).toHaveValue(nora.id);
      await expect(proposed.getByLabel('Date')).toHaveValue(workingDay(5));
      await proposed.getByRole('button', { name: 'Envoyer vers Tasks' }).click();
      await expect(page.getByRole('heading', { name: /^Déjà envoyée/ })).toBeVisible();
      // The line of the note became the task's checkbox: it carries the task's URN.
      const pageId = page.url().split('/p/')[1].split(/[?#]/)[0];
      const body = await api(await tokenOf(page, 'notes'), 'notes', `/api/pages/${pageId}`);
      expect(body.body.markdown).toMatch(
        new RegExp(`\\[ \\] .*Verdier${run.run}.* urn:tunako:[^ ]+:tasks:task:`),
      );
    });
  });

  test('the task is in Nora\'s "Mes tâches" with the source Notes, and its due date is in her Mail agenda', async ({
    browser,
  }) => {
    await as(browser, nora.key, async ({ page }) => {
      await open(page, 'tasks');
      const row = page.getByRole('row', { name: new RegExp(`Verdier${run.run}`) });
      await expect(row.getByRole('cell', { name: 'Notes', exact: true })).toBeVisible();
      const due = workingDay(5);
      await expect(row).toContainText(
        new Date(`${due}T12:00:00Z`).toLocaleDateString('fr-FR', {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        }),
      );

      // Mail follows the task's due date: an all-day event in the calendar "Mes tâches", made from `task.assigned`.
      await open(page, 'mail', '/agenda');
      await expect(
        page.getByRole('button', { name: new RegExp(`Échéance : .*Verdier${run.run}`) }),
      ).toBeVisible({
        timeout: 30_000,
      });
    });
  });
});

test.describe('Home: search and "À faire"', () => {
  test('Marc opens a private channel with Nora and writes in it', async ({ browser }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'chat', '/directory');
      await page.getByRole('button', { name: 'Créer un canal' }).click();
      const dialog = page.getByRole('dialog', { name: 'Créer un canal' });
      await dialog.getByLabel('Nom', { exact: true }).fill('direction-ventes');
      await dialog.getByRole('radio', { name: /Privé/ }).check();
      await dialog.getByRole('listbox', { name: 'Membres' }).getByRole('option', { name: nora.name }).click();
      await dialog.getByRole('button', { name: 'Créer', exact: true }).click();
      await expect(page.getByRole('heading', { name: '🔒 direction-ventes', level: 1 })).toBeVisible();
      const box = page.getByRole('textbox', { name: 'Écrire dans #direction-ventes' });
      await box.fill(`La remise maximale reste ${secretWord} jusqu'à la fin du trimestre`);
      await box.press('Enter');
      await expect(page.getByText(`reste ${secretWord}`)).toBeVisible();
    });
  });

  test('the admin makes the space Ventes restricted: invisible outside the team, in search too', async ({
    browser,
  }) => {
    await as(browser, 'admin4', async ({ page }) => {
      await open(page, 'notes');
      const spaces = await api(await tokenOf(page, 'notes'), 'notes', '/api/spaces');
      const ventes = spaces.body.find((s: { name: string }) => s.name === team);
      await open(page, 'notes', `/s/${ventes.id}`);
      await page.getByRole('button', { name: 'Partager' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('checkbox', { name: /Espace restreint/ }).check();
      await dialog.getByRole('button', { name: 'Enregistrer les droits' }).click();
      await expect(dialog).toBeHidden();
      // Restricted means invisible outside the team, the administrator included (who is not in it).
      const after = await api(await tokenOf(page, 'notes'), 'notes', '/api/spaces');
      expect(after.body.map((s: { name: string }) => s.name)).not.toContain(team);
    });
  });

  const search = async (page: Page, term: string) => {
    await open(page, 'home', '/search');
    const box = page.locator('#search-q');
    await box.fill(term);
    await box.press('Enter');
  };

  test('Nora finds the Notes page and the Chat message', async ({ browser }) => {
    await as(browser, nora.key, async ({ page }) => {
      // Both reach the index a moment after they are written (Meilisearch, through the hub).
      await expect(async () => {
        await search(page, secretWord);
        await expect(page.getByTestId('ref-card')).toHaveCount(2, { timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
      await expect(page.getByRole('button', { name: /^Notes · 1/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Chat · 1/ })).toBeVisible();
      await expect(page.getByTestId('ref-card').filter({ hasText: meetingTitle })).toBeVisible();
      const hits = await api(await tokenOf(page, 'home'), 'hub', `/api/search?q=${secretWord}`);
      expect(hits.body.map((h: { app: string }) => h.app).sort()).toEqual(['chat', 'notes']);
    });
  });

  test('Hugo, of another team, finds nothing', async ({ browser }) => {
    await as(browser, hugo.key, async ({ page }) => {
      await search(page, secretWord);
      await expect(page.getByRole('heading', { name: /^0 résultat/ })).toBeVisible();
      const hits = await api(await tokenOf(page, 'home'), 'hub', `/api/search?q=${secretWord}`);
      expect(hits.body).toEqual([]);
    });
  });

  test('Nora\'s "À faire" lists her due task from Tasks and the invitation waiting in Mail', async ({
    browser,
  }) => {
    await as(browser, nora.key, async ({ page }) => {
      // A task due today, made the way a person does: a sentence in Tasks' quick add.
      await open(page, 'tasks');
      const quick = page.getByRole('textbox', { name: /Relancer Verdier/ });
      await quick.fill(`Appeler Verdier${run.run} aujourd'hui`);
      await quick.press('Enter');
      await expect(page.getByRole('row', { name: new RegExp(`Appeler Verdier${run.run}`) })).toBeVisible();

      await open(page, 'home');
      const todo = page.getByRole('region', { name: 'À faire' });
      await expect(todo.getByRole('heading', { name: /^Tasks/ })).toBeVisible();
      await expect(todo.getByRole('link', { name: `Appeler Verdier${run.run}` })).toBeVisible();
      await expect(todo.getByRole('heading', { name: /^Mail/ })).toBeVisible();
      await expect(
        todo.getByRole('link', { name: new RegExp(`Répondre à l'invitation : Revue du devis ${run.run}`) }),
      ).toBeVisible();
      const items = await api(await tokenOf(page, 'home'), 'home', '/api/todo');
      expect(items.body.items.map((i: { app: string }) => i.app).sort()).toEqual(
        expect.arrayContaining(['mail', 'tasks']),
      );

      // Answering from Home is Mail's own call: the invitation leaves the list.
      await todo
        .getByRole('listitem')
        .filter({ hasText: 'Revue du devis' })
        .getByRole('button', { name: 'Accepter' })
        .click();
      await expect(todo.getByRole('link', { name: /Répondre à l'invitation/ })).toHaveCount(0);
    });
  });
});

test.describe("Nora's departure, immediate, and what each app does with what she leaves", () => {
  test('the admin records it in People and every app reports its part', async ({ browser }) => {
    await as(browser, 'admin4', async ({ page }) => {
      await open(page, 'people', '/movements');
      await page
        .getByRole('combobox')
        .filter({ hasText: 'Choisir une personne' })
        .selectOption({ label: nora.name });
      await page.getByRole('button', { name: 'Enregistrer un départ' }).click();
      await page.getByLabel('Motif, obligatoire').fill('Départ de test');
      await page.getByLabel('Pour confirmer, saisir le nom de la personne').fill(nora.name);
      await page.getByRole('button', { name: 'Couper les accès maintenant' }).click();
      await expect(page.getByText('Accès coupés.')).toBeVisible();
      // No successor was named: each app falls back on the manager (Marc), so none reports an error.
      const line = (title: string) => page.locator('.pp-line', { hasText: title });
      await expect(async () => {
        await page.reload();
        for (const title of [
          'Désactiver le compte ID et révoquer les sessions',
          'Rediriger la boîte mail vers le manager, puis l’archiver',
          'Retirer des canaux privés',
          'Transférer les fichiers au successeur',
          'Réaffecter les tâches ouvertes',
        ])
          await expect(line(title)).toContainText('Fait', { timeout: 2_000 });
      }).toPass({ timeout: 90_000 });
      // Notes has no line on the checklist, but it reports like the others: People's own board holds all six.
      const token = await tokenOf(page, 'people');
      const id = page.url().match(/\/movements\/([^/?#]+)/)?.[1];
      const board = await api(token, 'people', `/api/employees/${id}/lifecycle?phase=departure`);
      const status = Object.fromEntries(
        board.body.map((s: { app: string; status: string }) => [s.app, s.status]),
      );
      expect(status).toMatchObject({
        id: 'done',
        mail: 'done',
        chat: 'done',
        drive: 'done',
        tasks: 'done',
        notes: 'done',
      });
    });
  });

  test("Tasks: Nora's open tasks are Marc's now, and he is told in Home", async ({ browser }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'tasks');
      for (const what of [
        `Appeler Verdier${run.run}`,
        `Devis Verdier ${run.run}`,
        `devis signé Verdier${run.run}`,
      ]) {
        await expect(page.getByRole('row', { name: new RegExp(what) })).toBeVisible();
      }
      const mine = await api(await tokenOf(page, 'tasks'), 'tasks', '/api/my/tasks');
      expect(JSON.stringify(mine.body)).toContain(`Appeler Verdier${run.run}`);
      // The bus carries it: a handover event, and one assignment per task with the reason "departure".
      const handover = await events('tasks.handover.completed');
      expect(handover.at(-1)?.data).toMatchObject({ fromUserId: nora.id, toUserId: marc.id });
      const assigned = (await events('tasks.task.assigned')).filter((e) => e.data.reason === 'departure');
      expect(assigned.length).toBeGreaterThanOrEqual(3);

      await open(page, 'home');
      await page.getByRole('button', { name: /^Pour vous/ }).click();
      const inbox = await api(await tokenOf(page, 'home'), 'hub', '/api/inbox');
      expect(
        inbox.body.filter(
          (i: { reason: string; actorId: string }) => i.reason === 'assigned' && i.actorId === 'system',
        ).length,
      ).toBeGreaterThanOrEqual(3);
    });
  });

  test("Mail: Nora's mailbox is redirected to Marc", async ({ browser }) => {
    const note = `Pour Nora, ${run.run}`;
    await as(browser, hugo.key, async ({ page }) => {
      await open(page, 'mail');
      await page.getByRole('button', { name: '+ Écrire' }).click();
      await page.getByRole('textbox', { name: 'À', exact: true }).fill(nora.email);
      await page.getByRole('textbox', { name: 'À', exact: true }).press('Enter');
      await page.getByRole('textbox', { name: 'Objet' }).fill(note);
      await page.getByRole('textbox', { name: 'Message' }).fill('Bonjour Nora, tu es toujours là ?');
      await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
      await expect(page).not.toHaveURL(/compose/);
    });
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'mail');
      const thread = page.getByRole('button', { name: new RegExp(`Hugo Petit.*${note}`) }).first();
      await expect(async () => {
        await page.reload();
        await expect(thread).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
    });
    await as(browser, 'admin4', async ({ page }) => {
      await open(page, 'mail', '/admin/departures');
      // Mail's own screen names the accounts by their ID id.
      const row = page.getByRole('row', { name: new RegExp(nora.id) });
      await expect(row).toContainText(marc.id);
      await expect(row).toContainText('Redirection');
    });
  });

  test("Notes: Nora's personal space is archived, and Marc, who takes over, can read it", async ({
    browser,
  }) => {
    await as(browser, marc.key, async ({ page }) => {
      await open(page, 'notes');
      const spaces = await api(await tokenOf(page, 'notes'), 'notes', '/api/spaces');
      expect(spaces.body).toContainEqual(
        expect.objectContaining({ kind: 'personal', ownerId: nora.id, archived: true, role: 'reader' }),
      );
      const reports = (await events('notes.lifecycle.reported')).filter((e) => e.data.phase === 'departure');
      expect(reports.at(-1)?.data).toMatchObject({ status: 'done' });
    });
  });
});

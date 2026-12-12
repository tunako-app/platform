// Fills the organisation of the current run (`npm run up`) with realistic fake data, so the apps are not empty.
//
// Everything goes through the apps' public HTTP APIs, never SQL: the events, the OpenFGA rights and the search
// index are produced by the same code paths as in real use. The only privileged step is ID's `token <user>`
// command, which signs an access token for an account without a sign-in (it refuses unless ID_SEED_DEMO=1).
//
// Every step is "find, else create", so running it twice on the same run creates nothing the second time.
//
//   npm run demo                      12 people in 4 teams (`--size petite`)
//   npm run demo -- --size moyenne    60 people in 8 teams, two levels of managers
//   npm run demo -- --size 250        any number of people, at least 12; `grande` is 250
//
// The twelve named people always exist. The others come from fixed name lists by index arithmetic, with no
// random source, so two runs of the same size make the same people (which is also what makes a rerun a no-op).
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { deflateSync } from 'node:zlib';
import { readState } from './stack.mjs';

const state = readState();
const urls = state.urls;
const domain = 'delcourt-atelier.fr';

// ---- who ---------------------------------------------------------------------------------------------

// Managers come before the people they manage. `team` is one of TEAMS.
const NAMED = [
  ['Camille Roux', 'Directrice générale', 'Direction', null, '2018-09-03'],
  ['Thomas Girard', 'Directeur des opérations', 'Direction', 'Camille Roux', '2019-02-18'],
  ['Sofia Lambert', 'Responsable administrative et financière', 'Finance', 'Camille Roux', '2019-05-06'],
  ['Élodie Fabre', 'Comptable', 'Finance', 'Sofia Lambert', '2021-01-11'],
  ['Karim Haddad', 'Directeur commercial', 'Commerce', 'Camille Roux', '2019-09-02'],
  ['Léa Fontaine', 'Commerciale grands comptes', 'Commerce', 'Karim Haddad', '2022-03-14'],
  ['Julien Moreau', "Chargé d'affaires", 'Commerce', 'Karim Haddad', '2023-06-05'],
  ['Inès Benoît', 'Assistante commerciale', 'Commerce', 'Karim Haddad', '2024-09-02'],
  ['Marion Petit', "Cheffe d'atelier", 'Atelier', 'Thomas Girard', '2018-11-05'],
  ['Hugo Lefèvre', 'Ébéniste', 'Atelier', 'Marion Petit', '2020-04-06'],
  ['Chloé Mercier', 'Tapissière', 'Atelier', 'Marion Petit', '2022-09-12'],
  ['Antoine Garnier', 'Menuisier', 'Atelier', 'Marion Petit', '2025-01-13'],
];

const slug = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
const emailOf = (name) => `${slug(name)}@${domain}`;

// ---- how big ----------------------------------------------------------------------------------------

const PRESETS = { petite: 12, moyenne: 60, grande: 250 };
const sizeArg = process.argv.includes('--size') ? process.argv[process.argv.indexOf('--size') + 1] : 'petite';
const SIZE = PRESETS[sizeArg] ?? Number(sizeArg);
if (!Number.isInteger(SIZE) || SIZE < 12) {
  console.error(
    `--size is a number of at least 12 (the twelve named people) or one of ${Object.keys(PRESETS).join(', ')}`,
  );
  process.exit(2);
}

const FIRST = [
  'Alice',
  'Bastien',
  'Camille',
  'Damien',
  'Emma',
  'Fabien',
  'Gaëlle',
  'Hélène',
  'Isabelle',
  'Jérôme',
  'Kévin',
  'Laure',
  'Mathieu',
  'Nadia',
  'Olivier',
  'Pauline',
  'Quentin',
  'Rachel',
  'Stéphane',
  'Typhaine',
  'Ugo',
  'Valérie',
  'William',
  'Yasmine',
  'Zoé',
  'Adrien',
  'Béatrice',
  'Cédric',
  'Delphine',
  'Étienne',
  'Florence',
  'Guillaume',
  'Hanane',
  'Ismaël',
  'Jeanne',
  'Killian',
  'Lucie',
  'Maxime',
  'Noémie',
  'Pierre',
];
const LAST = [
  'Martin',
  'Bernard',
  'Dubois',
  'Thomas',
  'Robert',
  'Richard',
  'Durand',
  'Leroy',
  'Simon',
  'Laurent',
  'Lefebvre',
  'Michel',
  'Garcia',
  'David',
  'Bertrand',
  'Roussel',
  'Vincent',
  'Muller',
  'Fournier',
  'Morel',
  'Andre',
  'Lemaire',
  'Perrin',
  'Morin',
  'Mathieu',
  'Clement',
  'Gauthier',
  'Dumont',
  'Lopez',
  'Fontaine',
  'Chevalier',
  'Robin',
  'Masson',
  'Sanchez',
  'Gerard',
  'Nguyen',
  'Boyer',
  'Denis',
  'Lemoine',
  'Blanc',
];

// In the order a company grows: the first four are the named people's teams.
const TEAM_SPECS = [
  ['Direction', 1, ['Assistante de direction', 'Chargé de mission', 'Contrôleur de gestion']],
  ['Commerce', 4, ['Commercial', 'Chargé de clientèle', 'Technico-commercial', 'Assistant commercial']],
  ['Atelier', 5, ['Ébéniste', 'Menuisier', 'Tapissier', 'Vernisseur', 'Opérateur CNC']],
  ['Finance', 2, ['Comptable', 'Gestionnaire paie', 'Assistante comptable']],
  ['RH', 1, ['Chargée de recrutement', 'Gestionnaire RH', 'Chargé de formation']],
  ['Logistique', 3, ['Magasinier', 'Cariste', 'Préparateur de commandes', 'Chauffeur-livreur']],
  ["Bureau d'études", 3, ['Dessinateur', 'Ingénieur méthodes', 'Technicien bureau d’études']],
  ['Support', 3, ['Conseiller clientèle', 'Technicien SAV', 'Chargé de support']],
  ['Qualité', 1, ['Technicien qualité', 'Auditeur interne']],
  ['Informatique', 2, ['Administrateur systèmes', 'Développeur', 'Technicien support']],
];
const teamCount = SIZE <= 12 ? 4 : SIZE <= 30 ? 6 : SIZE <= 100 ? 8 : 10;
const TEAMS = TEAM_SPECS.slice(0, teamCount).map((t) => t[0]);
// Named leads; the teams that start empty get a generated one.
const LEADS = {
  Direction: 'Camille Roux',
  Commerce: 'Karim Haddad',
  Atelier: 'Marion Petit',
  Finance: 'Sofia Lambert',
};
// Who the lead of a new team reports to.
const LEAD_MANAGER = {
  Logistique: 'Thomas Girard',
  "Bureau d'études": 'Thomas Girard',
  Qualité: 'Thomas Girard',
};

/** The `i`-th generated name: unique for the first 1600 (a first name and a last name cycle with different steps). */
const nameAt = (i) =>
  `${FIRST[i % FIRST.length]} ${LAST[(3 * i + Math.floor(i / FIRST.length)) % LAST.length]}`;
const startAt = (i) =>
  `${2019 + (i % 7)}-${String(1 + ((i * 5) % 12)).padStart(2, '0')}-${String(1 + ((i * 11) % 28)).padStart(2, '0')}`;

/**
 * Everyone beyond the twelve, as [name, job, team, manager, start, level] in creation order (a manager is always
 * before the people they manage). Level 1 is the lead of a team that has no named one, level 2 a team supervisor
 * (only in teams of more than eight generated people: the second level of the hierarchy), level 3 the rest.
 */
function generated() {
  const taken = new Set(NAMED.map((p) => p[0]));
  let n = 0;
  const fresh = () => {
    let name = nameAt(n++);
    while (taken.has(name) || emailTaken.has(emailOf(name))) name = nameAt(n++);
    taken.add(name);
    emailTaken.add(emailOf(name));
    return name;
  };
  const emailTaken = new Set(NAMED.map((p) => emailOf(p[0])));
  const out = [];
  const total = SIZE - NAMED.length;
  const specOf = (team) => TEAM_SPECS.find((t) => t[0] === team);
  for (const team of TEAMS) {
    if (LEADS[team] || out.length >= total) continue;
    const name = fresh();
    LEADS[team] = name;
    out.push([
      name,
      `Responsable ${team === 'RH' ? 'des ressources humaines' : team.toLowerCase()}`,
      team,
      LEAD_MANAGER[team] ?? 'Camille Roux',
      startAt(n),
      1,
    ]);
  }
  // The rest, spread over the teams by weight.
  const cycle = TEAM_SPECS.slice(0, teamCount).flatMap((t) => Array(t[1]).fill(t[0]));
  const slots = Array.from({ length: total - out.length }, (_, k) => cycle[k % cycle.length]);
  const perTeam = Object.fromEntries(TEAMS.map((t) => [t, slots.filter((s) => s === t).length]));
  const supervisors = Object.fromEntries(TEAMS.map((t) => [t, []]));
  const seen = Object.fromEntries(TEAMS.map((t) => [t, 0]));
  const staff = [];
  for (const team of slots) {
    const k = seen[team]++;
    const wanted = perTeam[team] > 8 ? Math.ceil(perTeam[team] / 10) : 0;
    const name = fresh();
    if (k < wanted) {
      supervisors[team].push(name);
      out.push([name, `Chef d'équipe ${team.toLowerCase()}`, team, LEADS[team], startAt(n), 2]);
    } else {
      const jobs = specOf(team)[2];
      staff.push([name, jobs[k % jobs.length], team, null, startAt(n), 3]);
    }
  }
  const nth = Object.fromEntries(TEAMS.map((t) => [t, 0]));
  for (const p of staff) {
    const sup = supervisors[p[2]];
    p[3] = sup.length ? sup[nth[p[2]]++ % sup.length] : LEADS[p[2]];
    out.push(p);
  }
  return out;
}

const GEN = generated();
const PEOPLE = [...NAMED.map((p) => [...p, 0]), ...GEN];

// ---- plumbing ----------------------------------------------------------------------------------------

const run = promisify(execFile);
const tokens = new Map();
/** An access token for an ID account, from ID's own command (one process start per person, cached). */
function tokenOf(userId) {
  if (!tokens.has(userId)) {
    tokens.set(
      userId,
      run(process.execPath, ['dist/cli.js', 'token', userId], {
        cwd: state.cli.cwd,
        env: { ...process.env, ...state.cli.env, ID_SEED_DEMO: '1' },
        encoding: 'utf8',
      }).then(
        (r) => r.stdout.trim(),
        (err) => {
          throw new Error(`ID could not give a token for ${userId}: ${err.stderr?.trim() || err.message}`);
        },
      ),
    );
  }
  return tokens.get(userId);
}

/** A call to an app's API as `userId`. Throws with the app's own message on a failure. */
async function call(userId, app, method, path, body) {
  const headers = { authorization: `Bearer ${await tokenOf(userId)}` };
  let payload = body;
  if (body !== undefined && !(body instanceof FormData)) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(urls[app] + path, { method, headers, body: payload });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${app}${path} answered ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

/** Waits for `fn` to return something truthy, with a clear error when the events never arrive. */
async function waitFor(what, fn, ms = 120_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(
    `timed out after ${ms / 1000} s waiting for ${what}: is every app of the run healthy? (logs: ${Object.values(state.logs).join(', ')})`,
  );
}

const BATCH = 8;
/** `fn` over `items`, `BATCH` at a time, with a progress line (n/N) when there is more than a handful. */
async function batches(label, items, fn) {
  let done = 0;
  for (let i = 0; i < items.length; i += BATCH) {
    await Promise.all(items.slice(i, i + BATCH).map((x) => fn(x)));
    done = Math.min(items.length, i + BATCH);
    if (items.length > BATCH) console.log(`  ${label}: ${done}/${items.length}`);
  }
}

let created = 0;
const made = (what, quiet = false) => {
  created++;
  if (!quiet) console.log(`  + ${what}`);
};

const admin = state.admin.id;

// ---- People: teams, employees, arrivals ------------------------------------------------------------

async function seedPeople() {
  console.log(`People (${SIZE} people, ${TEAMS.length} teams)`);
  const teams = new Map((await call(admin, 'people', 'GET', '/api/teams')).map((t) => [t.name, t]));
  for (const name of TEAMS) {
    if (!teams.has(name)) {
      teams.set(name, await call(admin, 'people', 'POST', '/api/teams', { name }));
      made(`team ${name}`);
    }
  }

  const byName = new Map((await call(admin, 'people', 'GET', '/api/employees')).map((e) => [e.name, e]));
  const hire = async ([name, jobTitle, team, manager, startDate], quiet) => {
    let e = byName.get(name);
    if (!e) {
      e = await call(admin, 'people', 'POST', '/api/employees', {
        name,
        email: emailOf(name),
        jobTitle,
        startDate,
        contractType: 'CDI',
        teamUrns: [teams.get(team).urn],
        managerId: manager ? byName.get(manager).id : undefined,
      });
      byName.set(name, e);
      made(`employee ${name} (${jobTitle})`, quiet);
    }
    if (e.status === 'draft') {
      byName.set(name, await call(admin, 'people', 'POST', `/api/employees/${e.id}/validate`));
      if (!quiet) made(`arrival validated for ${name}`);
    }
  };
  // The named people one by one (each manager is before the people they manage), then each level of the
  // generated hierarchy in parallel batches: a manager's record exists before their reports are made.
  for (const p of NAMED) await hire(p, false);
  for (const level of [1, 2, 3]) {
    const batch = GEN.filter((p) => p[5] === level);
    await batches(`level ${level} hired`, batch, (p) => hire(p, true));
  }

  for (const [team, lead] of Object.entries(LEADS)) {
    const t = teams.get(team);
    if (t.leadId !== byName.get(lead).id) {
      await call(admin, 'people', 'PATCH', `/api/teams/${t.id}`, { leadId: byName.get(lead).id });
      made(`${lead} leads ${team}`);
    }
  }

  // ID creates the account and Drive the personal space from the arrival event: wait for the accounts.
  const accounts = new Map();
  await waitFor(`the ID accounts of ${PEOPLE.length} people`, async () => {
    for (const e of await call(admin, 'people', 'GET', '/api/employees'))
      if (e.userId) accounts.set(e.name, e.userId);
    return PEOPLE.every((p) => accounts.has(p[0]));
  });
  return { teams, byName, accounts };
}

// ---- People: leave -----------------------------------------------------------------------------------

const workingDay = (daysAhead) => {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

async function seedLeave({ byName, accounts }) {
  console.log('Leave');
  await call(admin, 'people', 'POST', '/api/leave-types/defaults', { ruleSet: 'generic' });
  const types = await call(admin, 'people', 'GET', '/api/leave-types');
  const unpaid = types.find((t) => t.name === 'Congé sans solde');
  if (!unpaid) throw new Error('People has no "Congé sans solde" leave type after adding the generic rules');
  const has = new Set(
    (await call(admin, 'people', 'GET', '/api/leave-requests?scope=all')).map((r) => r.employeeId),
  );

  // The named people ask themselves and their manager decides (the real path, one token each).
  // [who, from (days ahead), to, comment, 'approve' or null (stays pending, in the manager's to-do)]
  const REQUESTS = [
    ['Léa Fontaine', 12, 14, 'Déménagement', null],
    ['Hugo Lefèvre', 20, 20, 'Rendez-vous médical', null],
    ['Élodie Fabre', 27, 28, 'Pont de fin de mois', null],
    ['Julien Moreau', 35, 36, 'Mariage d’un ami', 'approve'],
    ['Chloé Mercier', 41, 41, 'Journée personnelle', 'approve'],
    ['Antoine Garnier', 48, 49, 'Passage du permis', 'approve'],
  ];
  for (const [name, from, to, comment, decision] of REQUESTS) {
    const e = byName.get(name);
    if (has.has(e.id)) continue;
    const req = await call(accounts.get(name), 'people', 'POST', '/api/leave-requests', {
      leaveTypeId: unpaid.id,
      startDate: workingDay(from),
      endDate: workingDay(to),
      comment,
    });
    made(`leave request of ${name} (${comment})`);
    if (decision === 'approve') {
      const manager = NAMED.find((p) => p[0] === name)[3];
      await call(accounts.get(manager), 'people', 'POST', `/api/leave-requests/${req.id}/approve`);
      made(`  approved by ${manager}`);
    }
  }

  // The generated people: about one in four asks, filed by the administrator on their behalf (that is what
  // keeps the number of tokens down), two out of five still pending, the rest approved.
  const asking = GEN.filter((_, k) => k % 4 === 0 && !has.has(byName.get(GEN[k][0]).id));
  const REASONS = [
    'Congé de printemps',
    'Vacances en famille',
    'Déménagement',
    'Rendez-vous médical',
    'Événement familial',
  ];
  await batches('leave requests', asking, async (p) => {
    const k = GEN.indexOf(p);
    const from = 10 + ((k * 7) % 90);
    const req = await call(admin, 'people', 'POST', '/api/leave-requests', {
      employeeId: byName.get(p[0]).id,
      leaveTypeId: unpaid.id,
      startDate: workingDay(from),
      endDate: workingDay(from + (k % 5)),
      comment: REASONS[k % REASONS.length],
    });
    made(`leave request of ${p[0]}`, true);
    if ((k / 4) % 5 >= 2) await call(admin, 'people', 'POST', `/api/leave-requests/${req.id}/approve`);
  });
}

// ---- Drive -------------------------------------------------------------------------------------------

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A small valid PNG: a wood-coloured gradient with a darker frame, so a preview shows something. */
function png(size = 96) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB, no interlace
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = [0]; // filter type: none
    for (let x = 0; x < size; x++) {
      const edge = x < 6 || y < 6 || x >= size - 6 || y >= size - 6;
      row.push(...(edge ? [92, 58, 30] : [196 - Math.floor(x / 2), 148 - Math.floor(y / 3), 98]));
    }
    rows.push(Buffer.from(row));
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A one-page PDF with a few lines of text, written by hand (Latin-1 text only). */
function pdf(lines) {
  const esc = (s) => s.replace(/[\\()]/g, '\\$&');
  const text = `BT /F1 12 Tf 56 780 Td 16 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const csv = (rows) => Buffer.from(`${rows.map((r) => r.join(';')).join('\n')}\n`, 'utf8');
const txt = (s) => Buffer.from(s, 'utf8');

/** The folder `name` under `parentId`, made when missing. */
async function folder(user, parentId, name) {
  const found = (await call(user, 'drive', 'GET', `/api/folders?parentId=${parentId}`)).find(
    (f) => f.name === name,
  );
  if (found) return found;
  const made_ = await call(user, 'drive', 'POST', '/api/folders', { name, parentId });
  made(`folder ${name}`);
  return made_;
}

/** The file `name` in a folder, uploaded when missing. The text fields go before the file part (Drive streams it). */
async function file(user, folderId, name, mime, content) {
  const found = (await call(user, 'drive', 'GET', `/api/files?folderId=${folderId}`)).find(
    (f) => f.name === name,
  );
  if (found) return found;
  const form = new FormData();
  form.append('name', name);
  form.append('folderId', folderId);
  form.append('file', new Blob([content], { type: mime }), name);
  const f = await call(user, 'drive', 'POST', '/api/files/upload', form);
  made(`file ${name}`);
  return f;
}

const share = (user, kind, id, body) => call(user, 'drive', 'POST', `/api/${kind}s/${id}/shares`, body);

const DOSSIERS = [
  'Projets 2026',
  'Comptes rendus',
  'Modèles de documents',
  'Archives 2025',
  'Procédures',
  'Plannings',
];

async function seedDrive({ teams, accounts }) {
  console.log('Drive');
  const as = (name) => accounts.get(name);
  const spaces = async (name) => call(as(name), 'drive', 'GET', '/api/spaces');
  const personal = async (name) =>
    waitFor(`the personal space of ${name}`, async () =>
      (await spaces(name)).find((s) => s.spaceKind === 'personal' && s.ownerId === as(name)),
    );
  // Drive makes a team space when ID announces the People team.
  const teamSpace = async (team, member) =>
    waitFor(`the ${team} team space`, async () =>
      (await spaces(member)).find((s) => s.spaceKind === 'team' && s.teamId === teams.get(team).id),
    );

  // Team spaces.
  const commerce = await teamSpace('Commerce', 'Karim Haddad');
  const devis = await folder(as('Karim Haddad'), commerce.id, 'Devis 2026');
  await file(
    as('Karim Haddad'),
    devis.id,
    'tarifs-2026.csv',
    'text/csv',
    csv([
      ['Référence', 'Désignation', 'Prix HT (EUR)'],
      ['BUF-120', 'Buffet en chêne massif, 120 cm', '2480'],
      ['TAB-200', 'Table de salle à manger, 200 cm', '1890'],
      ['CHA-ASS', 'Chaise, assise en paille tressée', '240'],
      ['BIB-SM', 'Bibliothèque sur mesure (le mètre linéaire)', '1150'],
    ]),
  );
  await file(
    as('Léa Fontaine'),
    commerce.id,
    'compte-rendu-reunion-commerciale.txt',
    'text/plain',
    txt(
      "Réunion commerciale du lundi\n\nPrésents : Karim, Léa, Julien, Inès.\n- Le devis de la mairie d'Annecy part cette semaine.\n- Delcourt Atelier présentera la collection 2027 au salon de Lyon.\n- Relance des anciens clients : Léa prépare la liste.\n",
    ),
  );

  const atelier = await teamSpace('Atelier', 'Marion Petit');
  const fiches = await folder(as('Marion Petit'), atelier.id, 'Fiches de fabrication');
  await file(
    as('Marion Petit'),
    fiches.id,
    'planning-atelier.csv',
    'text/csv',
    csv([
      ['Semaine', 'Commande', 'Responsable', 'Statut'],
      ['S50', 'Buffet chêne, mairie d’Annecy', 'Hugo Lefèvre', 'En cours'],
      ['S50', 'Fauteuils club (x4)', 'Chloé Mercier', 'En cours'],
      ['S51', 'Bibliothèque salon Dupuis', 'Antoine Garnier', 'À lancer'],
    ]),
  );
  const croquis = await file(as('Hugo Lefèvre'), fiches.id, 'croquis-buffet-chene.png', 'image/png', png());

  const finance = await teamSpace('Finance', 'Sofia Lambert');
  const factures = await folder(as('Sofia Lambert'), finance.id, 'Factures fournisseurs');
  await file(
    as('Élodie Fabre'),
    factures.id,
    'facture-bois-et-cie-2026-114.pdf',
    'application/pdf',
    pdf([
      'Bois et Cie',
      'Facture 2026-114',
      'Chene massif, 2 m3',
      'Total TTC : 4 860,00 EUR',
      'Client : Delcourt Atelier',
    ]),
  );
  await file(
    as('Sofia Lambert'),
    finance.id,
    'budget-2026.csv',
    'text/csv',
    csv([
      ['Poste', 'Budget (EUR)', 'Réalisé (EUR)'],
      ['Matières premières', '210000', '187450'],
      ['Salaires', '640000', '612300'],
      ['Outillage', '38000', '41200'],
      ['Salon de Lyon', '22000', '9800'],
    ]),
  );

  // The company space, written by the administrator (an employee may only read it).
  const company = (await call(admin, 'drive', 'GET', '/api/spaces')).find((s) => s.spaceKind === 'company');
  if (company) {
    await file(
      admin,
      company.id,
      'livret-accueil-delcourt-atelier.pdf',
      'application/pdf',
      pdf([
        "Livret d'accueil",
        'Delcourt Atelier, ebenisterie depuis 1962',
        'Horaires : 8h - 17h, du lundi au vendredi',
      ]),
    ).catch((err) => console.log(`  (company space left alone: ${err.message.slice(0, 120)})`));
  }

  // Personal spaces, and what people share from them: this is what "Partagés avec moi" and Home's search show.
  const camille = await personal('Camille Roux');
  const objectifs = await file(
    as('Camille Roux'),
    camille.id,
    'objectifs-2027.txt',
    'text/plain',
    txt(
      'Objectifs 2027\n\n1. Ouvrir un second atelier à Villeurbanne.\n2. Atteindre 4,2 M EUR de chiffre d’affaires.\n3. Former deux apprentis ébénistes.\n',
    ),
  );
  await share(as('Camille Roux'), 'file', objectifs.id, { userId: as('Thomas Girard'), role: 'reader' });
  await share(as('Camille Roux'), 'file', objectifs.id, { userId: as('Sofia Lambert'), role: 'editor' });

  const karim = await personal('Karim Haddad');
  const propal = await file(
    as('Karim Haddad'),
    karim.id,
    'proposition-commerciale-mairie-annecy.pdf',
    'application/pdf',
    pdf([
      'Proposition commerciale',
      'Mairie d Annecy : mobilier de la salle du conseil',
      'Montant HT : 38 400,00 EUR',
    ]),
  );
  await share(as('Karim Haddad'), 'file', propal.id, { userId: as('Léa Fontaine'), role: 'editor' });
  await share(as('Karim Haddad'), 'file', propal.id, { userId: as('Julien Moreau'), role: 'reader' });

  const sofia = await personal('Sofia Lambert');
  const notes = await file(
    as('Sofia Lambert'),
    sofia.id,
    'rapprochement-bancaire-novembre.txt',
    'text/plain',
    txt(
      'Rapprochement bancaire, novembre\n\n- 3 écritures en attente (Bois et Cie, EDF, Leroy Merlin).\n- Écart de 12,40 EUR à justifier.\n',
    ),
  );
  await share(as('Sofia Lambert'), 'file', notes.id, { userId: as('Élodie Fabre'), role: 'editor' });

  // A folder shared with a whole team, and a sketch shared with the sales director.
  const modeles = await folder(as('Marion Petit'), (await personal('Marion Petit')).id, 'Modèles 2027');
  await file(
    as('Marion Petit'),
    modeles.id,
    'gamme-2027.txt',
    'text/plain',
    txt('Gamme 2027 : buffet, table, six chaises, bibliothèque modulable.\n'),
  );
  await share(as('Marion Petit'), 'folder', modeles.id, { teamId: teams.get('Commerce').id, role: 'reader' });
  await share(as('Hugo Lefèvre'), 'file', croquis.id, { userId: as('Karim Haddad'), role: 'reader' });

  // The rest of the company, in proportion to its size: each team's lead keeps one more folder per fifteen
  // generated people in the team space, three files each; one generated person in six puts a note in their
  // personal space and one in twelve shares it with their manager.
  if (GEN.length) {
    const perTeam = (t) => GEN.filter((p) => p[2] === t).length;
    await batches('team folders', TEAMS, async (team) => {
      const lead = LEADS[team];
      const space = await teamSpace(team, lead);
      const n =
        Math.floor(perTeam(team) / 15) +
        (team === 'Commerce' || team === 'Atelier' || team === 'Finance' ? 0 : 1);
      for (let i = 0; i < n; i++) {
        const dir = await folder(
          as(lead),
          space.id,
          `${DOSSIERS[i % DOSSIERS.length]}${i >= DOSSIERS.length ? ` (${i + 1})` : ''}`,
        );
        for (const [j, kind] of ['note', 'csv', 'pdf'].entries()) {
          const stem = `${team.toLowerCase().replace(/[^a-z]+/g, '-')}-${i + 1}-${j + 1}`;
          if (kind === 'note')
            await file(
              as(lead),
              dir.id,
              `${stem}.txt`,
              'text/plain',
              txt(`${team} : point d'avancement ${i + 1}.${j + 1}\nDelcourt Atelier, document interne.\n`),
            );
          if (kind === 'csv')
            await file(
              as(lead),
              dir.id,
              `${stem}.csv`,
              'text/csv',
              csv([
                ['Date', 'Sujet', 'Statut'],
                [`2026-11-0${j + 1}`, `${team} point ${i + 1}`, 'Fait'],
              ]),
            );
          if (kind === 'pdf')
            await file(
              as(lead),
              dir.id,
              `${stem}.pdf`,
              'application/pdf',
              pdf([`${team}`, `Compte rendu ${i + 1}.${j + 1}`, 'Delcourt Atelier']),
            );
        }
      }
    });
    const writers = GEN.filter((_, k) => k % 6 === 0);
    await batches('personal notes', writers, async (p) => {
      const k = GEN.indexOf(p);
      const space = await personal(p[0]);
      const f = await file(
        as(p[0]),
        space.id,
        `notes-${slug(p[0])}.txt`,
        'text/plain',
        txt(`Notes de ${p[0]}, ${p[1]}\n\nÀ voir avec ${p[3]} avant la fin du mois.\n`),
      );
      if (k % 12 === 0) await share(as(p[0]), 'file', f.id, { userId: as(p[3]), role: 'reader' });
    });
  }
}

// ---- go ----------------------------------------------------------------------------------------------

const started = Date.now();
console.log(`Demo data for organisation ${state.org} (Delcourt Atelier, ${domain}), size ${SIZE}`);
const ctx = await seedPeople();
await seedLeave(ctx);
await seedDrive(ctx);
console.log(
  `${created === 0 ? 'already seeded: nothing to create' : `done: ${created} things created`} in ${Math.round((Date.now() - started) / 1000)} s`,
);

// ---- accounts ----------------------------------------------------------------------------------------

console.log('\nAccounts (sign-in is by passkey)');
console.log(`  admin  ${state.admin.name} <${state.admin.email}>`);
for (const [name, job] of PEOPLE.slice(0, 15))
  console.log(`  ${name.padEnd(16)} ${emailOf(name).padEnd(40)} ${job}`);
if (PEOPLE.length > 15) console.log(`  ... and ${PEOPLE.length - 15} more, all <first.last>@${domain}`);
console.log('\nOne-time passkey links, valid one hour (sign in as an employee):');
for (const name of ['Camille Roux', 'Karim Haddad', 'Sofia Lambert']) {
  const link = execFileSync(process.execPath, ['dist/cli.js', 'enrol', ctx.accounts.get(name), 'invite'], {
    cwd: state.cli.cwd,
    env: { ...process.env, ...state.cli.env },
    encoding: 'utf8',
  })
    .trim()
    .match(/https?:\/\/\S+/)?.[0];
  console.log(`  ${name}: ${link ?? 'ID printed no link'}`);
}

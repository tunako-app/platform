# Tunako end-to-end tests

Cross-app tests of the eight apps: ID, People, Drive, Home (phase 1), Chat, Tasks, Mail and Notes (phase 2), and the
hub, started from their own checkouts and driven in a real browser, in French, as people would use them. Its own
package, not a workspace of the platform.

## Run it

You need Node 22.22+, Docker, the eight apps and the hub **built** (`npm run build` in each), and the shared
stack up with the seed done:

```sh
# in the platform repository: the shared services, then the seed
npm run stack:services && npm run seed      # PostgreSQL :5132, NATS :5122, OpenFGA :5180, Meilisearch :5177
# Run the seed again after every change of stack/openfga/model.json: a store seeded before phase 2 has no `space`,
# `page` or call types, and Notes refuses to start on it.
# in ../drive (once): its object store, SeaweedFS on :5133
npm run dev:env && docker compose --env-file .env.dev -f compose.dev.yaml up -d --wait
# in ../chat (once): LiveKit, the call engine, on :5134 (media 5135/tcp and 5136/udp)
npm run dev:env && docker compose -f compose.dev.yaml up -d
# in ../mail (once): Stalwart, the mail server, on :5190 (SMTP :5125); the last command sets it up and restarts it
npm run dev:env && docker compose --env-file .env.dev -f compose.dev.yaml up -d && npm run dev:stalwart
# in platform/e2e
npm install
npm test                                    # up, the whole suite, down
```

`up` says which engine is missing, with the command to start it, before it makes anything: it does not guess. The
secrets of the two engines are the ones each app's `npm run dev:env` wrote to its own `.env.dev` (LiveKit's key pair
for Chat, Stalwart's administrator password for Mail); `up` reads them from there, nothing is stored in `e2e/`.

The browser is `PW_CHROMIUM_PATH` (default `/opt/pw-browsers/chromium`); `playwright install` is never run.

| Command | What it does |
| --- | --- |
| `npm test [-- <playwright args>]` | `up`, then Playwright, then `down`; the exit code is Playwright's |
| `npm run up` | starts the hub and the eight apps for a **new organisation** and prints where each log is |
| `npm run down` | stops what `up` started (by pid), drops the run's databases and its NATS stream, and removes the run's domain, mailboxes and lists from Stalwart |
| `npm run lint` / `npm run typecheck` | Biome and `tsc` over this folder |

`up` expects the apps where the platform README puts them: `../id`, `../people`, `../drive`, `../home`, `../chat`,
`../tasks`, `../mail`, `../notes` next to the platform repository and `services/hub` inside it. Override with
`ID_DIR`, `PEOPLE_DIR`, `DRIVE_DIR`, `HOME_DIR`, `CHAT_DIR`, `TASKS_DIR`, `MAIL_DIR`, `NOTES_DIR`, `HUB_DIR`.
`E2E_PG_URL` and `NATS_URL` point at another PostgreSQL or NATS, `LIVEKIT_HEALTH_URL` and `STALWART_URL` at other engines.

### What a run is

Every `up` makes a **fresh organisation**: a new slug (`e2e<run>`), one new database per service, its own
JetStream stream and subject prefix, so nothing from an earlier run is visible and nothing is left behind.
Every service gets the same `TUNAKO_APPS=id,home,people,drive,chat,tasks,mail,notes`, `OIDC_ISSUER=http://localhost:5100`
and `OIDC_JWKS_URL=http://localhost:5100/jwks`. The only account made outside People is the ID admin, created with
`bootstrap-admin` (its one-time passkey link is kept in `.run/state.json`); everything else is made through People.
Logs are in `.run/logs/<app>.log`.

Three things `up` does for the phase 2 apps, and why:

- **The mail domain.** Mail makes a mailbox only on a domain ID owns and has verified, and ID verifies by a DNS record
  a test cannot publish. `up` writes `<org>.test` as verified in the run's own ID database (the one shortcut), then
  turns mail on for it, as primary, through Mail's own admin API with the administrator's token. Every mailbox of the
  run is on that domain, so a mail between two people really goes through Stalwart.
- **Chat listens on every interface** (`HOST=0.0.0.0`): LiveKit runs in a container and calls Chat back on the host's
  address to say who joined a call.
- **Shorter timers in Notes**: a page is written back 0.3 s after the last keystroke instead of 2 s, and
  `page.updated` (what feeds the search) is published every 2 s instead of every minute.

**Run the suite once per `up`.** The tests build on one organisation (the employee's e-mail, the admin's one-time
link), so a second `npx playwright test` on the same stack fails. Use `npm test`, which restarts everything.

Ports are the apps' defaults (ID 5100, Chat 5101, Tasks 5102, Drive 5103, hub 5104, Mail 5105, Notes 5109, Home 5111,
People 5113) and must be free.

## Demo data

`npm run up && npm run demo` fills the run's organisation with a fake company, Delcourt Atelier
(`delcourt-atelier.fr`), so the apps are not empty. It is for looking at the apps, not for the tests: do not run
it before `npm test`, the journey expects a fresh organisation.

```sh
npm run demo                      # 12 people in 4 teams (--size petite)
npm run demo -- --size moyenne    # 60 people, 8 teams, two levels of managers
npm run demo -- --size 250        # any number of at least 12; grande = 250 (10 teams)
```

What it creates, only through the apps' HTTP APIs (events, rights and search are made by the normal code):

- **People**: teams with leads; 12 named employees (Camille Roux, Thomas Girard, Sofia Lambert, Karim Haddad,
  Marion Petit, ...) with managers, job titles and start dates; the rest generated from fixed name lists, with
  no random source, so a size always gives the same people. Every arrival is validated, so ID makes the accounts
  and Drive the personal spaces and team spaces from the events (the script waits for them, 2 minutes at most).
- **Leave**: the generic leave types, and requests: about one person in four at large sizes, some still
  pending in the manager's to-do, the others approved.
- **Drive**: folders and small files (text, CSV, PDF, PNG) in the team spaces and personal spaces, in
  proportion to the headcount, and shares between people, so "Partagés avec moi" and Home's search show something.

It takes about 10 s at 12 people, 15 s at 60 and 40 s at 250. Each step is "find, else create": a second run on the same
organisation says `already seeded` and changes nothing. The end of the output lists the accounts and prints three
one-time passkey links (ID's `enrol <user> invite`) to sign in as an employee. Tokens come from ID's
`token <user>` command, which only works with `ID_SEED_DEMO=1` (the script sets it for its own calls).

## What each test proves

`tests/1-journey.spec.ts` (phase 1) and `tests/4-phase2.spec.ts` (phase 2) are each one story in order; each test checks
what a person sees, plus one API call where the screen cannot show it. Nothing is kept in memory between tests: each
person's cookies, local storage, IndexedDB (the end to end keys of Chat) and passkeys are saved to `.run/people/` (the
passkeys are exported from the virtual authenticator over CDP), so a failing test does not stop the next ones.

### Phase 1 (`1-journey.spec.ts`, `3-session-revocation.spec.ts`)

| Test | Proves | API check |
| --- | --- | --- |
| Admin signs in to Home with a passkey | The ID invitation link creates a passkey (virtual WebAuthn authenticator), a later sign-in with it opens Home | The token says who: `sub`, `role: admin`, `org`, `iss` |
| Single sign-on, People / ID / Drive | Opening each app after Home needs no new sign-in | People's API accepts People's own token |
| Admin creates an employee and validates the arrival | The arrival board shows the six apps that take part done ("6 applis sur 6 prêtes") | People lists the employee |
| The account appears in ID | The user list shows the account, active, source People, in the team's group | |
| Employee registers a passkey and lands in Home | The link from ID's CLI (`enrol`) works once and the new person reaches Home | Token `sub` and `role: member` |
| Drive made the personal space | "Mon Drive" with its "Bienvenue" folder exists for the new person | `/api/spaces` holds a personal space owned by her |
| Employee uploads a file and shares it with the admin | Upload, then the share window lists the admin as reader | `/api/files` holds the file |
| Admin sees it in "Partagés avec moi" and Home search | The share reaches the admin; the hub finds the file's content card | The hub returns one hit |
| A third person cannot find it | A new colleague gets "0 résultat" for the same words | The hub returns `[]` |
| Leave request, "À faire", approval | The employee's request shows up in the admin's Home list (a person with no manager is routed to the admin), approving there makes People say "Approuvé" | People's leave API says `approved` |
| Home's admin console | 8 apps on out of 16, ID and Home "Toujours active", Docs/Expenses/Sign need Drive and are off, the Drive disable preview names Mail, which needs Drive and runs | `/api/admin/apps` lists the eight; a member gets 403 |
| Immediate departure | People's departure board shows ID's report (done) and Drive's (error: no successor named, the person has no manager) | |
| Account disabled and person refused | ID lists the account as left; her next visit to Drive ends on ID's sign-in and her own passkey is refused | ID `/api/me` answers 401 ("not active" or "token revoked") |
| Departed person's token refused | | Drive, People and the hub answer 401 to the token |
| Revoked session (`3-session-revocation.spec.ts`) | Two sessions of one person (Chrome and Firefox devices); one is revoked from "Mon compte" > "Sécurité" | Drive and People answer 401 to the revoked token within 10 s, 200 to the other |

### Phase 2 (`4-phase2.spec.ts`)

The cast: **Alice** (admin), **Marc** (manager of the team Ventes), **Nora** (his employee, the one who arrives, works
and leaves), **Hugo** (another team, Compta, who must see nothing of Ventes).

| Test | Proves | Other check |
| --- | --- | --- |
| The admin creates the teams | People makes Ventes and Compta | |
| The admin makes #ventes and sets it as the team's default channel | Chat's admin screens, the team id being ID's group id | `/api/admin/default-channels` |
| The admin validates three arrivals | Marc, Nora (manager Marc) and Hugo: the arrival board shows ID, Mail, Chat, Drive, Notes and Tasks done | |
| Mail made the mailbox | Mail's admin screen shows the new box on the run's domain | the bus holds `mail.mailbox.provisioned` with each address |
| The three employees register a passkey | | |
| Chat: Nora is in #ventes | The default channel, and the welcome in the "Tunako" channel | `/api/channels` |
| Tasks: the arrival project | "Arrivée Nora Lemaire", made from the template, owned by Marc, whose own tasks are in his "Mes tâches" | 11 tasks in the project |
| Notes: the personal space and the welcome page | "Mes notes" is private to Nora; the page "Bienvenue : Arrivée Nora Lemaire" of the company space has one checkbox line per task | the page's Markdown holds the 11 task URNs |
| People's board carries each app's report | | |
| Marc mentions Nora in #ventes | The message, with the mention | |
| Nora is told in Home, turns it into a task | "Pour vous" says "Marc Dubois vous a mentionné"; "Transformer en tâche" makes a thread reply with the task's card | the hub's inbox holds a `mention` |
| The task is in "Mes tâches" with the source Chat; finishing it updates the channel live | Two browsers: Marc's thread and Nora's card follow Nora's click in Tasks without a reload | `/api/my/tasks` |
| A direct message, end to end encrypted: both enrol a device | Each browser makes its keys; the recovery key is shown | `/api/e2ee/devices` |
| Marc writes to Nora; Nora reads it | The message arrives and decrypts on her device; Home's "Pour vous" says "nouveau message chiffré" and never shows the text | **no table of Chat's database holds the text**, as text or as bytes; the hub inbox holds a `message` |
| A call in a channel | Marc starts it, Nora joins (the browsers have a fake camera and microphone), both screens say "Participants (2)", Marc ends it and the summary "Appel terminé · 1 min" with both names is in the channel | `chat.call.ended` on the bus names both |
| Marc puts a quote in his Drive, writes to Nora and attaches it | The mail reaches Nora through Stalwart with a Drive link in it | |
| Nora opens the attachment, makes a task of the mail | The link opens the file in Drive (Mail shared it as a reader), "Créer une tâche" puts the task in "Mes tâches" with the source Mail | `/api/files` of Drive lists the file for her |
| Marc creates an event with a Chat call room | Mail's agenda: the invitation of Nora and the room | |
| Marc makes the meeting note from the event | Notes: the note takes the event's title and invitees, in the team space | |
| Marc writes an action in the note and validates it | Notes proposes "Nora Lemaire doit ... avant le ..." with her and the date; "Envoyer vers Tasks" | the line of the note carries the task's URN |
| The task is Nora's with the source Notes and its due date is in her Mail agenda | "Échéance : ..." in the calendar "Mes tâches" | |
| The admin restricts the space Ventes | The switch "Espace restreint": invisible outside the team, the admin included | `/api/spaces` no longer lists it for her |
| Nora finds the Notes page and the Chat message | Home's search: one hit in Notes, one in Chat (a private channel) for the same word | the hub returns `chat` and `notes` |
| Hugo finds nothing | "0 résultat" | the hub returns `[]` |
| Nora's "À faire" | A group Tasks (a task due today) and a group Mail (the invitation waiting, answered from Home with "Accepter") | Home's `/api/todo` |
| The admin records Nora's departure | People's departure checklist: ID, Mail, Chat, Drive and Tasks done, no error (the manager is the default successor) | People's board holds Notes too |
| Tasks: her open tasks are Marc's now | Three tasks in his "Mes tâches"; Home's "Pour vous" has them as assigned by the system | `tasks.handover.completed` and `task.assigned` with reason `departure` |
| Mail: her mailbox is redirected to Marc | A mail Hugo writes to Nora's address lands in Marc's inbox; Mail's "Départs" screen shows the redirection | |
| Notes: her personal space is archived and Marc can read it | | `/api/spaces` as Marc, `notes.lifecycle.reported` |

### Accessibility (`2-accessibility.spec.ts`)

Runs axe (`@axe-core/playwright`) on the main screen of Home, People, Drive and ID (`/account/security`), on ID's sign-in
page, and on two screens of each phase 2 app (Chat: the conversations and the channel directory; Tasks: "Mes tâches"
and "Projets"; Mail: the inbox and the agenda; Notes: the home and the spaces), and fails on any serious or critical
violation. The phase 1 screens are seen by an administrator, the phase 2 ones by an employee made for the file
(an administrator has no mailbox).

## Known bugs

None open in the apps the suite found: what it found was fixed where it lived (see the list of fixes below). The two
bugs the first version of this suite reported on purpose are fixed and their tests pass: Drive's blank page on the
first visit after single sign-on ("Drive opens without a new sign-in", `open()` no longer reloads), and a departed
person's token still accepted by Drive, People and the hub ("Drive, People and the hub refuse the access token of a
person who left", now `401` from each: the kit's guard refuses disabled users and revoked sessions).

What the phase 2 run found, and where it was fixed:

- People, ID, Drive and Home pinned `@tunako/contracts` 2026.12.3: People dropped every report of Mail, Chat, Notes and
  Tasks as "unknown event type" and every arrival stayed "En attente". Bumped to 2026.12.4 (with the other `@tunako/*`).
- Notes made no personal space on an arrival: People validates before ID makes the account, so `employee.joined` has no
  user. Notes now also follows `id.user.created`.
- Tasks announced the arrival project after its tasks, so Notes' "Bienvenue" page was empty. `project.created` now
  comes first.
- People's default successors (the manager) did not include `notes`: Marc could not read Nora's archived space.
- The hub did not index Notes pages, did not raise an item for a task handed over or for an encrypted message. It does
  now (`services/hub`, with tests), and Home shows the new `message` item.

Two things the suite saw and did not change, not being in the way of a step: the task made from a Chat message is titled
with the raw text, mention markup included (`<@nora-lemaire> ...`); and Mail's "Départs" screen shows ID ids, not names.
People's departure checklist has no line for Notes (its report reaches the board's API and the table above, not the
page).

One expectation that is not a bug: Home's cascade preview counts only apps that run. With the eight apps, disabling
Drive takes Mail with it ("1 appli requiert Drive"); Docs, Expenses and Sign are off and show "Requiert Drive" and
"Inactive".

## What is not covered

- Docs, Expenses, Sign, CRM, Forms, Vault, Devices, AI: not started; `TUNAKO_APPS` is fixed to the eight.
- One browser (Chromium), one viewport, French only, a virtual authenticator (no real device, no cross-device or
  security-key flow, no password or TOTP sign-in, no recovery codes).
- Not tested in phase 1: scheduled departures and arrivals in the future, guests, imports (Entra, CSV), SCIM, SAML,
  external share links, deposit links, versions, trash, quotas, OCR, antivirus (Drive marks every file `skipped`),
  notifications and web push, the privacy queue, backups, the audit journal, the phone layout (below 640 px), the bar's
  app switcher.
- Not tested in phase 2: DNS verification of the mail domain (written as verified by `up`), mail from or to the
  Internet, DKIM/SPF/DMARC, CalDAV and CardDAV clients, booking pages, the Exchange migration; Chat's guests and
  external call links, the Teams import, the recovery key in use on a second device, group chats of three or more, files
  in channels; a call's media quality (the fake camera proves the transport, not the picture); Notes' live co-editing
  by two people, versions and comments, export; Tasks' views (board, calendar), recurrence, templates screens, the
  reminders and the daily jobs.
- The departure of Nora is immediate: a scheduled one (Tasks, Notes and Mail wait for the day) is not played.
- The Mail redirection is seen through one mail written inside the organisation; the archive of the mailbox in Drive
  after 60 or 90 days is not played.
- The leave test uses a leave type from People's generic rules, one working day, no balance or accrual.
- Search timing: the tests wait up to 45 s (Drive) and 60 s (Notes, Chat) for an object to reach the index; a slower
  machine may need more.
- The OIDC issuer is `localhost`, over HTTP, which browsers treat as a secure context for WebAuthn: not a TLS or
  reverse-proxy test.
- The axe pass covers two screens per phase 2 app, one per phase 1 app, not every route or every state (dialogs,
  errors, empty lists, an open call).

# Tunako end-to-end tests

Cross-app tests of the twelve apps: ID, People, Drive, Home (phase 1), Chat, Tasks, Mail and Notes (phase 2), CRM, Docs,
Sign and Expenses (phase 3), and the hub, started from their own checkouts and driven in a real browser, in French, as
people would use them. Its own package, not a workspace of the platform.

## Run it

You need Node 22.22+, Docker, the twelve apps and the hub **built** (`npm run build` in each), Tesseract, and the
shared stack up with the seed done:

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
# in ../docs (once): Collabora Online, the editing engine, on :5140
npm run dev:engine
# in ../sign (once): the sealer (pyHanko), on :5150, a Python venv the first time
python3 -m venv sealer/.venv && sealer/.venv/bin/pip install -r sealer/requirements.txt
npm run dev:env && npm run dev:sealer &
# Tesseract, which Drive reads receipts with (Expenses' photo path): apt-get install tesseract-ocr tesseract-ocr-fra
# in platform/e2e
npm install
npm test                                    # up, the whole suite, down
```

`up` says which engine is missing (LiveKit, Stalwart, Collabora, the sealer, Tesseract), with the command to start it,
before it makes anything: it does not guess. The secrets of the engines are the ones each app's `npm run dev:env` wrote to
its own `.env.dev` (LiveKit's key pair for Chat, Stalwart's administrator password for Mail, the Collabora console
password for Docs, Sign's secret key and sealer token); `up` reads them from there, nothing is stored in `e2e/`.
Collabora needs `host.docker.internal` to reach the host (`docker-compose` adds it) and Docs listens on every interface.

The browser is `PW_CHROMIUM_PATH` (default `/opt/pw-browsers/chromium`); `playwright install` is never run.

| Command | What it does |
| --- | --- |
| `npm test [-- <playwright args>]` | `up`, then Playwright, then `down`; the exit code is Playwright's |
| `npm run up` | starts the hub, the twelve apps and the two fakes for a **new organisation** and prints where each log is |
| `npm run down` | stops what `up` started (by pid), drops the run's databases and its NATS stream, and removes the run's domain, mailboxes and lists from Stalwart |
| `npm run lint` / `npm run typecheck` | Biome and `tsc` over this folder |

`up` expects the apps where the platform README puts them: `../id`, `../people`, `../drive`, `../home`, `../chat`,
`../tasks`, `../mail`, `../notes`, `../crm`, `../docs`, `../sign`, `../expenses` next to the platform repository and
`services/hub` inside it. Override with `ID_DIR`, `PEOPLE_DIR`, `DRIVE_DIR`, `HOME_DIR`, `CHAT_DIR`, `TASKS_DIR`,
`MAIL_DIR`, `NOTES_DIR`, `CRM_DIR`, `DOCS_DIR`, `SIGN_DIR`, `EXPENSES_DIR`, `HUB_DIR`. `E2E_PG_URL` and `NATS_URL` point
at another PostgreSQL or NATS, `LIVEKIT_HEALTH_URL`, `STALWART_URL`, `COLLABORA_URL` and `SEALER_URL` at other engines.

### Run it against the suite stack (the images)

The same tests can run against the containers of the platform's suite (`npm run suite:up` in the platform repository),
which proves the published images and the stack, not the checkouts. Needs Docker and the images (`TUNAKO_VERSION=<tag>`),
and Node; no checkout of the apps is built or run (only `sign/sealer/validate.py` is read from `../sign` to check a
signed PDF).

| Command | What it does |
| --- | --- |
| `npm run test:suite [-- <playwright args>]` | `up:suite`, the whole Playwright suite, `down:suite` |
| `npm run up:suite` | runs `scripts/suite.mjs up` on the compose project `tunako-e2e` with `compose.e2e.yaml`, then the test shortcuts |
| `npm run down:suite` | stops the fakes and removes the containers **and volumes** of `tunako-e2e` |

It has a project and a secrets file of its own (`.run/suite.env`), so an installation made by `suite:up` (project
`tunako-suite`) is never touched, but both publish the same ports: stop it first (`npm run suite:down`). Every `up:suite`
wipes the volumes of `tunako-e2e` (a new organisation needs new data). Every test shortcut is in this folder:
`compose.e2e.yaml` (shorter timers, jobs off, the run's NATS stream, a relay that puts the fake Invoicerr on Expenses'
own loopback, because Expenses sends its key only over https or to localhost), the verified mail domain row, the mailbox
of Expenses and the outside signer's, the fakes (listening on every interface). Node does not resolve
`<app>.tunako.localhost`, so the runner preloads `scripts/localhost-dns.cjs` for the tests' own `fetch`.

It runs on plain http: `up-suite.mjs` sets `TUNAKO_SUITE_OPEN_SERVICES=1`, which leaves `stack/compose.secure.yaml` out, because
the tests reach PostgreSQL (`:5132`), NATS (`:5122`) and Stalwart (`:5190`) on the loopback. A run over HTTPS (not done)
would need: `TUNAKO_URL_PATTERN=https://<app>.<domain>` and `TUNAKO_PROXY=caddy` passed to `suite.mjs` by `up-suite.mjs`, a
hosts entry for the 15 names on the test machine, Caddy's root (`cp caddy:/tunako-ca/root.crt`) given to the Playwright
browser (`--ignore-certificate-errors-spki-list`, or an NSS database) and to the tests' own Node (`NODE_EXTRA_CA_CERTS`),
`scripts/localhost-dns.cjs` replaced by that hosts entry, and the fakes' addresses re-checked (Expenses' relay exists
because Invoicerr is refused over plain http).

### What a run is

Every `up` makes a **fresh organisation**: a new slug (`e2e<run>`), one new database per service, its own
JetStream stream and subject prefix, so nothing from an earlier run is visible and nothing is left behind.
Every service gets the same `TUNAKO_APPS=id,home,people,drive,chat,tasks,mail,notes,crm,docs,sign,expenses`, `OIDC_ISSUER=http://localhost:5100`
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

Ports are the apps' defaults (ID 5100, Chat 5101, Tasks 5102, Drive 5103, hub 5104, Mail 5105, CRM 5106, Docs 5108,
Notes 5109, Home 5111, Expenses 5112, People 5113, Sign 5115) and must be free, as the fakes' 5160 and 5161.

What `up` does for the phase 3 apps, and why (the apps are not changed for the test, only configured):

- **Service accounts.** CRM, Docs, Sign and Expenses act for somebody else with nobody signed in (CRM makes Drive folders,
  Docs saves for the person who edits, Sign writes for an outside signer, Expenses reads a receipt that arrived later).
  Each has an ID service account owned by the admin, in a group of its own that gives it its app roles (`drive:act-as`,
  `mail:sender`, `docs:writer`), made through ID's admin API; the token comes from ID's CLI (a day's lifetime) and goes to
  the app as `CRM_SERVICE_TOKEN`, `DOCS_SERVICE_TOKEN`, `SIGN_SERVICE_TOKEN`, `EXPENSES_SERVICE_TOKEN`. CRM's account is
  an administrator of the organisation: it makes `Clients / <account>` in the company space, which a salesperson may not
  write in.
- **Collabora is reached as `localhost`.** Its `frame-ancestors` is the host name the browser asked it on, so Docs gets
  `DOCS_ENGINE_PUBLIC_URL=http://localhost:5140` (and the internal URL stays `127.0.0.1`); the engine calls back Docs'
  WOPI at `host.docker.internal:5108`.
- **WEBAUTHN_ORIGINS for ID** lists every app: a colleague's passkey step-up (Sign) is made on the page of the app, whose
  origin is not ID's.
- **The outside signer's mailbox.** Mail only makes mailboxes for People's employees, so `up` makes one in Stalwart itself
  on the run's domain for the customer who signs (`lucie.client@<org>.test`): the mails Sign sends her go through Mail and
  Stalwart like any other, and the test reads them with the server's administrator, as Mail does. Nothing in Sign is
  loosened (the code is still sent by mail, valid ten minutes). `down` removes it with the domain.
- **A shared mailbox `frais@<org>.test`** for Expenses' approval mails: Mail refuses a `from` that is not an address of the
  organisation.
- **Two fakes**, `scripts/fake-invoicerr.mjs` (the REST routes CRM and Expenses call; it keeps what it received and shows
  it at `GET /__fake/state`) and `scripts/fake-register.mjs` (the public company register), because Invoicerr and the
  register are outside the suite.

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

`tests/1-journey.spec.ts` (phase 1), `tests/4-phase2.spec.ts` (phase 2) and `tests/5-phase3.spec.ts` (phase 3) are each one story in order; each test checks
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
| Home's admin console | 12 apps on out of 16, ID and Home "Toujours active", Docs, Expenses and Sign (which need Drive) run, the Drive disable preview names Mail, Docs, Expenses and Sign, which need Drive and run | `/api/admin/apps` lists the twelve; a member gets 403 |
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

### Phase 3 (`5-phase3.spec.ts`)

One story, in order, of **Sophie** (a salesperson of the team Commercial, whose manager is **Julien**), **Paul** (Support,
another team, with a CRM seat of his own), **Clara** (accounting, role `expenses:accountant`) and **Lucie Client**, a
customer outside the organisation, with the admin to prepare things. Each test checks what a person sees, plus one API
call where the screen cannot show it.

| Test | Proves | Other check |
| --- | --- | --- |
| The admin makes the teams, gives each its roles, and validates four arrivals | Teams, the roles a group gives (ID's `app-roles`: `crm:sales`, `sign:sender`, `expenses:accountant`), four arrivals, and CRM and Expenses report on the board | |
| CRM gave Sophie a seat and Expenses a profile whose approver is Julien | The seat comes from her team's role; the approver is the manager People knows | CRM `/api/config` says `sales`; Expenses' profile says `approver` Julien, source `people` |
| People's arrival board shows the report of CRM and Expenses | Both rows say "Fait". Sign takes no part in an arrival (nothing to prepare) and Docs reports only when it has onboarding templates to copy: People does not wait for them | |
| Sophie creates the account, its contact and an opportunity with a follow-up | The three forms of CRM; the contact (the outside signer) is put on the opportunity | The opportunity's contacts |
| The next follow-up is a Tasks task with the source CRM | "Appeler <opportunité>" is in "Mes tâches" with the source CRM | `/api/my/tasks`: `source` is the opportunity, assignee Sophie |
| A meeting made in Mail with the contact as a guest shows on the opportunity timeline | Mail's event, with the contact's address as an outside guest, is on the opportunity's "Ligne de temps" (CRM reads Mail with her rights, copies nothing) | `/api/timeline` |
| A colleague of another team, with a CRM seat of his own, cannot open the account | "Ce compte n'est pas accessible", and the list is empty | 403 on the account |
| Home search finds the account for its owner only | The account is a CRM hit for Sophie, "0 résultat" for Paul (the hub indexes `crm.account.created`) | The hub returns the hit for her, `[]` for him |
| Sophie makes a quote from the template and the CRM opportunity | Docs' "Devis simple" filled from the opportunity; the file is in her Drive | Drive's folder is her personal space, `originUrn` is the opportunity |
| Sophie edits the quote in Collabora, through the Tunako frame | The real engine loads the file through `/wopi`, a typed sentence is saved: a new Drive version, in her name; leaving the document ends the session | The `.odt` read back holds the sentence and the customer's name |
| Sophie shares the quote with Julien as a commenter: he opens it read only | "Lecture seule", the session says `comment`, Drive refuses him a version | `myRole` `commenter` |
| Sophie exports the quote to PDF | The `.pdf` is in her Drive next to it | Drive says `application/pdf`, owner Sophie |
| Sophie sends the quote for signature: Lucie first, then Julien | "Envoyer pour signature" proposes the CRM contact, Sophie adds Julien in Sign's wizard (order, fields), the request is sent | Sign's request: two signers, steps 1 and 2 |
| Drive refuses a new version of the frozen PDF: 423, and Docs opens the quote read only | The frozen copy is locked in Drive; Docs locks the quote while the request is open | `locks`, the Docs session says `read`, `signature-pending` |
| Lucie opens her link in a clean browser, gets a one-time code by mail, draws her signature and signs | No account: the mail (read in Stalwart), the code, consent, the drawn mark; the PDF she signs has Sophie's sentence | |
| The request is in Julien's "À faire" in Home, and he signs with the passkey step-up | Home's list, Sign's page, the mark, ID's passkey confirmation (virtual authenticator), then the request is `signed` | Home's `/api/todo` has a `sign` item |
| The signed PDF and the proof are in Drive next to the quote, locked | `(signé).pdf`, `(preuve).pdf` and `(preuve).json` are in the folder of the quote; a new version of each is refused (423) | The `signed-evidence` locks |
| The signed PDF, downloaded from Drive, is intact and validates with the sealer's own validator | One PAdES signature, `intact` and `valid`, covering the whole file (self-signed, so not trusted) | `sign/sealer/validate.py` |
| The CRM opportunity, Docs and the hub know it is signed | The opportunity's timeline says "Devis signé", Docs says who signed | `/api/timeline` |
| The admin connects Expenses to Invoicerr (the fake one) | The connection answers and accepts the key | The fake saw the call with `x-api-key` |
| Sophie opens a draft report; photographs a receipt: Drive reads it and the form is prefilled | A generated PNG ticket is stored in `Notes de frais / Sophie Bernard / 2026-12`, read by Drive's Tesseract: amount, date and merchant are "Lu sur le reçu" | |
| Sophie adds the taxi, which she will rebill to the customer | The customer is looked up in the fake Invoicerr | |
| Sophie submits the report to Julien; the receipts are his to read | The report is `submitted` to him | |
| Sophie sends a second report, which stays waiting | | |
| Julien sees the report in "À faire" in Home, reads a receipt, and approves it in Expenses | Home's group Expenses, "À approuver", "Approuver la sélection" | Drive answers 200 to him on the receipt (Expenses opened it to its approver) |
| Clara cannot close the period while a report is still submitted | The button is off and says which report | The server refuses too (409), the period stays open |
| Clara notes that the approved report is reimbursed | Nothing is paid from Expenses, the date is noted | `reimbursed` by Clara; the bus holds `expenses.report.reimbursed` |
| The admin keeps a Comptabilité folder for the accountants | The exports are written as the accountant: the folder is the admin's to share with the accounting team | |
| Clara exports the period | `comptabilite-2026-12.csv` is in Drive, `Comptabilité / Exports / 2026-12`, with every line | The file's content |
| Clara adds the rebillable taxi to a draft invoice | The line reaches the fake Invoicerr as a draft line (the price without tax, the rate, the receipt's Drive link in the notes) | The expense carries the invoice's reference |
| Before leaving, Sophie keeps a draft expense report; the admin records her departure, immediate | CRM ("Réaffecter les comptes CRM") and Expenses ("Solder les notes de frais") are done in People's checklist | People's board: `id`, `crm` and `expenses` are `done` |
| CRM: her accounts, contacts and opportunities are Julien's now | The portfolio went to the default successor, the manager | The reassignment is journaled `departure` |
| Expenses: her draft report was submitted to Julien, with the mention "départ" | It is in Julien's "À approuver" | `expenses.report.submitted` carries `mention` `départ` |

### Accessibility (`2-accessibility.spec.ts`)

Runs axe (`@axe-core/playwright`) on the main screen of Home, People, Drive and ID (`/account/security`), on ID's sign-in
page, on two screens of each phase 2 app (Chat: the conversations and the channel directory; Tasks: "Mes tâches"
and "Projets"; Mail: the inbox and the agenda; Notes: the home and the spaces) and on the main screens of the phase 3
apps (CRM: the dashboard, the accounts and the pipeline; Docs: the home and the templates; Sign: "Mes demandes";
Expenses: "Mes dépenses", the new expense and "Mes notes"), and fails on any serious or critical violation. The phase 1
screens are seen by an administrator, the others by an employee made for the file (an administrator has no mailbox), whose
team has the roles of a CRM seller and a Sign sender.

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

What the phase 3 run found, and where it was fixed (each with a test in the app's own suite; the contract notes are in the
platform repository):

- **People** listed Sign among the apps an arrival waits for and Sign never reports one: the board stayed "En attente" and
  "n applis sur n" never completed (`ARRIVAL_APPS` no longer has `sign`). It pinned `@tunako/contracts` 2026.12.4 and dropped
  every `crm` and `expenses` report as "unknown event type" (bumped to 2026.12.5).
- **Mail** refused `GET /api/events?attendee=` over more than 400 days, so CRM's timeline (which asks three years) never
  showed a meeting: 5 years with `attendee`. Its transactional mail read the attachments as the service account, which sees
  nothing in a person's Drive (the signed PDF of Sign: 403, no result mail): as the sender when the token holds
  `drive:act-as`.
- **CRM** wrote its contact mirror in Mail's CRM address book with the person's token (Mail: 403; service account only).
  The hub did not index accounts: new events `app.tunako.crm.account.created | updated` (contract and hub, CRM publishes
  them). The pipeline board scrolled sideways without being focusable (axe).
- **Docs**: "Envoyer pour signature" disappeared ten seconds after the editor opened (the person's own editor session made
  the document "editing").
- **Sign** ignored the `sourceFileUrn` Docs sends with the PDF it froze: `request.sent` had `sourceFileUrn: null`, Docs never
  locked the quote and said nothing when it was signed. A colleague who signs could not read the frozen PDF in the sender's
  Drive (403): the sender shares it with the colleagues as a reader when the request is sent.
- **Drive** refused every share made by a service account acting for a user, so Expenses could not give the approver the
  receipts: a read share to a person is now accepted (never an unshare, a delete, another role or a team).
- **Expenses** listed the spaces with `GET /api/spaces`, which refuses `X-Tunako-Act-As` (every receipt upload was a 423
  "Drive ne répond pas"); shared the receipts as the service account, not the owner; and settled an immediate departure
  before the event's transaction had committed (the leaver waited for the hourly job).

One thing the suite does not fix, being a deployment matter: an export is written as the accountant in
`Comptabilité / Exports / <period>` of the company space, which only an administrator may write in: the admin makes the
folder and shares it with the accounting team (a test step does it).

One expectation that is not a bug: Home's cascade preview counts only apps that run. With the twelve apps, disabling Drive
takes Mail, Docs, Expenses and Sign with it.

## What is not covered

- Forms, Vault, Devices, AI: not started; `TUNAKO_APPS` is fixed to the twelve.
- Not tested in phase 3: CRM leads, CSV imports, saved views, the register lookup (the fake register is started, nothing
  calls it), the Invoicerr quote, deposit and unpaid banner of CRM (the fake only answers what Expenses needs), the Docs
  admin screens and a second person editing the same document, Collabora's comments and its own "Export as" menu (the
  export is the API call), SMS codes, the advanced and qualified signature levels, a refusal or a replacement of a
  signer, reminders and expiry, the Sign admin, the second approver's cases of Expenses (refusal, changes requested,
  caps, duplicates, foreign currencies), the receipt check line by line, the close of a period (only its refusal), the
  phone screens of Expenses.
- The reading of the toll ticket (the second report) gives 1,62 (its VAT) where the ticket says a total of 9,70: not looked into, the story does not rely on that amount.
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

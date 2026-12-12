# Tunako end-to-end tests

Cross-app tests of phase 1: ID, People, Drive, Home and the hub, started from their own checkouts and driven in a
real browser, in French, as people would use them. Its own package, not a workspace of the platform.

## Run it

You need Node 22.22+, Docker, the four apps and the hub **built** (`npm run build` in each), and the shared
stack up with the seed done:

```sh
# in the platform repository: the shared services, then the seed
npm run stack:services && npm run seed      # PostgreSQL :5132, NATS :5122, OpenFGA :5180, Meilisearch :5177
# in ../drive (once): its object store, SeaweedFS on :5133
npm run dev:env && docker compose --env-file .env.dev -f compose.dev.yaml up -d --wait
# in platform/e2e
npm install
npm test                                    # up, the whole suite, down
```

The browser is `PW_CHROMIUM_PATH` (default `/opt/pw-browsers/chromium`); `playwright install` is never run.

| Command | What it does |
| --- | --- |
| `npm test [-- <playwright args>]` | `up`, then Playwright, then `down`; the exit code is Playwright's |
| `npm run up` | starts the hub and the four apps for a **new organisation** and prints where each log is |
| `npm run down` | stops what `up` started (by pid), drops the run's databases and its NATS stream |
| `npm run lint` / `npm run typecheck` | Biome and `tsc` over this folder |

`up` expects the apps where the platform README puts them: `../id`, `../people`, `../drive`, `../home` next to the
platform repository and `services/hub` inside it. Override with `ID_DIR`, `PEOPLE_DIR`, `DRIVE_DIR`, `HOME_DIR`,
`HUB_DIR`. `E2E_PG_URL` and `NATS_URL` point at another PostgreSQL or NATS.

### What a run is

Every `up` makes a **fresh organisation**: a new slug (`e2e<run>`), one new database per service, its own
JetStream stream and subject prefix, so nothing from an earlier run is visible and nothing is left behind.
Every service gets the same `TUNAKO_APPS=id,home,people,drive`, `OIDC_ISSUER=http://localhost:5100` and
`OIDC_JWKS_URL=http://localhost:5100/jwks`. The only account made outside People is the ID admin, created with
`bootstrap-admin` (its one-time passkey link is kept in `.run/state.json`); everything else is made through People.
Logs are in `.run/logs/<app>.log`.

**Run the suite once per `up`.** The tests build on one organisation (the employee's e-mail, the admin's one-time
link), so a second `npx playwright test` on the same stack fails. Use `npm test`, which restarts everything.

Ports are the apps' defaults (5100, 5103, 5104, 5111, 5113) and must be free.

## What each test proves

`tests/1-journey.spec.ts` is one story in order; each test checks what a person sees, plus one API call where the
screen cannot show it. Nothing is kept in memory between tests: each person's cookies and passkeys are saved to
`.run/people/` (the passkeys are exported from the virtual authenticator over CDP), so a failing test does not
stop the next ones.

| Test | Proves | API check |
| --- | --- | --- |
| Admin signs in to Home with a passkey | The ID invitation link creates a passkey (virtual WebAuthn authenticator), a later sign-in with it opens Home | The token says who: `sub`, `role: admin`, `org`, `iss` |
| Single sign-on, People / ID / Drive | Opening each app after Home needs no new sign-in | People's API accepts People's own token |
| Admin creates an employee and validates the arrival | The arrival board shows ID done and Drive done | People lists the employee |
| The account appears in ID | The user list shows the account, active, source People, in the team's group | |
| Employee registers a passkey and lands in Home | The link from ID's CLI (`enrol`) works once and the new person reaches Home | Token `sub` and `role: member` |
| Drive made the personal space | "Mon Drive" with its "Bienvenue" folder exists for the new person | `/api/spaces` holds a personal space owned by her |
| Employee uploads a file and shares it with the admin | Upload, then the share window lists the admin as reader | `/api/files` holds the file |
| Admin sees it in "Partagés avec moi" and Home search | The share reaches the admin; the hub finds the file's content card | The hub returns one hit |
| A third person cannot find it | A new colleague gets "0 résultat" for the same words | The hub returns `[]` |
| Leave request, "À faire", approval | The employee's request shows up in the admin's Home list (a person with no manager is routed to the admin), approving there makes People say "Approuvé" | People's leave API says `approved` |
| Home's admin console | 4 apps on out of 16, ID and Home "Toujours active", Mail/Docs/Expenses/Sign need Drive and are off, the Drive disable preview | `/api/admin/apps` lists the four; a member gets 403 |
| Immediate departure | People's departure board shows ID's report (done) and Drive's (error: no successor named) | |
| Account disabled and person refused | ID lists the account as left; her next visit to Drive ends on ID's sign-in and her own passkey is refused | ID `/api/me` answers 401 "the account is not active" |

`tests/2-accessibility.spec.ts` runs axe (`@axe-core/playwright`) on the main screen of Home, People, Drive and ID
(`/account/security`) and on ID's sign-in page, as a signed-in admin of its own, and fails on any serious or
critical violation.

## Known bugs these tests report (they fail on purpose)

Two tests fail on the current apps. They are the evidence, not flakiness; do not skip them.

1. **Drive: the first visit after single sign-on is a blank page.** `drive/web/src/main.tsx` puts `BrowserRouter`
   around `TunakoApp`; after the OIDC callback the kit rewrites the URL with `history.replaceState`, which the
   router never sees, and `App.tsx` has no route for `/callback` ("No routes matched location /callback"). A reload
   fixes it. People and Home are not hit (a catch-all route, router inside the app). Test: "Drive opens without a
   new sign-in". The other tests reach Drive through `open()` in `tests/helpers.ts`, which reloads once.
2. **A person who left keeps access to Drive, People, Home and the hub until the access token expires (1 hour).**
   `@tunako/nest`'s guard (`platform/packages/nest/src/auth.guard.ts`) checks signature, issuer, audience and expiry
   only. ID refuses at once (`/api/me` 401) and sends the browser back to sign in because the SPAs call ID's
   `/api/users`, but the same token still gets `200` from Drive's `/api/spaces`, People's `/api/employees` and the
   hub's `/api/search` (which returns the departed person's files). Test: "Drive refuses the access token of a
   person who left".

Smaller things seen, not asserted: Drive's "Propriétaire" column and the share window's aria labels show the account
id (`camille-durand`, "Rôle de admin") rather than the name; Drive's upload panel covers the row buttons until closed
(the test closes it); People's leave to-do reads "du 2026-12-29 au 2026-12-30" (raw dates) and the generic leave types
are English in a French screen; Home's to-do shows ID's notice ("has one passkey only", "Dismiss") in English; People's
arrivals list says "Compte planifié" for an account ID already shows as active.

One expectation that is not a bug: the brief for the console test said the Drive preview lists Mail, Docs, Expenses
and Sign. Home's preview (`web/src/cascade.ts`, and its spec "only counts what is enabled") counts only apps that run,
and with `TUNAKO_APPS=id,home,people,drive` none of those four does, so it says "Aucune autre appli ne requiert
Drive". The test asserts that, and that the four rows show "Requiert Drive" and "Inactive".

## What is not covered

- Only the four phase 1 apps and the hub: no Mail, Docs, Expenses, Sign or any other app; `TUNAKO_APPS` is fixed.
- One browser (Chromium), one viewport, French only, a virtual authenticator (no real device, no cross-device or
  security-key flow, no password or TOTP sign-in, no recovery codes).
- Not tested: scheduled departures and arrivals in the future, guests, imports (Entra, CSV), SCIM, SAML, external
  share links, deposit links, versions, trash, quotas, OCR, antivirus (Drive marks every file `skipped`),
  notifications and web push, the privacy queue, backups, the audit journal, phone layouts.
- Departure checks stop at the apps' reports and ID's refusal: the successor hand-over of Drive files is not tested
  (nobody is named as successor, which is why Drive reports an error), and no mail is involved (ID sends none).
- The leave test uses a leave type from People's generic rules, one working day, no balance or accrual.
- Search timing: the test waits up to 45 s for the file to reach the index; a slower machine may need more.
- The OIDC issuer is `localhost`, over HTTP, which browsers treat as a secure context for WebAuthn: not a TLS or
  reverse-proxy test.
- The axe pass covers one screen per app, not every route or every state (dialogs, errors, empty lists).

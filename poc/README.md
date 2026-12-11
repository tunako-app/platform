# Tunako POC

A runnable proof of concept of how Tunako apps talk to each other: one sign-in, cards that render an
object from any app, events between apps, a unified search and a "Linked" panel on every object. Not a
product: small, and every shortcut is listed in [What this POC does not do](#what-this-poc-does-not-do).

## Run it locally

Prerequisites: Node 22.12 or later, Docker with the compose plugin.

```bash
npm install
npm run infra:up      # nats, openfga, meilisearch, postgres (127.0.0.1 only)
npm run seed          # OpenFGA store + model + base tuples, Meilisearch index settings (idempotent)
npm run build         # contracts, kit, then the five apps (Nest builds + Vite builds of the three SPAs)
npm run start         # id, chat, tasks, drive, hub with prefixed logs; Ctrl-C stops them all
```

Open <http://localhost:4101> (Chat). You are sent to Tunako ID; sign in as `alice` / `demo`. Then open
<http://localhost:4102> (Tasks) and <http://localhost:4103> (Drive): no second sign-in (single sign-on).

`npm run start` needs no `.env`: every setting has a localhost default. A service waits for Postgres,
NATS and the OpenFGA store at boot, so the order of `seed` and `start` does not matter much.

```bash
node scripts/token.mjs alice      # prints an access token (real authorization code + PKCE flow, no browser)
curl -H "Authorization: Bearer $(node scripts/token.mjs bob)" localhost:4100/api/users
npm test                          # vitest in every workspace (kit tests need the infra up)
npx biome ci .                    # lint + format check (npm run lint)
npm run infra:down                # stop the infra (everything is in memory, so state is lost)
```

### Ports

| Service | Port | Notes |
| --- | --- | --- |
| id | 4100 | issuer `http://localhost:4100` |
| chat | 4101 | API under `/api`, SPA at `/` |
| tasks | 4102 | same |
| drive | 4103 | same |
| hub | 4104 | API only |
| postgres | 4132 | databases `chat`, `tasks`, `drive`, `hub`, `id`; trust auth |
| nats | 4122 | JetStream; monitoring on 4182 |
| openfga | 4180 | HTTP API, in-memory datastore |
| meilisearch | 4177 | no master key |

### Demo users

Organization `acme`. Password `demo` for all three (demo only, never reuse this anywhere).

| User | Name | Notes |
| --- | --- | --- |
| `alice` | Alice Martin | member of `#general` and `#direction` |
| `bob` | Bob Durand | member of `#general` and `#direction` |
| `carol` | Carol Petit | member of `#general` only |

### The demo script (the four journeys)

The four apps are built on top of this foundation; this is what they demonstrate once they are in.

1. **Message to task.** In Chat, as Alice, post a message, click "Create task" on it. Tasks gets a task
   whose source is the message URN and shows it as a live card. Complete the task (in Tasks, as Bob):
   Chat receives `app.tunako.tasks.task.completed` and posts a system message under the original message,
   carrying the task card.
2. **Drive file in Chat.** In Drive, create a file as Alice and share it with Bob, then "Copy link". Paste
   the link in a Chat message: it renders a card fetched from Drive. Sign in as Carol: the same message
   shows a "Restricted" card (no title, no preview).
3. **Unified search.** Type in the search box of the Tunako bar. Carol never finds the file only Alice and
   Bob may see, nor a message of `#direction`.
4. **Links of an object.** A task, a file and a message show a "Linked" panel: everything that cites it and
   everything it cites, filtered by OpenFGA, each end rendered as a card from its owning app.

## Architecture in a few lines

- **Tunako ID** (`apps/id`) is a node-oidc-provider. Apps are public clients doing code + PKCE with
  `oidc-client-ts`; every app asks for the same resource `urn:tunako:poc:api`, so access tokens are
  RS256 JWTs (`iss` http://localhost:4100, `aud` urn:tunako:poc:api, claims `sub`, `org`, `name`). The ID
  session cookie is what makes sign-in single.
- **Every service is a NestJS app on the same kit** (`kit/server`, `@tunako-poc/server`): the global
  `AuthGuard` (JWKS from `OIDC_JWKS_URL`, `iss` and `aud` checked), `Db` + SQL migrations, a
  transactional **outbox** and a durable **consumer with an inbox**, `Fga` (OpenFGA), the card endpoint,
  `/config.json`, CORS between the apps and static serving of the SPA.
- **Cards.** Each app answers `GET /api/refs/describe?urn=` for its own URNs after an OpenFGA check:
  200 card, 403 `{urn, restricted: true}`, 404 `{urn, missing: true}`. The browser calls the owning app
  directly with the user's token (`RefCard` in `kit/web`). URN: `urn:tunako:<org>:<app>:<type>:<id>`.
- **Events.** A service writes the event into its own `outbox` table in the same transaction as the
  change; the relay publishes it to JetStream (stream `TUNAKO`, subjects `tunako.>`) with
  `Nats-Msg-Id = event id`. Consumers are durable with explicit ack; the `inbox` table (keyed by consumer
  and event id) makes a redelivery a no-op. Events are CloudEvents 1.0 JSON, validated with Ajv on publish
  and on consume. Every `data` carries `refs`, the URNs it cites.
- **Hub** (`apps/hub`) consumes everything: it records `refs` as edges (links) and indexes objects in
  Meilisearch (search). Both answers are filtered through OpenFGA for the current user.
- **Authorization** is one OpenFGA model (`infra/openfga/model.fga`). Owning apps write object tuples
  right after their DB commit; `scripts/seed.mjs` writes the organization and channel tuples.

### Layout

```
contracts/     @tunako-poc/contracts: JSON Schemas (events/), asyncapi.yaml, openapi/*.yaml, generated TS
               types and Ajv validators (validateEvent), URN helpers
kit/server/    @tunako-poc/server: the Nest kit (will become packages/nest)
kit/web/       @tunako-poc/web: TunakoApp, TunakoBar, RefCard, LinksPanel, CreateTaskButton, Recif styles
apps/id/       Tunako ID (plain Node ESM)
apps/{chat,tasks,drive}/   Nest API in src/, React SPA in web/, SQL in migrations/
apps/hub/      Nest, API only
infra/         postgres init.sql, openfga model (.fga and .json)
scripts/       token.mjs, seed.mjs, start.mjs
e2e/           Playwright
compose.yaml   infra by default; the five services under the profile `apps`
```

### Configuration (all optional)

`PORT`, `HOST` (default 127.0.0.1), `DATABASE_URL` (default `postgres://postgres@127.0.0.1:4132/<app>`),
`NATS_URL`, `OPENFGA_URL`, `OPENFGA_STORE_NAME`, `MEILI_URL`, `OIDC_ISSUER` (public, checked against
`iss`), `OIDC_JWKS_URL` (internal, where keys are fetched), `OIDC_RESOURCE`, `APP_URL_ID|CHAT|TASKS|DRIVE|HUB`
(browser-facing URLs, served to the SPAs by `/config.json`), `TUNAKO_ORG`, `WEB_DIR`.

### Running the services in containers

```bash
docker compose --profile apps up -d --build
```

One multi-stage `Dockerfile` (`node:24-alpine`, build arg `APP`) serves the five services; inside compose
they reach the infra and each other by service name, while the URLs the browser sees stay on
`localhost:41xx`. Run `npm run seed` from the host afterwards. **This path is not verified**: only
`docker compose config` was checked, the image was never built in the authoring sandbox.

## What this POC does not do

Every shortcut, so nobody mistakes this for a design:

- **Identity is in memory.** Signing keys and cookie keys are generated at boot: restarting Tunako ID signs
  everyone out and invalidates every token. Users are hard-coded, with the shared password `demo`.
  No registration, MFA, password reset, consent screen, refresh tokens or token revocation. Access
  tokens last one hour; an expired one sends the SPA through sign-in again.
- **One audience for every app** (`urn:tunako:poc:api`). A token for one app is valid on all of them. Real
  deployments need one audience (or exchanged token) per app.
- **Browser-to-app calls with the user's token.** Cross-app calls (Create task, cards, links, search) are
  made by the browser, with CORS opened for the five app origins. No service-to-service identity.
- **No secret hygiene because there is no secret.** NATS, Meilisearch (no master key), Postgres (trust) and
  OpenFGA have no authentication, no TLS anywhere; everything is bound to 127.0.0.1.
- **OpenFGA uses its in-memory datastore.** Restarting it loses every tuple while Postgres still has the
  rows: run `npm run infra:down` and `up` together, then `npm run seed`. Object tuples are written
  **outside** the DB transaction, right after the commit (production: through the outbox), so a crash in
  between leaves an object without its tuple.
- **Plenty of OpenFGA calls.** Search and links check hits one by one (10 in flight); no caching, no
  `ListObjects` shortcut, no contextual tuples. Fine for a demo, not for volume.
- **The outbox is polled** (every 250 ms) and ordered by insert sequence, not commit order. Neither
  `outbox` nor `inbox` is ever purged. JetStream dedupe only covers its default two-minute window; the
  inbox is the real guard. One `TUNAKO` stream, default retention, a single replica, no event versioning,
  no dead-letter queue (an invalid event is logged and dropped, a failing handler retries 10 times).
- **No realtime push.** Chat polls its messages every 1.5 s; links and search results refresh by polling.
- **Files live in Postgres** (`bytea`), text only in the UI, tiny. Production would use object storage.
  Indexed `textContent` is the first 4096 characters.
- **One organization (`acme`).** The org is carried in URNs and tokens but isolation across organizations
  is not implemented or tested.
- **Search is naive.** One Meilisearch index, no typo tuning, no reindex tool (a fresh durable consumer
  replays the stream, which is the rebuild), no per-field permissions beyond the OpenFGA filter after the
  search (so a page can be shorter than 20 when hits are filtered out).
- **No accessibility audit, no dark theme, no i18n, no mobile layout.** Light theme only; basic
  labels and focus styles are there.
- **The kit is a workspace, not a published package.** `kit/server` and `kit/web` are meant to become
  `packages/nest` and `packages/react` + `packages/ui`.
- **The container image is unverified**, see above.

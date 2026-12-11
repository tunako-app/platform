# Tunako POC

A runnable proof of concept of how Tunako apps talk to each other. Not a product: small, and every
shortcut is listed in [What this POC does not do](#what-this-poc-does-not-do).

## What it proves

- **Single sign-on.** Sign in once on Tunako ID (OIDC, code + PKCE) and Chat, Tasks and Drive open without a second login.
- **Journey 1, message to task.** "Create task" (in the **...** menu) on a Chat message creates a Tasks task whose source is the message; completing it makes Chat post "<name> completed a task" under the message, with the task card.
- **Journey 2, Drive file in Chat.** A pasted Drive link renders a card fetched from Drive; a reader without access gets a "Restricted" card with no title and no preview.
- **Journey 3, unified search.** The shared bar searches messages, tasks and files through the hub; every hit is filtered through OpenFGA for the current user.
- **Journey 4, links.** Every event carries the URNs it cites; the hub records them as edges and any object shows a "Linked" panel of cards, filtered by OpenFGA.
- **Round 2, Chat as a front door.** A pasted link is a chip (never raw text) above its card; `#` cites any object, `@` mentions a person, `/task` creates a task, the paperclip attaches a Drive file, and the bar's **For you** lists what mentions or is assigned to you.

## Run it

Prerequisites: Node 22.12 or later, Docker with the compose plugin, and for the browser tests a Chromium
(see [Tests](#tests)).

```bash
npm ci                # one install for every workspace (there is a single lockfile at poc/)
npm run infra:up      # nats, openfga, meilisearch, postgres (127.0.0.1 only)
npm run seed          # OpenFGA store + model + base tuples, Meilisearch index settings (idempotent)
npm run build         # contracts, kit, then the five apps (Nest builds + Vite builds of the three SPAs)
npm run start         # id, chat, tasks, drive, hub with prefixed logs; Ctrl-C stops them all
```

Open <http://localhost:4101> (Chat), sign in, then open <http://localhost:4102> (Tasks) and
<http://localhost:4103> (Drive) in the same browser: no second sign-in. `npm run start` needs no `.env`;
every setting has a localhost default. Services wait for Postgres, NATS and the OpenFGA store at boot.

### Demo users

Organization `acme`. Password `demo` for all three (demo only, never reuse it anywhere).

| User | Name | Notes |
| --- | --- | --- |
| `alice` | Alice Martin | member of `#general` and `#direction` |
| `bob` | Bob Durand | member of `#general` and `#direction` |
| `carol` | Carol Petit | member of `#general` only |

To be several people at once, use one browser profile or private window per user: the sign-in lives in
the Tunako ID cookie.

### Ports

| Service | Port | Notes |
| --- | --- | --- |
| id | 4100 | issuer `http://localhost:4100` |
| chat | 4101 | API under `/api`, SPA at `/` |
| tasks | 4102 | same |
| drive | 4103 | same |
| hub | 4104 | API only (links and search) |
| postgres | 4132 | databases `chat`, `tasks`, `drive`, `hub`, `id`; trust auth |
| nats | 4122 | JetStream; monitoring on 4182 |
| openfga | 4180 | HTTP API, in-memory datastore |
| meilisearch | 4177 | no master key |

### Tests

```bash
npm test              # vitest in every workspace (the kit and app tests need the infra up)
npm run lint          # biome ci .
npm run e2e           # Playwright: SSO, the four journeys, an axe accessibility pass
```

`npm run e2e` needs the whole stack running (infra, seed, `npm run start`) and a Chromium. Never run
`playwright install` here: point `PW_CHROMIUM_PATH` at an existing browser binary instead, for example
`PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run e2e`. Without it Playwright uses its own cache.

Each test run is independent of the data already stored: every message, task title and file name carries a
fresh run id, and every assertion targets objects by their URN. One browser context per user (alice, bob,
carol), each signed in through the real Tunako ID login form. The a11y spec fails on serious or critical
axe violations on Chat, Tasks, Drive and the ID login page.

The README screenshots are produced by a script that drives the same UI: `npm run screenshots -w @tunako-poc/e2e`
(also needs `PW_CHROMIUM_PATH`); it writes `docs/*.png` at a device scale factor of 2.

More handy commands:

```bash
node scripts/token.mjs alice      # prints an access token (real code + PKCE flow, no browser)
curl -H "Authorization: Bearer $(node scripts/token.mjs bob)" localhost:4100/api/users
npm run infra:down                # stop the infra (everything is in memory, so state is lost)
```

## Demo script

Use three private windows (or profiles): Alice, Bob, Carol. Sign in at <http://localhost:4101> in each.

### Journey 1: message to task

1. Alice, in Chat `#general`, posts "Prepare the quarterly report" and opens the **...** menu on her message and clicks **Create task**. A task card appears under it.
2. Bob opens Tasks (<http://localhost:4102>), selects the task. Its **Source** card shows Alice's message. He ticks the task.
3. Back in Alice's Chat, within a couple of seconds, under her message: "Bob Durand completed a task" with the task card (state `done`).

![Journey 1](docs/journey-1-message-to-task.png)

### Journey 2: Drive file in Chat

1. Alice, in Drive (<http://localhost:4103>), clicks **New file**, names it `Budget.md`, types some text, **Save file**.
2. In **Share**, she picks Bob and clicks **Share**, then **Copy link**.
3. She pastes the link in a `#general` message. Her message shows a Drive card.
4. Bob's Chat shows the same card with the file name and a preview. Carol's shows a lock and "Restricted: you do not have access", with no name and no text.

![Bob sees the card](docs/journey-2-file-card-bob.png)
![Carol sees a restricted card](docs/journey-2-file-card-carol.png)

### Journey 3: unified search

In Bob's window, type a word from the message, the task and the file (the demo above uses a shared word) in
the search box of the Tunako bar. Bob gets the message, the task and the file as cards. Do the same as
Carol: she gets the message and the task, never the file, and nothing from `#direction`.

![Search as Bob](docs/journey-3-search.png)

### Journey 4: links

Bob opens the file in Drive: its **Linked** panel shows, under "Cited by", Alice's message that pasted the
link. He opens the task in Tasks: its **Source** card and its **Linked** panel show the message it came from.

![Linked panel of a file](docs/journey-4-links.png)

### Round 2: chips, citations, `/task`, mentions

Alice, in Chat `#general`:

1. Pastes a Tasks, Drive or Chat link in a message. The text shows a chip (the app's mark and the object's title; a lock and "Restricted" for a reader who may not see it, "Unavailable" when it is gone) and the card stays under the message. A message that is only a link shows only the card.
2. Types `#` and some words of a task, message or file title: a list of hub search results opens (up, down, Enter, Escape, or click). The choice is shown as `#Title` and sent as the object's URN, so the hub records the link as before. The paperclip lists her Drive files and inserts one the same way.
3. Types `/task Sell the pasta @Bob Durand thursday` (choose Bob in the `@` list) and sends. Tasks gets a task "Sell the pasta", assigned to Bob, due next Thursday, and Chat posts a message that is only the task's card (`Open, due Thu 17 Dec`).
4. Writes `@Bob Durand` in a message: it is sent as `<@bob>` and shows as a chip.

Bob's bar shows **For you** with a count. Opening it lists "Alice Martin mentioned you" and "Alice Martin assigned you a task", each with its card, and marks them read. Every message has an always-visible **...** with **Create task** and **Copy link**.

![Chip, card and the # list](docs/journey-5-chip-and-cite.png)
![A task created from Chat, and a mention](docs/journey-6-task-from-chat.png)
![The task with its due date](docs/journey-6-tasks-due.png)
![For you, with its count](docs/journey-7-for-you-badge.png)
![For you, opened](docs/journey-7-for-you.png)

### Adding a link between two apps

The whole of "Chat can cite a task, and the task's page shows it" is these lines; nothing in Chat knows Tasks.

```ts
// Tasks: the card of a task (apps/tasks/src/task-cards.ts), the only thing a citing app needs from it
async describe(urn, user) { /* fga.canView, then SELECT title, state ... */ return { urn, app: 'tasks', title, subtitle, url }; }

// Chat server: the text carries URNs, the event cites them (chat.service.ts)
const refs = extractUrns(text, { org, apps });            // urn or app URL found in the text
await outbox.add(c, 'app.tunako.chat.message.created', urn, { ..., refs: refs.map((r) => ({ urn: r, rel: 'mentions' })) }, user.id);

// Chat web: a card per ref, a chip per URN in the text (message-item.tsx)
{message.refs.map((urn) => <RefCard urn={urn} />)}
```

The hub turns every `refs` entry into an edge on its own, and `<LinksPanel urn={task.urn} />` in Tasks shows it. A new app only adds its own `CardProvider` and its `/r/<urn>` route.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    SPA["SPAs: Chat, Tasks, Drive<br/>(kit/web: bar, RefCard, LinksPanel)"]
  end
  ID["Tunako ID :4100<br/>OIDC, JWKS, /api/users"]
  subgraph Apps["Apps (NestJS on kit/server)"]
    CHAT["Chat :4101<br/>db chat"]
    TASKS["Tasks :4102<br/>db tasks"]
    DRIVE["Drive :4103<br/>db drive"]
    HUB["Hub :4104<br/>db hub: edges"]
  end
  NATS[("NATS JetStream<br/>stream TUNAKO, tunako.>")]
  FGA[("OpenFGA<br/>store tunako-poc")]
  MEILI[("Meilisearch<br/>index objects")]

  SPA -- "code + PKCE" --> ID
  SPA -- "Bearer token: API + GET /api/refs/describe" --> CHAT
  SPA -- "POST /api/tasks, describe" --> TASKS
  SPA -- "files, describe" --> DRIVE
  SPA -- "GET /api/search, /api/links" --> HUB

  CHAT -- "publishes message.created" --> NATS
  TASKS -- "publishes task.created, task.completed" --> NATS
  DRIVE -- "publishes file.created, file.shared" --> NATS
  NATS -- "task.completed (chat-task-completed)" --> CHAT
  NATS -- "every event (hub-links, hub-search)" --> HUB

  HUB --> MEILI
  CHAT & TASKS & DRIVE & HUB -- "check, write tuples" --> FGA
  CHAT & TASKS & DRIVE & HUB -. "JWKS" .-> ID
```

Who calls whose card endpoint: **the browser does**, never a server. `RefCard` reads the owner app out of
the URN and calls that app's `GET /api/refs/describe?urn=` with the user's token, so Chat renders a Drive
card by calling Drive, and Tasks renders its Source card by calling Chat. The hub does not serve cards: it
answers search and links with URNs only, and the browser then turns each URN into a card.

| Event type | Published by | Consumed by |
| --- | --- | --- |
| `app.tunako.chat.message.created` | Chat | Hub (links, search, inbox) |
| `app.tunako.tasks.task.created` | Tasks | Hub (links, search, inbox) |
| `app.tunako.tasks.task.completed` | Tasks | Chat (posts the system message), Hub |
| `app.tunako.drive.file.created` | Drive | Hub |
| `app.tunako.drive.file.shared` | Drive | Hub |

How an event travels: the owning service writes it into its `outbox` table in the same database
transaction as the change; a relay publishes it to JetStream with `Nats-Msg-Id` = event id (JetStream
dedupe); consumers are durable with explicit ack and an `inbox` table keyed by (consumer, event id) that
makes a redelivery a no-op. Events are CloudEvents 1.0 JSON.

Authorization is one OpenFGA model (`infra/openfga/model.fga`: organization, channel, message, task,
file). Owning apps write object tuples after their commit; `scripts/seed.mjs` writes the organization and
channel tuples. Search and links filter every hit through OpenFGA for the caller.

New contract fields (round 2): `message.created` data has `mentions: string[]` (user ids read from `<@id>` in the
text; optional in the schema so older events stay valid, a consumer treats absent as empty);
`task.created` data has `dueOn` (`YYYY-MM-DD`, absent when none); the Task API has `dueOn` (string or null) and
accepts it on `POST /api/tasks`; the hub has `GET /api/inbox` (latest 50 items of the caller, newest first:
`{id, reason: mention|assigned, actorId, urn, createdAt, read}`) and `POST /api/inbox/read` (204).
The hub makes one inbox item per mentioned user who may view the message's channel, and one for a task's
assignee when they are not its creator.

### Layout

```
contracts/     @tunako-poc/contracts: events/*.schema.json, asyncapi.yaml, openapi/*.yaml, generated TS
               types and Ajv validators, URN helpers
kit/server/    @tunako-poc/server: the Nest kit
kit/web/       @tunako-poc/web: TunakoApp, TunakoBar, RefCard, LinksPanel, RefChip, useCreateTask, useDirectory, ForYou, Recif styles
apps/id/       Tunako ID (plain Node ESM, node-oidc-provider)
apps/{chat,tasks,drive}/   Nest API in src/, React SPA in web/, SQL in migrations/
apps/hub/      Nest, API only
infra/         postgres init.sql, openfga model (.fga and .json)
scripts/       token.mjs, seed.mjs, start.mjs
e2e/           Playwright suite and the screenshot script
docs/          README screenshots
compose.yaml   infra by default; the five services under the profile `apps`
```

### Contracts

They live in `contracts/` and everything else is checked against them:

- **Events**: `contracts/events/*.schema.json` (the CloudEvents envelope, `refs`, and one JSON Schema per
  event `data`), indexed by `contracts/asyncapi.yaml`. `npm run build -w @tunako-poc/contracts` generates
  TypeScript types (json-schema-to-typescript) and Ajv validators. `Outbox.add` validates an event before
  it is stored (publish side); `Events.subscribe` validates again on consume, and an invalid message is
  logged and terminated, never a crash. `buildEvent` and `validateEvent` come from the same package.
- **Cards**: `contracts/openapi/refs.yaml` is the card contract every app implements: 200
  `{urn, app, type, title, subtitle?, state?, url, preview?}`, 403 `{urn, restricted: true}`, 404
  `{urn, missing: true}`. The kit serves the endpoint and the app only provides a `CardProvider`.
- **APIs**: `contracts/openapi/{chat,tasks,drive,hub,id}.yaml`.
- **URNs**: `urn:tunako:<org>:<app>:<type>:<id>`, helpers in `contracts/src/urn.ts`. The web URL of an
  object is `<app url>/r/<urn>`, and each SPA routes it to the object.

### Configuration (all optional)

`PORT`, `HOST` (default 127.0.0.1), `DATABASE_URL` (default `postgres://postgres@127.0.0.1:4132/<app>`),
`NATS_URL`, `OPENFGA_URL`, `OPENFGA_STORE_NAME`, `MEILI_URL`, `OIDC_ISSUER` (public, checked against
`iss`), `OIDC_JWKS_URL` (internal, where keys are fetched), `OIDC_RESOURCE`, `APP_URL_ID|CHAT|TASKS|DRIVE|HUB`
(browser-facing URLs, served to the SPAs by `/config.json`), `TUNAKO_ORG`, `WEB_DIR`.

### Running the services in containers

```bash
docker compose --profile apps up -d --build   # builds one image per service from ./Dockerfile
npm run seed                                  # from the host, once the infra is up
```

One multi-stage `Dockerfile` (`node:24-alpine`, build arg `APP`) serves the five services; in compose they
reach the infra and each other by service name while the URLs the browser sees stay on `localhost:41xx`
(so stop the local `npm run start` first, the host ports are the same).

Verified in the authoring sandbox: the five images build from the committed `Dockerfile`, and started with
`compose up --no-build` (host ports remapped to 5100-5104 to coexist with the local processes) all five
answered their health endpoint. The sandbox sends outbound HTTPS through a TLS-intercepting proxy, so the
build ran from a throwaway copy of the context with the proxy CA copied in and
`NODE_EXTRA_CA_CERTS` set in an early layer. That change is deliberately not in the committed `Dockerfile`:
on a machine without such a proxy the plain `docker compose --profile apps build` is the path. A browser
journey through the containerized stack was not run.

## How it maps to the platform repository

The [platform README](../README.md) plans a `packages/` layout. This POC is its throwaway first draft:

| POC | Planned in `packages/` |
| --- | --- |
| `contracts/` (schemas, OpenAPI, AsyncAPI, URN helpers, generated types, Ajv validators) | `packages/contracts` |
| generated clients | `packages/sdk` (the POC has none: SPAs use a small typed fetch, `useApi`) |
| `kit/server` (auth guard, outbox + relay, inbox consumer, OpenFGA client, card endpoint, `/config.json`) | `packages/nest` |
| `kit/web` components (`TunakoBar`, `RefCard`, `LinksPanel`, `useCreateTask`) | `packages/react` |
| `kit/web` styles and marks (Recif tokens, IBM Plex Sans) | `packages/ui` |
| `scripts/seed.mjs`, `compose.yaml`, `infra/` | `stack/` |
| the Drive file picker, share dialog, notifications, comment threads, MCP server, tracing, multi-organization | not in the POC |
| `packages/crypto`, `packages/migrate`, `packages/testing` | not in the POC |

## What this POC does not do

Every shortcut, so nobody mistakes this for a design:

- **Identity is in memory.** Tunako ID keeps sessions and signing keys in memory: restarting it signs
  everyone out and invalidates every token. Users are hard-coded with the shared **demo password** `demo`.
  No registration, MFA, password reset, consent screen, refresh tokens or token revocation. Access tokens
  last one hour; an expired one sends the SPA through sign-in again.
- **One token audience for every app** (`urn:tunako:poc:api`). A token for one app is valid on all of them.
  Production needs one audience, or an exchanged token, per app.
- **Every service is unauthenticated on localhost**: NATS, Meilisearch (no master key), Postgres (trust),
  OpenFGA have no credentials and no TLS, and are only protected by being bound to 127.0.0.1. There is no
  service-to-service identity either: cross-app calls are made by the browser with the user's token, with
  CORS opened for the five app origins.
- **No post-quantum TLS.** Nothing is encrypted in transit in the POC at all, so the platform's crypto
  agility and hybrid post-quantum principles are not exercised.
- **OpenFGA is in memory.** Restarting its container loses every tuple while Postgres still has the rows:
  run `npm run infra:down` and `up` together, then `npm run seed`.
- **OpenFGA tuples are written after the commit, not through the outbox.** Chat, Tasks and Drive write an
  object's tuple right after their database transaction, so a crash in between leaves an object nobody
  may view. Chat's `task.completed` handler is the odd one: the kit has no after-commit hook for a
  consumer, so it writes the system message's tuple **inside** the handler transaction, as its last step.
  A failure rolls the row back and the event is redelivered, but a tuple written before a later commit
  failure would be left orphaned and visible to OpenFGA before the row exists.
- **Plenty of OpenFGA calls.** Search and links check hits one by one (10 in flight); no caching, no
  contextual tuples.
- **Polling instead of realtime push.** Chat polls its messages every 1.5 s; the links panel polls every 3 s;
  search and cards are fetched on demand (cards are cached for 10 s). There is no SSE or WebSocket.
- **The outbox is polled** (every 250 ms) and ordered by insert sequence, not commit order. Neither `outbox`
  nor `inbox` is ever purged. JetStream dedupe only covers its default two-minute window, the inbox is the
  real guard. One `TUNAKO` stream, a single replica, no event versioning, no dead-letter queue (an invalid
  event is logged and dropped, a failing handler retries).
- **Files live in Postgres** (`bytea`) instead of SeaweedFS, and only **text files** are supported in the UI
  (`.txt` and `.md`, up to 1 MB). Indexed `textContent` is the first 4096 characters.
- **No unshare and no "shared with" list.** Drive can share a file with a person (reader) but not take it
  back, and does not show who already has access.
- **Raw Markdown preview.** A `.md` file is shown as plain text in a `<pre>`, not rendered.
- **Search snippets carry `<mark>` tags and are not rendered.** The hub returns highlighted snippets;
  the bar shows cards instead, so the markup is never displayed (and must be escaped or parsed before it
  ever is).
- **No delete anywhere.** No message, task, file or channel can be deleted, edited or reopened.
- **Unknown and forbidden objects both answer 403 on purpose.** Where an object is looked up by id, the
  access check runs first (Drive files, Tasks, Chat channels), so a caller cannot tell a missing id from one it may
  not see. Some lookups still answer 404 for an id with no row (a message by id, a malformed id), which does leak
  existence; a production API would pick one rule everywhere.
- **One organization (`acme`).** The org is carried in URNs and tokens, but isolation across organizations
  is neither implemented nor tested.
- **Search is naive.** One Meilisearch index, no typo tuning, no reindex tool (a fresh durable consumer
  replays the stream, which is the rebuild), and the OpenFGA filter runs after the search, so a page can
  be shorter than 20 when hits are filtered out.
- **Mentions only show in the bar.** "For you" is polled every 3 s: no email, no push, no per-channel
  notification settings, and a mention of someone outside the channel is silently dropped. Anyone may be
  mentioned by id, the id is not checked against the directory.
- **The date words are a fixed list.** `/task` reads today, tomorrow, the weekday names, `YYYY-MM-DD` and
  the French aujourd'hui, demain, lundi..dimanche, only as the LAST word. A weekday is its next occurrence
  (never today). No "next friday", no "in 3 days", no times, no other language. The browser's clock decides.
- **`/task` is client side.** The browser creates the task, then posts the message with its URN: if the second
  call fails the task exists without its message. The task has no source (the message did not exist yet).
- **Message cards show `@id`**, not a name, and search snippets keep the raw `<@id>` and URN text.
- **`#` search is the global search**: no filter by channel or type, no debounce, the top 20 hits.
- **No upload from Chat**: the paperclip only cites an existing Drive file.
- **Limited UI.** Light theme only, no i18n, no mobile layout, no notifications. An axe pass gates serious
  and critical violations on the four main screens; it is not a full audit.
- **The kit is a workspace, not a published package.** `kit/server` and `kit/web` are meant to become the
  `packages/` above.
- **Containers are lightly verified.** The images build and the five health checks answer; a browser
  journey through them was not run, and the image includes dev dependencies (it is not slimmed).

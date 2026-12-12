# Tunako platform

What every Tunako app shares: the contracts between the apps, the `@tunako/*` packages each app imports, and the Docker Compose stack that runs the whole suite on one machine for development.

## What is here

| Path | What it holds |
| --- | --- |
| `packages/contracts` | `@tunako/contracts`: URNs, the CloudEvents envelope and event schemas (Ajv validators, generated types), the card contract, OpenAPI and AsyncAPI documents, the app manifest |
| `packages/nest` | `@tunako/nest`: the NestJS kit every service uses (sign-in guard, database and migrations, outbox, idempotent consumers, OpenFGA client, card endpoint, config, which apps are enabled) |
| `packages/react` | `@tunako/react`: the Tunako bar, reference cards, links panel, live updates, comment threads |
| `packages/ui` | `@tunako/ui`: the Récif design tokens, fonts and base CSS, built from [tunako-app/brand](https://github.com/tunako-app/brand) |
| `services/hub` | the shared platform service: link graph, unified search, inbox, live events. Always on |
| `stack/` | the Docker Compose stack: PostgreSQL, NATS, OpenFGA, Meilisearch, the hub, and one profile per app |
| `poc/` | the proof of concept the packages grew from, kept untouched as a reference |
| `scripts/` | `apps.mjs` (choose the apps) and `readme-table.mjs` (the table below) |

Other planned packages: `sdk` (typed clients), `crypto` (post-quantum primitives), `migrate` (Microsoft Graph client), `testing` (test doubles of the other apps).

## Run the stack

```sh
npm ci
npm run build
npm run stack:services   # PostgreSQL :5132, NATS :5122, OpenFGA :5180, Meilisearch :5177 (what the tests need)
npm test
npm run stack:up         # the whole stack: the four above, the seed job, the hub :5104 (builds its image)
npm run stack:down
```

`npm run seed` creates the OpenFGA store and model and the search index settings (the stack does it itself through its `seed` service; running it twice changes nothing). With no profile only the shared services, the seed job and the hub run, and only `id` and `home` are listed as enabled. The app images (`ghcr.io/tunako-app/<app>`) are placeholders until each app is published.

## Choose the apps

`id`, `home` and the hub are always on. Every other app can be turned on or off:

```sh
node scripts/apps.mjs list
node scripts/apps.mjs enable devices   # also enables vault, which it requires
node scripts/apps.mjs disable vault    # asks first: also disables devices
```

This writes `stack/.env` (see `stack/.env.example`): `TUNAKO_APPS`, which every service reads at boot, and `COMPOSE_PROFILES`, which makes compose start the same apps. Pass `--yes` to skip the question in scripts.

Disabling an app disables every app that **requires** it. Enabling an app enables what it requires. **Uses** never cascades: the app stays, only the feature that links to the missing app disappears. Events of a disabled app wait in the stream, and its consumers catch up when it is enabled again.

<!-- apps-table:start -->

| App | Family | Requires | Uses |
| --- | --- | --- | --- |
| Chat | talk | - | `drive`, `tasks`, `ai`, `crm`, `mail`, `notes`, `people` |
| Mail | talk | `drive` | `crm`, `people`, `chat`, `expenses`, `ai`, `tasks` |
| CRM | talk | - | `chat`, `mail`, `tasks`, `drive`, `sign`, `people`, `forms`, `ai` |
| AI | talk | - | `drive`, `docs` |
| Docs | create | `drive` | `chat`, `crm`, `sign`, `ai`, `people`, `mail`, `tasks`, `forms`, `notes` |
| Notes | create | - | `drive`, `chat`, `ai`, `tasks`, `people`, `mail` |
| Drive | create | - | `chat`, `mail`, `ai`, `tasks`, `sign`, `devices`, `people` |
| Tasks | organise | - | `chat`, `mail`, `crm`, `ai`, `drive`, `notes`, `forms`, `people` |
| Forms | organise | - | `docs`, `chat`, `mail`, `crm`, `tasks`, `people` |
| Home | organise | - | - |
| Expenses | organise | `drive` | `chat`, `mail`, `tasks`, `people`, `ai` |
| People | run | - | `chat`, `mail`, `crm`, `docs`, `drive`, `notes`, `tasks`, `expenses`, `vault`, `devices` |
| Vault | run | - | `people` |
| ID | run | - | - |
| Sign | run | `drive` | `crm`, `mail`, `tasks`, `docs`, `people`, `chat` |
| Devices | run | `vault`, `id` | `chat`, `people`, `tasks` |

<!-- apps-table:end -->

(Generated from `packages/contracts/src/apps.ts` by `node scripts/readme-table.mjs`; CI fails if it drifts.)

## Principles

- **One account, one organization.** Tunako ID is the only identity provider (OIDC). No app keeps its own accounts.
- **Links, not copies.** An object lives in exactly one app; the others keep its reference and show a live card. A mail attachment is a Drive file, a comment thread is a Chat thread.
- **Contracts first.** Each app publishes its API (OpenAPI) and its events (AsyncAPI, CloudEvents envelope) here before writing code. Clients and test doubles are generated from them.
- **Events to react, APIs to ask.** An app never reads another app's database.
- **One authorization model.** Every share goes through a common relationship-based service, so any app can ask whether a person may see an object of another app.
- **Direct links, AI optional.** Every link between apps works without AI. The AI layer sits on top and an organization can switch it off.
- **Open engines as dependencies, never forks.** Each engine runs unmodified behind an interface of ours.
- **Crypto agility.** Every ciphertext and signature carries its algorithm identifier, so the move to post-quantum algorithms needs no format change.
- **Sovereign by design.** Everything runs on the customer's machines or a European host, with no mandatory dependency on a US service, and every piece of data leaves in open formats.

## References between apps

An object is cited as `urn:tunako:<organization>:<app>:<type>:<id>`, optionally pinned to a version with `@<version>`. The owning app answers "describe this object for this person" with a card (title, icon, state, preview) after checking access, and records every reference in the link graph so that backlinks can be shown.

## Licence

No licence has been chosen for this repository yet. The Tunako name and logos are not licensed for reuse.

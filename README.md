# Tunako platform

What every Tunako app shares: the contracts between the apps, the `@tunako/*` packages each app imports, and the Docker Compose stack that runs the whole suite on one machine for development.

> [!NOTE]
> Planned. This repository holds no code yet; it is the first piece to be built, because the apps are developed in parallel against what it defines.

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

## Planned layout

| Path | What it will hold |
| --- | --- |
| `contracts/<app>/` | the app's OpenAPI document and its AsyncAPI events |
| `packages/contracts` | the contracts as a package, the single source of the links between apps |
| `packages/sdk` | typed clients for every app, for servers and browsers, generated from the contracts |
| `packages/nest` | the shared NestJS module: OIDC sign-in, authorization checks, event publishing with a transactional outbox, the reference card endpoint, an MCP server, tracing, multi-organization |
| `packages/react` | the shared React parts: the Tunako bar (launcher, search, notifications), reference cards, the Drive file picker, "create a task", comment threads, the share dialog |
| `packages/ui` | the Récif design system, built from the tokens of [tunako-app/brand](https://github.com/tunako-app/brand) |
| `packages/crypto` | post-quantum primitives (ML-KEM, ML-DSA, SLH-DSA, hybrid with X25519) and algorithm-tagged formats |
| `packages/migrate` | the Microsoft Graph client used by every importer: paging, delta queries, throttling, resume |
| `packages/testing` | generated test doubles of the other apps, to build one app without the fourteen others |
| `stack/` | the Docker Compose file that runs the fifteen apps, the shared services and the engines on one machine |

## References between apps

An object is cited as `urn:tunako:<organization>:<app>:<type>:<id>`, optionally pinned to a version with `@<version>`. The owning app answers "describe this object for this person" with a card (title, icon, state, preview) after checking access, and records every reference in the link graph so that backlinks can be shown.

## Licence

No licence has been chosen for this repository yet. The Tunako name and logos are not licensed for reuse.

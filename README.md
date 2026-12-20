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
| `stack/` | the Docker Compose stack: PostgreSQL, NATS, OpenFGA, Meilisearch, the hub, one profile per app and the engines they need |
| `poc/` | the proof of concept the packages grew from, kept untouched as a reference |
| `scripts/` | `suite.mjs` (install the suite), `apps.mjs` (choose the apps) and `readme-table.mjs` (the table below) |

Other planned packages: `sdk` (typed clients), `crypto` (post-quantum primitives), `migrate` (Microsoft Graph client), `testing` (test doubles of the other apps).

## Install the suite

One machine with Docker (compose plugin) and Node 22 or later. From a checkout of this repository, no `npm ci` needed:

```sh
ID_ADMIN_EMAIL=you@example.org npm run suite:up    # 1 to 2 minutes the first time
npm run suite:down                                    # stops the containers, keeps data and secrets
```

`suite:up` starts the twelve apps (`id`, `home`, `people`, `drive`, `chat`, `tasks`, `mail`, `notes`, `crm`, `docs`, `sign`, `expenses`), the hub, the shared services and the engines, from the images `ghcr.io/tunako-app/<name>:${TUNAKO_VERSION:-latest}`, and returns when every container is healthy. It prints the address of each app and, the first time, a one-hour link where the administrator creates their passkey. Running it again reuses the secrets and the data and changes nothing that works. It makes, in order: `stack/suite.env`, the shared services and engines, ID and the service accounts of CRM, Docs, Sign and Expenses, then the other apps. The compose project is `tunako-suite`, apart from the development stack.

| Engine | Serves | Started with |
| --- | --- | --- |
| SeaweedFS (S3) | Drive's files (bucket `tunako-drive`, made by Drive) | `drive` |
| LiveKit | Chat's calls | `chat` |
| Stalwart | Mail's mailboxes, set up once for `TUNAKO_MAIL_DOMAIN` | `mail` |
| Collabora (`collabora/code:25.04.7.1.1`) | Docs' editor, only Docs may be its WOPI host | `docs` |
| pyHanko sealer | Sign's seals, no published port, every call needs its token | `sign` |

Tesseract is inside the Drive image. The browser-facing engines are `livekit` and `collabora`; the others are reached only by their app.

**Settings** (environment of the first run, then kept in `stack/suite.env`, which is git-ignored, mode 0600 and holds every generated secret: never commit or share it): `TUNAKO_ORG` (default `acme`), `TUNAKO_MAIL_DOMAIN` (default `<org>.test`), `ID_ADMIN_EMAIL`, `ID_ADMIN_NAME`, `ID_ORG_NAME`, `TUNAKO_URL_PATTERN`, and for a server `TUNAKO_BIND`, `TUNAKO_PROXY`, `TUNAKO_CA_FILE`, `TUNAKO_PUBLIC_IP` (next section). Delete a secret line to have a new one made, but not one that already encrypted data (the `*_SECRET_KEY`, `WEED_S3_SSE_KEK`).

**Addresses.** Every app has one address, used by a browser and by the other containers alike. `TUNAKO_URL_PATTERN` gives it: the default `http://<app>.tunako.localhost:<port>` needs no DNS and no hosts file, because browsers resolve `*.localhost` to the loopback and treat it as a secure context (passkeys work; the apps are not on plain `<app>.localhost` because Chrome refuses a passkey whose relying party would be `localhost`, a public suffix for it). Each container carries that name as a network alias and listens on the same port inside and outside. Chrome, Edge and Firefox resolve `*.localhost` themselves, and so does `curl`. Where a tool does not (Node's `dns.lookup`, some system resolvers, possibly Safari), add `127.0.0.1 id.tunako.localhost drive.tunako.localhost ...` to the hosts file, or use `127.0.0.1:<port>` for a call that is not a browser's. Behind HTTPS the pattern is `https://<app>.example.com`, with no `<port>` (see "Deploy on a server"). After a run, `stack/suite.state.json` lists the addresses, the organisation, the administrator and the service accounts, without any secret, for the end-to-end suite.

**Service accounts.** CRM, Docs, Sign and Expenses act for people with nobody signed in, each through an ID service account (`svc-<app>`, owned by the administrator, in a group giving it its app roles). ID has no way yet to issue a token to a service account other than its demo command (`token`, which needs `ID_SEED_DEMO=1`): `scripts/suite.mjs` runs that command inside the ID container, for that one command, and makes the token again 7 days before its 30-day end. This is a known gap, to close in ID.

**Mail.** Stalwart answers for `TUNAKO_MAIL_DOMAIN`, but Mail only makes mailboxes on a domain the administrator added in ID and proved with its DNS record. Do that once, then turn mail on for it (`PUT /api/admin/domains/<domain>` in Mail) and make the shared mailbox Expenses sends from (`frais@<domain>`).

To wipe everything: `node scripts/suite.mjs down --volumes`.

## Deploy on a server

On a machine that other people reach, passkeys need HTTPS (only `*.localhost` is a secure context without it), and nothing but the apps may be reachable from the network. `suite:up` does both. Three ways, chosen by what is already in front of the machine. All use `https://<app>.<domain>` with no port: one name per app, 15 in all (the 12 apps, `hub`, `livekit`, `collabora`), all under one parent domain (the passkeys' relying party). Make a DNS record for each, or one wildcard, pointing where the TLS ends (mode 3 makes them for you).

| Setting | Default | Meaning |
| --- | --- | --- |
| `TUNAKO_URL_PATTERN` | `http://<app>.tunako.localhost:<port>` | `https://<app>.example.com` for a server |
| `TUNAKO_BIND` | `127.0.0.1` | The address the ports of the apps and engines are published on: `0.0.0.0` or one LAN IP when a proxy on another machine forwards to them |
| `TUNAKO_PROXY` | `none` | `caddy` starts the built-in proxy (mode 2), `cloudflare` starts a Cloudflare Tunnel and publishes nothing (mode 3) |
| `TUNNEL_TOKEN` | none | Mode 3 only: the tunnel's token. Written by hand in `stack/suite.env`, never on a command line |
| `TUNAKO_CA_FILE` | empty | Mode 1 with a private CA: the root certificate (PEM, `chmod 644`) your proxy's certificates chain to |
| `TUNAKO_PUBLIC_IP` | empty | LiveKit's media address, when the machine is behind NAT or a cloud address |
| `TUNAKO_SERVICE_KEYS` | `off` | See "What is protected" below |

Settings are read on the first run, then kept in `stack/suite.env`; to change one, run `suite:up` again with it set.

### Mode 1: behind your own reverse proxy

Nginx Proxy Manager (DNS-01 Let's Encrypt), Traefik, anything (a Cloudflare tunnel has its own mode, 3). TLS is its business. Leave `TUNAKO_PROXY=none`, set `TUNAKO_BIND` to the address your proxy reaches (`0.0.0.0`, or the machine's LAN IP), and forward each name to the address of its port:

```sh
TUNAKO_URL_PATTERN='https://<app>.example.com' TUNAKO_BIND=192.168.1.20 ID_ADMIN_EMAIL=you@example.org npm run suite:up
```

`suite:up` prints this table with your names and your `TUNAKO_BIND`:

| Name | Forward to | Long-lived | Notes |
| --- | --- | --- | --- |
| `id.<domain>` | `<BIND>:5100` | no | Sign-in and passkeys |
| `home.<domain>` | `<BIND>:5111` | no | |
| `people.<domain>` | `<BIND>:5113` | no | |
| `drive.<domain>` | `<BIND>:5103` | no | Uploads: no body size limit, long timeouts |
| `chat.<domain>` | `<BIND>:5101` | SSE | Live messages: no response buffering |
| `tasks.<domain>` | `<BIND>:5102` | no | |
| `mail.<domain>` | `<BIND>:5105` | no | |
| `notes.<domain>` | `<BIND>:5109` | websocket | Collaborative editing |
| `crm.<domain>` | `<BIND>:5106` | no | |
| `docs.<domain>` | `<BIND>:5108` | no | Collabora calls it back (WOPI): it must be reachable from the machine itself |
| `sign.<domain>` | `<BIND>:5115` | no | |
| `expenses.<domain>` | `<BIND>:5112` | no | Receipts: body size |
| `hub.<domain>` | `<BIND>:5104` | SSE | Search, the app bar and the live events every app listens to: no response buffering |
| `livekit.<domain>` | `<BIND>:5134` | websocket | Calls, signalling only; media is not proxied, see below |
| `collabora.<domain>` | `<BIND>:5140` | websocket | Document editing, long-lived sockets |

Turn websockets on for every name, turn response buffering off (the SSE streams), remove the request body limit, and raise the read and send timeouts to an hour. The proxy must pass the `Host` header unchanged.

- **The machine must resolve the 15 names to your proxy** (public DNS is enough: the apps call each other on the public address, through the proxy, "hairpin"). A split-horizon DNS or a hosts file entry on the server also works.
- **A private CA**: set `TUNAKO_CA_FILE` to its root, so that every container trusts it (`NODE_EXTRA_CA_CERTS`) and Collabora verifies Docs with it. A public certificate (Let's Encrypt) needs nothing.
- **LiveKit media** (calls) does not go through an HTTP proxy: open `5135/tcp` and `5136/udp` on `TUNAKO_BIND` to the clients, and set `TUNAKO_PUBLIC_IP` when that address is not the one the container sees.
- **Nginx Proxy Manager**: per host, tick *Websockets Support*; in *Advanced* add `client_max_body_size 0; proxy_buffering off; proxy_read_timeout 3600s; proxy_send_timeout 3600s;`. Certificate: Let's Encrypt with the DNS challenge, one wildcard `*.example.com` covers all 15 names.
- **Cloudflare** (orange cloud or a tunnel): websockets are on by default. A proxied request is limited to 100 MB of body (free and Pro plans) and 100 s without a response: large Drive uploads need the grey cloud (DNS only) for `drive.<domain>` or a plan with a higher limit. For a tunnel run by you, use mode 3. Cloudflare does not carry UDP: `livekit` media uses the public IP directly.

### Mode 2: built-in Caddy, nothing in front

```sh
TUNAKO_URL_PATTERN='https://<app>.example.com' TUNAKO_PROXY=caddy TUNAKO_BIND=0.0.0.0 ID_ADMIN_EMAIL=you@example.org npm run suite:up
```

A `caddy` service listens on `TUNAKO_BIND`:443 (and :80, which redirects) and serves the 15 names with its own certificate authority (`tls internal`, `stack/caddy/Caddyfile`). The apps then reach each other on the same public names (Caddy carries them as network aliases) and trust its root through a volume that holds the root certificate only. The apps' own ports are published on `TUNAKO_BIND` too, as in mode 1, but Caddy reaches the apps on the stack network and does not need them: a firewall may close them.

**Install Caddy's root certificate on every device that opens the suite** (a browser refuses a passkey on a certificate error). Get the file (`stack/suite.env` is the file of `suite:up`):

```sh
docker compose -p tunako-suite --env-file stack/suite.env -f stack/compose.yaml cp caddy:/tunako-ca/root.crt ./tunako-root.crt
```

| Device | One line |
| --- | --- |
| Linux (system, curl, Node) | `sudo cp tunako-root.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates` |
| Chrome, Chromium on Linux | `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n tunako -i tunako-root.crt` (package `libnss3-tools`) |
| Firefox | Settings, Privacy & Security, View Certificates, Authorities, Import `tunako-root.crt`, tick "Trust this CA to identify websites" |
| macOS | `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain tunako-root.crt` |
| Windows | `certutil -addstore -f Root tunako-root.crt` in an administrator prompt |
| Android | Settings, Security, Encryption & credentials, Install a certificate, CA certificate, pick the file (Chrome trusts user CAs; some apps do not) |
| iOS | Send the file to the device, open it, Settings, Profile Downloaded, Install; then Settings, General, About, Certificate Trust Settings, switch it on |

The root lasts 10 years and its private key stays in Caddy's volume (`caddy-data`), never in the volume the apps mount. Only the Linux, Chromium and Node lines were run in tests; the others are the platforms' documented steps.

### Mode 3: Cloudflare Tunnel

The first real deployment: a `cloudflared` container of the stack opens an outbound connection to Cloudflare, Cloudflare answers on `https://<app>.<domain>` with its own public certificate, and sends each request back through the tunnel to the app. **Nothing is published on the machine** (no app port, no 80/443, nothing opened on your network): `compose.tunnel.yaml` removes every published port, and `suite:check` fails if one comes back. The domain must be on Cloudflare (its DNS). There is no Cloudflare Access in front: the suite is open on the Internet.

```sh
TUNAKO_URL_PATTERN='https://<app>.chevrier.dev' TUNAKO_PROXY=cloudflare ID_ADMIN_EMAIL=you@example.org npm run suite:up
```

1. **First run.** It writes `stack/suite.env`, then stops with the line to add, because the token is not there yet. Nothing is started.
2. **In the Cloudflare dashboard**: Networking, Tunnels (Zero Trust, Networks, Tunnels in older dashboards), Create a tunnel, name it. The page shows an install command for your system; the tunnel's token is the long text in it. Do not run that command: the stack runs `cloudflared`.
3. **Put the token in the env file**, with an editor, on the server: add the line `TUNNEL_TOKEN=<the token>` to `stack/suite.env`. Never on a command line or in a shell variable (history, process list); `suite:up` never prints it, and keeps it when it rewrites the file.
4. **Run `suite:up` again** (same command). It starts everything, including `cloudflared`, and waits until the tunnel is connected. It then prints the table below with your names.
5. **Add the routes**: on the tunnel, Routes, Add route, Published application. One per row of the table: the subdomain, the domain, type `HTTP`, the URL from the right column. Nothing else. The name of a route is the compose service, because `cloudflared` runs in the stack network.

| Name | Service URL | Notes |
| --- | --- | --- |
| `id.<domain>` | `http://id:5100` | Sign-in and passkeys |
| `home.<domain>` | `http://home:5111` | |
| `people.<domain>` | `http://people:5113` | |
| `drive.<domain>` | `http://drive:5103` | Uploads over 100 MB fail (below) |
| `chat.<domain>` | `http://chat:5101` | Live messages (SSE) |
| `tasks.<domain>` | `http://tasks:5102` | |
| `mail.<domain>` | `http://mail:5105` | |
| `notes.<domain>` | `http://notes:5109` | Collaborative editing (websocket) |
| `crm.<domain>` | `http://crm:5106` | |
| `docs.<domain>` | `http://docs:5108` | Collabora calls it back (WOPI), through the tunnel too |
| `sign.<domain>` | `http://sign:5115` | |
| `expenses.<domain>` | `http://expenses:5112` | |
| `hub.<domain>` | `http://hub:5104` | Search, app bar, live events (SSE) |
| `livekit.<domain>` | `http://livekit:5134` | Calls, signalling only (websocket) |
| `collabora.<domain>` | `http://collabora:9980` | Document editing (websocket). The container port is 9980, not 5140 |

The apps call each other on these public names: the request leaves for Cloudflare and comes back through the tunnel (the certificate is public, so no CA setting). The names therefore must resolve from the machine (public DNS) and Cloudflare must let a program through, not only a browser.

**What does not work through a tunnel**

- **Calls (LiveKit media).** Media is not HTTP: it needs UDP (`5136/udp`) and `5135/tcp`, which a tunnel does not carry. Signalling works, so a call will most likely start and then have no audio or video, unless you open both ports on the machine to the Internet and set `TUNAKO_PUBLIC_IP` to its public address: `suite:up` then publishes those two ports (and only those) on `TUNAKO_BIND`. Untested here.
- **Mail from the Internet.** Stalwart's port 25 is not published, and a tunnel does not carry SMTP: no incoming mail from other servers. Sending out depends on your network letting port 25 out.
- **Bodies over 100 MB.** Cloudflare refuses a request body over 100 MB on the Free and Pro plans (200 MB Business, up to 5 GB Enterprise): a larger Drive upload fails, with no setting on the tunnel to change it.
- **Slow requests.** A response that does not start within 125 s ends with Cloudflare's error 524 (only Enterprise can raise it).

**Cloudflare settings that break the apps' calls to each other** (turn them off, or skip them, for `*.<domain>`):

- **Bot Fight Mode**: "may challenge API or mobile app traffic". It cannot be skipped by a WAF rule: on the Free plan, turn it off for the zone. Also named as a cause of websocket handshake failures on tunnels.
- **"I'm Under Attack" mode** (Security level): it shows a challenge page, and "may affect some actions on your domain, such as your API traffic". A program cannot pass it: keep it off, or exclude these hostnames with a configuration rule.
- **A WAF custom rule that challenges** (Managed Challenge, JS Challenge) requests that are not from a browser: same effect; add a skip for these hostnames.
- **Browser Integrity Check** (on by default) "challenges visitors without a user agent or with a non-standard user agent": the apps send one, but turn it off for these hostnames if a call is refused with a challenge page. Selectively: a configuration rule on the hostname.
- **Websockets** must stay on for the domain (Network, WebSockets); it is the default. If a websocket handshake fails: tunnel down, WebSockets off, SSL/TLS mode Off, or Super Bot Fight Mode.
- A response is buffered by Cloudflare unless it is `text/event-stream`: the live streams (Chat, hub) are, and do not need a setting.

Outbound from the machine: TCP and UDP `7844` to Cloudflare (`region1.v2.argotunnel.com`, `region2.v2.argotunnel.com`); nothing inbound.

**The machine to create**: Debian 12 or 13, 4 vCPU, 4 GB RAM (8 GB if several people edit documents at once: a judgement, not a measurement), 40 GB disk; Docker Engine with the compose plugin, Node 22 or later, git. Measured with `docker stats --no-stream` on the 22 containers of an installation started from nothing, idle: 1.3 GiB in all (Collabora 290 MiB, PostgreSQL 130 MiB, the 12 apps and the hub 45 to 70 MiB each, the engines 10 to 70 MiB), without `cloudflared` (not started in the measurement: it needs a real token). The images take about 10 GB. Memory grows with use (PostgreSQL, Meilisearch, Collabora with documents open): the 4 GB leave room for that and for Docker. Not measured under load.

Sources, read on 2026-12-20: [create a tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/get-started/create-remote-tunnel/), [`cloudflared` run parameters](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/configure-tunnels/cloudflared-parameters/run-parameters/), [upload limits per plan](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/), [error 524](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524/), [Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/), [Security level](https://developers.cloudflare.com/waf/tools/security-level/), [Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/), [tunnel errors](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/troubleshoot-tunnels/common-errors/), [firewall](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/configure-tunnels/tunnel-with-firewall/).

### What is protected

- **Nothing but the apps and the engines a browser talks to is reachable from outside the Docker network.** PostgreSQL, NATS, OpenFGA, Meilisearch, SeaweedFS, Stalwart (management API and SMTP) and the sealer publish no port in a `suite:up` installation (`stack/compose.secure.yaml`); the development stack and the end-to-end suite keep them on the loopback. `npm run suite:check` lists every published port, probes the address they are bound to, and exits 1 if an internal service answers or if PostgreSQL accepts a connection with no password. `suite:up` runs it last. Stalwart's SMTP (port 25) is therefore closed: receiving mail from the Internet is a later step (public address, MX, reverse DNS).
- **PostgreSQL asks for a generated password** (`POSTGRES_PASSWORD` in `stack/suite.env`, in each `DATABASE_URL`). It is set when the data directory is made: an installation made before this change keeps `trust` until its data is recreated (`suite:check` says so).
- **NATS, OpenFGA and Meilisearch**: a token, a pre-shared key and a master key are generated too (`NATS_TOKEN`, `OPENFGA_API_KEY`, `MEILI_MASTER_KEY`) and `TUNAKO_SERVICE_KEYS=on` makes the three servers require them, but the shared kit cannot present them yet, so it is **off by default**: with it on, no app can start. Until the kit reads them these three have no authentication on the stack network, which only the containers of the suite can reach.
- **Secrets** live in `stack/suite.env` (mode 0600, git-ignored); never share it.

### Checklist

1. A domain, and 15 DNS records (or a wildcard) pointing at the proxy (mode 1) or at the machine (mode 2); mode 3: the domain on Cloudflare, the routes make the records.
2. Docker with the compose plugin, Node 22.
3. Run `suite:up` with the settings above; open the one-hour link it prints to create the administrator's passkey.
4. Mode 1: forward the 15 names (table above), websockets on, no body limit, long timeouts; private CA: `TUNAKO_CA_FILE`. Mode 2: install Caddy's root on every device. Mode 3: the token in `stack/suite.env`, the 15 routes, the Cloudflare settings above.
5. `npm run suite:check` ends with no `FAIL` (mode 3: nothing published, `cloudflared` healthy). Calls: open `5135/tcp` and `5136/udp`, set `TUNAKO_PUBLIC_IP` if needed.
6. Back up the Docker volumes of the project and `stack/suite.env` together: the data is encrypted with keys in that file.

## Run the development stack

```sh
npm ci
npm run build
npm run stack:services   # PostgreSQL :5132, NATS :5122, OpenFGA :5180, Meilisearch :5177 (what the tests need)
npm test
npm run stack:up         # the whole stack: the four above, the seed job, the hub :5104 (builds its image)
npm run stack:down
```

`npm run seed` creates the OpenFGA store and model and the search index settings (the stack does it itself through its `seed` service; running it twice changes nothing). With no profile only the shared services, the seed job and the hub run, and only `id` and `home` are listed as enabled. The apps of `stack/.env` run from their published images (`ghcr.io/tunako-app/<app>:${TUNAKO_VERSION:-latest}`); forms, vault, devices and ai are placeholders until they are built. The development stack and the suite publish the same ports: stop one before starting the other.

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

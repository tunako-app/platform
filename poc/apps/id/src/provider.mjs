import { randomBytes } from 'node:crypto';
import { exportJWK, generateKeyPair } from 'jose';
import Provider, { errors } from 'oidc-provider';
import { logoutPage, messagePage } from './pages.mjs';
import { findUser, ORG } from './users.mjs';

export const RESOURCE = 'urn:tunako:poc:api';
const SCOPE = 'openid profile email';

/**
 * Builds the node-oidc-provider. Everything is in memory: the signing key and the cookie keys are
 * generated at boot, so a restart invalidates every session and every token (a documented shortcut).
 */
export async function createProvider({ issuer, appUrls }) {
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(privateKey)), alg: 'RS256', use: 'sig' };
  const publicJwk = { ...(await exportJWK(publicKey)), alg: 'RS256', use: 'sig' };
  jwk.kid = publicJwk.kid = randomBytes(8).toString('hex');

  const webClients = ['chat', 'tasks', 'drive'].map((app) => ({
    client_id: `${app}-web`,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code'],
    response_types: ['code'],
    redirect_uris: [`${appUrls[app]}/callback`],
    post_logout_redirect_uris: [`${appUrls[app]}/`],
    application_type: 'web',
  }));
  const cli = {
    client_id: 'poc-cli',
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code'],
    response_types: ['code'],
    redirect_uris: [`${issuer}/cli/callback`],
    // `native` clients always get a consent prompt (native_client_prompt); the CLI is first-party too.
    application_type: 'web',
  };
  const origins = new Set(Object.values(appUrls).map((u) => new URL(u).origin));

  const provider = new Provider(issuer, {
    clients: [...webClients, cli],
    jwks: { keys: [jwk] },
    cookies: { keys: [randomBytes(32).toString('hex')] },
    scopes: ['openid', 'profile', 'email'],
    claims: { openid: ['sub'], profile: ['name', 'org'], email: ['email'] },
    // Put name/email/org in the ID token itself (the SPAs read them from there; userinfo would need
    // an opaque access token, but ours are JWTs for the resource server).
    conformIdTokenClaims: false,
    pkce: { required: () => true },
    ttl: {
      AccessToken: 3600,
      AuthorizationCode: 60,
      IdToken: 3600,
      Session: 14 * 24 * 3600,
      Grant: 14 * 24 * 3600,
      Interaction: 600,
    },
    clientBasedCORS: (_ctx, origin) => origins.has(origin),
    interactions: { url: (_ctx, interaction) => `/interaction/${interaction.uid}` },
    findAccount: async (_ctx, id) => {
      const user = findUser(id);
      if (!user) return undefined;
      return {
        accountId: id,
        claims: async () => ({ sub: id, name: user.name, email: user.email, org: ORG }),
      };
    },
    // First-party apps: the user never sees a consent screen. An existing grant is reused, otherwise
    // one is created on the spot covering the requested scopes and the one resource.
    loadExistingGrant: async (ctx) => {
      const grantId =
        ctx.oidc.result?.consent?.grantId || ctx.oidc.session.grantIdFor(ctx.oidc.client.clientId);
      if (grantId) return ctx.oidc.provider.Grant.find(grantId);
      if (ctx.oidc.session.accountId) {
        const grant = new ctx.oidc.provider.Grant({
          clientId: ctx.oidc.client.clientId,
          accountId: ctx.oidc.session.accountId,
        });
        grant.addOIDCScope(SCOPE);
        grant.addResourceScope(RESOURCE, SCOPE);
        await grant.save();
        return grant;
      }
      return undefined;
    },
    extraTokenClaims: async (_ctx, token) => {
      const user = token.accountId ? findUser(token.accountId) : undefined;
      return user ? { name: user.name, email: user.email, org: ORG } : {};
    },
    features: {
      devInteractions: { enabled: false },
      resourceIndicators: {
        enabled: true,
        defaultResource: async () => RESOURCE,
        useGrantedResource: async () => true,
        getResourceServerInfo: async (_ctx, resourceIndicator) => {
          if (resourceIndicator !== RESOURCE) throw new errors.InvalidTarget();
          return {
            scope: SCOPE,
            audience: RESOURCE,
            accessTokenTTL: 3600,
            accessTokenFormat: 'jwt',
            jwt: { sign: { alg: 'RS256' } },
          };
        },
      },
      rpInitiatedLogout: {
        enabled: true,
        // Single sign-out with no extra click: the page posts its own form.
        logoutSource: async (ctx, form) => {
          ctx.type = 'html';
          const action = /action="([^"]+)"/.exec(form)?.[1] ?? '';
          const secret = /name="xsrf" value="([^"]+)"/.exec(form)?.[1] ?? '';
          ctx.body = logoutPage({ action, secret });
        },
        postLogoutSuccessSource: async (ctx) => {
          ctx.type = 'html';
          ctx.body = messagePage('Signed out', 'You are signed out of every Tunako app.');
        },
      },
    },
  });
  return { provider, publicJwk, publicKey };
}

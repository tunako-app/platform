import { rawId } from './helpers';

/**
 * The people and places of the tests, as OpenFGA tuples (the model of poc/infra/openfga, which the real
 * stack's seed also writes): alice, bob and carol are in the organization; #general is for everyone;
 * #direction is alice and bob only.
 */
export const baseTuples = [
  ...['alice', 'bob', 'carol'].map((u) => ({
    user: `user:${u}`,
    relation: 'member',
    object: 'organization:acme',
  })),
  { user: 'organization:acme', relation: 'org', object: 'channel:general' },
  { user: 'user:alice', relation: 'member', object: 'channel:direction' },
  { user: 'user:bob', relation: 'member', object: 'channel:direction' },
];

export const CHANNEL_GENERAL = 'urn:tunako:acme:chat:channel:general';
export const CHANNEL_DIRECTION = 'urn:tunako:acme:chat:channel:direction';

export const inChannel = (messageUrn: string, channel: 'general' | 'direction') => ({
  user: `channel:${channel}`,
  relation: 'channel',
  object: `message:${rawId(messageUrn)}`,
});

import { describe, expect, it } from 'vitest';
import { extractUrns, fgaObjectOf, formatUrn, parseUrn, urlToUrn, urnToUrl } from './urn.js';

const ctx = {
  org: 'acme',
  apps: {
    chat: 'http://localhost:4101',
    tasks: 'http://localhost:4102',
    drive: 'http://localhost:4103',
  },
};
const FILE = 'urn:tunako:acme:drive:file:5f0c9a1e-77d2-4b8e-9c01-aaaaaaaaaaaa';

describe('urn', () => {
  it('parses and formats a URN', () => {
    const p = parseUrn(FILE);
    expect(p).toEqual({
      org: 'acme',
      app: 'drive',
      type: 'file',
      id: '5f0c9a1e-77d2-4b8e-9c01-aaaaaaaaaaaa',
    });
    expect(p && formatUrn(p)).toBe(FILE);
  });

  it('accepts slug ids (channels) and rejects malformed URNs', () => {
    expect(parseUrn('urn:tunako:acme:chat:channel:general')?.id).toBe('general');
    for (const bad of [
      '',
      'urn:tunako:acme:drive:file',
      'urn:other:acme:drive:file:1',
      'urn:tunako:acme:drive:file:a b',
      `${FILE}/x`,
    ]) {
      expect(parseUrn(bad)).toBeNull();
    }
  });

  it('maps a URN to its OpenFGA object and view relation', () => {
    expect(fgaObjectOf(FILE)).toEqual({
      object: 'file:5f0c9a1e-77d2-4b8e-9c01-aaaaaaaaaaaa',
      relation: 'viewer',
    });
    expect(fgaObjectOf('urn:tunako:acme:chat:channel:direction')).toEqual({
      object: 'channel:direction',
      relation: 'member',
    });
    expect(fgaObjectOf('urn:tunako:acme:drive:folder:f1')).toEqual({
      object: 'folder:f1',
      relation: 'viewer',
    });
    expect(fgaObjectOf('urn:tunako:acme:people:employee:e1')).toEqual({
      object: 'employee:e1',
      relation: 'viewer',
    });
    expect(fgaObjectOf('urn:tunako:acme:id:team:t1')).toEqual({ object: 'team:t1', relation: 'member' });
    // A user is a subject, not a viewable object.
    expect(fgaObjectOf('urn:tunako:acme:id:user:alice')).toBeNull();
    expect(fgaObjectOf('nope')).toBeNull();
  });

  describe('urlToUrn', () => {
    it('passes a URN through', () => {
      expect(urlToUrn(FILE, ctx)).toBe(FILE);
    });
    it('converts the /r/<urn> web URL', () => {
      expect(urlToUrn(urnToUrl(FILE, ctx.apps.drive), ctx)).toBe(FILE);
      expect(urlToUrn(`http://localhost:4103/r/${encodeURIComponent(FILE)}`, ctx)).toBe(FILE);
    });
    it('converts an app pretty URL', () => {
      expect(urlToUrn('http://localhost:4103/files/abc123', ctx)).toBe('urn:tunako:acme:drive:file:abc123');
      expect(urlToUrn('http://localhost:4102/tasks/t-9/', ctx)).toBe('urn:tunako:acme:tasks:task:t-9');
      expect(urlToUrn('http://localhost:4101/channels/general', ctx)).toBe(
        'urn:tunako:acme:chat:channel:general',
      );
    });
    it('returns null for unknown origins and unknown paths', () => {
      expect(urlToUrn(`http://evil.example/r/${FILE}`, ctx)).toBeNull();
      expect(urlToUrn('http://localhost:4103/settings', ctx)).toBeNull();
      expect(urlToUrn('not a url', ctx)).toBeNull();
    });
  });

  it('extracts every URN and known URL from free text, deduplicated', () => {
    const text = `see ${FILE} and http://localhost:4103/files/abc123. Again ${FILE} plus https://example.com/x`;
    expect(extractUrns(text, ctx)).toEqual([FILE, 'urn:tunako:acme:drive:file:abc123']);
  });
});

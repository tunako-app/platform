import type { QueryClient } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { INBOX_CHANGED } from '@tunako/contracts/wire';
import { describe, expect, it, vi } from 'vitest';
import { useLive } from '../src/live.js';
import { newClient, sessionWith, wrapper } from './helpers.js';

const TASK = 'urn:tunako:acme:tasks:task:t1';
const sse = (e: { type: string; subject: string }) => `data: ${JSON.stringify(e)}\n\n`;

/** A hub stream the test writes to: what `fetch('/api/live')` would hand the browser. */
function fakeStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => (controller = c) });
  return {
    response: () => new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
    send: (text: string) => controller.enqueue(encoder.encode(text)),
    end: () => controller.close(),
  };
}

const Probe = () => <p>{useLive().connected ? 'connected' : 'down'}</p>;

/** One cached query per key, so the test can see which ones an event flagged as stale. */
function seed(client: QueryClient, keys: unknown[][]) {
  for (const key of keys) client.setQueryData(key, 'x');
  return (key: unknown[]) => client.getQueryState(key)?.isInvalidated === true;
}

describe('useLive', () => {
  it('invalidates the queries an event touches, by app and URN, with the bearer token', async () => {
    const stream = fakeStream();
    const fetchMock = vi.fn(async () => stream.response());
    vi.stubGlobal('fetch', fetchMock);
    const client = newClient();
    const stale = seed(client, [
      ['card', TASK],
      ['card', 'urn:tunako:acme:drive:file:f1'],
      ['tasks', 'list'],
      ['chat', 'thread'],
      ['links', 'urn:tunako:acme:drive:file:f1'],
      ['inbox'],
      ['directory'],
    ]);
    render(<Probe />, { wrapper: wrapper(sessionWith(['id', 'chat', 'tasks', 'drive']), client) });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://hub.test/api/live');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token');
    await waitFor(() => expect(client.getQueryState(['inbox'])?.isInvalidated).toBe(true)); // refreshed on connect
    for (const key of [['card', TASK], ['inbox'], ['directory']]) client.setQueryData(key, 'x'); // fresh again
    client.setQueryData(['tasks', 'list'], 'x');
    client.setQueryData(['chat', 'thread'], 'x');
    client.setQueryData(['card', 'urn:tunako:acme:drive:file:f1'], 'x');
    client.setQueryData(['links', 'urn:tunako:acme:drive:file:f1'], 'x');

    stream.send(': ping\n\n'); // a heartbeat changes nothing
    stream.send(sse({ type: 'app.tunako.tasks.task.completed', subject: TASK }));
    await waitFor(() => expect(stale(['card', TASK])).toBe(true));
    expect(stale(['tasks', 'list'])).toBe(true); // the owning app
    expect(stale(['links', 'urn:tunako:acme:drive:file:f1'])).toBe(true); // any links panel
    expect(stale(['chat', 'thread'])).toBe(false);
    expect(stale(['card', 'urn:tunako:acme:drive:file:f1'])).toBe(false);
    expect(stale(['inbox'])).toBe(false);
    expect(stale(['directory'])).toBe(false);

    stream.send(sse({ type: INBOX_CHANGED, subject: TASK }));
    await waitFor(() => expect(stale(['inbox'])).toBe(true));
    expect(stale(['directory'])).toBe(false);
  });

  it('polls every 30 s while the stream is down, and reconnects with backoff', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => {
      throw new Error('hub is down');
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = newClient();
    const stale = seed(client, [['tasks', 'list']]);
    const { getByText } = render(<Probe />, { wrapper: wrapper(sessionWith(['id', 'tasks']), client) });

    await vi.advanceTimersByTimeAsync(0);
    expect(getByText('down')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000); // first retry after 1 s
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2_000); // then 2 s
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(stale(['tasks', 'list'])).toBe(false);
    await vi.advanceTimersByTimeAsync(27_000); // 30 s since the first failure
    expect(stale(['tasks', 'list'])).toBe(true);
  });
});

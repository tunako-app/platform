import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { parseUrn } from '@tunako/contracts/urn';
import { INBOX_CHANGED, type LiveEvent } from '@tunako/contracts/wire';
import { useEffect, useState } from 'react';
import { type Api, useApi } from './session.js';

const POLL_MS = 30_000; // the fallback while the stream is down
const IDLE_MS = 60_000; // the hub pings every 20 s: three missed pings and the connection is dead
const BACKOFF_FIRST_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;

/**
 * Refreshes what an event touches. A query is touched when its key starts with the app that owns the
 * event's subject (`['tasks', ...]`), when its key holds the subject URN (`['card', urn]`), or when it is
 * a links panel (`['links', ...]`: any object may now cite or stop citing the one it shows). An inbox
 * change refreshes `['inbox']`. Apps get this for free by starting their query keys with their own id.
 */
export function invalidateFor(qc: QueryClient, event: LiveEvent): void {
  const app = parseUrn(event.subject)?.app;
  void qc.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey[0] === app ||
      queryKey.includes(event.subject) ||
      queryKey[0] === 'links' ||
      (event.type === INBOX_CHANGED && queryKey[0] === 'inbox'),
  });
}

/** Reads the hub's stream until it ends. Throws when it cannot be opened. */
async function readStream(
  hub: Api,
  stop: AbortSignal,
  onOpen: () => void,
  onEvent: (e: LiveEvent) => void,
): Promise<void> {
  const connection = new AbortController();
  stop.addEventListener('abort', () => connection.abort());
  let idle: ReturnType<typeof setTimeout> | undefined;
  const watch = () => {
    clearTimeout(idle);
    idle = setTimeout(() => connection.abort(), IDLE_MS);
  };
  try {
    watch();
    const res = await hub.request('/api/live', {
      headers: { Accept: 'text/event-stream' },
      signal: connection.signal,
    });
    if (!res.ok || !res.body) throw new Error(`live stream answered ${res.status}`);
    onOpen();
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      watch();
      buffer += decoder.decode(value, { stream: true });
      const messages = buffer.split('\n\n');
      buffer = messages.pop() ?? '';
      for (const message of messages) {
        // Lines starting with `:` are the heartbeat comment, ignored.
        const data = message.split('\n').find((l) => l.startsWith('data:'));
        if (data) onEvent(JSON.parse(data.slice(5)));
      }
    }
  } finally {
    clearTimeout(idle);
    connection.abort();
  }
}

/**
 * Connects to the hub's `GET /api/live` (SSE over `fetch`, the token in the header) and refreshes the
 * queries each event touches, see {@link invalidateFor}. While the stream is down it refreshes everything
 * every 30 s, reconnects with a growing delay (1 s up to 30 s), and refreshes everything once when it is
 * back, for what it missed. `TunakoApp` already calls it: use it yourself only without `TunakoApp`.
 */
export function useLive(): { connected: boolean } {
  const hub = useApi('hub');
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    let poll: ReturnType<typeof setInterval> | undefined;
    const stopPolling = () => {
      clearInterval(poll);
      poll = undefined;
    };
    const startPolling = () => {
      poll ??= setInterval(() => void qc.invalidateQueries(), POLL_MS);
    };
    const onOpen = () => {
      setConnected(true);
      stopPolling();
      void qc.invalidateQueries();
    };

    void (async () => {
      let wait = BACKOFF_FIRST_MS;
      while (!stop.signal.aborted) {
        const opened = () => {
          wait = BACKOFF_FIRST_MS;
          onOpen();
        };
        try {
          await readStream(hub, stop.signal, opened, (e) => invalidateFor(qc, e));
        } catch {
          // fall through: the stream could not be opened or broke
        }
        if (stop.signal.aborted) return;
        setConnected(false);
        startPolling();
        await new Promise((r) => setTimeout(r, wait));
        wait = Math.min(wait * 2, BACKOFF_MAX_MS);
      }
    })();

    return () => {
      stop.abort();
      stopPolling();
    };
  }, [hub, qc]);

  return { connected };
}

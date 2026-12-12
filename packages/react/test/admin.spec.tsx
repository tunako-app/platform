import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useIsAdmin } from '../src/admin.js';
import { useApi } from '../src/session.js';
import { json, sessionWith, stubFetch, wrapper } from './helpers.js';

function Probe({ probe }: { probe?: () => Promise<boolean> }) {
  return <p>{useIsAdmin(probe) ? 'admin' : 'not admin'}</p>;
}

describe('useIsAdmin', () => {
  it('reads the role claim of the token and does not call the probe', () => {
    const probe = vi.fn(async () => false);
    const session = sessionWith(['id']);
    session.user = { ...session.user, role: 'admin' };
    render(<Probe probe={probe} />, { wrapper: wrapper(session) });
    expect(screen.getByText('admin')).toBeTruthy();
    expect(probe).not.toHaveBeenCalled();
  });

  it('is false for another role, whatever the probe says', () => {
    const session = sessionWith(['id']);
    session.user = { ...session.user, role: 'member' };
    render(<Probe probe={async () => true} />, { wrapper: wrapper(session) });
    expect(screen.getByText('not admin')).toBeTruthy();
  });

  it('asks the probe when the token has no role', async () => {
    render(<Probe probe={async () => true} />, { wrapper: wrapper(sessionWith(['id'])) });
    expect(await screen.findByText('admin')).toBeTruthy();
  });

  it('is false with no role and no probe', () => {
    render(<Probe />, { wrapper: wrapper(sessionWith(['id'])) });
    expect(screen.getByText('not admin')).toBeTruthy();
  });
});

function Writer() {
  const tasks = useApi('tasks');
  return (
    <button
      type="button"
      onClick={async () => {
        await tasks.put('/api/a', { x: 1 });
        await tasks.patch('/api/b', { y: 2 });
        await tasks.del('/api/c');
      }}
    >
      go
    </button>
  );
}

describe('useApi put, patch, del', () => {
  it('send the right method, body and token', async () => {
    const fetchMock = stubFetch({ 'tasks.test': () => json({ ok: true }) });
    render(<Writer />, { wrapper: wrapper(sessionWith(['id', 'tasks'])) });
    screen.getByText('go').click();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const calls = fetchMock.mock.calls.map(([url, init]) => [String(url), init?.method, init?.body]);
    expect(calls).toEqual([
      ['http://tasks.test/api/a', 'PUT', '{"x":1}'],
      ['http://tasks.test/api/b', 'PATCH', '{"y":2}'],
      ['http://tasks.test/api/c', 'DELETE', undefined],
    ]);
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer token');
  });
});

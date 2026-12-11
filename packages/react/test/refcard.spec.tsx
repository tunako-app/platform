import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RefCard, RefChip } from '../src/refcard.js';
import { json, sessionWith, stubFetch, wrapper } from './helpers.js';

const TASK = 'urn:tunako:acme:tasks:task:t1';
const state = () => screen.getByTestId('ref-card').getAttribute('data-state');

describe('RefCard', () => {
  const all = sessionWith(['id', 'chat', 'tasks', 'drive']);

  it('shows the card of the owning app, with the user token', async () => {
    const fetchMock = stubFetch({
      '/api/refs/describe': {
        urn: TASK,
        app: 'tasks',
        type: 'task',
        title: 'Chase the paperwork',
        state: 'open',
        url: 'http://tasks.test/r/x',
      },
    });
    render(<RefCard urn={TASK} />, { wrapper: wrapper(all) });
    expect(state()).toBe('loading');
    await waitFor(() => expect(state()).toBe('ok'));
    expect(screen.getByText('Chase the paperwork')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://tasks.test/api/refs/describe?urn=${encodeURIComponent(TASK)}`);
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token');
  });

  it('shows only a lock for a restricted object (403)', async () => {
    stubFetch({ '/api/refs/describe': () => json({ urn: TASK, restricted: true }, 403) });
    render(<RefCard urn={TASK} />, { wrapper: wrapper(all) });
    await waitFor(() => expect(state()).toBe('restricted'));
    expect(screen.getByText('Restricted: you do not have access')).toBeTruthy();
  });

  it('shows "No longer available" for a deleted object (404)', async () => {
    stubFetch({ '/api/refs/describe': () => json({ urn: TASK, missing: true }, 404) });
    render(<RefCard urn={TASK} />, { wrapper: wrapper(all) });
    await waitFor(() => expect(state()).toBe('missing'));
    expect(screen.getByText('No longer available')).toBeTruthy();
  });

  it('shows "Unavailable right now" when the app fails', async () => {
    stubFetch({ '/api/refs/describe': () => json({}, 500) });
    render(<RefCard urn={TASK} />, { wrapper: wrapper(all) });
    await waitFor(() => expect(state()).toBe('unavailable'));
  });

  it('says the app is not enabled, and does not call it', () => {
    const fetchMock = stubFetch({});
    render(<RefCard urn={TASK} />, { wrapper: wrapper(sessionWith(['id', 'chat', 'drive'])) });
    expect(state()).toBe('disabled');
    expect(screen.getByText('Tasks is not enabled in this organization')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('the chip says so too', () => {
    stubFetch({});
    render(<RefChip urn={TASK} />, { wrapper: wrapper(sessionWith(['id', 'chat'])) });
    expect(screen.getByTestId('ref-chip').textContent).toBe('Tasks is not enabled');
  });
});

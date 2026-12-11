import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Discussion } from '../src/discussion.js';
import { json, sessionWith, stubFetch, wrapper } from './helpers.js';

const FILE = 'urn:tunako:acme:drive:file:f1';

describe('Discussion', () => {
  it('says it needs Chat when Chat is disabled, and asks nobody', () => {
    const fetchMock = stubFetch({});
    render(<Discussion urn={FILE} />, { wrapper: wrapper(sessionWith(['id', 'drive'])) });
    expect(screen.getByText('Discussion needs Chat')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the thread of Chat and posts a comment to it', async () => {
    const message = {
      urn: 'urn:tunako:acme:chat:message:m1',
      authorId: 'bob',
      text: 'Looks good',
      createdAt: '2026-01-01T10:00:00Z',
    };
    const fetchMock = stubFetch({
      '/api/threads': () =>
        json({ about: FILE, threadUrn: 'urn:tunako:acme:chat:thread:t1', messages: [message] }),
    });
    render(<Discussion urn={FILE} />, { wrapper: wrapper(sessionWith(['id', 'chat', 'drive'])) });
    await screen.findByText('Looks good');

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Thanks' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([, init]) => (init as RequestInit | undefined)?.method === 'POST',
      );
      expect(post?.[0]).toBe(`http://chat.test/api/threads?about=${encodeURIComponent(FILE)}`);
      expect(post?.[1]?.body).toBe(JSON.stringify({ text: 'Thanks' }));
    });
  });
});

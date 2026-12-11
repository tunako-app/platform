import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Thread, ThreadMessage } from '@tunako/contracts/wire';
import { type FormEvent, useState } from 'react';
import { useApps } from './apps.js';
import { useDirectory } from './directory.js';
import { ApiError, useApi } from './session.js';

/** The thread needs Chat: split in two so the hooks below only run when Chat is there. */
export function Discussion({ urn }: { urn: string }) {
  const { isEnabled } = useApps();
  if (!isEnabled('chat')) {
    return (
      <p className="tk-muted" data-testid="discussion-off">
        Discussion needs Chat
      </p>
    );
  }
  return <ThreadView urn={urn} />;
}

function ThreadView({ urn }: { urn: string }) {
  const chat = useApi('chat');
  const qc = useQueryClient();
  const { nameOf } = useDirectory();
  const [text, setText] = useState('');
  const path = `/api/threads?about=${encodeURIComponent(urn)}`;
  // Keyed by `chat` first, so every Chat event refreshes the thread (see `invalidateFor`).
  const key = ['chat', 'thread', urn];
  const { data, isPending, error } = useQuery({ queryKey: key, queryFn: () => chat.get<Thread>(path) });
  const post = useMutation({
    mutationFn: (body: string) => chat.post<ThreadMessage>(path, { text: body }),
    onSuccess: () => {
      setText('');
      return qc.invalidateQueries({ queryKey: key });
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) post.mutate(text.trim());
  };
  const denied = error instanceof ApiError && error.status === 403;

  return (
    <section className="tk-discussion" aria-labelledby="tk-discussion-title" data-testid="discussion">
      <h2 id="tk-discussion-title" className="tk-links__title">
        Discussion
      </h2>
      {isPending ? <p className="tk-muted">Loading discussion...</p> : null}
      {denied ? <p className="tk-muted">You may not view this object.</p> : null}
      {error && !denied ? <p className="tk-muted">The discussion is unavailable right now.</p> : null}
      {data?.messages.length === 0 ? <p className="tk-muted">No comment yet.</p> : null}
      <ul className="tk-list">
        {data?.messages.map((m) => (
          <li key={m.urn} className="tk-discussion__message">
            <span className="tk-discussion__author">{nameOf(m.authorId)}</span>{' '}
            <time className="tk-muted" dateTime={m.createdAt}>
              {new Date(m.createdAt).toLocaleString()}
            </time>
            <p className="tk-discussion__text">{m.text}</p>
          </li>
        ))}
      </ul>
      {denied ? null : (
        <form onSubmit={submit} className="tk-discussion__form">
          <label htmlFor="tk-discussion-text" className="tk-sr-only">
            Add a comment
          </label>
          <textarea
            id="tk-discussion-text"
            className="tk-input"
            rows={2}
            placeholder="Add a comment"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="tk-btn tk-btn--primary" disabled={post.isPending || !text.trim()}>
            Comment
          </button>
          {post.isError ? <p className="tk-error">The comment was not sent.</p> : null}
        </form>
      )}
    </section>
  );
}

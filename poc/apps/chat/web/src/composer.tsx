import { useId, useRef, useState } from 'react';
import { usePostMessage } from './api';

/** Enter sends, Shift+Enter inserts a new line. */
export function Composer({ channelId, channelName }: { channelId: string; channelName: string }) {
  const id = useId();
  const [text, setText] = useState('');
  const post = usePostMessage(channelId);
  const ref = useRef<HTMLTextAreaElement>(null);
  const empty = text.trim().length === 0;

  const send = () => {
    if (empty || post.isPending) return;
    post.mutate(text, {
      onSuccess: () => {
        setText('');
        ref.current?.focus();
      },
    });
  };

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label htmlFor={id} className="tk-sr-only">
        Message #{channelName}
      </label>
      <textarea
        id={id}
        ref={ref}
        className="composer__input"
        rows={2}
        placeholder={`Message #${channelName}`}
        value={text}
        maxLength={4000}
        aria-describedby={`${id}-hint`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="composer__bar">
        <span id={`${id}-hint`} className="composer__hint">
          Enter to send, Shift+Enter for a new line. Paste a Tunako link to share it as a card.
        </span>
        <button type="submit" className="tk-btn tk-btn--primary" disabled={empty || post.isPending}>
          {post.isPending ? 'Sending...' : 'Send'}
        </button>
      </div>
      {post.isError ? (
        <p role="alert" className="tk-error composer__error">
          The message could not be sent. Try again.
        </p>
      ) : null}
    </form>
  );
}

import { RefCard, RefChip, urnToUrl, useConfig, useCreateTask, useDismiss } from '@tunako-poc/web';
import { useRef, useState } from 'react';
import type { Message } from './api';
import { splitText } from './compose';
import { avatarColor, formatTime, initial } from './format';

const TITLE_MAX = 120;

function Avatar({ userId, name }: { userId: string; name: string }) {
  return (
    <span className="avatar" style={{ background: avatarColor(userId) }} aria-hidden="true">
      {initial(name)}
    </span>
  );
}

/** "<name> completed a task", then the task's card: quieter, indented under the source message. */
function SystemMessage({ message, name }: { message: Message; name: string }) {
  return (
    <div className="system" data-testid="system-message" id={`m-${message.id}`}>
      <p className="system__line">
        <span className="system__dot" aria-hidden="true" />
        <span>
          <strong>{name}</strong> {message.text}
        </span>
        <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
      </p>
      {message.taskUrn ? <RefCard urn={message.taskUrn} /> : null}
    </div>
  );
}

/**
 * The always-visible "..." on a user message and its small menu: create a task from the message (its card
 * then shows under the text), or copy the message's link.
 */
function MessageActions({ message }: { message: Message }) {
  const config = useConfig();
  const create = useCreateTask();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));

  return (
    <>
      <div className="msg__actions" ref={box}>
        <button
          type="button"
          className="tk-btn tk-btn--small"
          aria-label="Message actions"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setCopied(false);
          }}
        >
          ...
        </button>
        {open ? (
          <div className="msg__menu tk-popover">
            <button
              type="button"
              className="tk-btn tk-btn--ghost"
              disabled={create.isPending || create.isSuccess}
              onClick={() => {
                create.mutate({ title: message.text.slice(0, TITLE_MAX), sourceUrn: message.urn });
                setOpen(false);
              }}
            >
              Create task
            </button>
            <button
              type="button"
              className="tk-btn tk-btn--ghost"
              onClick={() => {
                void navigator.clipboard.writeText(urnToUrl(message.urn, config.apps.chat));
                setCopied(true);
              }}
            >
              {copied ? 'Link copied' : 'Copy link'}
            </button>
          </div>
        ) : null}
      </div>
      {create.data ? (
        <div className="tk-created" data-testid="created-task">
          <RefCard urn={create.data.urn} />
        </div>
      ) : null}
      {create.isError ? (
        <p role="alert" className="tk-error">
          Could not create the task.
        </p>
      ) : null}
    </>
  );
}

/** The text with every Tunako URN or link turned into a chip and every mention into the person's name. */
function Text({ message, nameOf }: { message: Message; nameOf: (id: string) => string }) {
  const config = useConfig();
  const parts = splitText(message.text, { org: config.org, apps: config.apps });
  // A message that is only links shows only their cards (under it), not an empty line of chips.
  if (parts.every((p) => 'urn' in p || ('text' in p && p.text.trim() === ''))) return null;
  return (
    <p className="msg__text">
      {parts.map((p) =>
        'text' in p ? (
          p.text
        ) : 'urn' in p ? (
          <RefChip key={p.at} urn={p.urn} />
        ) : (
          <span key={p.at} className="tk-chip" data-testid="mention-chip">
            @{nameOf(p.userId)}
          </span>
        ),
      )}
    </p>
  );
}

export function MessageItem({
  message,
  replies,
  nameOf,
  highlighted,
}: {
  message: Message;
  replies: Message[];
  nameOf: (id: string) => string;
  highlighted: boolean;
}) {
  const name = nameOf(message.authorId);
  return (
    <li className="msg-wrap">
      <article
        id={`m-${message.id}`}
        className={`msg${highlighted ? ' msg--highlight' : ''}`}
        data-testid="message"
        data-message-urn={message.urn}
        aria-label={`Message from ${name}`}
      >
        <Avatar userId={message.authorId} name={name} />
        <div className="msg__main">
          <header className="msg__head">
            <span className="msg__author">{name}</span>
            <time className="msg__time" dateTime={message.createdAt}>
              {formatTime(message.createdAt)}
            </time>
          </header>
          <Text message={message} nameOf={nameOf} />
          {message.refs.length > 0 ? (
            <ul className="msg__refs tk-list">
              {message.refs.map((urn) => (
                <li key={urn}>
                  <RefCard urn={urn} />
                </li>
              ))}
            </ul>
          ) : null}
          <MessageActions message={message} />
        </div>
      </article>
      {replies.length > 0 ? (
        <ul className="thread tk-list">
          {replies.map((r) => (
            <li key={r.id}>
              <SystemMessage message={r} name={nameOf(r.authorId)} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** A system message whose source message is not in the loaded page: shown on its own. */
export function OrphanSystemMessage({
  message,
  nameOf,
}: {
  message: Message;
  nameOf: (id: string) => string;
}) {
  return (
    <li className="msg-wrap">
      <ul className="thread thread--orphan tk-list">
        <li>
          <SystemMessage message={message} name={nameOf(message.authorId)} />
        </li>
      </ul>
    </li>
  );
}

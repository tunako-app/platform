import { CreateTaskButton, RefCard } from '@tunako-poc/web';
import type { Message } from './api';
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
  const title = message.text.length > TITLE_MAX ? message.text.slice(0, TITLE_MAX) : message.text;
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
          <p className="msg__text">{message.text}</p>
          {message.refs.length > 0 ? (
            <ul className="msg__refs tk-list">
              {message.refs.map((urn) => (
                <li key={urn}>
                  <RefCard urn={urn} />
                </li>
              ))}
            </ul>
          ) : null}
          <div className="msg__actions">
            <CreateTaskButton title={title} sourceUrn={message.urn} />
          </div>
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

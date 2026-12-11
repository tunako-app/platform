import { ApiError, useDirectory } from '@tunako-poc/web';
import { Fragment, useEffect, useMemo, useRef } from 'react';
import { type Message, useMessages } from './api';
import { Composer } from './composer';
import { dayKey, formatDay } from './format';
import { MessageItem, OrphanSystemMessage } from './message-item';

/**
 * The open channel: header, the message list (system messages sit under their source message) and the
 * composer. `focusId` (from `/r/<message urn>`) is scrolled to and highlighted once it is on screen.
 */
export function ChannelView({
  channelId,
  channelName,
  focusId,
}: {
  channelId: string;
  channelName: string;
  focusId?: string;
}) {
  const { data, error, isPending } = useMessages(channelId);
  const { nameOf } = useDirectory();
  const scroller = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const stick = useRef(!focusId);
  const focused = useRef<string | null>(null);

  const { top, repliesOf, orphans } = useMemo(() => split(data ?? []), [data]);

  // Follow new messages while the reader is at the bottom; never yank them away from older ones. A
  // link target (`focusId`) is scrolled to once, as soon as it is on screen. The parent keys this
  // component on (channel, target), so both refs start fresh for each.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !data) return;
    if (focusId && focused.current !== focusId) {
      const target = document.getElementById(`m-${focusId}`);
      if (target) {
        focused.current = focusId;
        stick.current = false;
        target.scrollIntoView({ block: 'center' });
        return;
      }
    }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [data, focusId]);

  // Cards load after the messages and grow the list: keep following the bottom while the reader is there.
  useEffect(() => {
    const el = scroller.current;
    const list = listRef.current;
    if (!el || !list || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(list);
    return () => ro.disconnect();
  }, []);

  const forbidden = error instanceof ApiError && error.status === 403;

  return (
    <section className="channel" aria-label={`#${channelName}`}>
      <header className="channel__head">
        <h1>
          <span className="channel__hash" aria-hidden="true">
            #
          </span>
          {channelName}
        </h1>
      </header>
      {forbidden ? (
        <div className="empty" role="alert">
          <h2>You are not a member of this channel</h2>
          <p className="tk-muted">Ask a member to add you.</p>
        </div>
      ) : (
        <>
          <div
            className="channel__scroll"
            ref={scroller}
            role="log"
            aria-label={`Messages in #${channelName}`}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
          >
            {isPending ? <p className="tk-muted channel__note">Loading messages...</p> : null}
            {data && top.length === 0 && orphans.length === 0 ? (
              <div className="empty">
                <h2>This is the start of #{channelName}</h2>
                <p className="tk-muted">Write the first message below.</p>
              </div>
            ) : null}
            <ol className="msgs tk-list" ref={listRef}>
              {merge(top, orphans).map((entry, i, all) => {
                const m = entry.message;
                const prev = all[i - 1]?.message;
                return (
                  <Fragment key={m.id}>
                    {!prev || dayKey(prev.createdAt) !== dayKey(m.createdAt) ? (
                      <li className="day" aria-hidden="true">
                        <span>{formatDay(m.createdAt)}</span>
                      </li>
                    ) : null}
                    {entry.orphan ? (
                      <OrphanSystemMessage message={m} nameOf={nameOf} />
                    ) : (
                      <MessageItem
                        message={m}
                        replies={repliesOf.get(m.urn) ?? []}
                        nameOf={nameOf}
                        highlighted={m.id === focusId}
                      />
                    )}
                  </Fragment>
                );
              })}
            </ol>
          </div>
          <Composer channelId={channelId} channelName={channelName} />
        </>
      )}
    </section>
  );
}

/** Splits the flat list: user messages in order, system messages grouped under their source. */
function split(messages: Message[]) {
  const byUrn = new Set(messages.map((m) => m.urn));
  const repliesOf = new Map<string, Message[]>();
  const top: Message[] = [];
  const orphans: Message[] = [];
  for (const m of messages) {
    if (m.kind === 'system' && m.threadOf) {
      if (byUrn.has(m.threadOf)) repliesOf.set(m.threadOf, [...(repliesOf.get(m.threadOf) ?? []), m]);
      else orphans.push(m);
    } else top.push(m);
  }
  return { top, repliesOf, orphans };
}

function merge(top: Message[], orphans: Message[]) {
  return [
    ...top.map((message) => ({ message, orphan: false })),
    ...orphans.map((message) => ({ message, orphan: true })),
  ].sort((a, b) => a.message.createdAt.localeCompare(b.message.createdAt));
}

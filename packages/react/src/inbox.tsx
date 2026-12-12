import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Avatar } from './account.js';
import { useApps } from './apps.js';
import { useDirectory } from './directory.js';
import { Icon } from './icons.js';
import { useLabels, usePaths } from './labels.js';
import { RefCard } from './refcard.js';
import { useApi, useConfig } from './session.js';

/** One item of the hub's `GET /api/inbox` (openapi/hub.yaml). */
interface InboxItem {
  id: number;
  reason: 'mention' | 'assigned';
  actorId: string;
  urn: string;
  read: boolean;
}

type Tab = 'all' | 'mention' | 'assigned';

/** The hub's inbox and its unread count. The key starts with `inbox`: `useLive` refreshes it on `inbox.changed`. */
export function useInbox() {
  const hub = useApi('hub');
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['inbox'], queryFn: () => hub.get<InboxItem[]>('/api/inbox') });
  const items = data ?? [];
  const markRead = useMutation({
    mutationFn: () => hub.post('/api/inbox/read'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inbox'] }),
  });
  return { items, unread: items.filter((i) => !i.read).length, markAllRead: () => markRead.mutate() };
}

/** The unread count, as in the mockups: a dark pill with a screen reader text. */
export function UnreadCount({ count, testId }: { count: number; testId?: string }) {
  const labels = useLabels();
  if (count === 0) return null;
  return (
    <span className="tk-count" data-testid={testId}>
      {count}
      <span className="tk-sr-only"> {labels.unread}</span>
    </span>
  );
}

/** The "For you" button of the desktop bar. */
export function ForYouButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  const labels = useLabels();
  const { unread } = useInbox();
  return (
    <button
      type="button"
      className="tk-btn tk-bar__btn tk-bar__btn--plain"
      aria-haspopup="true"
      aria-expanded={open}
      data-testid="for-you"
      onClick={onClick}
    >
      <Icon name="bell" />
      {labels.forYou}
      <UnreadCount count={unread} testId="for-you-count" />
    </button>
  );
}

/** "For you": tabs (all, mentions, to do), one card per item with who did it, a link to the full page on Home. */
export function ForYouPanel() {
  const labels = useLabels();
  const paths = usePaths();
  const config = useConfig();
  const { isEnabled } = useApps();
  const { nameOf } = useDirectory();
  const { items, markAllRead, unread } = useInbox();
  const [tab, setTab] = useState<Tab>('all');
  const tabs: [Tab, string][] = [
    ['all', labels.tabAll],
    ['mention', labels.tabMentions],
    ['assigned', labels.tabTodo],
  ];
  const shown = items.filter((i) => tab === 'all' || i.reason === tab);
  const says = { mention: labels.mentioned, assigned: labels.assigned };

  return (
    <div className="tk-foryou" data-testid="for-you-items">
      <div className="tk-foryou__head">
        <h2>{labels.forYou}</h2>
        {unread > 0 ? (
          <button type="button" className="tk-link" onClick={markAllRead}>
            {labels.markAllRead}
          </button>
        ) : null}
      </div>
      <div role="tablist" className="tk-tabs" aria-label={labels.forYou}>
        {tabs.map(([id, text]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className="tk-tabs__tab"
            onClick={() => setTab(id)}
          >
            {text}
          </button>
        ))}
      </div>
      {shown.length === 0 ? <p className="tk-muted">{labels.nothingForYou}</p> : null}
      <ul className="tk-list">
        {shown.map((i) => (
          <li key={i.id} className="tk-foryou__item">
            <Avatar name={nameOf(i.actorId)} size={28} />
            <div>
              <p className="tk-foryou__line">
                {i.read ? null : <span className="tk-dot" role="img" aria-label={labels.unread} />}
                <strong>{nameOf(i.actorId)}</strong> {says[i.reason]}
              </p>
              <RefCard urn={i.urn} />
            </div>
          </li>
        ))}
      </ul>
      {isEnabled('home') ? (
        <a className="tk-foryou__all" href={`${config.apps.home}${paths.forYou}`}>
          {labels.seeAllForYou}
        </a>
      ) : null}
    </div>
  );
}

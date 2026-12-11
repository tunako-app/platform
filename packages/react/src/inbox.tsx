import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useDirectory } from './directory.js';
import { RefCard } from './refcard.js';
import { useApi } from './session.js';
import { useDismiss } from './use-dismiss.js';

/** One item of the hub's `GET /api/inbox` (openapi/hub.yaml). */
interface InboxItem {
  id: number;
  reason: 'mention' | 'assigned';
  actorId: string;
  urn: string;
  read: boolean;
}

const WHAT = { mention: 'mentioned you', assigned: 'assigned you a task' };

/**
 * "For you" in the bar: the unread count, and a popover of the hub's inbox (one card per item, with who
 * did it). Opening it marks everything read. The key starts with `inbox`: `useLive` refreshes it on
 * `inbox.changed`.
 */
export function ForYou() {
  const hub = useApi('hub');
  const qc = useQueryClient();
  const { nameOf } = useDirectory();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const popId = useId();
  const { data } = useQuery({ queryKey: ['inbox'], queryFn: () => hub.get<InboxItem[]>('/api/inbox') });
  const items = data ?? [];
  const unread = items.filter((i) => !i.read).length;
  const markRead = useMutation({
    mutationFn: () => hub.post('/api/inbox/read'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inbox'] }),
  });
  useDismiss(box, open, () => setOpen(false));

  return (
    <div className="tk-foryou" ref={box}>
      <button
        type="button"
        className="tk-btn tk-btn--ghost"
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        data-testid="for-you"
        onClick={() => {
          setOpen(!open);
          if (!open && unread > 0) markRead.mutate();
        }}
      >
        For you
        {unread > 0 ? (
          <span className="tk-badge tk-foryou__count" data-testid="for-you-count">
            {unread}
            <span className="tk-sr-only"> unread</span>
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="tk-popover tk-foryou__pop" id={popId} data-testid="for-you-items">
          {items.length === 0 ? <p className="tk-muted">Nothing for you yet.</p> : null}
          <ul className="tk-list">
            {items.map((i) => (
              <li key={i.id}>
                <p className="tk-foryou__line">
                  {nameOf(i.actorId)} {WHAT[i.reason]}
                </p>
                <RefCard urn={i.urn} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

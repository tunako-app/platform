import { ApiError, TunakoApp, TunakoBar } from '@tunako-poc/web';
import { BrowserRouter, Link, Navigate, Route, Routes, useParams } from 'react-router';
import { type Channel, useChannels, useResolveUrn } from './api';
import { ChannelView } from './channel-view';

function Sidebar({ channels, activeId }: { channels: Channel[] | undefined; activeId?: string }) {
  return (
    <nav className="sidebar" aria-label="Channels">
      <h2 className="sidebar__title">Channels</h2>
      <ul className="tk-list">
        {(channels ?? []).map((c) => (
          <li key={c.id}>
            <Link
              to={`/c/${c.id}`}
              className="sidebar__link"
              aria-current={c.id === activeId ? 'page' : undefined}
            >
              <span className="sidebar__hash" aria-hidden="true">
                #
              </span>
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Frame({ channelId, focusId }: { channelId: string; focusId?: string }) {
  const { data: channels, isPending } = useChannels();
  const channel = channels?.find((c) => c.id === channelId);
  return (
    <div className="chat">
      <Sidebar channels={channels} activeId={channelId} />
      <main className="chat__main">
        {channel ? (
          <ChannelView
            key={`${channel.id}:${focusId ?? ''}`}
            channelId={channel.id}
            channelName={channel.name}
            focusId={focusId}
          />
        ) : isPending ? (
          <p className="tk-muted channel__note">Loading...</p>
        ) : (
          <div className="empty" role="alert">
            <h2>This channel is not available to you</h2>
            <p className="tk-muted">Pick one of your channels on the left.</p>
          </div>
        )}
      </main>
    </div>
  );
}

function ChannelRoute() {
  const { channelId = 'general' } = useParams();
  return <Frame channelId={channelId} />;
}

/** `/r/:urn`: the canonical URL of a message or a channel (what a card links to). */
function ObjectRoute() {
  const { urn } = useParams();
  const { data, error } = useResolveUrn(urn);
  if (error) {
    const restricted = error instanceof ApiError && error.status === 403;
    return (
      <div className="chat">
        <Sidebar channels={undefined} />
        <main className="chat__main">
          <div className="empty" role="alert">
            <h2>{restricted ? 'Restricted: you do not have access' : 'No longer available'}</h2>
            <p className="tk-muted">
              <Link to="/c/general">Back to #general</Link>
            </p>
          </div>
        </main>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="chat">
        <Sidebar channels={undefined} />
        <main className="chat__main">
          <p className="tk-muted channel__note">Opening...</p>
        </main>
      </div>
    );
  }
  return <Frame channelId={data.channelId} focusId={data.messageId} />;
}

export function App() {
  return (
    <TunakoApp>
      <div className="tk-page">
        <TunakoBar />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/c/general" replace />} />
            <Route path="/c/:channelId" element={<ChannelRoute />} />
            <Route path="/r/:urn" element={<ObjectRoute />} />
            <Route path="*" element={<Navigate to="/c/general" replace />} />
          </Routes>
        </BrowserRouter>
      </div>
    </TunakoApp>
  );
}

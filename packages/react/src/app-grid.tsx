import { useQueries, useQuery } from '@tanstack/react-query';
import type { AppId } from '@tunako/contracts/apps';
import { type EnabledApp, useApps } from './apps.js';
import { Icon } from './icons.js';
import { fill, useLabels } from './labels.js';
import { AppMark } from './marks.js';
import { useApi, useApiFor, useConfig } from './session.js';

/**
 * The apps in the order the switcher shows them: the user's pins first (from the `pins` prop, else from
 * Home's `/api/me/pins` when Home is enabled), then the others in the order of the manifest. A pin of a
 * disabled app is ignored. With no pin at all, nobody is "pinned" and every app is in the second list.
 */
function usePinned(pinsProp: AppId[] | undefined): { pinned: EnabledApp[]; rest: EnabledApp[] } {
  const { apps, isEnabled } = useApps();
  const home = useApi('home');
  const { data } = useQuery({
    queryKey: ['home', 'pins'],
    queryFn: () => home.get<{ apps: string[] }>('/api/me/pins'),
    enabled: pinsProp === undefined && isEnabled('home'),
  });
  const ids = [...new Set(pinsProp ?? data?.apps ?? [])];
  const pinned = ids.flatMap((id) => apps.filter((a) => a.id === id));
  return { pinned, rest: apps.filter((a) => !pinned.includes(a)) };
}

/** The "to do" count of each enabled app (its own `GET /api/todo`), only fetched while the grid is on screen. */
function useTodoCounts(apps: EnabledApp[]): Record<string, number> {
  const apiFor = useApiFor();
  const results = useQueries({
    queries: apps.map((app) => ({
      queryKey: [app.id, 'todo-count'],
      queryFn: () => apiFor(app.id).get<{ count: number }>('/api/todo'),
      retry: false, // an app without the endpoint answers 404: no badge, no retry
      staleTime: 30_000,
    })),
  });
  return Object.fromEntries(apps.map((app, i) => [app.id, results[i]?.data?.count ?? 0]));
}

function AppTile({ app, count, current }: { app: EnabledApp; count: number; current: boolean }) {
  const labels = useLabels();
  return (
    <a
      href={app.url}
      className={`tk-tile tk-family-${app.family}`}
      aria-current={current ? 'page' : undefined}
    >
      <span className="tk-tile__icon">
        <AppMark app={app.id} size={27} />
        {count > 0 ? (
          <span className="tk-count tk-tile__count">
            {count}
            <span className="tk-sr-only"> {labels.todo}</span>
          </span>
        ) : null}
      </span>
      {app.name}
    </a>
  );
}

/** The grid of the app switcher: pinned apps, then every enabled app. Shared by the dropdown and the phone. */
export function AppGrid({ pins, homeUrl }: { pins?: AppId[]; homeUrl?: string }) {
  const labels = useLabels();
  const config = useConfig();
  const { apps } = useApps();
  const { pinned, rest } = usePinned(pins);
  const todo = useTodoCounts(apps);
  const tiles = (list: EnabledApp[]) => (
    <div className="tk-grid">
      {list.map((app) => (
        <AppTile key={app.id} app={app} count={todo[app.id] ?? 0} current={config.app === app.id} />
      ))}
    </div>
  );
  return (
    <div className="tk-appgrid">
      {pinned.length > 0 ? (
        <section>
          <h2 className="tk-heading">
            <Icon name="pin" size={14} />
            {labels.pinned}
          </h2>
          {tiles(pinned)}
        </section>
      ) : null}
      <section className={pinned.length > 0 ? 'tk-appgrid__rest' : undefined}>
        <h2 className="tk-heading">{labels.allApps}</h2>
        {tiles(rest)}
      </section>
      <footer className="tk-appgrid__foot">
        {homeUrl ? <a href={homeUrl}>{labels.seeAllInHome}</a> : <span />}
        <span>{fill(labels.appCount, { n: apps.length })}</span>
      </footer>
    </div>
  );
}

/** The switcher button: the grid icon, the mark and the name of the app the page belongs to, a chevron. */
export function SwitcherButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  const config = useConfig();
  const { apps } = useApps();
  const labels = useLabels();
  const current = apps.find((a) => a.id === config.app);
  return (
    <button
      type="button"
      className={`tk-switcher${current ? ` tk-family-${current.family}` : ''}`}
      aria-haspopup="true"
      aria-expanded={open}
      aria-label={current ? undefined : labels.apps}
      onClick={onClick}
    >
      <Icon name="grid" />
      {current ? (
        <>
          <AppMark app={current.id} size={22} />
          <span>{current.name}</span>
        </>
      ) : null}
      <Icon name="chevron" size={16} />
    </button>
  );
}

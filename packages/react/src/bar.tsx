import type { AppId } from '@tunako/contracts/apps';
import { type ReactNode, useEffect, useState } from 'react';
import { AccountButton, AccountPanel, Avatar } from './account.js';
import { AppGrid, SwitcherButton } from './app-grid.js';
import { useApps } from './apps.js';
import { type CreateAction, CreateMenu } from './create-menu.js';
import { Dropdown } from './dropdown.js';
import { Icon } from './icons.js';
import { ForYouButton, ForYouPanel, UnreadCount, useInbox } from './inbox.js';
import {
  type BarLabels,
  type BarPaths,
  barLabelsFr,
  defaultPaths,
  fill,
  LabelsProvider,
  PathsProvider,
  useLabels,
} from './labels.js';
import { TunakoMark } from './marks.js';
import { SearchBox } from './search.js';
import { useConfig, useUser } from './session.js';

export type { SearchHit } from './search.js';

export interface TunakoBarProps {
  /** The things this app can create, for the "New" menu. Entries of a disabled app are dropped; none hides the menu. */
  create?: CreateAction[];
  /** The pinned apps, first in the switcher. Without it the bar reads Home's `/api/me/pins` (when Home is enabled). */
  pins?: AppId[];
  /** Overrides some words (French by default); `barLabelsEn` is the English set. */
  labels?: Partial<BarLabels>;
  /** Overrides where the bar links to on Home and ID. */
  paths?: Partial<BarPaths>;
  /** When the ID token has no `role` claim: answers whether the user is an admin (see `useIsAdmin`). */
  isAdminProbe?: () => Promise<boolean>;
}

const NARROW = '(max-width: 639px)';

/** True below 640 px. Switches the layout in JavaScript (not CSS) so a hidden bar never keeps requests alive. */
const narrowQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : undefined);

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => narrowQuery()?.matches ?? false);
  useEffect(() => {
    const m = narrowQuery();
    if (!m) return;
    const onChange = () => setNarrow(m.matches);
    onChange();
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

function useHomeUrl(): string | undefined {
  const config = useConfig();
  const { isEnabled } = useApps();
  return isEnabled('home') ? config.apps.home : undefined;
}

function Brand() {
  const labels = useLabels();
  const config = useConfig();
  const home = useHomeUrl();
  return (
    <a className="tk-bar__brand" href={home ?? config.apps[config.app]} aria-label={labels.brandHome}>
      <TunakoMark size={28} />
      <span className="tk-bar__word">Tunako</span>
    </a>
  );
}

type Menu = 'apps' | 'create' | 'foryou' | 'account';

function DesktopBar(props: TunakoBarProps) {
  const labels = useLabels();
  const home = useHomeUrl();
  const [open, setOpen] = useState<Menu | null>(null);
  const toggle = (menu: Menu) => setOpen(open === menu ? null : menu);
  const close = () => setOpen(null);
  return (
    <header className="tk-bar" data-testid="tunako-bar">
      <Brand />
      <nav aria-label={labels.apps}>
        <Dropdown
          open={open === 'apps'}
          onClose={close}
          trigger={<SwitcherButton open={open === 'apps'} onClick={() => toggle('apps')} />}
        >
          <div className="tk-menu__apps" role="dialog" aria-label={labels.appsDialog}>
            <AppGrid pins={props.pins} homeUrl={home} />
          </div>
        </Dropdown>
      </nav>
      <SearchBox />
      <div className="tk-bar__spacer" />
      <CreateMenu
        actions={props.create ?? []}
        open={open === 'create'}
        onToggle={() => toggle('create')}
        onClose={close}
      />
      <Dropdown
        open={open === 'foryou'}
        onClose={close}
        align="right"
        trigger={<ForYouButton open={open === 'foryou'} onClick={() => toggle('foryou')} />}
      >
        <ForYouPanel />
      </Dropdown>
      <Dropdown
        open={open === 'account'}
        onClose={close}
        align="right"
        trigger={<AccountButton open={open === 'account'} onClick={() => toggle('account')} />}
      >
        <AccountPanel isAdminProbe={props.isAdminProbe} />
      </Dropdown>
    </header>
  );
}

type Tab = 'apps' | 'search' | 'foryou' | 'me';

/** Below 640 px: a top bar (mark, search, account) and a bottom tab bar; each tab opens a full-height sheet. */
function PhoneBar(props: TunakoBarProps) {
  const labels = useLabels();
  const user = useUser();
  const home = useHomeUrl();
  const { unread } = useInbox();
  const [tab, setTab] = useState<Tab | null>(null);
  const pick = (next: Tab) => setTab(tab === next ? null : next);

  // The tab bar is fixed to the bottom: keep the last line of the page above it.
  useEffect(() => {
    document.body.style.paddingBottom = '56px';
    return () => {
      document.body.style.paddingBottom = '';
    };
  }, []);

  const tabs: [Tab, string, ReactNode][] = [
    ['apps', labels.tabApps, <Icon key="i" name="grid" size={22} />],
    ['search', labels.tabSearch, <Icon key="i" name="search" size={22} />],
    ['foryou', labels.tabForYou, <Icon key="i" name="bell" size={22} />],
    ['me', labels.tabMe, <Icon key="i" name="user" size={22} />],
  ];
  const sheets: Record<Tab, ReactNode> = {
    apps: <AppGrid pins={props.pins} homeUrl={home} />,
    search: <SearchBox sheet />,
    foryou: <ForYouPanel />,
    me: <AccountPanel isAdminProbe={props.isAdminProbe} />,
  };

  return (
    <>
      <header className="tk-bar tk-bar--phone" data-testid="tunako-bar">
        <Brand />
        <div className="tk-bar__spacer" />
        <button
          type="button"
          className="tk-iconbtn"
          aria-label={labels.searchLabel}
          onClick={() => pick('search')}
        >
          <Icon name="search" size={22} />
        </button>
        <button
          type="button"
          className="tk-iconbtn"
          aria-label={fill(labels.account, { name: user.name })}
          onClick={() => pick('me')}
        >
          <Avatar name={user.name} />
          <span className="tk-sr-only" data-testid="bar-user">
            {user.name}
          </span>
        </button>
      </header>
      {tab ? (
        <div className="tk-sheet" role="dialog" aria-label={tabs.find(([id]) => id === tab)?.[1]}>
          <button
            type="button"
            className="tk-iconbtn tk-sheet__close"
            aria-label={labels.close}
            onClick={() => setTab(null)}
          >
            <Icon name="close" />
          </button>
          {sheets[tab]}
        </div>
      ) : null}
      <nav className="tk-tabbar" aria-label={labels.navigation}>
        {tabs.map(([id, text, icon]) => (
          <button
            key={id}
            type="button"
            className="tk-tabbar__tab"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => pick(id)}
          >
            {icon}
            {text}
            {id === 'foryou' ? <UnreadCount count={unread} /> : null}
          </button>
        ))}
      </nav>
    </>
  );
}

/**
 * The shared Tunako bar, the same on every app, as in the validated mockups: the Tunako mark, the app
 * switcher (a grid of the enabled apps with their marks, pinned ones first, "to do" badges), "New", global
 * search with Ctrl K, "For you" and the account menu. Below 640 px it becomes a top bar and a bottom tab
 * bar. French by default.
 */
export function TunakoBar({ labels, paths, ...props }: TunakoBarProps) {
  const narrow = useNarrow();
  return (
    <LabelsProvider value={{ ...barLabelsFr, ...labels }}>
      <PathsProvider value={{ ...defaultPaths, ...paths }}>
        {narrow ? <PhoneBar {...props} /> : <DesktopBar {...props} />}
      </PathsProvider>
    </LabelsProvider>
  );
}

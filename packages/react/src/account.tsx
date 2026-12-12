import { useIsAdmin } from './admin.js';
import { useApps } from './apps.js';
import { Icon } from './icons.js';
import { fill, useLabels, usePaths } from './labels.js';
import { useConfig, useUser } from './session.js';

/** "Camille Roux" gives "CR", "alice" gives "A". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0] ?? '?'];
  return letters.map((w) => w.charAt(0).toUpperCase()).join('');
}

export function Avatar({ name, size = 30 }: { name: string; size?: number }) {
  return (
    <span
      className="tk-avatar"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.37 }}
    >
      {initials(name)}
    </span>
  );
}

/** The button of the account menu: the initials, a chevron, and the name for screen readers and tests. */
export function AccountButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  const user = useUser();
  const labels = useLabels();
  return (
    <button
      type="button"
      className="tk-accountbtn"
      aria-haspopup="true"
      aria-expanded={open}
      aria-label={fill(labels.account, { name: user.name })}
      onClick={onClick}
    >
      <Avatar name={user.name} />
      <Icon name="chevron" size={16} />
      <span className="tk-sr-only" data-testid="bar-user">
        {user.name}
      </span>
    </button>
  );
}

/** The content of the account menu: who you are, then profile (ID), language, notifications (Home), admin, help, sign out. */
export function AccountPanel({ isAdminProbe }: { isAdminProbe?: () => Promise<boolean> }) {
  const user = useUser();
  const config = useConfig();
  const labels = useLabels();
  const paths = usePaths();
  const { isEnabled } = useApps();
  const isAdmin = useIsAdmin(isAdminProbe);
  const home = isEnabled('home') ? config.apps.home : undefined;
  const profile = `${config.apps.id}${paths.profile}`;
  return (
    <div className="tk-account" role="dialog" aria-label={fill(labels.account, { name: user.name })}>
      <div className="tk-account__who">
        <Avatar name={user.name} size={40} />
        <div>
          <div className="tk-account__name">{user.name}</div>
          {user.email ? <div className="tk-muted">{user.email}</div> : null}
          <div className="tk-muted">{[user.org, user.role].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      <ul className="tk-menulist">
        <li>
          <a href={profile}>
            <Icon name="user" size={16} />
            <span>{labels.profile}</span>
            <span className="tk-muted">{labels.profileIn}</span>
          </a>
        </li>
        <li>
          <a href={profile}>
            <span>{labels.language}</span>
            <span className="tk-muted">{labels.languageName}</span>
          </a>
        </li>
        {home ? (
          <li>
            <a href={`${home}${paths.notifications}`}>{labels.notificationPrefs}</a>
          </li>
        ) : null}
        {home && isAdmin ? (
          <li>
            <a href={`${home}${paths.admin}`}>{labels.adminHome}</a>
          </li>
        ) : null}
        {home ? (
          <li>
            <a href={`${home}${paths.help}`}>{labels.help}</a>
          </li>
        ) : null}
      </ul>
      <button type="button" className="tk-menulist__signout" onClick={() => void user.signOut()}>
        {labels.signOut}
      </button>
    </div>
  );
}

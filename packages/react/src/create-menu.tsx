import { type AppId } from '@tunako/contracts/apps';
import { useApps } from './apps.js';
import { Dropdown } from './dropdown.js';
import { Icon } from './icons.js';
import { useLabels } from './labels.js';
import { AppMark } from './marks.js';

/**
 * One entry of the "New" menu. An app declares the things it can create (a task, a document, an event) and
 * passes them to its own `<TunakoBar create={[...]} />`. An entry of a disabled app is dropped.
 */
export interface CreateAction {
  app: AppId;
  label: string;
  /** A link (a page to open)... */
  href?: string;
  /** ...or a function to call (open a dialog). One of the two. */
  onSelect?: () => void;
}

export function CreateMenu({
  actions,
  open,
  onToggle,
  onClose,
}: {
  actions: CreateAction[];
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const labels = useLabels();
  const { isEnabled } = useApps();
  const shown = actions.filter((a) => isEnabled(a.app));
  if (shown.length === 0) return null;
  return (
    <Dropdown
      open={open}
      onClose={onClose}
      align="right"
      trigger={
        <button
          type="button"
          className="tk-btn tk-bar__btn"
          aria-haspopup="true"
          aria-expanded={open}
          onClick={onToggle}
        >
          <Icon name="plus" size={16} />
          {labels.create}
        </button>
      }
    >
      <ul className="tk-menulist">
        {shown.map((a) => (
          <li key={`${a.app}:${a.label}`}>
            {a.href ? (
              <a href={a.href}>
                <AppMark app={a.app} size={18} />
                {a.label}
              </a>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  a.onSelect?.();
                }}
              >
                <AppMark app={a.app} size={18} />
                {a.label}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Dropdown>
  );
}

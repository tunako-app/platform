import { useQuery } from '@tanstack/react-query';
import { mentionToken } from '@tunako-poc/contracts/urn';
import { ApiError, appMeta, type SearchHit, useApi, useDirectory } from '@tunako-poc/web';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { usePostMessage } from './api';
import { type Pick, swapPicks } from './compose';

/** One line of the suggestion popover; `pick` is what choosing it puts in the text. */
interface Option {
  key: string;
  label: string;
  hint: string;
  pick: Pick;
}

/** `#` cites a task, file or message from the hub's search, `@` mentions a person from the directory. */
const TRIGGER = /(?:^|\s)([#@])([^#@\n]*)$/;

/**
 * Enter sends, Shift+Enter inserts a new line. `#text` and `@text` open a suggestion list under the
 * caret (up, down, Enter, Escape, or click); the paperclip lists the user's Drive files. What the user
 * picks is shown as `#Title` or `@Name` and swapped for its URN or mention token when the text is sent.
 */
export function Composer({ channelId, channelName }: { channelId: string; channelName: string }) {
  const id = useId();
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const post = usePostMessage(channelId);
  const ref = useRef<HTMLTextAreaElement>(null);
  const hub = useApi('hub');
  const drive = useApi('drive');
  const { people } = useDirectory();
  const empty = text.trim().length === 0;
  // A controlled textarea puts the caret at the end when its value changes: restore it after a pick.
  const nextCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    ref.current?.focus();
    ref.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  });

  const found = TRIGGER.exec(text.slice(0, caret));
  const symbol = found?.[1];
  const query = (found?.[2] ?? '').trim();
  const open = !dismissed && (filesOpen || symbol !== undefined);

  const hits = useQuery({
    queryKey: ['cite', query],
    queryFn: () => hub.get<SearchHit[]>(`/api/search?q=${encodeURIComponent(query)}`),
    enabled: open && !filesOpen && symbol === '#' && query.length >= 2,
  });
  const files = useQuery({
    queryKey: ['drive-files'],
    queryFn: () => drive.get<Array<{ urn: string; name: string }>>('/api/files'),
    enabled: filesOpen,
  });

  const cite = (urn: string, title: string, hint: string): Option => ({
    key: urn,
    label: title,
    hint,
    pick: { shown: `#${title.replace(/\s+/g, ' ')}`, real: urn },
  });
  let options: Option[] = [];
  if (filesOpen) options = (files.data ?? []).map((f) => cite(f.urn, f.name, 'Drive file'));
  else if (symbol === '#')
    options = (hits.data ?? []).map((h) => cite(h.urn, h.title, `${appMeta(h.app)?.label} ${h.type}`));
  else if (symbol === '@')
    options = people
      .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
      .map((p) => ({
        key: p.id,
        label: p.name,
        hint: p.email ?? '',
        pick: { shown: `@${p.name}`, real: mentionToken(p.id) },
      }));
  const current = Math.min(active, options.length - 1);

  const choose = (o: Option) => {
    const start = filesOpen || !found ? caret : caret - found[2].length - 1;
    const next = `${text.slice(0, start)}${o.pick.shown} ${text.slice(caret)}`;
    const end = start + o.pick.shown.length + 1;
    setText(next);
    setCaret(end);
    setPicks([...picks, o.pick]);
    setFilesOpen(false);
    setActive(0);
    nextCaret.current = end;
  };

  const send = () => {
    if (empty || post.isPending) return;
    post.mutate(swapPicks(text, picks), {
      onSuccess: () => {
        setText('');
        setPicks([]);
        ref.current?.focus();
      },
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (open && options.length > 0 && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Enter') choose(options[current]);
      else setActive((current + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (open && e.key === 'Escape') {
      e.preventDefault();
      setDismissed(true);
      setFilesOpen(false);
    } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label htmlFor={id} className="tk-sr-only">
        Message #{channelName}
      </label>
      {open ? (
        <div className="composer__pop tk-popover" data-testid="suggestions">
          {options.length === 0 ? (
            <p className="tk-muted" role="status">
              {filesOpen
                ? files.isPending
                  ? 'Loading files...'
                  : 'No Drive files yet.'
                : symbol === '#' && query.length < 2
                  ? 'Type to search tasks, files and messages.'
                  : hits.isFetching
                    ? 'Searching...'
                    : 'No match.'}
            </p>
          ) : (
            <div id={`${id}-list`} role="listbox" aria-label="Suggestions">
              {options.map((o, i) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard goes through the textarea (combobox)
                <div
                  key={o.key}
                  id={`${id}-opt-${i}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === current}
                  className="composer__opt"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(o)}
                >
                  <span>{o.label}</span>
                  <span className="tk-muted">{o.hint}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
      <textarea
        id={id}
        ref={ref}
        className="composer__input"
        rows={2}
        placeholder={`Message #${channelName}`}
        value={text}
        maxLength={4000}
        // The textarea stays focused while the list is open: it is the combobox, the list its listbox.
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-autocomplete="list"
        aria-controls={open && options.length > 0 ? `${id}-list` : undefined}
        aria-activedescendant={open && options.length > 0 ? `${id}-opt-${current}` : undefined}
        aria-describedby={`${id}-hint`}
        onChange={(e) => {
          setText(e.target.value);
          setCaret(e.target.selectionStart);
          setActive(0);
          setDismissed(false);
          setFilesOpen(false);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onBlur={() => setFilesOpen(false)}
        onKeyDown={onKeyDown}
      />
      <div className="composer__bar">
        <button
          type="button"
          className="tk-btn tk-btn--ghost composer__attach"
          aria-label="Attach a Drive file"
          aria-haspopup="listbox"
          aria-expanded={filesOpen}
          title="Attach a Drive file"
          onClick={() => {
            setDismissed(false);
            setFilesOpen(true);
            ref.current?.focus();
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m21 11-9.2 9.2a5 5 0 0 1-7-7l9.2-9.2a3.3 3.3 0 0 1 4.7 4.7l-9.2 9.2a1.7 1.7 0 0 1-2.4-2.4l8.5-8.5" />
          </svg>
        </button>
        <span id={`${id}-hint`} className="composer__hint">
          Enter to send. # cites a task, file or message, @ mentions someone, /task creates a task.
        </span>
        <button type="submit" className="tk-btn tk-btn--primary" disabled={empty || post.isPending}>
          {post.isPending ? 'Sending...' : 'Send'}
        </button>
      </div>
      {post.isError ? (
        <p role="alert" className="tk-error composer__error">
          {post.error instanceof ApiError ? 'The message could not be sent. Try again.' : post.error.message}
        </p>
      ) : null}
    </form>
  );
}

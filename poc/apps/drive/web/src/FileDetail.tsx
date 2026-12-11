import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, LinksPanel, parseUrn, useApi, useConfig, useUser } from '@tunako-poc/web';
import { useEffect, useId, useState } from 'react';
import { type DriveFile, formatDate, formatSize, kindLabel, type Person } from './api';

function Lock() {
  return (
    <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true">
      <path
        fill="currentColor"
        d="M8 1a3.5 3.5 0 0 0-3.5 3.5V6H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-.5V4.5A3.5 3.5 0 0 0 8 1Zm-2 3.5a2 2 0 1 1 4 0V6H6V4.5Z"
      />
    </svg>
  );
}

export function FileDetail({ urn, people }: { urn: string; people: Person[] | undefined }) {
  const drive = useApi('drive');
  const id = parseUrn(urn)?.type === 'file' ? parseUrn(urn)?.id : undefined;
  const file = useQuery({
    queryKey: ['file', id],
    enabled: !!id,
    retry: false,
    queryFn: () => drive.get<DriveFile>(`/api/files/${id}`),
  });
  const content = useQuery({
    queryKey: ['file-content', id],
    enabled: file.isSuccess,
    queryFn: async () => {
      const res = await drive.request(`/api/files/${id}/content`);
      if (!res.ok) throw new ApiError(res.status, null);
      return res.text();
    },
  });

  if (!id || (file.error instanceof ApiError && file.error.status === 404)) {
    return (
      <div className="dr-pane dr-empty">
        <h1 className="dr-title">File not found</h1>
        <p className="tk-muted">This file no longer exists, or the link is not a Drive file.</p>
      </div>
    );
  }
  if (file.error instanceof ApiError && file.error.status === 403) {
    return (
      <div className="dr-pane dr-empty" data-testid="restricted">
        <Lock />
        <h1 className="dr-title">Restricted</h1>
        <p className="tk-muted">You do not have access to this file. Ask its owner to share it with you.</p>
      </div>
    );
  }
  if (file.isPending) {
    return (
      <div className="dr-pane" aria-busy="true">
        <p className="tk-muted">Loading...</p>
      </div>
    );
  }
  if (!file.data) {
    return (
      <div className="dr-pane">
        <p className="tk-error" role="alert">
          The file could not be loaded.
        </p>
      </div>
    );
  }
  const f = file.data;
  const owner = people?.find((p) => p.id === f.ownerId)?.name ?? f.ownerId;
  return (
    <article className="dr-pane" aria-labelledby="dr-file-title" data-testid="file-detail">
      <header className="dr-head">
        <div>
          <h1 id="dr-file-title" className="dr-title">
            {f.name}
          </h1>
          <p className="tk-muted">
            {kindLabel(f.mimeType)}, {formatSize(f.size)}. Owned by {f.isOwner ? 'you' : owner}, created{' '}
            {formatDate(f.createdAt)}.
          </p>
        </div>
        <CopyLink urn={f.urn} />
      </header>

      <section aria-label="Preview">
        {content.isPending ? <p className="tk-muted">Loading text...</p> : null}
        {content.isError ? (
          <p className="tk-error" role="alert">
            The text could not be loaded.
          </p>
        ) : null}
        {content.data !== undefined ? (
          <section
            className="dr-preview"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard reachable
            tabIndex={0}
            aria-label={`Text of ${f.name}`}
            data-testid="preview"
          >
            <pre>{content.data || '(empty file)'}</pre>
          </section>
        ) : null}
      </section>

      {f.isOwner ? <Share file={f} people={people} /> : null}

      <LinksPanel urn={f.urn} />
    </article>
  );
}

function CopyLink({ urn }: { urn: string }) {
  const config = useConfig();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2500);
    return () => clearTimeout(t);
  }, [done]);
  const copy = async () => {
    const link = `${config.apps.drive.replace(/\/$/, '')}/r/${urn}`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // Clipboard API refused (insecure origin, permission): the old way still works from a click.
      const t = document.createElement('textarea');
      t.value = link;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    setDone(true);
  };
  return (
    <div className="dr-copy">
      <button type="button" className="tk-btn" onClick={() => void copy()}>
        Copy link
      </button>
      <span className="dr-copied tk-muted" role="status">
        {done ? 'Link copied' : ''}
      </span>
    </div>
  );
}

function Share({ file, people }: { file: DriveFile; people: Person[] | undefined }) {
  const drive = useApi('drive');
  const me = useUser();
  const qc = useQueryClient();
  const selectId = useId();
  const [target, setTarget] = useState('');
  const [sharedWith, setSharedWith] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const options = (people ?? []).filter((p) => p.id !== me.id);

  const share = useMutation({
    mutationFn: (userId: string) => drive.post(`/api/files/${file.id}/share`, { userId }),
    onSuccess: async (_d, userId) => {
      setSharedWith(options.find((p) => p.id === userId)?.name ?? userId);
      setProblem(null);
      setTarget('');
      await qc.invalidateQueries({ queryKey: ['links', file.urn] });
    },
    onError: (e) => {
      setSharedWith(null);
      setProblem(
        e instanceof ApiError && e.status === 403
          ? 'Only the owner can share this file.'
          : 'The file could not be shared. Try again.',
      );
    },
  });

  return (
    <section className="dr-share" aria-labelledby="dr-share-title">
      <h2 id="dr-share-title" className="dr-h2">
        Share
      </h2>
      <form
        className="dr-share__row"
        onSubmit={(e) => {
          e.preventDefault();
          if (target) share.mutate(target);
        }}
      >
        <label htmlFor={selectId} className="tk-sr-only">
          Share with
        </label>
        <select
          id={selectId}
          className="tk-input dr-select"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="">Choose a person...</option>
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button type="submit" className="tk-btn tk-btn--primary" disabled={!target || share.isPending}>
          {share.isPending ? 'Sharing...' : 'Share'}
        </button>
      </form>
      <p className="tk-muted dr-share__note" role="status">
        {sharedWith
          ? `Shared with ${sharedWith}. They can now read this file.`
          : 'People you share with can read this file.'}
      </p>
      {problem ? (
        <p className="tk-error" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
}

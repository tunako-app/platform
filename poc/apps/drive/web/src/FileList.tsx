import type { Person } from '@tunako-poc/web';
import { NavLink } from 'react-router';
import { type DriveFile, formatDate, formatSize, kindLabel } from './api';

function FileRow({ file, owner }: { file: DriveFile; owner: string }) {
  return (
    <NavLink
      to={`/r/${file.urn}`}
      className="dr-row"
      data-testid="file-row"
      // The accessible name carries the whole row, the visual order stays name first.
    >
      <span className="dr-row__name">{file.name}</span>
      <span className="dr-row__meta">
        {kindLabel(file.mimeType)}, {formatSize(file.size)} - {formatDate(file.createdAt)}
      </span>
      {file.isOwner ? null : <span className="dr-row__owner">Shared by {owner}</span>}
    </NavLink>
  );
}

export function FileList({
  files,
  people,
  loading,
  error,
}: {
  files: DriveFile[] | undefined;
  people: Person[];
  loading: boolean;
  error: boolean;
}) {
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const mine = files?.filter((f) => f.isOwner) ?? [];
  const shared = files?.filter((f) => !f.isOwner) ?? [];
  return (
    <nav className="dr-list" aria-label="Files">
      {loading ? <p className="tk-muted dr-pad">Loading files...</p> : null}
      {error ? (
        <p className="tk-error dr-pad" role="alert">
          Files could not be loaded.
        </p>
      ) : null}
      {files && files.length === 0 ? (
        <p className="tk-muted dr-pad">No files yet. Create one to get started.</p>
      ) : null}
      {mine.length > 0 ? (
        <section aria-labelledby="dr-mine">
          <h2 id="dr-mine" className="dr-group">
            My files
          </h2>
          {mine.map((f) => (
            <FileRow key={f.id} file={f} owner="you" />
          ))}
        </section>
      ) : null}
      {shared.length > 0 ? (
        <section aria-labelledby="dr-shared">
          <h2 id="dr-shared" className="dr-group">
            Shared with me
          </h2>
          {shared.map((f) => (
            <FileRow key={f.id} file={f} owner={nameOf(f.ownerId)} />
          ))}
        </section>
      ) : null}
    </nav>
  );
}

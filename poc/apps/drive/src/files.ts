/** Rules and shapes shared by the controller and the card provider. */

export const MAX_BYTES = 1024 * 1024;
export const ALLOWED_MIME = ['text/plain', 'text/markdown'] as const;
export type FileMime = (typeof ALLOWED_MIME)[number];
/** Characters of the text carried by the `file.created` event (for search): the contract says 4 KB. */
export const TEXT_CONTENT_CHARS = 4096;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FileDto {
  id: string;
  urn: string;
  name: string;
  ownerId: string;
  mimeType: string;
  size: number;
  createdAt: string;
  /** Whether the caller owns the file (the UI shows Share only then). */
  isOwner: boolean;
}

export interface FileRow {
  id: string;
  name: string;
  owner_id: string;
  mime_type: string;
  size: number;
  created_at: Date;
}

export const fileUrn = (org: string, id: string) => `urn:tunako:${org}:drive:file:${id}`;

export function toDto(row: FileRow, org: string, userId: string): FileDto {
  return {
    id: row.id,
    urn: fileUrn(org, row.id),
    name: row.name,
    ownerId: row.owner_id,
    mimeType: row.mime_type,
    size: row.size,
    createdAt: row.created_at.toISOString(),
    isOwner: row.owner_id === userId,
  };
}

export const MIME_LABEL: Record<string, string> = { 'text/markdown': 'Markdown', 'text/plain': 'Plain text' };

/** `1.2 KB`, `312 B`, `1.0 MB`. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

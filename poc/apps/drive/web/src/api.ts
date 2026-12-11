import { useQuery } from '@tanstack/react-query';
import { useApi } from '@tunako-poc/web';

/** The File shape of openapi/drive.yaml, plus `isOwner` (is the caller the owner). */
export interface DriveFile {
  id: string;
  urn: string;
  name: string;
  ownerId: string;
  mimeType: string;
  size: number;
  createdAt: string;
  isOwner: boolean;
}

export function useFiles() {
  const drive = useApi('drive');
  return useQuery({
    queryKey: ['files'],
    queryFn: () => drive.get<DriveFile[]>('/api/files'),
    refetchInterval: 5000,
  });
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const kindLabel = (mime: string) => (mime === 'text/markdown' ? 'Markdown' : 'Plain text');

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

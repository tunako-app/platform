import { useQuery } from '@tanstack/react-query';
import { useApi } from '@tunako-poc/web';

export interface Task {
  id: string;
  urn: string;
  title: string;
  state: 'open' | 'done';
  createdBy: string;
  assigneeId: string | null;
  sourceUrn: string | null;
  createdAt: string;
  completedAt: string | null;
  completedBy: string | null;
}

export interface Person {
  id: string;
  name: string;
  email?: string;
}

export const TASKS_KEY = ['tasks'] as const;

/** The task list, polled every 2 s (realtime push is a documented POC shortcut). */
export function useTasks() {
  const api = useApi('tasks');
  return useQuery({
    queryKey: TASKS_KEY,
    queryFn: () => api.get<Task[]>('/api/tasks'),
    refetchInterval: 2000,
  });
}

/** The directory of Tunako ID: who can be assigned, and display names for ids. */
export function useDirectory() {
  const id = useApi('id');
  const query = useQuery({
    queryKey: ['directory'],
    queryFn: () => id.get<Person[]>('/api/users'),
    staleTime: 60_000,
  });
  const nameOf = (userId: string | null | undefined): string => {
    if (!userId) return 'Nobody';
    return query.data?.find((p) => p.id === userId)?.name ?? userId;
  };
  return { people: query.data ?? [], nameOf };
}

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
export const formatDate = (iso: string) => DATE.format(new Date(iso));

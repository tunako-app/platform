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
  /** YYYY-MM-DD, or null. */
  dueOn: string | null;
  createdAt: string;
  completedAt: string | null;
  completedBy: string | null;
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

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
/** "Thu 17 Dec" from a `YYYY-MM-DD` (a calendar day: no time zone shift). */
export const formatDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

export const formatDate = (iso: string) => DATE.format(new Date(iso));

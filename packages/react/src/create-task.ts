import { useMutation } from '@tanstack/react-query';
import { useApps } from './apps.js';
import { useApi } from './session.js';

/** The Task shape returned by `POST /api/tasks` (openapi/tasks.yaml); only what the callers need. */
export interface CreatedTask {
  id: string;
  urn: string;
}

export interface NewTask {
  title: string;
  sourceUrn?: string;
  assigneeId?: string;
  dueOn?: string;
}

/**
 * "Create a task from this": POSTs to Tasks from the browser with the user's token. Returns null when
 * Tasks is not enabled, so the caller shows no button: `const create = useCreateTask(); create && <button ...>`.
 */
export function useCreateTask() {
  const tasks = useApi('tasks');
  const { isEnabled } = useApps();
  const mutation = useMutation({
    mutationFn: (task: NewTask) => tasks.post<CreatedTask>('/api/tasks', task),
  });
  return isEnabled('tasks') ? mutation : null;
}

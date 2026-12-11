import { useMutation } from '@tanstack/react-query';
import { useApi } from './auth';

/** The Task shape returned by `POST /api/tasks` (openapi/tasks.yaml); only what the callers need. */
export interface CreatedTask {
  id: string;
  urn: string;
}

/**
 * Journey 1. Creating a task from a Chat message: POSTs to Tasks from the browser with the user's token
 * (`title`, `sourceUrn` = the message URN). The caller shows the result, usually as a `RefCard`.
 */
export function useCreateTask() {
  const tasks = useApi('tasks');
  return useMutation({
    mutationFn: (task: { title: string; sourceUrn?: string; assigneeId?: string; dueOn?: string }) =>
      tasks.post<CreatedTask>('/api/tasks', task),
  });
}

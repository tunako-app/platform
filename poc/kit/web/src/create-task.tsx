import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from './auth';
import { RefCard } from './refcard';

/** The Task shape returned by `POST /api/tasks` (openapi/tasks.yaml); only what the button needs. */
interface CreatedTask {
  id: string;
  urn: string;
}

/**
 * Journey 1. "Create task" on a chat message: POSTs to Tasks from the browser with the user's token
 * (`title`, `sourceUrn` = the message URN), then shows the created task as a live card.
 */
export function CreateTaskButton({
  title,
  sourceUrn,
  assigneeId,
  onCreated,
}: {
  title: string;
  sourceUrn: string;
  assigneeId?: string;
  onCreated?: (task: { id: string; urn: string }) => void;
}) {
  const tasks = useApi('tasks');
  const [created, setCreated] = useState<CreatedTask | null>(null);
  const mutation = useMutation({
    mutationFn: () => tasks.post<CreatedTask>('/api/tasks', { title, sourceUrn, assigneeId }),
    onSuccess: (task) => {
      setCreated(task);
      onCreated?.(task);
    },
  });
  if (created) {
    return (
      <div className="tk-created" data-testid="created-task">
        <RefCard urn={created.urn} />
      </div>
    );
  }
  return (
    <span>
      <button
        type="button"
        className="tk-btn tk-btn--small"
        onClick={() => mutation.mutate()}
        disabled={mutation.isPending}
      >
        {mutation.isPending ? 'Creating...' : 'Create task'}
      </button>
      {mutation.isError ? (
        <span role="alert" className="tk-error">
          {' '}
          Could not create the task.
        </span>
      ) : null}
    </span>
  );
}

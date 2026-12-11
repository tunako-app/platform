import { useQuery } from '@tanstack/react-query';
import { ApiError, LinksPanel, parseUrn, RefCard, useApi, useDirectory } from '@tunako-poc/web';
import { formatDate, formatDay, type Task, useTasks } from './api';
import { useCompleteTask } from './list';

export function TaskDetail({ urn }: { urn?: string }) {
  if (!urn) {
    return (
      <aside className="tasks-detail tasks-detail--empty" aria-label="Task detail">
        <p className="tk-muted">Select a task to see its details and what it is linked to.</p>
      </aside>
    );
  }
  return <Selected urn={urn} />;
}

function Selected({ urn }: { urn: string }) {
  const api = useApi('tasks');
  const { nameOf } = useDirectory();
  const complete = useCompleteTask();
  const id = parseUrn(urn)?.id;
  const list = useTasks();
  const inList = list.data?.find((t) => t.urn === urn);
  // The list only holds what the user may view; ask the API directly when the task is not in it
  // (a link followed from elsewhere), which is also how a 403 or 404 gets explained.
  const direct = useQuery({
    queryKey: ['task', id],
    queryFn: () => api.get<Task>(`/api/tasks/${id}`),
    enabled: Boolean(id) && !inList && !list.isPending,
    retry: false,
  });
  const task = inList ?? direct.data;

  if (!id) {
    return (
      <aside className="tasks-detail" aria-label="Task detail">
        <p className="tk-muted">This is not a task link.</p>
      </aside>
    );
  }
  if (!task) {
    const status = direct.error instanceof ApiError ? direct.error.status : 0;
    return (
      <aside className="tasks-detail" aria-label="Task detail">
        {direct.isError ? (
          <p className="tk-muted" role="status">
            {status === 403
              ? 'You do not have access to this task.'
              : status === 404
                ? 'This task no longer exists.'
                : 'This task could not be loaded.'}
          </p>
        ) : (
          <p className="tk-muted">Loading task...</p>
        )}
      </aside>
    );
  }

  const done = task.state === 'done';
  return (
    <aside className="tasks-detail" aria-label="Task detail" data-testid="task-detail">
      <header className="tasks-detail__head">
        <span className={`tasks-state tasks-state--${task.state}`}>{done ? 'Done' : 'Open'}</span>
        <h2>{task.title}</h2>
      </header>
      {done ? null : (
        <div>
          <button
            type="button"
            className="tk-btn tk-btn--primary"
            disabled={complete.isPending}
            onClick={() => complete.mutate(task.id)}
          >
            Mark done
          </button>
        </div>
      )}
      <dl className="tasks-facts">
        <dt>Created by</dt>
        <dd>{nameOf(task.createdBy)}</dd>
        <dt>Assignee</dt>
        <dd>{task.assigneeId ? nameOf(task.assigneeId) : 'Nobody'}</dd>
        <dt>Due</dt>
        <dd data-testid="task-due">{task.dueOn ? formatDay(task.dueOn) : 'No due date'}</dd>
        <dt>Created</dt>
        <dd>{formatDate(task.createdAt)}</dd>
        {done && task.completedAt ? (
          <>
            <dt>Completed</dt>
            <dd>
              {formatDate(task.completedAt)} by {nameOf(task.completedBy)}
            </dd>
          </>
        ) : null}
      </dl>
      {task.sourceUrn ? (
        <section aria-labelledby="task-source">
          <h3 id="task-source" className="tasks-detail__label">
            Source
          </h3>
          <RefCard urn={task.sourceUrn} />
        </section>
      ) : null}
      <LinksPanel urn={task.urn} />
    </aside>
  );
}

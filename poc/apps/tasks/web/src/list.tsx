import { useMutation, useQueryClient } from '@tanstack/react-query';
import { appMeta, parseUrn, useApi, useDirectory } from '@tunako-poc/web';
import { useNavigate } from 'react-router';
import { formatDay, TASKS_KEY, type Task, useTasks } from './api';
import { NewTaskForm } from './new-task';

export function useCompleteTask() {
  const api = useApi('tasks');
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Task>(`/api/tasks/${id}/complete`),
    // Optimistic: the box ticks and the row moves to Done at once; the server's answer replaces it.
    onMutate: (id) => {
      qc.setQueryData<Task[]>(TASKS_KEY, (old) =>
        old?.map((t) => (t.id === id ? { ...t, state: 'done' as const } : t)),
      );
    },
    onError: () => void qc.invalidateQueries({ queryKey: TASKS_KEY }),
    onSuccess: (done) => {
      qc.setQueryData<Task[]>(TASKS_KEY, (old) => old?.map((t) => (t.id === done.id ? done : t)));
      qc.setQueryData(['task', done.id], done);
      void qc.invalidateQueries({ queryKey: TASKS_KEY });
    },
  });
}

function Row({ task, selected, onOpen }: { task: Task; selected: boolean; onOpen: () => void }) {
  const { nameOf } = useDirectory();
  const complete = useCompleteTask();
  const done = task.state === 'done';
  return (
    <li className="task-row" data-selected={selected} data-state={task.state} data-testid="task-row">
      <input
        type="checkbox"
        className="task-row__check"
        checked={done}
        // A done task stays done: the API has no reopen. The box is disabled, not hidden.
        disabled={done || complete.isPending}
        aria-label={done ? `${task.title} (done)` : `Mark done: ${task.title}`}
        onChange={() => complete.mutate(task.id)}
      />
      <button
        type="button"
        className="task-row__main"
        aria-current={selected ? 'true' : undefined}
        onClick={onOpen}
      >
        <span className="task-row__title">{task.title}</span>
        <span className="task-row__meta">
          {task.assigneeId ? nameOf(task.assigneeId) : 'Unassigned'}
          {task.dueOn ? <span className="task-row__tag">Due {formatDay(task.dueOn)}</span> : null}
          {task.sourceUrn ? (
            <span className="task-row__tag">
              From {appMeta(parseUrn(task.sourceUrn)?.app ?? '')?.label ?? 'elsewhere'}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

export function TaskList({ selectedUrn }: { selectedUrn?: string }) {
  const navigate = useNavigate();
  const { data, isPending, isError } = useTasks();
  const open = data?.filter((t) => t.state === 'open') ?? [];
  const done = data?.filter((t) => t.state === 'done') ?? [];
  const openTask = (t: Task) => navigate(`/r/${t.urn}`);

  return (
    <section className="tasks-list" aria-labelledby="tasks-title">
      <header className="tasks-list__head">
        <h1 id="tasks-title">Tasks</h1>
        {data ? <span className="tk-muted">{open.length} open</span> : null}
      </header>
      <NewTaskForm onCreated={openTask} />
      {isPending ? <p className="tk-muted">Loading tasks...</p> : null}
      {isError ? (
        <p role="alert" className="tk-error">
          Tasks could not be loaded.
        </p>
      ) : null}
      {data && data.length === 0 ? (
        <p className="tasks-empty">
          No tasks yet. Add the first one above, or create one from a chat message.
        </p>
      ) : null}
      {open.length > 0 ? (
        <ul className="tasks-rows" aria-label="Open tasks">
          {open.map((t) => (
            <Row key={t.id} task={t} selected={t.urn === selectedUrn} onOpen={() => openTask(t)} />
          ))}
        </ul>
      ) : null}
      {done.length > 0 ? (
        <>
          <h2 className="tasks-list__group">Done</h2>
          <ul className="tasks-rows" aria-label="Done tasks">
            {done.map((t) => (
              <Row key={t.id} task={t} selected={t.urn === selectedUrn} onOpen={() => openTask(t)} />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

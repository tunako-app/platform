import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApi, useDirectory } from '@tunako-poc/web';
import { useId, useState } from 'react';
import { TASKS_KEY, type Task } from './api';

/** The "New task" form: a title, an assignee picker (the directory of Tunako ID) and a due date. */
export function NewTaskForm({ onCreated }: { onCreated: (task: Task) => void }) {
  const api = useApi('tasks');
  const qc = useQueryClient();
  const { people } = useDirectory();
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [dueOn, setDueOn] = useState('');
  const titleId = useId();
  const assigneeFieldId = useId();
  const dueFieldId = useId();

  const create = useMutation({
    mutationFn: () =>
      api.post<Task>('/api/tasks', {
        title: title.trim(),
        ...(assigneeId ? { assigneeId } : {}),
        ...(dueOn ? { dueOn } : {}),
      }),
    onSuccess: (task) => {
      setTitle('');
      setDueOn('');
      qc.setQueryData<Task[]>(TASKS_KEY, (old) => [task, ...(old ?? [])]);
      void qc.invalidateQueries({ queryKey: TASKS_KEY });
      onCreated(task);
    },
  });

  const tooLong = title.length > 200;
  return (
    <form
      className="tasks-new"
      aria-label="Add a task"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim() && !tooLong) create.mutate();
      }}
    >
      <div className="tasks-new__field tasks-new__field--title">
        <label htmlFor={titleId}>New task</label>
        <input
          id={titleId}
          className="tk-input"
          value={title}
          maxLength={400}
          placeholder="What needs doing?"
          autoComplete="off"
          aria-invalid={tooLong}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="tasks-new__field">
        <label htmlFor={assigneeFieldId}>Assignee</label>
        <select
          id={assigneeFieldId}
          className="tk-input"
          value={assigneeId}
          onChange={(e) => setAssigneeId(e.target.value)}
        >
          <option value="">Nobody</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="tasks-new__field">
        <label htmlFor={dueFieldId}>Due</label>
        <input
          id={dueFieldId}
          type="date"
          className="tk-input"
          value={dueOn}
          onChange={(e) => setDueOn(e.target.value)}
        />
      </div>
      <button
        type="submit"
        className="tk-btn tk-btn--primary"
        disabled={create.isPending || title.trim().length === 0 || tooLong}
      >
        {create.isPending ? 'Adding...' : 'Add task'}
      </button>
      {tooLong ? (
        <p role="alert" className="tk-error tasks-new__error">
          A title is at most 200 characters.
        </p>
      ) : null}
      {create.isError ? (
        <p role="alert" className="tk-error tasks-new__error">
          Could not create the task.
        </p>
      ) : null}
    </form>
  );
}

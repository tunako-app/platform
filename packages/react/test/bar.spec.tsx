import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TunakoBar } from '../src/bar.js';
import { useCreateTask } from '../src/create-task.js';
import { sessionWith, stubFetch, wrapper } from './helpers.js';

describe('the Tunako bar', () => {
  it('lists the enabled apps and hides the others', () => {
    stubFetch({ '/api/inbox': [] });
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'chat', 'drive'])) });
    const nav = screen.getByRole('navigation', { name: 'Apps' });
    expect([...nav.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Chat', 'Drive', 'ID']);
    expect(screen.queryByText('Tasks')).toBeNull();
    expect(screen.getByText('Alice Martin')).toBeTruthy();
    expect(screen.getByRole('search')).toBeTruthy();
    expect(screen.getByTestId('for-you')).toBeTruthy();
  });

  it('marks the current app', () => {
    stubFetch({ '/api/inbox': [] });
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'chat', 'tasks'], 'tasks')) });
    expect(screen.getByText('Tasks').getAttribute('aria-current')).toBe('page');
  });
});

function Probe() {
  return <p>{useCreateTask() ? 'can create' : 'hidden'}</p>;
}

describe('useCreateTask', () => {
  it('is there when Tasks is enabled and null when it is not', () => {
    const { unmount } = render(<Probe />, { wrapper: wrapper(sessionWith(['id', 'tasks'])) });
    expect(screen.getByText('can create')).toBeTruthy();
    unmount();
    render(<Probe />, { wrapper: wrapper(sessionWith(['id', 'chat'])) });
    expect(screen.getByText('hidden')).toBeTruthy();
  });
});

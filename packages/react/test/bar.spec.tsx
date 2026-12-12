import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TunakoBar } from '../src/bar.js';
import { useCreateTask } from '../src/create-task.js';
import { barLabelsEn } from '../src/labels.js';
import { sessionWith, stubFetch, stubWidth, wrapper } from './helpers.js';

const NOTHING = { '/api/inbox': [] };

async function openSwitcher() {
  fireEvent.click(screen.getByRole('button', { expanded: false, name: /Chat|Tasks|Applis/ }));
  return screen.findByRole('dialog', { name: 'Vos applis' });
}

describe('the Tunako bar (desktop)', () => {
  it('shows the Tunako mark, search with Ctrl K, For you and the account button', () => {
    stubFetch(NOTHING);
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'chat', 'drive'])) });
    const bar = screen.getByTestId('tunako-bar');
    expect(bar.querySelector('.tk-bar__brand svg')).toBeTruthy();
    expect(screen.getByRole('search')).toBeTruthy();
    expect(screen.getByText('Ctrl K')).toBeTruthy();
    expect(screen.getByTestId('for-you').textContent).toContain('Pour vous');
    expect(screen.getByTestId('bar-user').textContent).toBe('Alice Martin');
    expect(screen.getByRole('button', { name: 'Menu du compte, Alice Martin' })).toBeTruthy();
  });

  it('lists only the enabled apps, each with its mark, in the switcher', async () => {
    stubFetch(NOTHING);
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'chat', 'drive'])) });
    const dialog = await openSwitcher();
    const links = within(dialog).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['Chat', 'Drive', 'ID']);
    for (const a of links.slice(0, 3)) expect(a.querySelector('svg')).toBeTruthy();
    expect(within(dialog).queryByText('Tasks')).toBeNull();
  });

  it('marks the current app and shows it on the switcher button', async () => {
    stubFetch(NOTHING);
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'chat', 'tasks'], 'tasks')) });
    const button = screen.getByRole('button', { name: 'Tasks' });
    expect(button.querySelectorAll('svg').length).toBeGreaterThan(2); // grid icon, mark, chevron
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Vos applis' });
    expect(within(dialog).getByText('Tasks').closest('a')?.getAttribute('aria-current')).toBe('page');
  });

  it('puts the pins of Home first, and ignores a pin of a disabled app', async () => {
    stubFetch({ '/api/me/pins': { apps: ['tasks', 'drive', 'mail'] }, ...NOTHING });
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'home', 'chat', 'drive', 'tasks'])) });
    const dialog = await openSwitcher();
    expect(await within(dialog).findByText('Épinglées')).toBeTruthy();
    const names = within(dialog)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(names).toEqual(['Tasks', 'Drive', 'Chat', 'Home', 'ID', 'Tout voir dans Home']);
  });

  it('takes the pins from the prop when given, without asking Home', async () => {
    const fetchMock = stubFetch(NOTHING);
    stubWidth(false);
    render(<TunakoBar pins={['drive']} />, {
      wrapper: wrapper(sessionWith(['id', 'home', 'chat', 'drive'])),
    });
    const dialog = await openSwitcher();
    expect(within(dialog).getAllByRole('link')[0]?.textContent).toBe('Drive');
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/me/pins'))).toBe(false);
  });

  it('shows the "to do" count of each app that answers, and nothing for the others', async () => {
    stubFetch({
      'chat.test/api/todo': { count: 3, items: [] },
      'drive.test/api/todo': { count: 0, items: [] },
      ...NOTHING,
    });
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'chat', 'drive'])) });
    const dialog = await openSwitcher();
    const chat = within(dialog).getByText('Chat').closest('a') as HTMLElement;
    expect((await within(chat).findByText('3')).parentElement?.textContent).toBe('3 à traiter');
    expect(within(dialog).getByText('Drive').closest('a')?.querySelector('.tk-count')).toBeNull();
    expect(within(dialog).getByText('ID').closest('a')?.querySelector('.tk-count')).toBeNull();
  });

  it('has a "New" menu with the actions of enabled apps only', () => {
    stubFetch(NOTHING);
    stubWidth(false);
    const onSelect = vi.fn();
    const create = [
      { app: 'tasks' as const, label: 'Nouvelle tâche', onSelect },
      { app: 'docs' as const, label: 'Nouveau document', href: '/docs/new' },
    ];
    render(<TunakoBar create={create} />, { wrapper: wrapper(sessionWith(['id', 'tasks'])) });
    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    expect(screen.queryByText('Nouveau document')).toBeNull();
    fireEvent.click(screen.getByText('Nouvelle tâche'));
    expect(onSelect).toHaveBeenCalled();
  });

  it('hides the "New" menu when no enabled app contributes', () => {
    stubFetch(NOTHING);
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'tasks'])) });
    expect(screen.queryByRole('button', { name: 'Nouveau' })).toBeNull();
  });

  it('links the search to the full page of Home', async () => {
    stubFetch({ '/api/search': [], ...NOTHING });
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'home'])) });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'budget' } });
    const link = await screen.findByRole('link', { name: 'Voir tous les résultats dans Home' });
    expect(link.getAttribute('href')).toBe('http://home.test/search?q=budget');
  });

  it('focuses the search on Ctrl K', () => {
    stubFetch(NOTHING);
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id'])) });
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });

  it('shows For you with tabs, the unread count and a link to the full page', async () => {
    stubFetch({
      '/api/inbox': [
        { id: 1, reason: 'mention', actorId: 'bob', urn: 'urn:tunako:acme:docs:doc:1', read: false },
        { id: 2, reason: 'assigned', actorId: 'bob', urn: 'urn:tunako:acme:tasks:task:2', read: true },
      ],
    });
    stubWidth(false);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'home', 'tasks', 'docs'])) });
    expect((await screen.findByTestId('for-you-count')).textContent).toBe('1 non lus');
    fireEvent.click(screen.getByTestId('for-you'));
    const panel = screen.getByTestId('for-you-items');
    expect(within(panel).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(panel).getByRole('tab', { name: 'Mentions' }));
    expect(within(panel).getAllByRole('listitem')).toHaveLength(1);
    expect(within(panel).getByRole('link', { name: 'Voir toute la page' }).getAttribute('href')).toBe(
      'http://home.test/for-you',
    );
  });

  it('has the account menu: profile in ID, language, notifications, help, sign out', () => {
    stubFetch(NOTHING);
    stubWidth(false);
    const signOut = vi.fn(async () => {});
    const session = sessionWith(['id', 'home']);
    session.user = { ...session.user, email: 'alice@acme.test', signOut };
    render(<TunakoBar />, { wrapper: wrapper(session) });
    fireEvent.click(screen.getByRole('button', { name: /Menu du compte/ }));
    const menu = screen.getByRole('dialog', { name: 'Menu du compte, Alice Martin' });
    expect(within(menu).getByText('AM')).toBeTruthy();
    expect(within(menu).getByText('alice@acme.test')).toBeTruthy();
    expect(
      within(menu)
        .getByRole('link', { name: /Mon profil/ })
        .getAttribute('href'),
    ).toBe('http://id.test/account');
    expect(within(menu).getByText('Français')).toBeTruthy();
    expect(within(menu).getByRole('link', { name: 'Préférences de notification' }).getAttribute('href')).toBe(
      'http://home.test/settings/notifications',
    );
    expect(within(menu).getByRole('link', { name: 'Aide' })).toBeTruthy();
    expect(within(menu).queryByText('Administration de Home')).toBeNull(); // not an admin
    fireEvent.click(within(menu).getByRole('button', { name: 'Se déconnecter' }));
    expect(signOut).toHaveBeenCalled();
  });

  it('shows the admin link to an admin only', () => {
    stubFetch(NOTHING);
    stubWidth(false);
    const session = sessionWith(['id', 'home']);
    session.user = { ...session.user, role: 'admin' };
    render(<TunakoBar />, { wrapper: wrapper(session) });
    fireEvent.click(screen.getByRole('button', { name: /Menu du compte/ }));
    expect(screen.getByRole('link', { name: 'Administration de Home' }).getAttribute('href')).toBe(
      'http://home.test/admin',
    );
  });

  it('overrides labels, and has an English set', () => {
    stubFetch(NOTHING);
    stubWidth(false);
    const { unmount } = render(<TunakoBar labels={{ forYou: 'Inbox' }} />, {
      wrapper: wrapper(sessionWith(['id'])),
    });
    expect(screen.getByTestId('for-you').textContent).toBe('Inbox');
    expect(screen.getByText('Ctrl K')).toBeTruthy(); // the rest stays French
    unmount();
    render(<TunakoBar labels={barLabelsEn} />, { wrapper: wrapper(sessionWith(['id'])) });
    expect(screen.getByTestId('for-you').textContent).toBe('For you');
    expect(screen.getByRole('button', { name: 'Account menu, Alice Martin' })).toBeTruthy();
  });
});

describe('the Tunako bar (phone, below 640 px)', () => {
  it('has a top bar with the mark, search and account, and a bottom tab bar', () => {
    stubFetch(NOTHING);
    stubWidth(true);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'chat'])) });
    expect(screen.getByTestId('tunako-bar').querySelector('.tk-bar__brand svg')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rechercher dans toutes les applis' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Menu du compte/ })).toBeTruthy();
    const tabs = within(screen.getByRole('navigation', { name: 'Navigation Tunako' })).getAllByRole('button');
    expect(tabs.map((b) => b.textContent)).toEqual(['Applis', 'Recherche', 'Pour vous', 'Moi']);
    expect(screen.queryByRole('search')).toBeNull(); // the desktop search box is not there
  });

  it('opens the app grid from the Applis tab and the account from Moi', async () => {
    stubFetch(NOTHING);
    stubWidth(true);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id', 'chat', 'drive'])) });
    const nav = within(screen.getByRole('navigation', { name: 'Navigation Tunako' }));
    fireEvent.click(nav.getByRole('button', { name: 'Applis' }));
    const sheet = screen.getByRole('dialog', { name: 'Applis' });
    expect(
      within(sheet)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toContain('Drive');
    fireEvent.click(nav.getByRole('button', { name: 'Moi' }));
    expect(await screen.findByRole('button', { name: 'Se déconnecter' })).toBeTruthy();
  });

  it('opens the search from the Recherche tab', () => {
    stubFetch(NOTHING);
    stubWidth(true);
    render(<TunakoBar />, { wrapper: wrapper(sessionWith(['id'])) });
    fireEvent.click(screen.getByRole('button', { name: 'Recherche' }));
    expect(screen.getByRole('searchbox')).toBeTruthy();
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

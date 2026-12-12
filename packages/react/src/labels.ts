import { createContext, useContext } from 'react';

/** Every word the bar shows. `{n}` and `{name}` are replaced by the bar. */
export interface BarLabels {
  brandHome: string;
  apps: string;
  appsDialog: string;
  pinned: string;
  allApps: string;
  seeAllInHome: string;
  appCount: string;
  /** Read by screen readers after a badge count: "3 à traiter". */
  todo: string;
  searchLabel: string;
  searchPlaceholder: string;
  searchShortcut: string;
  searching: string;
  searchUnavailable: string;
  noResults: string;
  seeAllResults: string;
  create: string;
  forYou: string;
  unread: string;
  tabAll: string;
  tabMentions: string;
  tabTodo: string;
  markAllRead: string;
  nothingForYou: string;
  seeAllForYou: string;
  mentioned: string;
  assigned: string;
  account: string;
  profile: string;
  profileIn: string;
  language: string;
  languageName: string;
  notificationPrefs: string;
  adminHome: string;
  help: string;
  signOut: string;
  navigation: string;
  tabApps: string;
  tabSearch: string;
  tabForYou: string;
  tabMe: string;
  close: string;
}

export const barLabelsFr: BarLabels = {
  brandHome: 'Tunako, retour à Home',
  apps: 'Applis',
  appsDialog: 'Vos applis',
  pinned: 'Épinglées',
  allApps: 'Toutes les applis activées',
  seeAllInHome: 'Tout voir dans Home',
  appCount: '{n} applis activées',
  todo: 'à traiter',
  searchLabel: 'Rechercher dans toutes les applis',
  searchPlaceholder: 'Rechercher dans Chat, Mail, Drive, CRM…',
  searchShortcut: 'Ctrl K',
  searching: 'Recherche en cours…',
  searchUnavailable: 'La recherche est indisponible pour le moment.',
  noResults: 'Aucun résultat.',
  seeAllResults: 'Voir tous les résultats dans Home',
  create: 'Nouveau',
  forYou: 'Pour vous',
  unread: 'non lus',
  tabAll: 'Tout',
  tabMentions: 'Mentions',
  tabTodo: 'À traiter',
  markAllRead: 'Tout marquer comme lu',
  nothingForYou: 'Rien pour vous pour le moment.',
  seeAllForYou: 'Voir toute la page',
  mentioned: 'vous a mentionné',
  assigned: 'vous a assigné une tâche',
  account: 'Menu du compte, {name}',
  profile: 'Mon profil',
  profileIn: 'dans ID',
  language: 'Langue',
  languageName: 'Français',
  notificationPrefs: 'Préférences de notification',
  adminHome: 'Administration de Home',
  help: 'Aide',
  signOut: 'Se déconnecter',
  navigation: 'Navigation Tunako',
  tabApps: 'Applis',
  tabSearch: 'Recherche',
  tabForYou: 'Pour vous',
  tabMe: 'Moi',
  close: 'Fermer',
};

export const barLabelsEn: BarLabels = {
  brandHome: 'Tunako, back to Home',
  apps: 'Apps',
  appsDialog: 'Your apps',
  pinned: 'Pinned',
  allApps: 'All enabled apps',
  seeAllInHome: 'See all in Home',
  appCount: '{n} apps enabled',
  todo: 'to do',
  searchLabel: 'Search all apps',
  searchPlaceholder: 'Search Chat, Mail, Drive, CRM…',
  searchShortcut: 'Ctrl K',
  searching: 'Searching…',
  searchUnavailable: 'Search is unavailable right now.',
  noResults: 'No results.',
  seeAllResults: 'See all results in Home',
  create: 'New',
  forYou: 'For you',
  unread: 'unread',
  tabAll: 'All',
  tabMentions: 'Mentions',
  tabTodo: 'To do',
  markAllRead: 'Mark all as read',
  nothingForYou: 'Nothing for you yet.',
  seeAllForYou: 'See the full page',
  mentioned: 'mentioned you',
  assigned: 'assigned you a task',
  account: 'Account menu, {name}',
  profile: 'My profile',
  profileIn: 'in ID',
  language: 'Language',
  languageName: 'English',
  notificationPrefs: 'Notification preferences',
  adminHome: 'Home administration',
  help: 'Help',
  signOut: 'Sign out',
  navigation: 'Tunako navigation',
  tabApps: 'Apps',
  tabSearch: 'Search',
  tabForYou: 'For you',
  tabMe: 'Me',
  close: 'Close',
};

/** Where the bar links to, on Home (`/...`) or on ID. Each one can be overridden with the `paths` prop. */
export interface BarPaths {
  /** Home's full search page; the query is added as `?q=`. */
  search: string;
  forYou: string;
  notifications: string;
  admin: string;
  help: string;
  /** The person's profile, on ID. */
  profile: string;
}

export const defaultPaths: BarPaths = {
  search: '/search',
  forYou: '/for-you',
  notifications: '/settings/notifications',
  admin: '/admin',
  help: '/help',
  profile: '/account',
};

const PathsContext = createContext<BarPaths>(defaultPaths);
export const PathsProvider = PathsContext.Provider;

/** Where the bar links to. */
export function usePaths(): BarPaths {
  return useContext(PathsContext);
}

const LabelsContext = createContext<BarLabels>(barLabelsFr);
export const LabelsProvider = LabelsContext.Provider;

/** The labels of the bar being rendered: French, with the `labels` prop of `TunakoBar` on top. */
export function useLabels(): BarLabels {
  return useContext(LabelsContext);
}

/** `fill('{n} apps', { n: 3 })` is `3 apps`. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
}

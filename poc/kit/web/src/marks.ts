import type { AppName } from '@tunako-poc/contracts/urn';
import chat from './marks/chat-mark.svg';
import drive from './marks/drive-mark.svg';
import tasks from './marks/tasks-mark.svg';
import tunako from './marks/tunako-mark.svg';

export const tunakoMark = tunako;

/** App marks (from the brand kit) and the family colour token each app belongs to. */
export const APP_META: Record<'chat' | 'tasks' | 'drive', { label: string; mark: string; color: string }> = {
  chat: { label: 'Chat', mark: chat, color: 'var(--corail)' }, // family Talk
  tasks: { label: 'Tasks', mark: tasks, color: 'var(--sable)' }, // family Organise
  drive: { label: 'Drive', mark: drive, color: 'var(--algue)' }, // family Create
};

export function appMeta(app: AppName | string) {
  return (APP_META as Record<string, (typeof APP_META)['chat']>)[app];
}

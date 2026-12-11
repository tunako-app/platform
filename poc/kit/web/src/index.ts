/**
 * @tunako-poc/web: the shared React kit of the Tunako POC.
 *
 *   import '@tunako-poc/web/styles.css';
 *   <TunakoApp><TunakoBar /> ...your app... </TunakoApp>
 */

export {
  type AppName,
  extractUrns,
  formatUrn,
  isUrn,
  parseUrn,
  urlToUrn,
  urnToUrl,
} from '@tunako-poc/contracts/urn';
export {
  type Api,
  ApiError,
  TunakoApp,
  type TunakoSession,
  type TunakoUser,
  useApi,
  useConfig,
  useUser,
} from './auth';
export { type SearchHit, TunakoBar } from './bar';
export type { TunakoWebConfig } from './config';
export { type CreatedTask, useCreateTask } from './create-task';
export { type Person, useDirectory } from './directory';
export { LinksPanel, type LinksResult } from './links';
export { APP_META, appMeta, tunakoMark } from './marks';
export { type CardData, type CardResult, RefCard, RefChip, useCard } from './refcard';
export { useDismiss } from './use-dismiss';

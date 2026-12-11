import { APP_IDS, APPS, type AppEntry, type AppId, isAppId } from '@tunako/contracts/apps';
import { useMemo } from 'react';
import { useConfig } from './session.js';

export interface EnabledApp extends AppEntry {
  id: AppId;
  /** Browser-facing URL of the app. */
  url: string;
}

/**
 * The apps this organization runs, from `/config.json`. Every component of this package asks it before
 * showing something that belongs to another app, so a disabled app leaves no dead button behind.
 */
export function useApps() {
  const { enabled, apps } = useConfig();
  return useMemo(
    () => ({
      /** The enabled apps, in the order of the manifest (the order of the bar). */
      apps: APP_IDS.filter((id) => enabled.includes(id)).map(
        (id): EnabledApp => ({ id, ...APPS[id], url: apps[id] }),
      ),
      /** The hub is always on; anything that is not an app of the manifest is not enabled. */
      isEnabled: (app: string) => app === 'hub' || (isAppId(app) && enabled.includes(app)),
    }),
    [enabled, apps],
  );
}

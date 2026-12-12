import { useQuery } from '@tanstack/react-query';
import { useUser } from './session.js';

/**
 * Is the signed-in user an administrator? True when the ID token carries `role: "admin"`. When the token
 * has no `role` claim at all, the optional `probe` decides (an app calls one of its own admin-only
 * endpoints and answers whether it was allowed). False while the probe runs, and without a claim or a probe.
 */
export function useIsAdmin(probe?: () => Promise<boolean>): boolean {
  const { id, role } = useUser();
  const { data } = useQuery({
    queryKey: ['is-admin', id],
    queryFn: probe as () => Promise<boolean>,
    enabled: role === undefined && probe !== undefined,
    staleTime: 5 * 60_000,
  });
  return role === undefined ? data === true : role === 'admin';
}

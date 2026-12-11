import { useQuery } from '@tanstack/react-query';
import { useApi } from './session.js';

export interface Person {
  id: string;
  name: string;
  email?: string;
}

/** The directory of Tunako ID: who can be picked, and display names for user ids. */
export function useDirectory() {
  const id = useApi('id');
  const { data } = useQuery({
    queryKey: ['directory'],
    staleTime: 5 * 60_000,
    queryFn: () => id.get<Person[]>('/api/users'),
  });
  const people = data ?? [];
  const nameOf = (userId: string | null | undefined): string => {
    if (!userId) return 'Nobody';
    return people.find((p) => p.id === userId)?.name ?? (userId === 'system' ? 'Tunako' : userId);
  };
  return { people, nameOf };
}

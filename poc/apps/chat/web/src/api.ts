import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, useApi } from '@tunako-poc/web';

export interface Channel {
  id: string;
  urn: string;
  name: string;
}

/** The Message of `openapi/chat.yaml`. */
export interface Message {
  id: string;
  urn: string;
  channelId: string;
  channelUrn: string;
  authorId: string;
  text: string;
  threadOf: string | null;
  kind: 'user' | 'system';
  taskUrn: string | null;
  refs: string[];
  createdAt: string;
}

interface Directory {
  id: string;
  name: string;
  email?: string;
}

/** How often the open channel is re-read: realtime push is a written-down POC shortcut. */
export const POLL_MS = 1500;

export function useChannels() {
  const chat = useApi('chat');
  return useQuery({ queryKey: ['channels'], queryFn: () => chat.get<Channel[]>('/api/channels') });
}

/** User id -> display name, from Tunako ID's directory. Falls back to the id while it loads. */
export function useNames(): (id: string) => string {
  const id = useApi('id');
  const { data } = useQuery({
    queryKey: ['directory'],
    staleTime: 5 * 60_000,
    queryFn: () => id.get<Directory[]>('/api/users'),
  });
  const byId = new Map((data ?? []).map((u) => [u.id, u.name]));
  return (userId) => byId.get(userId) ?? (userId === 'system' ? 'Tunako' : userId);
}

export function useMessages(channelId: string) {
  const chat = useApi('chat');
  return useQuery({
    queryKey: ['messages', channelId],
    queryFn: () => chat.get<Message[]>(`/api/channels/${encodeURIComponent(channelId)}/messages`),
    refetchInterval: POLL_MS,
    placeholderData: keepPreviousData,
    // A 403 is an answer, not a transient failure: do not retry it.
    retry: (count, err) => !(err instanceof ApiError && [403, 404].includes(err.status)) && count < 2,
  });
}

export function usePostMessage(channelId: string) {
  const chat = useApi('chat');
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) =>
      chat.post<Message>(`/api/channels/${encodeURIComponent(channelId)}/messages`, { text }),
    onSuccess: (msg) => {
      qc.setQueryData<Message[]>(['messages', channelId], (old) =>
        old && !old.some((m) => m.id === msg.id) ? [...old, msg] : old,
      );
      void qc.invalidateQueries({ queryKey: ['messages', channelId] });
    },
  });
}

/** Resolves `/r/<urn>` (a message or a channel) to the channel to open. */
export function useResolveUrn(urn: string | undefined) {
  const chat = useApi('chat');
  return useQuery({
    queryKey: ['resolve', urn],
    enabled: Boolean(urn),
    retry: false,
    queryFn: async (): Promise<{ channelId: string; messageId?: string }> => {
      const m = /^urn:tunako:[a-z0-9-]+:chat:(message|channel):([A-Za-z0-9_-]+)$/.exec(urn ?? '');
      if (!m) throw new ApiError(404, null);
      if (m[1] === 'channel') return { channelId: m[2] };
      const msg = await chat.get<Message>(`/api/messages/${m[2]}`);
      return { channelId: msg.channelId, messageId: msg.id };
    },
  });
}

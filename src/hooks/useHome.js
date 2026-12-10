import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/endpoints';
import { qk } from './keys';

// Owner only: invitation links and members with their per-device permissions.

/** Pending links `[{id, label, expires_at}]`. */
export function useInvitations({ enabled = true } = {}) {
  return useQuery({ queryKey: qk.invitations, queryFn: api.invitations, enabled });
}

/** `mutate(label?)` → `{id, label, expires_at, token, url}`. `url` is only in this response: show it now. */
export function useCreateInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (label) => api.createInvitation(label),
    onSuccess: ({ token: _t, url: _u, ...invitation }) =>
      qc.setQueryData(qk.invitations, (list) => (Array.isArray(list) ? [invitation, ...list] : list)),
  });
}

/** `mutate(id)`. Optimistic; the link comes back on error. */
export function useRevokeInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.revokeInvitation(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: qk.invitations });
      const prev = qc.getQueryData(qk.invitations);
      qc.setQueryData(qk.invitations, (list) => (Array.isArray(list) ? list.filter((i) => i.id !== id) : list));
      return { prev };
    },
    onError: (_e, _id, ctx) => ctx?.prev && qc.setQueryData(qk.invitations, ctx.prev),
  });
}

/** Members (never the owner): `[{id, username, email, role, created_at, devices: [{device_id, permissions}]}]`. */
export function useMembers() {
  return useQuery({ queryKey: qk.members, queryFn: api.members });
}

/** A member's permissions on one device (`[]` when none). */
export const memberPermissions = (member, deviceId) =>
  member?.devices?.find((d) => d.device_id === deviceId)?.permissions ?? [];

function setMemberDevice(qc, memberId, deviceId, permissions) {
  qc.setQueryData(qk.members, (list) =>
    Array.isArray(list)
      ? list.map((m) => {
          if (m.id !== memberId) return m;
          const others = (m.devices ?? []).filter((d) => d.device_id !== deviceId);
          return { ...m, devices: permissions.length ? [...others, { device_id: deviceId, permissions }] : others };
        })
      : list,
  );
}

/**
 * `mutate({memberId, deviceId, permissions})` replaces the member's set on one device (`[]` = no access).
 * Optimistic; on error only that device's row goes back, so the toggles never show an unsaved state.
 */
export function useSetMemberPermissions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, deviceId, permissions }) => api.setMemberPermissions(memberId, deviceId, permissions),
    onMutate: async ({ memberId, deviceId, permissions }) => {
      await qc.cancelQueries({ queryKey: qk.members });
      const member = qc.getQueryData(qk.members)?.find((m) => m.id === memberId);
      const prev = memberPermissions(member, deviceId);
      setMemberDevice(qc, memberId, deviceId, permissions);
      return { prev };
    },
    onError: (_e, { memberId, deviceId }, ctx) => ctx && setMemberDevice(qc, memberId, deviceId, ctx.prev),
    onSuccess: (saved, { memberId, deviceId }) =>
      Array.isArray(saved?.permissions) && setMemberDevice(qc, memberId, deviceId, saved.permissions),
  });
}

/** `mutate(id)`: deletes the member and signs them out everywhere. */
export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.removeMember(id),
    onSuccess: (_r, id) =>
      qc.setQueryData(qk.members, (list) => (Array.isArray(list) ? list.filter((m) => m.id !== id) : list)),
  });
}

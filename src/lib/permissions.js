// Roles and per-device permissions. The API enforces them (403 / 404); the UI hides or locks what a user can't do.

export const ROLE = Object.freeze({
  OWNER: 'owner',
  MEMBER: 'member',
});

/** Values of `device.permissions` and of a member's grants. `view` is implied by every other one. */
export const PERM = Object.freeze({
  VIEW: 'view',
  CONTROL: 'control',
  ALARMS: 'alarms',
  SETTINGS: 'settings',
});

export const PERM_LABEL = Object.freeze({
  [PERM.VIEW]: 'View',
  [PERM.CONTROL]: 'Control',
  [PERM.ALARMS]: 'Alarms',
  [PERM.SETTINGS]: 'Settings',
});

export const isOwner = (user) => user?.role === ROLE.OWNER;

/** Whether the signed-in user may do `perm` on `device`. A device without `permissions` (older backend) allows all. */
export function can(device, perm) {
  if (!device) return false;
  return !Array.isArray(device.permissions) || device.permissions.includes(perm);
}

/** Tooltip on a locked action. */
export const lockHint = (perm) => `Ask the owner for ${PERM_LABEL[perm]} access.`;

/**
 * Flip one permission in a set, with the View rule: turning anything on also turns View on, turning View off
 * clears the set. Returns the new set in `PERM` order.
 */
export function togglePermission(perms, perm) {
  const set = new Set(perms);
  if (perm === PERM.VIEW && set.has(PERM.VIEW)) return [];
  if (set.has(perm)) set.delete(perm);
  else set.add(perm).add(PERM.VIEW);
  return Object.values(PERM).filter((p) => set.has(p));
}

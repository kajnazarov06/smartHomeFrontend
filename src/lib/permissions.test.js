import { describe, expect, it } from 'vitest';
import { PERM, can, isOwner, togglePermission } from './permissions';

describe('permissions', () => {
  it('can() reads device.permissions, and allows everything when the field is missing', () => {
    expect(can({ permissions: ['view', 'alarms'] }, PERM.ALARMS)).toBe(true);
    expect(can({ permissions: ['view'] }, PERM.CONTROL)).toBe(false);
    expect(can({}, PERM.SETTINGS)).toBe(true);
    expect(can(null, PERM.VIEW)).toBe(false);
  });

  it('isOwner() only for role owner', () => {
    expect(isOwner({ role: 'owner' })).toBe(true);
    expect(isOwner({ role: 'member' })).toBe(false);
    expect(isOwner(null)).toBe(false);
  });

  it('togglePermission: anything on turns View on; View off clears the set', () => {
    expect(togglePermission([], PERM.ALARMS)).toEqual(['view', 'alarms']);
    expect(togglePermission(['view', 'alarms'], PERM.ALARMS)).toEqual(['view']);
    expect(togglePermission(['view', 'control', 'settings'], PERM.VIEW)).toEqual([]);
    expect(togglePermission([], PERM.VIEW)).toEqual(['view']);
  });
});

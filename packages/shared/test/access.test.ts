import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS, defaultRolePermissions, hashPin, isValidPin, permissionsOfRole, sha256, STAFF_ROLES,
} from '../src';

describe('PIN digests', () => {
  it('matches the standard SHA-256 for many lengths and scripts', () => {
    const samples = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'x'.repeat(1000), '₹ रसोई 🍛'];
    for (const sample of [...samples, ...Array.from({ length: 200 }, (_, i) => 'q'.repeat(i))]) {
      expect(sha256(sample)).toBe(createHash('sha256').update(sample).digest('hex'));
    }
  });

  it('depends on both the PIN and the salt', () => {
    expect(hashPin('1234', 'a')).toBe(hashPin('1234', 'a'));
    expect(hashPin('1234', 'a')).not.toBe(hashPin('1235', 'a'));
    expect(hashPin('1234', 'a')).not.toBe(hashPin('1234', 'b'));
  });

  it('accepts 4 to 6 digits only', () => {
    expect(['1234', '123456'].every(isValidPin)).toBe(true);
    expect(['123', '1234567', '12a4', ' 1234'].some(isValidPin)).toBe(false);
  });
});

describe('roles', () => {
  it('gives every role a default and only real permissions', () => {
    const roles = defaultRolePermissions();
    for (const role of STAFF_ROLES) {
      expect(roles[role].every((p) => ALL_PERMISSIONS.includes(p))).toBe(true);
    }
  });

  it('never restricts the owner', () => {
    const roles = { ...defaultRolePermissions(), OWNER: [] };
    expect(permissionsOfRole('OWNER', roles)).toEqual(ALL_PERMISSIONS);
    expect(permissionsOfRole('CHEF_KDS', roles)).toEqual(['menu.availability']);
  });
});

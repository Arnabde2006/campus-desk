export const PERMISSION_OPTIONS = [
  {
    key: 'manage_workshops',
    label: 'Manage workshops',
    description: 'Create and edit workshops.',
  },
  {
    key: 'manage_bookings',
    label: 'Manage bookings',
    description: 'View workshop bookings and approve or reject them.',
  },
  {
    key: 'manage_events',
    label: 'Manage events',
    description: 'Create and edit events and view applicant details.',
  },
  {
    key: 'judge_entries',
    label: 'Judge entries',
    description: 'View blind submissions and enter scores (0-10).',
  },
  {
    key: 'publish_results',
    label: 'Publish results',
    description: 'Publish results after the deadline once all entries are scored.',
  },
];

export function isHeadAdmin(profile) {
  return profile?.role === 'admin';
}

export function hasPermission(profile, permission) {
  if (!profile) return false;
  if (profile.role === 'admin') return true;
  if (profile.role !== 'coordinator') return false;
  return Array.isArray(profile.permissions) && profile.permissions.includes(permission);
}

export function hasAnyPermission(profile, permissions) {
  return permissions.some((perm) => hasPermission(profile, perm));
}

export function canAccessWorkshopsAdmin(profile) {
  return hasAnyPermission(profile, ['manage_workshops', 'manage_bookings']);
}

export function canAccessEventsAdmin(profile) {
  return hasAnyPermission(profile, [
    'manage_events',
    'judge_entries',
    'publish_results',
  ]);
}

export function hasAnyAdminAccess(profile) {
  return (
    isHeadAdmin(profile) ||
    canAccessWorkshopsAdmin(profile) ||
    canAccessEventsAdmin(profile)
  );
}

export function firstAdminRoute(profile) {
  if (canAccessWorkshopsAdmin(profile)) return '/admin/workshops';
  if (canAccessEventsAdmin(profile)) return '/admin/events';
  if (isHeadAdmin(profile)) return '/admin/team';
  return '/';
}

export function hasBlindConflict(permissions) {
  const list = Array.isArray(permissions) ? permissions : [];
  return list.includes('manage_events') && list.includes('judge_entries');
}

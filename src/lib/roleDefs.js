// Role catalog for the admin panel (client-side display + permission checks).
// Enforcement is authoritative in the database (admin_roles + RLS + is_admin()),
// NOT here. This file mirrors the catalog for the UI.
export const ROLES = [
  { slug: 'super_admin', name: 'Super Admin',
    description: 'Full system access: users, roles, data, audit, system config.',
    permissions: ['catalogue:manage','investments:read','investments:edit','investments:delete','investments:approve','users:manage','users:assign','audit:read','audit:export','roles:manage','system:config'] },
  { slug: 'admin', name: 'Admin',
    description: 'Showcase admin: manage catalogue plans, investments, users, audit.',
    permissions: ['catalogue:manage','investments:read','investments:edit','investments:delete','investments:approve','users:manage','users:assign','audit:read','audit:export','roles:manage'] },
  { slug: 'finance', name: 'Finance',
    description: 'Read investments, edit allocations (amount/roi), approve status; no delete/manage users.',
    permissions: ['investments:read','investments:edit','investments:approve','audit:read','profiles:read'] },
  { slug: 'moderator', name: 'Moderator',
    description: 'Create/approve/update investments, manage status; read profiles.',
    permissions: ['investments:read','investments:create','investments:edit','investments:approve','profiles:read','audit:read'] },
  { slug: 'viewer', name: 'Viewer',
    description: 'Read-only dashboard: view investments and profiles.',
    permissions: ['investments:read','profiles:read'] },
];

export function getRole(slug) {
  return ROLES.find((r) => r.slug === slug) || null;
}

/** True if a role grants a permission. */
export function can(roleSlug, permission) {
  const role = getRole(roleSlug);
  if (!role) return false;
  return role.permissions.includes(permission);
}

/** Effective roles for a user: own plus any inherited. */
export function effectiveRoles(user) {
  if (!user || !user.roles) return [user.role || 'viewer'];
  if (Array.isArray(user.roles)) return user.roles;
  return [user.role || 'viewer'];
}

export const ROLE_ORDER = ['super_admin', 'admin', 'finance', 'moderator', 'viewer'];

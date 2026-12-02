import { ROLES, getRole } from './roleDefs';

export const SHOWCASE_ADMIN_EMAILS = new Set([
  'morontomornica7@gmail.com',
  'morontomornica11@proton.me',
]);

function parseJwtClaims(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return null;
  const parts = accessToken.split('.');
  if (parts.length !== 3) return null;

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

export function isAdminSession(session) {
  if (!session?.user) return false;

  const email = session.user.email?.trim().toLowerCase() ?? '';
  if (SHOWCASE_ADMIN_EMAILS.has(email)) return true;

  if (session.user.app_metadata?.user_role === 'admin') return true;

  const claims = parseJwtClaims(session.access_token);
  return (
    claims?.user_role === 'admin' ||
    claims?.app_metadata?.user_role === 'admin'
  );
}

/** Client-side mirror of the server-side role catalog (NOT authoritative). */
export function isSuperAdmin(session) {
  if (!session?.user) return false;
  const role = session.user.user_role || session.user.app_metadata?.user_role;
  return role === 'super_admin';
}

/** Role label + description for a user_role / slug string. */
export function roleLabel(slugOrRole) {
  const matched = ROLES.find((r) => r.slug === slugOrRole || r.name === slugOrRole);
  return matched ? matched.name : slugOrRole || 'Unknown';
}

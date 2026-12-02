// Admin panel data-access helpers. Enforcement is server-side (Supabase RLS +
// SECURITY DEFINER functions); this module only issues the calls + shapes payloads.
import { supabase } from '../supabaseClient';

const PK = (t) => (Array.isArray(t) ? t[0]?.id : null);

/** Fetch the current profile (includes admin_user_roles for display). */
export async function me() {
  const { data, error } = await supabase
    .from('profiles')
    .select(`, admin_user_roles(role_slug)`)
    .eq('id', (await supabase.auth.getSession()).data.session?.user.id)
    .single();
  if (error) throw error;
  return data ?? null;
}

/** All profiles (admin sees every row). */
export async function listProfiles() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, user_role, created_at, updated_at, admin_user_roles(role_slug, admin_roles(name, slug) )') // admin_user_roles join not needed for list; kept simple
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** All active roles (role catalog). */
export async function listRoles() {
  const { data, error } = await supabase
    .from('admin_roles')
    .select('*')
    .eq('is_active', true)
    .order('slug');
  if (error) throw error;
  return data ?? [];
}

/** Users who can be assigned a role (any existing profile). */
export async function listAssignmentTargets() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, user_role')
    .order('email');
  if (error) throw error;
  return data ?? [];
}

/** Role assignment record for a profile (for the Users & Roles tab). */
export async function rolesForUser(userId) {
  const { data, error } = await supabase.rpc('get_roles_for_user', { p_user_id: userId });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    role_slug: r.role_slug,
    role_name: r.role_name,
    is_active: r.is_active,
  }));
}

/** Assign a role to a profile (via SECURITY DEFINER function). */
export async function assignRole(profileId, roleSlug, assignedBy) {
  const { data, error } = await supabase.rpc('assign_role', {
    p_profile_id: profileId,
    p_role_slug: roleSlug,
    p_assigned_by: assignedBy ?? null,
  });
  if (error) throw error;
  return data;
}

/** Unassign a role from a profile (via SECURITY DEFINER function). */
export async function unassignRole(profileId, roleSlug) {
  const { data, error } = await supabase.rpc('unassign_role', {
    p_profile_id: profileId,
    p_role_slug: roleSlug,
  });
  if (error) throw error;
  return data;
}

/** Insert an audit row (via SECURITY DEFINER function). */
export async function audit(action, targetTable, recordId, details = {}) {
  const { data, error } = await supabase.rpc('audit', {
    p_action: action,
    p_target_table: targetTable,
    p_record_id: recordId ?? null,
    p_details: details,
  });
  if (error) throw error;
  return data;
}

/** Recent admin actions (audit log), filterable. */
export async function listAuditLogs({ userId, action, from, to, limit = 200 } = {}) {
  let query = supabase
    .from('admin_audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (userId) query = query.eq('user_id', userId);
  if (action) query = query.eq('action', action);
  if (from) query = query.gte('created_at', from);
  if (to) query = query.lte('created_at', to);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

/** Create a new role (admin/super_admin only). */
export async function createRole({ slug, name, description, permissions }) {
  const { data, error } = await supabase
    .from('admin_roles')
    .insert([{ slug, name, description, permissions: permissions || {} }])
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

/** Update an existing role (admin/super_admin only). */
export async function updateRole(slug, updates) {
  const { data, error } = await supabase
    .from('admin_roles')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('slug', slug)
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

/** Dashboard aggregates (computed from profiles + investments). */
export async function getDashboardStats() {
  const [profilesRes, investmentsRes] = await Promise.all([
    supabase.from('profiles').select('user_role').eq('user_role', 'investor'),
    supabase.from('investments').select('*'),
  ]);
  const profiles = profilesRes.data ?? [];
  const investments = investmentsRes.data ?? [];
  const stats = {
    investors: profiles.length,
    totalAllocated: investments.reduce((s, i) => s + Number(i.amount_invested || 0), 0),
    totalProjected: investments.reduce((s, i) => s + Number(i.expected_roi || 0), 0),
    byStatus: { Active: 0, Pending: 0, Completed: 0 },
    byRole: { investor: 0, admin: 0, finance: 0, moderator: 0, viewer: 0 },
  };
  for (const iv of investments) {
    const st = iv.status || 'Active';
    if (st in stats.byStatus) stats.byStatus[st] += 1;
  }
  // Per-investor roll-up (top roles)
  const perInvestor = {};
  for (const iv of investments) {
    const key = (iv.user_id && profiles.find((p) => p.id === iv.user_id)?.user_role) ?? 'unknown';
    perInvestor[key] = (perInvestor[key] || 0) + Number(iv.amount_invested || 0);
  }
  stats.perRoleAllocation = perInvestor;
  return stats;
}

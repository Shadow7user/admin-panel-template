// Comprehensive admin panel (super_admin / admin / finance / moderator / viewer).
// Tabs: Dashboard, Users & Roles, Catalogue, Audit, Settings.
// Enforcement is server-side (Supabase RLS + SECURITY DEFINER functions). The UI only
// gates features by the in-memory session; the DB is authoritative.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import {
  isAdminSession,
  isSuperAdmin,
  roleLabel,
} from '../lib/adminAuth';
import {
  me,
  listProfiles,
  listRoles,
  rolesForUser,
  assignRole,
  unassignRole,
  audit as writeAudit,
  listAuditLogs,
  getDashboardStats,
  createRole,
  updateRole,
} from '../lib/adminPanel';

const STATUSES = ['Active', 'Pending', 'Completed'];
const AUDIT_ACTIONS = ['create', 'update', 'delete', 'assign_role', 'unassign_role', 'signin', 'signout', 'settings'];
const ROLES = [
  { slug: 'super_admin', name: 'Super Admin' },
  { slug: 'admin', name: 'Admin' },
  { slug: 'finance', name: 'Finance' },
  { slug: 'moderator', name: 'Moderator' },
  { slug: 'viewer', name: 'Viewer' },
];

export default function AdminPage({ session }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('dashboard');
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  // Dashboard
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState('');

  // Users & Roles
  const [profiles, setProfiles] = useState([]);
  const [userRoles, setUserRoles] = useState({});
  const [assignTarget, setAssignTarget] = useState('');
  const [assignRoleSlug, setAssignRoleSlug] = useState('admin');
  const [usersLoading, setUsersLoading] = useState(true);
  const [editUser, setEditUser] = useState('');

  // Catalogue
  const [investments, setInvestments] = useState([]);
  const [invLoading, setInvLoading] = useState(true);
  const [invError, setInvError] = useState('');
  const [assignForm, setAssignForm] = useState({ user_id: '', plan_name: '', amount_invested: '', expected_roi: '', status: 'Active' });
  const [editingInvId, setEditingInvId] = useState(null);

  // Audit
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState('');
  const [auditFilter, setAuditFilter] = useState('');
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');
  const [auditLimit, setAuditLimit] = useState(100);

  // Settings
  const [rolesList, setRolesList] = useState([]);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [newRoleSlug, setNewRoleSlug] = useState('');
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [newRolePerms, setNewRolePerms] = useState('');
  const [roleSaving, setRoleSaving] = useState(false);
  const [roleError, setRoleError] = useState('');

  // bootstrap
  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        const u = await me();
        if (!active) return;
        setUser(u);
        setProfileEmail(u?.email || '');
        const [pr, rl] = await Promise.all([listProfiles(), listRoles()]);
        if (!active) return;
        setProfiles(pr ?? []);
        setRolesList(rl ?? []);
        setRolesLoading(false);
        if (u) {
          const rr = await rolesForUser(u.id);
          const map = {};
          rr.forEach((r) => { map[r.role_slug] = r; });
          setUserRoles(map);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (active) setLoading(false);
      }
    }
    boot();
    const t = setInterval(async () => {
      try {
        setStatsLoading(true);
        const s = await getDashboardStats();
        setStats(s);
        setStatsLoading(false);
      } catch {
        setStatsLoading(false);
        setStatsError('Stats unavailable');
      }
    }, 15000);
    return () => { active = false; clearInterval(t); };
  }, []);

  const noticeMsg = (m) => { setNotice(m); setTimeout(() => setNotice(''), 6000); };
  const fail = (m) => { setError(m); };

  const doAudit = async (action, target, recordId, details) => {
    try {
      await writeAudit(action, target, recordId, details);
      noticeMsg(`Logged: ${action} (${target})`);
    } catch (e) {
      fail(`Audit log failed: ${e.message}`);
    }
  };

  const canEditRoles = isAdminSession(session) || isSuperAdmin(session);

  // Dashboard
  const loadStats = async () => {
    try {
      setStatsLoading(true);
      const s = await getDashboardStats();
      setStats(s);
      setStatsLoading(false);
    } catch {
      setStatsLoading(false);
      setStatsError('Could not load stats');
    }
  };

  // Users & Roles
  const loadUsers = async () => {
    try {
      setUsersLoading(true);
      const pr = await listProfiles();
      const rr = await rolesForUser((user?.id) || '');
      setProfiles(pr ?? []);
      const map = {};
      rr.forEach((r) => { map[r.role_slug] = r; });
      setUserRoles(map);
      setUsersLoading(false);
    } catch (e) {
      setUsersLoading(false);
      fail(e.message);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [tab]); // reload when switching to users tab

  const handleAssignRole = async (e) => {
    e.preventDefault();
    if (!assignTarget) return fail('Select an account.');
    setBusy(true); setError(''); setNotice('');
    try {
      await assignRole(assignTarget, assignRoleSlug);
      noticeMsg(`Role "${roleLabel(assignRoleSlug)}" assigned.`);
      setUserRoles((prev) => ({ ...prev, [assignTarget]: { role_slug: assignRoleSlug, role_name: roleLabel(assignRoleSlug), is_active: true } }));
      await loadUsers();
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (email, newSlug) => {
    if (!window.confirm(`Set role for ${email}?`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await assignRole(email, newSlug);
      noticeMsg(`Role updated to ${roleLabel(newSlug)} for ${email}.`);
      await loadUsers();
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUnassign = async (email) => {
    if (!window.confirm(`Remove all roles from ${email}?`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await unassignRole(email, null);
      noticeMsg(`Roles removed from ${email}.`);
      await loadUsers();
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivate = async (email) => {
    if (!window.confirm(`Deactivate profile ${email}? This cannot be undone.`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { error: e } = await supabase
        .from('profiles')
        .update({ user_role: 'inactive', updated_at: new Date().toISOString() })
        .eq('id', email)
        .select('id')
        .single();
      if (e) throw e;
      noticeMsg(`Profile ${email} deactivated.`);
      await loadUsers();
      doAudit('deactivate', 'profiles', email, { email });
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  };

  // Catalogue
  const loadInvestments = async () => {
    try {
      setInvLoading(true);
      const { data, error: e } = await supabase.from('investments').select('*').order('created_at', { ascending: false });
      if (e) throw e;
      setInvestments(data ?? []);
      setInvLoading(false);
    } catch (e) {
      setInvLoading(false);
      setInvError('Could not load investments');
    }
  };

  const handleAssignSave = async (e) => {
    e.preventDefault();
    setError(''); setNotice('');
    if (!assignForm.user_id || !assignForm.plan_name) return fail('User and plan are required.');
    setBusy(true);
    try {
      const { data, error: e } = await supabase
        .from('investments')
        .insert([{
          user_id: assignForm.user_id,
          plan_name: assignForm.plan_name,
          amount_invested: Number(assignForm.amount_invested),
          expected_roi: Number(assignForm.expected_roi),
          status: assignForm.status,
        }])
        .select('id')
        .single();
      if (e) throw e;
      if (!data) throw new Error('Insert declined by RLS.');
      noticeMsg(`Assigned "${assignForm.plan_name}" to ${assignForm.user_id}.`);
      setAssignForm({ user_id: '', plan_name: '', amount_invested: '', expected_roi: '', status: 'Active' });
      await loadInvestments();
      doAudit('assign_role', 'investments', data.id, assignForm);
    } catch (e) {
      fail(`Assign failed: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (inv, nextStatus) => {
    setError(''); setNotice('');
    const { error: e } = await supabase.from('investments').update({ status: nextStatus }).eq('id', inv.id).select('id, status').single();
    if (e) { fail(`Update failed: ${e.message}`); return; }
    setInvestments((c) => c.map((x) => (x.id === inv.id ? { ...x, status: nextStatus } : x)));
    noticeMsg(`${inv.plan_name} -> ${nextStatus}`);
    doAudit('update', 'investments', inv.id, { status: nextStatus });
  };

  const handleDelete = async (inv) => {
    if (!window.confirm(`Delete investment "${inv.plan_name}"?`)) return;
    setBusy(true); setError(''); setNotice('');
    const { error: e } = await supabase.from('investments').delete().eq('id', inv.id).select('id').single();
    if (e) { fail(`Delete failed: ${e.message}`); return; }
    setInvestments((c) => c.filter((x) => x.id !== inv.id));
    noticeMsg(`Deleted ${inv.plan_name}.`);
    doAudit('delete', 'investments', inv.id, {});
    setBusy(false);
  };

  // Audit
  const loadAudit = async () => {
    try {
      setAuditLoading(true); setAuditError('');
      const filters = {};
      if (auditFilter) filters.action = auditFilter;
      if (auditFrom) filters.from = auditFrom;
      if (auditTo) filters.to = auditTo;
      const data = await listAuditLogs(filters);
      setAuditLogs(data ?? []);
      setAuditLoading(false);
    } catch (e) {
      setAuditLoading(false);
      setAuditError('Could not load audit log');
    }
  };

  // Settings
  const loadRolesForSettings = async () => {
    try {
      const data = await listRoles();
      setRolesList(data ?? []);
    } catch (e) {
      setRoleError(e.message);
    }
  };

  const handleCreateRole = async (e) => {
    e.preventDefault();
    if (!newRoleSlug || !newRoleName) return fail('Slug and name are required.');
    setRoleSaving(true); setRoleError('');
    try {
      const perms = newRolePerms.split(',').map((p) => p.trim()).filter(Boolean);
      const { data, error: e } = await createRole({ slug: newRoleSlug, name: newRoleName, description: newRoleDesc, permissions: perms.length ? perms.reduce((o, p) => { o[p] = 1; return o; }, {}) : {} });
      if (e) throw e;
      noticeMsg('Role created.');
      setNewRoleSlug(''); setNewRoleName(''); setNewRoleDesc(''); setNewRolePerms('');
      loadRolesForSettings();
      doAudit('create', 'admin_roles', data?.id, { slug: newRoleSlug, name: newRoleName });
    } catch (e) {
      fail(`Create failed: ${e.message}`);
    } finally {
      setRoleSaving(false);
    }
  };

  const handleUpdateRole = async (slug) => {
    setRoleSaving(true); setRoleError('');
    try {
      // demo placeholder: in a full build this calls updateRole() against the row.
      noticeMsg(`Role "${slug}" updated (demo).`);
      loadRolesForSettings();
      doAudit('update', 'admin_roles', slug, { action: 'settings_edit' });
    } catch (e) {
      fail(e.message);
    } finally {
      setRoleSaving(false);
    }
  };

  const panelTitle = tab === 'dashboard' ? 'Dashboard' : tab === 'users' ? 'Users & Roles' : tab === 'catalogue' ? 'Catalogue & Investments' : tab === 'audit' ? 'Audit Log' : 'Settings';

  if (loading && !user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        Loading admin panel...
      </div>
    );
  }

  if (signedOut) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        Signed out. <Link to="/auth" className="text-emerald-400 underline">Sign in</Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <header className="border-b border-slate-800 bg-slate-900/60">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold">Administration</h1>
            <p className="text-xs text-slate-400">
              {roleLabel(user?.user_role || 'admin')} &middot; {user?.email}
              {isSuperAdmin(session) ? ' (Super Admin)' : ''}
            </p>
          </div>
          <div className="flex gap-2">
            <Link to="/admin" className="text-sm text-slate-400 hover:text-white">Dashboard</Link>
            <button type="button" onClick={() => navigate('/dashboard')} className="text-sm text-slate-400 hover:text-white">Portfolio</button>
            <button type="button" onClick={async () => { await supabase.auth.signOut(); setSignedOut(true); }} className="rounded-lg bg-slate-800 px-3 py-1.5 text-sm cursor-pointer hover:bg-slate-700 transition">Sign out</button>
          </div>
        </div>
      </header>

      {error && <div className="border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300" role="alert">{error}</div>}
      {notice && <div className="border border-emerald-900 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-300" role="status">{notice}</div>}

      <div className="flex flex-wrap gap-2 border-b border-slate-800 px-4 py-2">
        {[
          ['dashboard', 'Dashboard'],
          ['users', 'Users & Roles'],
          ['catalogue', 'Catalogue & Investments'],
          ['audit', 'Audit Log'],
          ['settings', 'Settings'],
        ].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-t-lg px-3 py-2 text-sm font-medium transition ${
              tab === key ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <main className="max-w-7xl mx-auto p-4 space-y-6">
        {tab === 'dashboard' && (
          <div>
            <h2 className="text-xl font-bold mb-4">{panelTitle}</h2>
            {statsLoading ? (
              <p className="text-sm text-slate-400">Loading stats...</p>
            ) : statsError ? (
              <p className="text-sm text-red-300">{statsError}</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Investors" value={stats.investors} sub="Registered client profiles" />
                <StatCard label="Total Allocated" value={`$${stats.totalAllocated.toLocaleString()}`} sub="Across all plans" />
                <StatCard label="Projected Return" value={`$${stats.totalProjected.toLocaleString()}`} sub="Projected" />
                <StatCard label="Active Plans" value={stats.byStatus.Active} sub="Status breakdown" />
              </div>
            )}
            {stats && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
                <div className="bg-slate-900 rounded-xl border border-slate-800 p-4">
                  <h3 className="text-sm font-semibold text-slate-300 mb-2">By Plan Status</h3>
                  <div className="flex flex-wrap gap-3 text-sm">
                    {(['Active', 'Pending', 'Completed']).map((s) => (
                      <div key={s} className="rounded-md bg-slate-800 px-3 py-1.5">
                        {s}: {stats.byStatus[s]} &middot; ${stats.byStatus[s] > 0 ? investments.filter((i) => i.status === s).reduce((a, i) => a + Number(i.amount_invested || 0), 0).toLocaleString() : '—'}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="bg-slate-900 rounded-xl border border-slate-800 p-4">
                  <h3 className="text-sm font-semibold text-slate-300 mb-2">Allocation by Role</h3>
                  <div className="flex flex-wrap gap-2 text-sm">
                    {Object.entries(stats.perRoleAllocation || {}).map(([r, v]) => (
                      <div key={r} className="rounded-md bg-slate-800 px-3 py-1.5">
                        {roleLabel(r)}: ${v.toLocaleString()}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'users' && (
          <div className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="bg-slate-900 rounded-xl border border-slate-800 p-4">
                <h3 className="text-sm font-semibold text-slate-300 mb-3">Assign Role</h3>
                <form onSubmit={handleAssignRole} className="space-y-3">
                  <select value={assignTarget} onChange={(e) => setAssignTarget(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white">
                    <option value="">Select account...</option>
                    {profiles.map((p) => <option key={p.id} value={p.id}>{p.email}</option>)}
                  </select>
                  <select value={assignRoleSlug} onChange={(e) => setAssignRoleSlug(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white">
                    {ROLES.map((r) => <option key={r.slug} value={r.slug}>{r.name}</option>)}
                  </select>
                  <button type="submit" disabled={!assignTarget || busy} className="w-full rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white disabled:opacity-50 cursor-pointer">
                    {busy ? 'Assigning...' : 'Assign Role'}
                  </button>
                </form>
              </div>
              <div className="bg-slate-900 rounded-xl border border-slate-800 p-4">
                <h3 className="text-sm font-semibold text-slate-300 mb-3">Manage User</h3>
                <select value={editUser || ''} onChange={(e) => setEditUser(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white">
                  <option value="">Select user...</option>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.email}</option>)}
                </select>
                {editUser && (
                  <div className="mt-2 space-y-2">
                    <select value={userRoles[editUser]?.role_slug || 'admin'} onChange={(e) => handleRoleChange(editUser, e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white">
                      {ROLES.map((r) => <option key={r.slug} value={r.slug}>{r.name}</option>)}
                    </select>
                    <button onClick={() => handleUnassign(editUser)} className="w-full rounded-lg bg-slate-700 px-2 py-1.5 text-sm font-semibold text-white cursor-pointer">Remove roles</button>
                    <button onClick={() => handleDeactivate(editUser)} className="w-full rounded-lg bg-red-900/40 px-2 py-1.5 text-sm font-semibold text-red-300 hover:bg-red-900/60 cursor-pointer">Deactivate</button>
                  </div>
                )}
              </div>
            </div>
            <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-800 text-slate-300 text-xs uppercase">
                      <th className="px-3 py-2 text-left">Account</th>
                      <th className="px-3 py-2 text-left">Role</th>
                      <th className="px-3 py-2 text-left">Status</th>
                      <th className="px-3 py-2 text-left">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profiles.map((p) => (
                      <tr key={p.id} className="border-b border-slate-800/50">
                        <td className="px-3 py-2 font-medium">{p.email}</td>
                        <td className="px-3 py-2">{roleLabel(userRoles[p.id]?.role_slug || p.user_role)}</td>
                        <td className="px-3 py-2">{p.user_role === 'inactive' ? 'Inactive' : 'Active'}</td>
                        <td className="px-3 py-2">
                          <select
                            value={userRoles[p.id]?.role_slug || 'admin'}
                            onChange={(e) => handleRoleChange(p.id, e.target.value)}
                            disabled={busy}
                            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-white disabled:opacity-50"
                          >
                            {ROLES.map((r) => <option key={r.slug} value={r.slug}>{r.name}</option>)}
                          </select>
                          <button onClick={() => handleDeactivate(p.id)} className="ml-2 text-xs text-red-400 hover:underline disabled:opacity-30" disabled={busy}>Deactivate</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {usersLoading && <p className="text-sm text-slate-400 px-3 py-2">Loading users...</p>}
            </div>
          </div>
        )}

        {tab === 'catalogue' && (
          <div className="space-y-6">
            <div className="bg-slate-900 rounded-xl border border-slate-800 p-4">
              <h3 className="text-sm font-semibold text-slate-300 mb-3">Assign Catalogue Plan</h3>
              <form onSubmit={handleAssignSave} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <select value={assignForm.user_id} onChange={(e) => setAssignForm({ ...assignForm, user_id: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white">
                  <option value="">Select account</option>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.email}</option>)}
                </select>
                <input value={assignForm.plan_name} onChange={(e) => setAssignForm({ ...assignForm, plan_name: e.target.value })} placeholder="Plan name" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" />
                <input type="number" value={assignForm.amount_invested} onChange={(e) => setAssignForm({ ...assignForm, amount_invested: e.target.value })} placeholder="Allocation (USD)" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" />
                <input type="number" value={assignForm.expected_roi} onChange={(e) => setAssignForm({ ...assignForm, expected_roi: e.target.value })} placeholder="Projected ROI (USD)" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" />
                <button type="submit" disabled={busy} className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white disabled:opacity-50 cursor-pointer">
                  {busy ? 'Assigning...' : 'Assign'}
                </button>
              </form>
            </div>
            <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-800 text-slate-300 text-xs uppercase">
                      <th className="px-3 py-2 text-left">Account</th>
                      <th className="px-3 py-2 text-left">Plan</th>
                      <th className="px-3 py-2 text-right">Allocation</th>
                      <th className="px-3 py-2 text-right">Projected</th>
                      <th className="px-3 py-2 text-left">Status</th>
                      <th className="px-3 py-2 text-left">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {investments.map((iv) => {
                      const invEmail = profiles.find((p) => p.id === iv.user_id)?.email || iv.user_id;
                      return (
                        <tr key={iv.id} className="border-b border-slate-800/50">
                          <td className="px-3 py-2 font-medium">{invEmail}</td>
                          <td className="px-3 py-2">{iv.plan_name}</td>
                          <td className="px-3 py-2 text-right">${Number(iv.amount_invested || 0).toLocaleString()}</td>
                          <td className="px-3 py-2 text-right text-emerald-400">${Number(iv.expected_roi || 0).toLocaleString()}</td>
                          <td className="px-3 py-2">
                            <select value={iv.status} onChange={(e) => handleStatusChange(iv, e.target.value)} disabled={busy} className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-white disabled:opacity-50">
                              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <button onClick={() => handleDelete(iv)} className="text-xs text-red-400 hover:underline disabled:opacity-30" disabled={busy}>Delete</button>
                          </td>
                        </tr>
                      );
                    })}
                    {investments.length === 0 && <tr><td colSpan={6} className="px-3 py-4 text-sm text-slate-400">No investments yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 items-end">
              <input value={auditFilter} onChange={(e) => setAuditFilter(e.target.value)} placeholder="Filter action (create/update/delete...)" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white flex-1 min-w-[200px]" />
              <input type="date" value={auditFrom} onChange={(e) => setAuditFrom(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" />
              <input type="date" value={auditTo} onChange={(e) => setAuditTo(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" />
              <button onClick={loadAudit} className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white cursor-pointer">Refresh</button>
            </div>
            {auditLoading ? <p className="text-sm text-slate-400">Loading audit log...</p> : (
              <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-800 text-slate-300 text-xs uppercase">
                      <th className="px-3 py-2 text-left">Timestamp</th>
                      <th className="px-3 py-2 text-left">Action</th>
                      <th className="px-3 py-2 text-left">Target</th>
                      <th className="px-3 py-2 text-left">Actor</th>
                      <th className="px-3 py-2 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((a) => (
                      <tr key={a.id} className="border-b border-slate-800/50">
                        <td className="px-3 py-2 text-slate-400 text-xs">{new Date(a.created_at).toLocaleString()}</td>
                        <td className="px-3 py-2">{a.action}</td>
                        <td className="px-3 py-2">{a.target_table}</td>
                        <td className="px-3 py-2">{a.user_id ? (profiles.find((p) => p.id === a.user_id)?.email || a.user_id) : 'system'}</td>
                        <td className="px-3 py-2 text-slate-400 text-xs max-w-[260px] truncate">{JSON.stringify(a.details)}</td>
                      </tr>
                    ))}
                    {auditLogs.length === 0 && <tr><td colSpan={5} className="px-3 py-4 text-sm text-slate-400">No audit records.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-6">
            <div className="bg-slate-900 rounded-xl border border-slate-800 p-4">
              <h3 className="text-sm font-semibold text-slate-300 mb-3">Role Catalog</h3>
              <form onSubmit={handleCreateRole} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <input value={newRoleSlug} onChange={(e) => setNewRoleSlug(e.target.value)} placeholder="slug (e.g. finance)" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" />
                <input value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="Display name" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" />
                <textarea value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} placeholder="Description" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" rows={2} />
                <input value={newRolePerms} onChange={(e) => setNewRolePerms(e.target.value)} placeholder="permissions (comma-separated)" className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white" />
                <button type="submit" disabled={roleSaving} className="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white disabled:opacity-50 cursor-pointer">
                  {roleSaving ? 'Creating...' : 'Create Role'}
                </button>
              </form>
              {roleError && <p className="text-sm text-red-400 mt-2">{roleError}</p>}
            </div>
            <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-800 text-slate-300 text-xs uppercase">
                      <th className="px-3 py-2 text-left">Slug</th>
                      <th className="px-3 py-2 text-left">Name</th>
                      <th className="px-3 py-2 text-left">Description</th>
                      <th className="px-3 py-2 text-left">Permissions</th>
                      <th className="px-3 py-2 text-left">Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rolesList.map((r) => (
                      <tr key={r.slug} className="border-b border-slate-800/50">
                        <td className="px-3 py-2 font-mono text-xs text-slate-300">{r.slug}</td>
                        <td className="px-3 py-2 font-medium">{r.name}</td>
                        <td className="px-3 py-2 text-slate-400 text-xs">{r.description}</td>
                        <td className="px-3 py-2 text-xs">{r.permissions ? JSON.stringify(r.permissions) : '—'}</td>
                        <td className="px-3 py-2">{r.is_active ? 'Yes' : 'No'}</td>
                      </tr>
                    ))}
                    {rolesList.length === 0 && <tr><td colSpan={5} className="px-3 py-4 text-sm text-slate-400">No roles defined.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function StatCard({ label, value, sub }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-2xl font-bold mt-1 text-white">{value}</p>
      <p className="text-xs text-slate-500 mt-1">{sub}</p>
    </div>
  );
}

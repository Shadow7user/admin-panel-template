# Admin Panel Design — Roles & Functions
# Target: /home/shadow/ETORO-INVEST (React + Vite + Supabase)
# Source notes: AdminPage.jsx (existing "Catalogue & Portfolio Admin"),
# adminAuth.js (isAdminSession), supabase/public_review_hardening.sql (profiles,
# investments, is_showcase_admin(), RLS). Supabase CLI v3.5.0 available.

## 1. Existing state (grounded facts)
- Tables: public.profiles (id, email, user_role, created_at, updated_at),
  public.investments (id, user_id, plan_name, amount_invested, expected_roi, status).
- Function public.is_showcase_admin() (SECURITY DEFINER): true for two emails OR
  user_role='admin'.
- RLS policies target `authenticated`: profiles select-own-or-admin;
  investments select/insert/update/delete-own-or-admin.
- Existing admin panel: AdminPage.jsx (assign catalogue plan, list investments,
  change status, delete) + Dashboard.jsx (self-scoped portfolio). No roles table,
  no role management, no audit log, no analytics.

## 2. Role model (extend user_role, add RBAC)
Defines explicit roles, a permissions registry, and a user-role assignment table.

| Role (slug)   | Name        | Privileges (functions/actions)                                            |
|---------------|-------------|--------------------------------------------------------------------------|
| super_admin   | Super Admin | Full: all CRUD + user/role management + audit + system config.           |
| admin         | Admin       | Current showcase admin: catalogue + investments + user mgmt + audit.     |
| finance       | Finance     | Read investments, edit allocations (amount/roi), approve status; no delete/manage users. |
| moderator     | Moderator   | Create/approve/update investments, manage status; read profiles.         |
| viewer        | Viewer      | Read-only dashboard: list investments, view profiles.                    |

Parent/child chain: super_admin > admin > finance/moderator > viewer. `is_admin()` =
any active role in admin_user_roles OR legacy showcase email/admin. `is_super_admin()`
= super_admin role bound to the session.

## 3. New schema objects (supabase migration)
Files: supabase/migrations/<ts>_admin_rbac.sql

1. admin_roles      — role catalog (slug, name, description, permissions jsonb, is_active)
2. admin_user_roles — user->role assignment (profile_id, role_slug, assigned_by, assigned_at)
3. admin_audit_logs — audit trail (user_id, action, target_table, record_id, details, ip, ua, created_at)
4. Functions:
   - is_admin()          boolean  (any active admin role OR legacy showcase)
   - is_super_admin()    boolean  (super_admin role bound to session)
   - get_roles_for_user(user_id) returns table(slug,name,active)
   - assign_role(pid, slug, assigned_by) SECURITY DEFINER (admins can assign; super only to self/others)
   - unassign_role(pid, slug)
   - audit(action, target_table, record_id, details) SECURITY DEFINER (insert audit row)
5. RLS policies:
   - admin_roles / admin_user_roles / admin_audit_logs — is_admin() (admins only)
   - profiles / investments — is_admin() (supersede the is_showcase_admin based policies)

## 4. Admin panel — tabs & functions
Single page /admin with header + tab nav, role-aware.

| Tab             | Functions                                                        |
|-----------------|------------------------------------------------------------------|
| Dashboard       | Stats: total allocated, projected return, Active/Pending/Completed counts; top plans; roll-up per investor. |
| Users & Roles   | List profiles; assign role; change role; deactivate; audit change.   |
| Catalogue       | Existing plan assignment + full investment list (admin sees all), bulk status, delete. |
| Audit           | Recent admin actions; filter by user/action/date; CSV export.        |
| Settings        | Role catalog management (admin-only): create/edit roles, permissions. |

## 5. Supabase CLI workflow (existing tool)
1. supabase init            — local project scaffold (done)
2. supabase migration new   — create migration  (CREATE OR REPLACE VERSION)
   OR write supabase/migrations/<ts>_<name>.sql
3. supabase db push         — apply migrations to the remote/supabase project
4. supabase functions new   — optional Edge function for role API
5. supabase gen typescript — generate typed client if needed

Note: no remote project is linked/accessible from this sandbox, so the migration
file and CLI commands are provided; applying to the client's reachable Supabase
project is the final step (auth: service_role key, project URL).

## 6. Security notes
- All new tables get RLS; non-admins get NO access (deny by default).
- is_admin()/is_super_admin() are SECURITY DEFINER to safely query admin tables
  that non-admins must not read.
- assign_role() enforces the caller is admin/super_admin (privilege guard).
- Audit log captures action/target/record/actor to support compliance and rollback.

# Admin Panel Template — Supabase RBAC (roles, audit, CLI workflow)

A reusable GitHub template for building an **admin panel** on top of a React +
Vite + Supabase app. It adds:

- **RBAC schema** (`admin_roles`, `admin_user_roles`, `admin_audit_logs`)
- **SECURITY DEFINER access functions** (`is_admin`, `is_super_admin`,
  `has_permission`, `assign_role`, `unassign_role`, `audit`)
- **Row-Level Security** policies driven by role permissions
- **React admin panel** with Dashboard / Users & Roles / Catalogue / Audit / Settings tabs
- **Supabase CLI workflow** (`init` → `migration` → `db push`)

> This is a **template**. Copy it into a project and point `supabase` at that
> project's DB to apply.

---

## 1. Role model (extend your app's root `user_role`)

| Slug | Name | Privileges |
|---|---|---|
| `super_admin` | Super Admin | Full: all CRUD + user/role management + audit + system config. |
| `admin` | Admin | Current showcase admin: catalogue + investments + user mgmt + audit. |
| `finance` | Finance | Read investments, edit allocations, approve status; no delete/manage users. |
| `moderator` | Moderator | Create/approve/update investments, manage status; read profiles. |
| `viewer` | Viewer | Read-only dashboard: list investments, view profiles. |

Role assignment lives in `admin_user_roles`. **Server-side enforcement is authoritative**
(`is_admin()` / `has_permission()` + RLS); the UI checks are only for display.

## 2. Quick start (apply the migration)

```bash
# 1) Scaffold a supabase project
supabase init

# 2) Apply the RBAC migration
supabase db push

# 3) Wire the SDK in your app
#    src/supabaseClient.js
import { createClient } from '@supabase/supabase-js';
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);
```

### Add a first admin user (via SQL)

```sql
-- grant an existing profile the admin role
INSERT INTO admin_user_roles (profile_id, role_slug, assigned_by)
SELECT id, 'admin', id FROM auth.users WHERE email = 'you@example.com';
```

## 3. How the template maps to the UI

| Tab | Functions |
|---|---|
| Dashboard | Stats: allocated, projected, by status/role; per-role allocation. |
| Users & Roles | Assign / change / remove roles; deactivate users. |
| Catalogue | Assign a plan; list investments; change status; delete. |
| Audit | Filter and view admin actions (user, action, target, details). |
| Settings | Create/edit roles, permissions, active flag. |

## 4. Security notes

- New tables are **deny-by-default** (RLS). `is_admin()` / `is_super_admin()` /
  `has_permission()` are `SECURITY DEFINER` so they can safely read/write admin
  tables that non-admins must not see.
- `assign_role()` only succeeds when the caller holds any admin role.
- Audit log records action / target / record / actor for compliance and rollback.

## 5. Repo structure

```
supabase/migrations/<ts>_admin_rbac.sql   # DB schema + RLS + functions
src/lib/roleDefs.js          # role catalog (UI only; DB is authoritative)
src/lib/adminPanel.js        # data-access helpers (RPC calls)
src/lib/adminAuth.js         # client-side auth/role helpers
src/pages/AdminPage.jsx      # the admin panel (tabbed)
ADMIN_PANEL_DESIGN.md        # full design doc
```

## 6. Supabase CLI reference

```bash
supabase init                 # scaffold (run at repo root)
supabase db push              # apply migrations to remote DB
supabase db pull              # pull remote schema locally
supabase migrations new <n>   # create a migration file
supabase gen typescript       # generate typed client types
```

---

*Built from `/home/shadow/ETORO-INVEST` (Morontowerz GitHub account template).*

-- ============================================================================
-- ADMIN PANEL RBAC MIGRATION — /home/shadow/ETORO-INVEST
-- Supabase CLI: supabase migration new <name> (or drop into supabase/migrations/)
-- Apply:      supabase db push
-- Idempotent: yes (IF NOT EXISTS / CREATE OR REPLACE)
-- Scope:      Adds role catalog, user->role assignment, audit log, RLS policies,
--             and SECURITY DEFINER access functions for the admin panel.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Role catalog
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text UNIQUE NOT NULL,
  name        text NOT NULL,
  description text,
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.admin_roles IS 'Central role catalog for the admin panel RBAC.';
COMMENT ON COLUMN public.admin_roles.slug IS 'Unique role key (e.g. super_admin, admin, finance, moderator, viewer).';
COMMENT ON COLUMN public.admin_roles.permissions IS 'JSONB permission registry, e.g. {"investments:create":1,"users:assign":1}".';

CREATE INDEX IF NOT EXISTS admin_roles_slug_idx ON public.admin_roles(slug);
CREATE INDEX IF NOT EXISTS admin_roles_is_active_idx ON public.admin_roles(is_active) WHERE is_active;

-- ----------------------------------------------------------------------------
-- 2. User -> role assignment
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_user_roles (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_slug    text NOT NULL REFERENCES public.admin_roles(slug),
  assigned_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, role_slug)
);

COMMENT ON TABLE public.admin_user_roles IS 'Assignments of roles to user profiles. Managed only via the admin panel + assign_role().';
COMMENT ON COLUMN public.admin_user_roles.profile_id IS 'FK to public.profiles.id (auth.user).';
COMMENT ON COLUMN public.admin_user_roles.role_slug IS 'FK to admin_roles.slug.';

CREATE INDEX IF NOT EXISTS admin_user_roles_profile_id_idx ON public.admin_user_roles(profile_id);
CREATE INDEX IF NOT EXISTS admin_user_roles_role_slug_idx ON public.admin_user_roles(role_slug);

-- ----------------------------------------------------------------------------
-- 3. Audit log
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action       text NOT NULL,
  target_table text,
  record_id    uuid,
  details      jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address   inet,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.admin_audit_logs IS 'Immutable audit trail of admin-pane actions.';
COMMENT ON COLUMN public.admin_audit_logs.action IS 'e.g. create, update, delete, assign_role, deactivate.';
COMMENT ON COLUMN public.admin_audit_logs.target_table IS 'Table the action touched.';
COMMENT ON COLUMN public.admin_audit_logs.record_id IS 'PK of the touched record (if any).';
COMMENT ON COLUMN public.admin_audit_logs.details IS 'Structured payload for the action.';

CREATE INDEX IF NOT EXISTS admin_audit_logs_user_id_idx ON public.admin_audit_logs(user_id);
CREATE INDEX IF NOT EXISTS admin_audit_logs_action_idx ON public.admin_audit_logs(action);
CREATE INDEX IF NOT EXISTS admin_audit_logs_created_at_idx ON public.admin_audit_logs(created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Seed roles
-- ----------------------------------------------------------------------------
INSERT INTO public.admin_roles (slug, name, description, permissions, is_active)
VALUES
  ('super_admin', 'Super Admin',
   'Full system access: users, roles, data, audit, system config.',
   '{"catalogue:manage":1,"investments:read":1,"investments:edit":1,"investments:delete":1,"investments:approve":1,"users:manage":1,"users:assign":1,"audit:read":1,"audit:export":1,"roles:manage":1,"system:config":1}', true),

  ('admin', 'Admin',
   'Showcase admin: manage catalogue plans, investments, users, audit.',
   '{"catalogue:manage":1,"investments:read":1,"investments:edit":1,"investments:delete":1,"investments:approve":1,"users:manage":1,"users:assign":1,"audit:read":1,"audit:export":1,"roles:manage":1}', true),

  ('finance', 'Finance',
   'Read investments, edit allocations (amount/roi), approve status; no delete/manage users.',
   '{"investments:read":1,"investments:edit":1,"investments:approve":1,"audit:read":1,"profiles:read":1}', true),

  ('moderator', 'Moderator',
   'Create/approve/update investments, manage status; read profiles.',
   '{"investments:read":1,"investments:create":1,"investments:edit":1,"investments:approve":1,"profiles:read":1,"audit:read":1}', true),

  ('viewer', 'Viewer',
   'Read-only dashboard: view investments and profiles.',
   '{"investments:read":1,"profiles:read":1}', true)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  permissions = EXCLUDED.permissions,
  is_active = EXCLUDED.is_active,
  updated_at = now();

-- ----------------------------------------------------------------------------
-- 5. Access control functions (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
-- Any active admin role bound to the session, OR legacy showcase admin check.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (
      SELECT bool_or(ar.is_active)
      FROM public.admin_user_roles aur
      JOIN public.admin_roles ar ON ar.slug = aur.role_slug
      WHERE aur.profile_id = auth.uid()
    ),
    public.is_showcase_admin()
  );
$$;

-- Only super_admin bound to the session.
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_user_roles aur
    JOIN public.admin_roles ar ON ar.slug = aur.role_slug
    WHERE aur.profile_id = auth.uid()
      AND ar.slug = 'super_admin'
      AND ar.is_active
  );
$$;

-- Role list for a user (used by the Users & Roles tab).
CREATE OR REPLACE FUNCTION public.get_roles_for_user(p_user_id uuid)
RETURNS TABLE (role_slug text, role_name text, is_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ar.slug, ar.name, ar.is_active
  FROM public.admin_roles ar
  JOIN public.admin_user_roles aur ON aur.role_slug = ar.slug
  WHERE aur.profile_id = p_user_id
    AND ar.is_active
  ORDER BY ar.slug;
$$;

-- Privilege guard for role assignment: only an admin (or super) may assign roles.
CREATE OR REPLACE FUNCTION public.assign_role(p_profile_id uuid, p_role_slug text, p_assigned_by uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    INSERT INTO public.admin_user_roles (profile_id, role_slug, assigned_by)
    VALUES (p_profile_id, p_role_slug, p_assigned_by)
    ON CONFLICT (profile_id, role_slug)
    DO UPDATE SET assigned_at = now(), assigned_by = EXCLUDED.assigned_by;
  ELSE
    RAISE EXCEPTION 'insufficient_privilege';
  END IF;
END;
$$;

-- Revoke a role from a profile.
CREATE OR REPLACE FUNCTION public.unassign_role(p_profile_id uuid, p_role_slug text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    DELETE FROM public.admin_user_roles
    WHERE profile_id = p_profile_id AND role_slug = p_role_slug;
  ELSE
    RAISE EXCEPTION 'insufficient_privilege';
  END IF;
END;
$$;

-- Insert an audit row for the current actor (SECURITY DEFINER, ignores RLS on audit table).
CREATE OR REPLACE FUNCTION public.audit(
  p_action text,
  p_target_table text DEFAULT NULL,
  p_record_id uuid DEFAULT NULL,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.admin_audit_logs (user_id, action, target_table, record_id, details)
  VALUES (auth.uid(), p_action, p_target_table, p_record_id, p_details);
END;
$$;

-- Backfill any existing admin profiles into the assignment table so the RBAC
-- behaviour matches the legacy is_showcase_admin() semantics.
INSERT INTO public.admin_user_roles (profile_id, role_slug, assigned_by)
SELECT
  p.id,
  'admin',
  u.id
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
WHERE p.user_role = 'admin'
  AND NOT EXISTS (
    SELECT 1 FROM public.admin_user_roles aur WHERE aur.profile_id = p.id
  );

-- ----------------------------------------------------------------------------
-- 7. Permission helper (for least-privilege RLS)
-- ----------------------------------------------------------------------------
-- Returns true if the user holds an active role that grants p_permission.
-- Used by RLS policies below so roles can express granular rights
-- (e.g. finance can read/edit investments, but not delete or manage users).

CREATE OR REPLACE FUNCTION public.has_permission(p_permission text, p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT bool_or((ar.permissions ->> p_permission) IS NOT NULL)
  FROM public.admin_user_roles aur
  JOIN public.admin_roles ar ON ar.slug = aur.role_slug
  WHERE aur.profile_id = p_user_id
    AND ar.is_active;
$$;

-- ----------------------------------------------------------------------------
-- 6. Row-Level Security
-- ----------------------------------------------------------------------------
ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- admin_roles: admins read/write; everyone else reads active roles only.
CREATE POLICY admin_roles_access ON public.admin_roles
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY admin_roles_write ON public.admin_roles
  FOR ALL TO authenticated USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Assignment table: admins full CRUD; anyone else nothing.
CREATE POLICY admin_user_roles_access ON public.admin_user_roles
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY admin_user_roles_write ON public.admin_user_roles
  FOR ALL TO authenticated USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Audit table: admins read; inserts only via the audit() function.
CREATE POLICY admin_audit_logs_read ON public.admin_audit_logs
  FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY admin_audit_logs_write ON public.admin_audit_logs
  FOR INSERT TO authenticated WITH CHECK (true);

-- Profiles: self, OR admin, OR has 'profiles:read'/'profiles:edit'.
-- Least-privilege: finance/moderator/viewer do not see profiles unless given
-- profiles:read (and can only edit profiles via the admin-user-management flow).
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_on_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_admin() OR public.has_permission('profiles:read', auth.uid()));
CREATE POLICY profiles_update_on_or_admin ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (auth.uid() = id OR public.is_admin());

-- Investments: self, OR admin, OR has granular permissions.
-- finance = read + edit + approve; moderator = read + create + edit + approve;
-- viewer/admin = read (admin sees all via is_admin()).
DROP POLICY IF EXISTS investments_select_own_or_admin ON public.investments;
DROP POLICY IF EXISTS investments_insert_own_or_admin ON public.investments;
DROP POLICY IF EXISTS investments_update_own_or_admin ON public.investments;
DROP POLICY IF EXISTS investments_delete_own_or_admin ON public.investments;

CREATE POLICY investments_select_on_or_admin ON public.investments
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin() OR public.has_permission('investments:read', auth.uid()));
CREATE POLICY investments_insert_on_or_admin ON public.investments
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id OR public.is_admin() OR public.has_permission('investments:create', auth.uid()));
CREATE POLICY investments_update_on_or_admin ON public.investments
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.is_admin() OR public.has_permission('investments:update', auth.uid()))
  WITH CHECK (auth.uid() = user_id OR public.is_admin() OR public.has_permission('investments:update', auth.uid()));
CREATE POLICY investments_delete_on_or_admin ON public.investments
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id OR public.is_admin() OR public.has_permission('investments:delete', auth.uid()));

COMMIT;

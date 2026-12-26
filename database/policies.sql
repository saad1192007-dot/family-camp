-- ============================================================================
-- مخيم أبناء وأحفاد عبدالرحمن وإبراهيم رحمهم الله
-- الملف 2 من 3: دوال التحقق الأمنية وسياسات أمان الصفوف (Row Level Security)
-- يُنفّذ بعد schema.sql وقبل storage.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- دوال مساعدة بصلاحية SECURITY DEFINER لتجنب التكرار اللانهائي في سياسات profiles
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_status()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT account_status FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND account_status = 'active'
      AND role IN ('admin', 'member')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_gallery_enabled()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT gallery_enabled FROM public.site_settings WHERE id = 1), false);
$$;

GRANT EXECUTE ON FUNCTION public.current_user_role() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_status() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_gallery_enabled() TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- منح الصلاحيات الأساسية على الجداول وفق مبدأ أقل صلاحية (بينما RLS يفرض التحقق على كل صف)
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT UPDATE ON public.site_settings TO authenticated;
GRANT SELECT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.announcements TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.albums TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.photos TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shopping_items TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

-- ----------------------------------------------------------------------------
-- تفعيل RLS على جميع الجداول
-- ----------------------------------------------------------------------------
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.albums ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 1) سياسات site_settings
-- القراءة متاحة للزوار والأعضاء لعرض الصفحة الرئيسية والترحيب والعد التنازلي
-- التعديل حصري للمشرف النشط فقط
-- ============================================================================
DROP POLICY IF EXISTS "site_settings_select_public" ON public.site_settings;
CREATE POLICY "site_settings_select_public"
  ON public.site_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "site_settings_update_admin" ON public.site_settings;
CREATE POLICY "site_settings_update_admin"
  ON public.site_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin() AND id = 1);

-- ============================================================================
-- 2) سياسات profiles
-- - المستخدم المسجل يقرأ ملفه الشخصي لمعرفة حالة حسابه (pending/active/suspended)
-- - العضو النشط يقرأ ملفات الأعضاء النشطين فقط
-- - المشرف النشط يقرأ ويدير جميع الحسابات
-- - لا يمكن للعضو تعديل دوره أو حالة حسابه (مع حماية إضافية عبر Trigger)
-- - لا يوجد INSERT مباشر؛ يتم إنشاء الملف تلقائياً عبر handle_new_user()
-- ============================================================================
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_select_active_members" ON public.profiles;
CREATE POLICY "profiles_select_active_members"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.is_active_user() AND account_status = 'active');

DROP POLICY IF EXISTS "profiles_select_admin_all" ON public.profiles;
CREATE POLICY "profiles_select_admin_all"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "profiles_update_own_safe" ON public.profiles;
CREATE POLICY "profiles_update_own_safe"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id AND public.is_active_user())
  WITH CHECK (
    auth.uid() = id
    AND role = public.current_user_role()
    AND account_status = public.current_user_status()
  );

DROP POLICY IF EXISTS "profiles_update_admin" ON public.profiles;
CREATE POLICY "profiles_update_admin"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "profiles_delete_admin" ON public.profiles;
CREATE POLICY "profiles_delete_admin"
  ON public.profiles
  FOR DELETE
  TO authenticated
  USING (public.is_active_admin());

-- ============================================================================
-- 3) سياسات announcements
-- القراءة للأعضاء النشطين (المنشورة والتي حلّ موعد نشرها فقط)، وللمشرفين جميعها مع كامل الصلاحيات
-- ============================================================================
DROP POLICY IF EXISTS "announcements_select_active_published" ON public.announcements;
CREATE POLICY "announcements_select_active_published"
  ON public.announcements
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND is_published = true
    AND published_at <= now()
  );

DROP POLICY IF EXISTS "announcements_select_admin_all" ON public.announcements;
CREATE POLICY "announcements_select_admin_all"
  ON public.announcements
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "announcements_insert_admin" ON public.announcements;
CREATE POLICY "announcements_insert_admin"
  ON public.announcements
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "announcements_update_admin" ON public.announcements;
CREATE POLICY "announcements_update_admin"
  ON public.announcements
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "announcements_delete_admin" ON public.announcements;
CREATE POLICY "announcements_delete_admin"
  ON public.announcements
  FOR DELETE
  TO authenticated
  USING (public.is_active_admin());

-- ============================================================================
-- 4) سياسات albums
-- عند إغلاق المعرض (gallery_enabled = false)، يُمنع الأعضاء العاديون تماماً من القراءة
-- ============================================================================
DROP POLICY IF EXISTS "albums_select_active_when_enabled" ON public.albums;
CREATE POLICY "albums_select_active_when_enabled"
  ON public.albums
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.is_gallery_enabled()
    AND is_visible = true
  );

DROP POLICY IF EXISTS "albums_select_admin_all" ON public.albums;
CREATE POLICY "albums_select_admin_all"
  ON public.albums
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "albums_insert_admin" ON public.albums;
CREATE POLICY "albums_insert_admin"
  ON public.albums
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "albums_update_admin" ON public.albums;
CREATE POLICY "albums_update_admin"
  ON public.albums
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "albums_delete_admin" ON public.albums;
CREATE POLICY "albums_delete_admin"
  ON public.albums
  FOR DELETE
  TO authenticated
  USING (public.is_active_admin());

-- ============================================================================
-- 5) سياسات photos
-- عند إغلاق المعرض (gallery_enabled = false)، يُمنع الأعضاء العاديون من القراءة/الرفع/الحذف
-- المشرف النشط يملك صلاحية كاملة في جميع الأوقات
-- ============================================================================
DROP POLICY IF EXISTS "photos_select_active_when_enabled" ON public.photos;
CREATE POLICY "photos_select_active_when_enabled"
  ON public.photos
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND public.is_gallery_enabled()
    AND EXISTS (
      SELECT 1
      FROM public.albums a
      WHERE a.id = photos.album_id
        AND a.is_visible = true
    )
  );

DROP POLICY IF EXISTS "photos_select_admin_all" ON public.photos;
CREATE POLICY "photos_select_admin_all"
  ON public.photos
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "photos_insert_active_when_enabled" ON public.photos;
CREATE POLICY "photos_insert_active_when_enabled"
  ON public.photos
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_user()
    AND public.is_gallery_enabled()
    AND uploaded_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.albums a
      WHERE a.id = photos.album_id
        AND a.is_visible = true
    )
  );

DROP POLICY IF EXISTS "photos_insert_admin" ON public.photos;
CREATE POLICY "photos_insert_admin"
  ON public.photos
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "photos_update_admin" ON public.photos;
CREATE POLICY "photos_update_admin"
  ON public.photos
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "photos_delete_own_when_enabled" ON public.photos;
CREATE POLICY "photos_delete_own_when_enabled"
  ON public.photos
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_user()
    AND public.is_gallery_enabled()
    AND uploaded_by = auth.uid()
  );

DROP POLICY IF EXISTS "photos_delete_admin" ON public.photos;
CREATE POLICY "photos_delete_admin"
  ON public.photos
  FOR DELETE
  TO authenticated
  USING (public.is_active_admin());

-- ============================================================================
-- 6) سياسات shopping_items (المقاضي — للمشرفين النشطين فقط 100%)
-- ============================================================================
DROP POLICY IF EXISTS "shopping_select_admin_only" ON public.shopping_items;
CREATE POLICY "shopping_select_admin_only"
  ON public.shopping_items
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "shopping_insert_admin_only" ON public.shopping_items;
CREATE POLICY "shopping_insert_admin_only"
  ON public.shopping_items
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "shopping_update_admin_only" ON public.shopping_items;
CREATE POLICY "shopping_update_admin_only"
  ON public.shopping_items
  FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "shopping_delete_admin_only" ON public.shopping_items;
CREATE POLICY "shopping_delete_admin_only"
  ON public.shopping_items
  FOR DELETE
  TO authenticated
  USING (public.is_active_admin());

-- ============================================================================
-- 7) سياسات audit_logs (قراءة فقط للمشرفين النشطين — الإدراج يتم عبر Triggers)
-- ============================================================================
DROP POLICY IF EXISTS "audit_logs_select_admin_only" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin_only"
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

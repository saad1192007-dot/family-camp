-- ============================================================================
-- مخيم أبناء وأحفاد عبدالرحمن وإبراهيم رحمهم الله
-- الملف 1 من 3: هيكل قاعدة البيانات، القيود، والدوال والمشغّلات الأمنية
-- يجب تنفيذ هذا الملف أولاً في Supabase SQL Editor قبل policies.sql و storage.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1) جدول إعدادات الموقع (صف واحد فقط id = 1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  site_title_line1 TEXT NOT NULL DEFAULT 'مخيم أبناء وأحفاد'
    CHECK (char_length(trim(site_title_line1)) BETWEEN 1 AND 80),
  site_title_line2 TEXT NOT NULL DEFAULT 'عبدالرحمن وإبراهيم البدر'
    CHECK (char_length(trim(site_title_line2)) BETWEEN 1 AND 80),
  site_title_line3 TEXT NOT NULL DEFAULT 'رحمهم الله'
    CHECK (char_length(trim(site_title_line3)) BETWEEN 1 AND 80),
  location_name TEXT NOT NULL DEFAULT 'حائل'
    CHECK (char_length(trim(location_name)) BETWEEN 1 AND 120),
  welcome_title TEXT NOT NULL DEFAULT 'أهلاً بكم في مخيم العائلة'
    CHECK (char_length(trim(welcome_title)) BETWEEN 2 AND 120),
  welcome_message TEXT NOT NULL DEFAULT 'لقاء عائلي يجمع أبناء وأحفاد عبدالرحمن وإبراهيم البدر رحمهم الله على المحبة وصلة الرحم في حائل.'
    CHECK (char_length(trim(welcome_message)) BETWEEN 5 AND 2000),
  logo_path TEXT,
  hero_bg_path TEXT,
  map_url TEXT NOT NULL DEFAULT 'https://maps.google.com/?q=27.5114,41.7208'
    CHECK (map_url = '' OR map_url ~* '^https?://'),
  map_button_label TEXT NOT NULL DEFAULT 'موقع المخيم'
    CHECK (char_length(trim(map_button_label)) BETWEEN 1 AND 50),
  secondary_button_label TEXT NOT NULL DEFAULT 'آخر الإعلانات'
    CHECK (char_length(trim(secondary_button_label)) BETWEEN 1 AND 50),
  camp_start_date TIMESTAMPTZ NOT NULL DEFAULT '2027-01-13T00:00:00+03:00',
  camp_end_date TIMESTAMPTZ NOT NULL DEFAULT '2027-01-15T23:59:59+03:00',
  countdown_label TEXT NOT NULL DEFAULT 'المتبقي على موعد المخيم — 2027/1/13'
    CHECK (char_length(trim(countdown_label)) BETWEEN 1 AND 80),
  countdown_enabled BOOLEAN NOT NULL DEFAULT true,
  gallery_enabled BOOLEAN NOT NULL DEFAULT false,
  max_members INTEGER NOT NULL DEFAULT 40 CHECK (max_members BETWEEN 1 AND 40),
  footer_note TEXT NOT NULL DEFAULT 'مخيم أبناء وأحفاد عبدالرحمن وإبراهيم البدر رحمهم الله'
    CHECK (char_length(trim(footer_note)) BETWEEN 1 AND 200),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT site_settings_dates_valid CHECK (camp_end_date >= camp_start_date)
);

INSERT INTO public.site_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2) جدول ملفات الأعضاء (مرتبط بـ auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 2 AND 100),
  display_name TEXT CHECK (display_name IS NULL OR char_length(trim(display_name)) <= 60),
  email TEXT NOT NULL UNIQUE,
  phone TEXT CHECK (phone IS NULL OR char_length(trim(phone)) <= 30),
  city TEXT CHECK (city IS NULL OR char_length(trim(city)) <= 60),
  bio TEXT CHECK (bio IS NULL OR char_length(bio) <= 300),
  avatar_path TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  account_status TEXT NOT NULL DEFAULT 'pending' CHECK (account_status IN ('pending', 'active', 'suspended')),
  attendance_status TEXT NOT NULL DEFAULT 'undecided' CHECK (attendance_status IN ('confirmed', 'undecided', 'apologized')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role_status ON public.profiles (role, account_status);
CREATE INDEX IF NOT EXISTS idx_profiles_status ON public.profiles (account_status);
CREATE INDEX IF NOT EXISTS idx_profiles_attendance ON public.profiles (attendance_status);

-- ----------------------------------------------------------------------------
-- 3) جدول الإعلانات (يدعم الجدولة الزمنية والصور المرفقة)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 160),
  content TEXT NOT NULL CHECK (char_length(trim(content)) BETWEEN 2 AND 5000),
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'activity')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  is_published BOOLEAN NOT NULL DEFAULT true,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  image_paths TEXT[] NOT NULL DEFAULT '{}'::text[]
    CHECK (COALESCE(array_length(image_paths, 1), 0) <= 6),
  author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ترقية آمنة في حال وجود الجدول مسبقاً قبل إضافة التصنيف والجدولة والصور
ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'announcements_category_valid'
  ) THEN
    ALTER TABLE public.announcements
      ADD CONSTRAINT announcements_category_valid
      CHECK (category IN ('general', 'activity'));
  END IF;
END $$;
ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
UPDATE public.announcements
  SET published_at = created_at
  WHERE published_at IS NULL;
ALTER TABLE public.announcements
  ALTER COLUMN published_at SET DEFAULT now(),
  ALTER COLUMN published_at SET NOT NULL;

ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS image_paths TEXT[] NOT NULL DEFAULT '{}'::text[];
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'announcements_image_paths_max'
  ) THEN
    ALTER TABLE public.announcements
      ADD CONSTRAINT announcements_image_paths_max
      CHECK (COALESCE(array_length(image_paths, 1), 0) <= 6);
  END IF;
END $$;

DROP INDEX IF EXISTS public.idx_announcements_feed;
CREATE INDEX IF NOT EXISTS idx_announcements_feed
  ON public.announcements (is_published, is_pinned DESC, published_at DESC);

-- ----------------------------------------------------------------------------
-- 4) جدول ألبومات معرض الذكريات
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.albums (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 500),
  cover_path TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_albums_order ON public.albums (is_visible, display_order ASC, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5) جدول صور المعرض
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  album_id UUID NOT NULL REFERENCES public.albums(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL UNIQUE,
  caption TEXT CHECK (caption IS NULL OR char_length(caption) <= 300),
  file_size_bytes INTEGER CHECK (file_size_bytes IS NULL OR file_size_bytes > 0),
  mime_type TEXT CHECK (mime_type IS NULL OR mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_photos_album_created ON public.photos (album_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_photos_uploader ON public.photos (uploaded_by);

-- ----------------------------------------------------------------------------
-- 6) جدول المقاضي والمشتريات (خاص بالمشرفين فقط عبر RLS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shopping_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name TEXT NOT NULL CHECK (char_length(trim(item_name)) BETWEEN 2 AND 140),
  category TEXT NOT NULL DEFAULT 'مواد غذائية' CHECK (char_length(trim(category)) BETWEEN 2 AND 60),
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'حبة' CHECK (char_length(trim(unit)) BETWEEN 1 AND 30),
  estimated_cost NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (estimated_cost >= 0),
  actual_cost NUMERIC(10, 2) CHECK (actual_cost IS NULL OR actual_cost >= 0),
  status TEXT NOT NULL DEFAULT 'needed' CHECK (status IN ('needed', 'in_progress', 'purchased')),
  assigned_to TEXT CHECK (assigned_to IS NULL OR char_length(trim(assigned_to)) <= 80),
  notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 500),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shopping_status_category ON public.shopping_items (status, category);

-- ----------------------------------------------------------------------------
-- 7) جدول سجل التدقيق (للقراءة للمشرفين فقط — غير قابل للتعديل أو الحذف)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_table ON public.audit_logs (target_table, created_at DESC);

-- ============================================================================
-- الدوال والمشغلات (Triggers & Security Guards)
-- ============================================================================

-- 1) تحديث حقل updated_at تلقائياً
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_site_settings_updated_at ON public.site_settings;
CREATE TRIGGER trg_site_settings_updated_at
  BEFORE UPDATE ON public.site_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_announcements_updated_at ON public.announcements;
CREATE TRIGGER trg_announcements_updated_at
  BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_albums_updated_at ON public.albums;
CREATE TRIGGER trg_albums_updated_at
  BEFORE UPDATE ON public.albums
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_shopping_items_updated_at ON public.shopping_items;
CREATE TRIGGER trg_shopping_items_updated_at
  BEFORE UPDATE ON public.shopping_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2) إنشاء ملف عضو تلقائياً عند التسجيل في auth.users
-- يفرض دائماً role = 'member' و account_status = 'pending' لمنع الترقية الذاتية
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_phone TEXT;
  v_city TEXT;
BEGIN
  v_full_name := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'full_name', '')), '');
  IF v_full_name IS NULL OR char_length(v_full_name) < 2 THEN
    v_full_name := COALESCE(NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''), 'عضو جديد');
    IF char_length(v_full_name) < 2 THEN
      v_full_name := 'عضو جديد';
    END IF;
  END IF;
  v_full_name := left(v_full_name, 100);

  v_phone := NULLIF(left(trim(COALESCE(NEW.raw_user_meta_data->>'phone', '')), 30), '');
  v_city  := NULLIF(left(trim(COALESCE(NEW.raw_user_meta_data->>'city', '')), 60), '');

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    phone,
    city,
    role,
    account_status,
    attendance_status
  )
  VALUES (
    NEW.id,
    v_full_name,
    lower(COALESCE(NEW.email, '')),
    v_phone,
    v_city,
    'member',
    'pending',
    'undecided'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3) حماية جدول profiles ضد:
--    أ) الترقية الذاتية إلى admin أو تفعيل الحساب ذاتياً عبر الواجهة/API
--    ب) حذف أو سحب صلاحية أو إيقاف آخر مشرف نشط (مع قفل معاملات لمنع السباق)
--    ج) تجاوز الحد الأقصى للأعضاء النشطين (40 عضواً)
CREATE OR REPLACE FUNCTION public.protect_profile_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), '');
  v_actor_id UUID := auth.uid();
  v_is_api_call BOOLEAN := (v_jwt_role IN ('anon', 'authenticated')) OR (v_actor_id IS NOT NULL);
  v_actor_is_admin BOOLEAN := false;
  v_other_active_admins INTEGER := 0;
  v_active_count INTEGER := 0;
  v_max_members INTEGER := 40;
BEGIN
  IF v_is_api_call AND v_actor_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_actor_id
        AND p.role = 'admin'
        AND p.account_status = 'active'
    ) INTO v_actor_is_admin;
  END IF;

  -- منع الإدراج المباشر بدور مشرف أو حالة نشط من أي طلب API
  IF TG_OP = 'INSERT' THEN
    IF v_is_api_call AND (NEW.role <> 'member' OR NEW.account_status <> 'pending') THEN
      RAISE EXCEPTION 'غير مصرح بإنشاء حساب بصلاحية مشرف أو حالة نشط مباشرة'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- حماية التحديثات
  IF TG_OP = 'UPDATE' THEN
    -- منع تغيير المعرف أو البريد الإلكتروني أو تاريخ الإنشاء من طلبات API
    IF v_is_api_call THEN
      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.email IS DISTINCT FROM OLD.email
         OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'لا يمكن تعديل المعرف أو البريد الإلكتروني أو تاريخ الإنشاء'
          USING ERRCODE = '42501';
      END IF;

      -- منع الترقية الذاتية أو تغيير الدور/الحالة لغير المشرف النشط
      IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.account_status IS DISTINCT FROM OLD.account_status)
         AND NOT v_actor_is_admin THEN
        RAISE EXCEPTION 'غير مصرح بتغيير صلاحية العضو أو حالة الحساب'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    -- حماية آخر مشرف نشط من سحب الصلاحية أو الإيقاف
    IF OLD.role = 'admin'
       AND OLD.account_status = 'active'
       AND (NEW.role <> 'admin' OR NEW.account_status <> 'active') THEN
      PERFORM pg_advisory_xact_lock(hashtext('family_camp_last_admin_lock'));
      SELECT COUNT(*) INTO v_other_active_admins
      FROM public.profiles
      WHERE role = 'admin'
        AND account_status = 'active'
        AND id <> OLD.id;

      IF v_other_active_admins < 1 THEN
        RAISE EXCEPTION 'لا يمكن سحب صلاحية أو إيقاف آخر مشرف نشط في النظام'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;

    -- التحقق من الحد الأقصى للأعضاء النشطين (40 عضواً كحد أقصى)
    IF NEW.account_status = 'active' AND OLD.account_status <> 'active' THEN
      PERFORM pg_advisory_xact_lock(hashtext('family_camp_max_members_lock'));
      SELECT COALESCE(max_members, 40) INTO v_max_members
      FROM public.site_settings
      WHERE id = 1;

      SELECT COUNT(*) INTO v_active_count
      FROM public.profiles
      WHERE account_status = 'active'
        AND id <> OLD.id;

      IF v_active_count >= v_max_members THEN
        RAISE EXCEPTION 'تم الوصول إلى الحد الأقصى للأعضاء النشطين (% عضو)', v_max_members
          USING ERRCODE = 'P0001';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- حماية آخر مشرف نشط من الحذف (بما في ذلك الحذف المتسلسل)
  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'admin' AND OLD.account_status = 'active' THEN
      PERFORM pg_advisory_xact_lock(hashtext('family_camp_last_admin_lock'));
      SELECT COUNT(*) INTO v_other_active_admins
      FROM public.profiles
      WHERE role = 'admin'
        AND account_status = 'active'
        AND id <> OLD.id;

      IF v_other_active_admins < 1 THEN
        RAISE EXCEPTION 'لا يمكن حذف آخر مشرف نشط في النظام'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_security_guard ON public.profiles;
CREATE TRIGGER trg_profiles_security_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_security();

-- تأكيد البريد تلقائياً في auth.users بمجرد اعتماد المشرف للعضو (account_status = 'active')
CREATE OR REPLACE FUNCTION public.auto_confirm_on_admin_activate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NEW.account_status = 'active' AND OLD.account_status IS DISTINCT FROM 'active' THEN
    UPDATE auth.users
    SET email_confirmed_at = COALESCE(email_confirmed_at, now())
    WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_confirm_on_activate ON public.profiles;
CREATE TRIGGER trg_profiles_confirm_on_activate
  AFTER UPDATE OF account_status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.auto_confirm_on_admin_activate();

-- 4) دالة مساعدة لترقية أول مشرف عبر Supabase SQL Editor فقط
-- صلاحية التنفيذ محصورة في مالك القاعدة وليست متاحة لـ anon أو authenticated
CREATE OR REPLACE FUNCTION public.promote_first_admin(target_email TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_id UUID;
BEGIN
  UPDATE public.profiles
  SET role = 'admin',
      account_status = 'active'
  WHERE lower(email) = lower(trim(target_email))
  RETURNING id INTO v_updated_id;

  IF v_updated_id IS NULL THEN
    RAISE EXCEPTION 'لم يتم العثور على حساب بالبريد الإلكتروني: % — تأكد من التسجيل أولاً عبر صفحة الدخول', target_email;
  END IF;

  RETURN format('تمت ترقية الحساب (%s) إلى مشرف نشط بنجاح', target_email);
END;
$$;

REVOKE ALL ON FUNCTION public.promote_first_admin(TEXT) FROM PUBLIC, anon, authenticated;

-- 5) سجل التدقيق التلقائي للعمليات الحساسة (Audit Trail)
CREATE OR REPLACE FUNCTION public.log_audit_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_exists BOOLEAN := false;
  v_action TEXT;
  v_target_id TEXT;
  v_details JSONB := '{}'::jsonb;
BEGIN
  IF v_actor IS NOT NULL THEN
    SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id = v_actor) INTO v_actor_exists;
    IF NOT v_actor_exists THEN
      v_actor := NULL;
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'profiles' THEN
    IF TG_OP = 'UPDATE' THEN
      IF OLD.role IS DISTINCT FROM NEW.role OR OLD.account_status IS DISTINCT FROM NEW.account_status THEN
        v_action := 'profile.security_updated';
        v_target_id := NEW.id::text;
        v_details := jsonb_build_object(
          'full_name', NEW.full_name,
          'old_role', OLD.role,
          'new_role', NEW.role,
          'old_status', OLD.account_status,
          'new_status', NEW.account_status
        );
      ELSE
        RETURN NEW;
      END IF;
    ELSIF TG_OP = 'DELETE' THEN
      v_action := 'profile.deleted';
      v_target_id := OLD.id::text;
      v_details := jsonb_build_object('full_name', OLD.full_name, 'email', OLD.email);
      -- إن كان المنفذ هو نفسه المحذوف يصبح actor_id NULL
      IF v_actor = OLD.id THEN
        v_actor := NULL;
      END IF;
    ELSE
      RETURN NEW;
    END IF;

  ELSIF TG_TABLE_NAME = 'site_settings' AND TG_OP = 'UPDATE' THEN
    v_action := CASE
      WHEN OLD.gallery_enabled IS DISTINCT FROM NEW.gallery_enabled THEN 'settings.gallery_toggled'
      ELSE 'settings.updated'
    END;
    v_target_id := NEW.id::text;
    v_details := jsonb_build_object(
      'gallery_enabled', NEW.gallery_enabled,
      'countdown_enabled', NEW.countdown_enabled,
      'map_url_changed', (OLD.map_url IS DISTINCT FROM NEW.map_url)
    );

  ELSIF TG_TABLE_NAME = 'announcements' THEN
    v_action := 'announcement.' || lower(TG_OP);
    v_target_id := COALESCE(NEW.id, OLD.id)::text;
    v_details := jsonb_build_object(
      'title', COALESCE(NEW.title, OLD.title),
      'category', COALESCE(NEW.category, OLD.category),
      'priority', COALESCE(NEW.priority, OLD.priority),
      'is_published', COALESCE(NEW.is_published, OLD.is_published),
      'published_at', COALESCE(NEW.published_at, OLD.published_at),
      'images_count', COALESCE(array_length(COALESCE(NEW.image_paths, OLD.image_paths), 1), 0)
    );

  ELSIF TG_TABLE_NAME = 'albums' THEN
    v_action := 'album.' || lower(TG_OP);
    v_target_id := COALESCE(NEW.id, OLD.id)::text;
    v_details := jsonb_build_object(
      'title', COALESCE(NEW.title, OLD.title),
      'is_visible', COALESCE(NEW.is_visible, OLD.is_visible)
    );

  ELSIF TG_TABLE_NAME = 'shopping_items' THEN
    v_action := 'shopping.' || lower(TG_OP);
    v_target_id := COALESCE(NEW.id, OLD.id)::text;
    v_details := jsonb_build_object(
      'item_name', COALESCE(NEW.item_name, OLD.item_name),
      'status', COALESCE(NEW.status, OLD.status),
      'estimated_cost', COALESCE(NEW.estimated_cost, OLD.estimated_cost),
      'actual_cost', COALESCE(NEW.actual_cost, OLD.actual_cost)
    );
  ELSE
    RETURN COALESCE(NEW, OLD);
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, details)
  VALUES (v_actor, v_action, TG_TABLE_NAME, v_target_id, v_details);

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_profiles ON public.profiles;
CREATE TRIGGER trg_audit_profiles
  AFTER UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS trg_audit_site_settings ON public.site_settings;
CREATE TRIGGER trg_audit_site_settings
  AFTER UPDATE ON public.site_settings
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS trg_audit_announcements ON public.announcements;
CREATE TRIGGER trg_audit_announcements
  AFTER INSERT OR UPDATE OR DELETE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS trg_audit_albums ON public.albums;
CREATE TRIGGER trg_audit_albums
  AFTER INSERT OR UPDATE OR DELETE ON public.albums
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

DROP TRIGGER IF EXISTS trg_audit_shopping_items ON public.shopping_items;
CREATE TRIGGER trg_audit_shopping_items
  AFTER INSERT OR UPDATE OR DELETE ON public.shopping_items
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

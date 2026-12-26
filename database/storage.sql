-- ============================================================================
-- مخيم أبناء وأحفاد عبدالرحمن وإبراهيم رحمهم الله
-- الملف 3 من 3: إعداد حاويات التخزين (Storage Buckets) وسياسات الوصول
-- يُنفّذ أخيراً بعد schema.sql و policies.sql
--
-- ملاحظة أمنية مهمة:
-- 1) site-assets: عام (public = true) للشعار وخلفية الواجهة الرئيسية فقط،
--    ويُحصر الرفع والتعديل والحذف فيه بالمشرف النشط فقط.
-- 2) avatars: خاص (public = false) — يُعرض عبر روابط موقّعة (Signed URLs)
--    للأعضاء النشطين فقط.
-- 3) gallery-photos: خاص (public = false) — يُعرض عبر روابط موقّعة فقط،
--    وتُغلق القراءة والرفع تماماً على الأعضاء العاديين عند إيقاف المعرض
--    (site_settings.gallery_enabled = false).
-- 4) announcement-images: خاص (public = false) — صور الإعلانات المرفقة،
--    الرفع والحذف للمشرف النشط فقط، والقراءة للأعضاء النشطين فقط للإعلانات المنشورة
--    التي حلّ موعد نشرها (published_at <= now()).
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'site-assets',
  'site-assets',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  false,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'gallery-photos',
  'gallery-photos',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'announcement-images',
  'announcement-images',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ============================================================================
-- سياسات storage.objects لـ site-assets (عام للقراءة، مشرفون فقط للكتابة)
-- ============================================================================
DROP POLICY IF EXISTS "site_assets_public_read" ON storage.objects;
CREATE POLICY "site_assets_public_read"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'site-assets');

DROP POLICY IF EXISTS "site_assets_admin_insert" ON storage.objects;
CREATE POLICY "site_assets_admin_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'site-assets'
    AND public.is_active_admin()
  );

DROP POLICY IF EXISTS "site_assets_admin_update" ON storage.objects;
CREATE POLICY "site_assets_admin_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'site-assets' AND public.is_active_admin())
  WITH CHECK (bucket_id = 'site-assets' AND public.is_active_admin());

DROP POLICY IF EXISTS "site_assets_admin_delete" ON storage.objects;
CREATE POLICY "site_assets_admin_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'site-assets' AND public.is_active_admin());

-- ============================================================================
-- سياسات storage.objects لـ avatars (حاوية خاصة — المسار: <user_id>/<file>)
-- ============================================================================
DROP POLICY IF EXISTS "avatars_active_read" ON storage.objects;
CREATE POLICY "avatars_active_read"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      public.is_active_user()
      OR (storage.foldername(name))[1] = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "avatars_owner_or_admin_insert" ON storage.objects;
CREATE POLICY "avatars_owner_or_admin_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (
      public.is_active_admin()
      OR (
        public.is_active_user()
        AND (storage.foldername(name))[1] = auth.uid()::text
      )
    )
  );

DROP POLICY IF EXISTS "avatars_owner_or_admin_update" ON storage.objects;
CREATE POLICY "avatars_owner_or_admin_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      public.is_active_admin()
      OR (
        public.is_active_user()
        AND (storage.foldername(name))[1] = auth.uid()::text
      )
    )
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (
      public.is_active_admin()
      OR (
        public.is_active_user()
        AND (storage.foldername(name))[1] = auth.uid()::text
      )
    )
  );

DROP POLICY IF EXISTS "avatars_owner_or_admin_delete" ON storage.objects;
CREATE POLICY "avatars_owner_or_admin_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      public.is_active_admin()
      OR (
        public.is_active_user()
        AND (storage.foldername(name))[1] = auth.uid()::text
      )
    )
  );

-- ============================================================================
-- سياسات storage.objects لـ gallery-photos (حاوية خاصة مرتبطة بـ gallery_enabled)
-- المسار للصور: <album_id>/<user_id>/<filename>
-- المسار لأغلفة الألبومات (مشرفون فقط): covers/<filename>
-- ============================================================================
DROP POLICY IF EXISTS "gallery_photos_read_guarded" ON storage.objects;
CREATE POLICY "gallery_photos_read_guarded"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'gallery-photos'
    AND (
      public.is_active_admin()
      OR (public.is_active_user() AND public.is_gallery_enabled())
    )
  );

DROP POLICY IF EXISTS "gallery_photos_insert_guarded" ON storage.objects;
CREATE POLICY "gallery_photos_insert_guarded"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'gallery-photos'
    AND (
      public.is_active_admin()
      OR (
        public.is_active_user()
        AND public.is_gallery_enabled()
        AND (storage.foldername(name))[1] <> 'covers'
        AND (storage.foldername(name))[2] = auth.uid()::text
        AND EXISTS (
          SELECT 1
          FROM public.albums a
          WHERE a.id::text = (storage.foldername(name))[1]
            AND a.is_visible = true
        )
      )
    )
  );

DROP POLICY IF EXISTS "gallery_photos_update_admin" ON storage.objects;
CREATE POLICY "gallery_photos_update_admin"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'gallery-photos' AND public.is_active_admin())
  WITH CHECK (bucket_id = 'gallery-photos' AND public.is_active_admin());

DROP POLICY IF EXISTS "gallery_photos_delete_guarded" ON storage.objects;
CREATE POLICY "gallery_photos_delete_guarded"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'gallery-photos'
    AND (
      public.is_active_admin()
      OR (
        public.is_active_user()
        AND public.is_gallery_enabled()
        AND (storage.foldername(name))[2] = auth.uid()::text
      )
    )
  );

-- ============================================================================
-- سياسات storage.objects لـ announcement-images (حاوية خاصة لصور الإعلانات)
-- القراءة للأعضاء النشطين فقط للإعلانات المنشورة التي حلّ موعدها، والكتابة للمشرفين فقط
-- ============================================================================
DROP POLICY IF EXISTS "announcement_images_read_guarded" ON storage.objects;
CREATE POLICY "announcement_images_read_guarded"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'announcement-images'
    AND (
      public.is_active_admin()
      OR (
        public.is_active_user()
        AND EXISTS (
          SELECT 1
          FROM public.announcements a
          WHERE a.is_published = true
            AND a.published_at <= now()
            AND storage.objects.name = ANY(a.image_paths)
        )
      )
    )
  );

DROP POLICY IF EXISTS "announcement_images_admin_insert" ON storage.objects;
CREATE POLICY "announcement_images_admin_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'announcement-images'
    AND public.is_active_admin()
  );

DROP POLICY IF EXISTS "announcement_images_admin_update" ON storage.objects;
CREATE POLICY "announcement_images_admin_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'announcement-images' AND public.is_active_admin())
  WITH CHECK (bucket_id = 'announcement-images' AND public.is_active_admin());

DROP POLICY IF EXISTS "announcement_images_admin_delete" ON storage.objects;
CREATE POLICY "announcement_images_admin_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'announcement-images' AND public.is_active_admin());

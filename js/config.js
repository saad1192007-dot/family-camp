/**
 * إعدادات التطبيق والاتصال بـ Supabase
 * ملاحظة أمنية: يُستخدم المفتاح العام (Anon Key) فقط في الواجهة الأمامية،
 * بينما تُفرض جميع الصلاحيات عبر سياسات Row Level Security في PostgreSQL.
 */

export const SUPABASE_URL = 'https://vtbpjswgnuhottaxqozj.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_sN4l0dBriHDPs_2CN6U6GA_Y0I59iH3';

export const DEFAULT_MAP_URL = 'https://maps.google.com/?q=27.5114,41.7208';

export const STORAGE_BUCKETS = Object.freeze({
  SITE_ASSETS: 'site-assets',
  AVATARS: 'avatars',
  GALLERY: 'gallery-photos',
  ANNOUNCEMENTS: 'announcement-images',
});

export const DEFAULT_ASSETS = Object.freeze({
  LOGO: './assets/logo/official-logo.png',
  HERO_BG: './assets/images/hail-hero.jpg',
  AVATAR: './assets/images/avatar-placeholder.svg',
  PHOTO: './assets/images/photo-placeholder.svg',
});

export const IMAGE_LIMITS = Object.freeze({
  ALLOWED_MIME_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
  MAX_RAW_SIZE_BYTES: 12 * 1024 * 1024, // 12 MB قبل الضغط على جهاز المستخدم
  MAX_AVATAR_UPLOAD_BYTES: 2 * 1024 * 1024,
  MAX_PHOTO_UPLOAD_BYTES: 5 * 1024 * 1024,
  AVATAR_MAX_DIM: 512,
  PHOTO_MAX_DIM: 1600,
  HERO_MAX_DIM: 1920,
  SIGNED_URL_TTL_SECONDS: 300,
});

export const APP_LIMITS = Object.freeze({
  MAX_MEMBERS: 40,
  MAX_ANNOUNCEMENT_IMAGES: 6,
});

export const SHOPPING_CATEGORIES = Object.freeze([
  'مواد غذائية',
  'لحوم وذبائح',
  'مشروبات وقهوة',
  'خضار وفواكه',
  'حطب وفحم',
  'أدوات الضيافة والمطبخ',
  'أخرى',
]);

export const SHOPPING_UNITS = Object.freeze([
  'حبة',
  'كيلو',
  'كرتون',
  'كيس',
  'شدة',
  'لتر',
  'علبة',
  'ذبيحة',
  'ربطة',
]);

export const DEFAULT_SITE_SETTINGS = Object.freeze({
  id: 1,
  site_title_line1: 'مخيم أبناء وأحفاد',
  site_title_line2: 'عبدالرحمن وإبراهيم البدر',
  site_title_line3: 'رحمهم الله',
  location_name: 'حائل',
  welcome_title: 'أهلاً بكم في مخيم العائلة',
  welcome_message:
    'لقاء عائلي يجمع أبناء وأحفاد عبدالرحمن وإبراهيم البدر رحمهم الله على المحبة وصلة الرحم في حائل.',
  logo_path: null,
  hero_bg_path: null,
  map_url: DEFAULT_MAP_URL,
  map_button_label: 'موقع المخيم',
  secondary_button_label: '',
  camp_start_date: '2027-01-13T00:00:00+03:00',
  camp_end_date: '2027-01-15T23:59:59+03:00',
  countdown_label: 'المتبقي على موعد المخيم — 2027/1/13',
  countdown_enabled: true,
  gallery_enabled: false,
  max_members: 40,
  footer_note: 'مخيم أبناء وأحفاد عبدالرحمن وإبراهيم البدر رحمهم الله',
});

/**
 * التحقق من استبدال القيم الافتراضية بإعدادات مشروع Supabase الحقيقي
 */
export function isSupabaseConfigured() {
  const url = (SUPABASE_URL || '').trim();
  const key = (SUPABASE_ANON_KEY || '').trim();
  return (
    url.startsWith('https://') &&
    !url.includes('YOUR-PROJECT-REF') &&
    key.length > 20 &&
    !key.includes('YOUR-SUPABASE-ANON')
  );
}

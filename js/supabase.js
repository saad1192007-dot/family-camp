import {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  IMAGE_LIMITS,
  isSupabaseConfigured,
} from './config.js';

let supabaseInstance = null;
let supabaseInitPromise = null;

// ذاكرة مؤقتة قصيرة الأمد للروابط الموقّعة للحاويات الخاصة لتقليل الاستعلامات
const signedUrlCache = new Map();

/**
 * تحميل مكتبة Supabase ديناميكياً فقط عند ضبط مفاتيح الربط في js/config.js،
 * حتى لا يتوقف تحميل الصفحات إطلاقاً قبل الربط أو عند بطء الشبكة الخارجية.
 */
export async function initSupabase() {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (supabaseInstance) {
    return supabaseInstance;
  }
  if (!supabaseInitPromise) {
    supabaseInitPromise = (async () => {
      let mod = null;
      try {
        mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      } catch {
        try {
          mod = await import('https://esm.sh/@supabase/supabase-js@2');
        } catch (err) {
          console.error('تعذّر تحميل مكتبة Supabase:', err);
          return null;
        }
      }

      if (!mod?.createClient) return null;
      supabaseInstance = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: 'hail-family-camp-auth',
        },
      });
      return supabaseInstance;
    })();
  }
  return supabaseInitPromise;
}

/**
 * إرجاع عميل Supabase الوحيد (Singleton) بعد تهيئته
 */
export function getSupabase() {
  if (!isSupabaseConfigured()) {
    return null;
  }
  return supabaseInstance;
}

/**
 * بناء الرابط العام لحاوية site-assets العامة فقط
 */
export function getPublicAssetUrl(bucket, path) {
  if (!path) return null;
  if (/^https?:\/\//i.test(path) || path.startsWith('./')) {
    return path;
  }
  const client = getSupabase();
  if (!client) return null;
  const { data } = client.storage.from(bucket).getPublicUrl(path);
  return data?.publicUrl || null;
}

/**
 * إنشاء رابط موقّع (Signed URL) لملف واحد في حاوية خاصة مع تخزين مؤقت آمن
 */
export async function createSignedUrlCached(
  bucket,
  path,
  ttlSeconds = IMAGE_LIMITS.SIGNED_URL_TTL_SECONDS
) {
  if (!path) return null;
  const cacheKey = `${bucket}:${path}`;
  const now = Date.now();
  const cached = signedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > now + 15000) {
    return cached.url;
  }

  const client = getSupabase();
  if (!client) return null;

  const { data, error } = await client.storage.from(bucket).createSignedUrl(path, ttlSeconds);
  if (error || !data?.signedUrl) {
    return null;
  }

  signedUrlCache.set(cacheKey, {
    url: data.signedUrl,
    expiresAt: now + ttlSeconds * 1000,
  });
  return data.signedUrl;
}

/**
 * إنشاء روابط موقّعة دفعة واحدة لمجموعة مسارات في حاوية خاصة
 * @returns {Promise<Map<string, string>>}
 */
export async function createSignedUrlsBatch(
  bucket,
  paths,
  ttlSeconds = IMAGE_LIMITS.SIGNED_URL_TTL_SECONDS
) {
  const result = new Map();
  const uniquePaths = [...new Set((paths || []).filter(Boolean))];
  if (uniquePaths.length === 0) return result;

  const now = Date.now();
  const missing = [];

  for (const path of uniquePaths) {
    const cacheKey = `${bucket}:${path}`;
    const cached = signedUrlCache.get(cacheKey);
    if (cached && cached.expiresAt > now + 15000) {
      result.set(path, cached.url);
    } else {
      missing.push(path);
    }
  }

  if (missing.length === 0) return result;

  const client = getSupabase();
  if (!client) return result;

  const { data, error } = await client.storage.from(bucket).createSignedUrls(missing, ttlSeconds);
  if (error || !Array.isArray(data)) {
    return result;
  }

  for (const item of data) {
    if (item?.path && item?.signedUrl && !item.error) {
      signedUrlCache.set(`${bucket}:${item.path}`, {
        url: item.signedUrl,
        expiresAt: now + ttlSeconds * 1000,
      });
      result.set(item.path, item.signedUrl);
    }
  }

  return result;
}

export function invalidateSignedUrlCache(bucket, path) {
  if (bucket && path) {
    signedUrlCache.delete(`${bucket}:${path}`);
  } else {
    signedUrlCache.clear();
  }
}

/**
 * ترجمة رسائل أخطاء Supabase و PostgreSQL إلى رسائل عربية واضحة وآمنة
 */
export function translateError(error) {
  if (!error) return 'حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى.';
  const raw = typeof error === 'string' ? error : error.message || '';
  const msg = raw.toLowerCase();

  // الحفاظ على الرسائل العربية المخصّصة القادمة من مشغّلات قاعدة البيانات
  if (/[\u0600-\u06FF]/.test(raw)) {
    return raw;
  }

  if (msg.includes('invalid login credentials')) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  }
  if (msg.includes('email not confirmed')) {
    return 'يرجى تأكيد بريدك الإلكتروني أولاً عبر الرابط المرسل إليك.';
  }
  if (msg.includes('user already registered') || msg.includes('already been registered')) {
    return 'هذا البريد الإلكتروني مسجّل مسبقاً. جرّب تسجيل الدخول أو استعادة كلمة المرور.';
  }
  if (msg.includes('password should be at least')) {
    return 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'تم تجاوز عدد المحاولات المسموح به مؤقتاً، يرجى الانتظار قليلاً ثم المحاولة.';
  }
  if (msg.includes('row-level security') || msg.includes('permission denied') || error.code === '42501') {
    return 'ليست لديك الصلاحية اللازمة لتنفيذ هذا الإجراء.';
  }
  if (msg.includes('duplicate key') || error.code === '23505') {
    return 'هذا السجل موجود مسبقاً.';
  }
  if (msg.includes('network') || msg.includes('failed to fetch')) {
    return 'تعذّر الاتصال بالخادم، تحقق من اتصال الإنترنت وحاول مجدداً.';
  }

  return 'تعذّر إتمام العملية حالياً. يرجى المحاولة مرة أخرى.';
}

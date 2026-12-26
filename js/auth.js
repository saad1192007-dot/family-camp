import { isSupabaseConfigured } from './config.js';
import {
  initSupabase,
  getSupabase,
  invalidateSignedUrlCache,
  translateError,
} from './supabase.js';

/**
 * تطبيع البريد الإلكتروني والتحقق من صيغته
 */
export function normalizeEmail(rawEmail) {
  return String(rawEmail || '').trim().toLowerCase();
}

export function isValidEmailFormat(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(email));
}

/**
 * تقييم قوة كلمة المرور (حد أدنى 6 أحرف مع تشجيع الحروف والأرقام والرموز)
 */
export function evaluatePasswordStrength(password) {
  const value = String(password || '');
  if (!value) {
    return {
      valid: false,
      level: 'empty',
      label: '6 أحرف على الأقل — يُفضّل المزج بين الحروف والأرقام والرموز.',
    };
  }
  if (value.length < 6) {
    return {
      valid: false,
      level: 'weak',
      label: 'ضعيفة — يجب أن تكون 6 أحرف على الأقل.',
    };
  }

  let score = 1;
  const hasLetters = /[a-zA-Z\u0600-\u06FF]/.test(value);
  const hasDigits = /\d/.test(value);
  const hasSymbols = /[^a-zA-Z0-9\u0600-\u06FF\s]/.test(value);

  if (value.length >= 8 && hasLetters && hasDigits) score += 1;
  if (value.length >= 10 && hasLetters && hasDigits && hasSymbols) score += 1;
  else if (value.length >= 8 && hasSymbols && (hasLetters || hasDigits)) score += 1;

  if (score >= 3) {
    return { valid: true, level: 'strong', label: 'قوية — كلمة مرور ممتازة.' };
  }
  if (score === 2) {
    return {
      valid: true,
      level: 'medium',
      label: 'متوسطة — أضف رموزاً أو أحرفاً إضافية لزيادة الأمان.',
    };
  }
  return {
    valid: true,
    level: 'weak',
    label: 'مقبولة — يُنصح بإضافة أرقام أو رموز (مثل @ أو #) لتقويتها.',
  };
}

/**
 * قراءة الجلسة الحالية من Supabase
 */
export async function getCurrentSession() {
  const client = await initSupabase();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) return null;
  return data?.session || null;
}

/**
 * جلب ملف العضو من جدول profiles
 */
export async function getCurrentProfile(userId) {
  const client = await initSupabase();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    console.error('تعذّر تحميل ملف المستخدم:', error.message);
    return { __error: error };
  }
  return data || null;
}

/**
 * جلب سياق المصادقة الكامل
 */
export async function getAuthContext() {
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      session: null,
      user: null,
      profile: null,
      error: null,
    };
  }

  const session = await getCurrentSession();
  if (!session?.user) {
    return {
      configured: true,
      session: null,
      user: null,
      profile: null,
      error: null,
    };
  }

  const rawProfile = await getCurrentProfile(session.user.id);
  const profile = rawProfile && !rawProfile.__error ? rawProfile : null;
  return {
    configured: true,
    session,
    user: session.user,
    profile,
    error: rawProfile?.__error || null,
  };
}

/**
 * تسجيل الدخول بالبريد وكلمة المرور برسائل خطأ عامة لا تكشف وجود الحساب
 */
export async function signInWithPassword(email, password) {
  const client = await initSupabase();
  if (!client) {
    return { data: null, error: 'لم يتم ربط مشروع Supabase في ملف js/config.js بعد.' };
  }

  const cleanEmail = normalizeEmail(email);
  if (!isValidEmailFormat(cleanEmail)) {
    return { data: null, error: 'يرجى إدخال بريد إلكتروني صحيح.' };
  }
  if (!password || String(password).length < 6) {
    return { data: null, error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' };
  }

  const { data, error } = await client.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });

  if (error) {
    const raw = (error.message || '').toLowerCase();
    if (raw.includes('email not confirmed')) {
      return { data: null, error: 'يرجى تأكيد بريدك الإلكتروني أولاً عبر الرابط المرسل إليك.' };
    }
    if (raw.includes('rate limit') || raw.includes('too many requests')) {
      return {
        data: null,
        error: 'تم تجاوز عدد المحاولات المسموح به مؤقتاً، يرجى الانتظار قليلاً.',
      };
    }
    if (raw.includes('network') || raw.includes('failed to fetch')) {
      return { data: null, error: 'تعذّر الاتصال بالخادم، تحقق من اتصال الإنترنت.' };
    }
    return { data: null, error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' };
  }
  return { data, error: null };
}

/**
 * إنشاء حساب عضو جديد (يُنشأ تلقائياً بحالة pending ودور member عبر Trigger في القاعدة)
 */
export async function signUpMember({ fullName, email, password, phone = '', city = '' }) {
  const client = await initSupabase();
  if (!client) {
    return { data: null, error: 'لم يتم ربط مشروع Supabase في ملف js/config.js بعد.' };
  }

  const cleanName = String(fullName || '').trim();
  const cleanEmail = normalizeEmail(email);

  if (cleanName.length < 2) {
    return { data: null, error: 'يرجى إدخال الاسم الكامل (حرفين على الأقل).' };
  }
  if (!isValidEmailFormat(cleanEmail)) {
    return { data: null, error: 'يرجى إدخال بريد إلكتروني صحيح.' };
  }
  if (!password || password.length < 6) {
    return { data: null, error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.' };
  }

  const emailRedirectTo = new URL('./login.html', window.location.href).href;

  const { data, error } = await client.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      emailRedirectTo,
      data: {
        full_name: cleanName,
        phone: String(phone || '').trim(),
        city: String(city || '').trim(),
      },
    },
  });

  if (error) {
    return { data: null, error: translateError(error) };
  }

  // عندما يكون تأكيد البريد مفعّلاً في Supabase، يُعيد كائناً بمصفوفة identities فارغة للبريد المسجّل مسبقاً دون إنشاء حساب ثانٍ
  if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return {
      data: null,
      error: 'هذا البريد الإلكتروني مسجّل مسبقاً. يرجى تسجيل الدخول أو استخدام خيار «نسيت كلمة المرور؟».',
    };
  }

  return { data, error: null };
}

/**
 * تسجيل الخروج ومسح الروابط الموقّعة المخزّنة مؤقتاً
 */
export async function signOutUser() {
  const client = getSupabase();
  invalidateSignedUrlCache();
  if (!client) return { error: null };
  const { error } = await client.auth.signOut();
  if (error) {
    return { error: translateError(error) };
  }
  return { error: null };
}

/**
 * إرسال رابط استعادة كلمة المرور دون كشف ما إذا كان البريد مسجلاً أم لا
 */
export async function sendPasswordResetEmail(email) {
  const client = await initSupabase();
  if (!client) {
    return { error: 'لم يتم ربط مشروع Supabase في ملف js/config.js بعد.' };
  }

  const cleanEmail = normalizeEmail(email);
  if (!isValidEmailFormat(cleanEmail)) {
    return { error: 'يرجى إدخال بريد إلكتروني صحيح.' };
  }

  const redirectTo = new URL('./login.html?mode=recovery', window.location.href).href;
  const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo,
  });

  if (error) {
    const raw = (error.message || '').toLowerCase();
    if (raw.includes('rate limit') || raw.includes('too many requests')) {
      return { error: 'تم تجاوز عدد المحاولات المسموح به مؤقتاً، يرجى الانتظار قليلاً.' };
    }
    if (raw.includes('network') || raw.includes('failed to fetch')) {
      return { error: 'تعذّر الاتصال بالخادم، تحقق من اتصال الإنترنت.' };
    }
  }
  return { error: null };
}

/**
 * تحديث كلمة المرور بعد فتح رابط الاستعادة
 */
export async function updateUserPassword(newPassword) {
  const client = await initSupabase();
  if (!client) {
    return { error: 'لم يتم ربط مشروع Supabase في ملف js/config.js بعد.' };
  }
  if (!newPassword || newPassword.length < 6) {
    return { error: 'يجب أن تتكون كلمة المرور الجديدة من 6 أحرف على الأقل.' };
  }
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    return { error: translateError(error) };
  }
  return { error: null };
}

/**
 * الاشتراك في تغيرات حالة المصادقة
 */
export function subscribeAuthChanges(callback) {
  const client = getSupabase();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => data?.subscription?.unsubscribe();
}

const ALLOWED_NEXT_PAGES = new Set([
  'index.html',
  'members.html',
  'gallery.html',
  'announcements.html',
  'shopping.html',
  'dashboard.html',
]);

export function resolveSafeNextPage(rawNext) {
  if (!rawNext) return './index.html';
  const cleaned = String(rawNext).replace(/^\.?\//, '').split('?')[0].split('#')[0];
  if (ALLOWED_NEXT_PAGES.has(cleaned)) {
    return `./${cleaned}`;
  }
  return './index.html';
}

/**
 * ربط واجهة النافذة المنبثقة (window.CampAuthUI) بمنطق Supabase Auth الحقيقي
 */
export function wireAuthModalHandlers({
  showToast = () => {},
  onAuthSuccess = null,
  onStatusChanged = null,
} = {}) {
  if (!window.CampAuthUI) return;

  const params = new URLSearchParams(window.location.search);
  const nextPage = resolveSafeNextPage(params.get('next'));

  window.CampAuthUI.registerHandlers({
    async signIn({ email, password, isModal }) {
      const { data, error } = await signInWithPassword(email, password);
      if (error) return { error, type: 'danger' };

      const rawProfile = await getCurrentProfile(data?.user?.id);
      if (rawProfile?.__error) {
        return {
          error: `تعذّر قراءة بيانات الحساب من قاعدة البيانات (${rawProfile.__error.message || 'RLS'}).`,
          type: 'danger',
        };
      }

      const profile = rawProfile;
      if (!profile) {
        return {
          error: 'تم تسجيل الدخول ولكن لم تُقرأ بيانات ملفك من جدول profiles — تأكد من تنفيذ ملف policies.sql.',
          type: 'danger',
        };
      }

      const prefetchedAuth = {
        configured: true,
        session: data?.session || null,
        user: data?.user || null,
        profile,
        error: null,
      };

      if (profile.account_status === 'pending') {
        if (typeof onStatusChanged === 'function') await onStatusChanged(prefetchedAuth);
        return { message: 'حسابك بانتظار التفعيل من إدارة المخيم.', type: 'warning' };
      }

      if (profile.account_status === 'suspended') {
        await signOutUser();
        if (typeof onStatusChanged === 'function') await onStatusChanged();
        return { error: 'تم إيقاف هذا الحساب. يرجى التواصل مع إدارة المخيم.', type: 'danger' };
      }

      showToast('مرحباً بك في مخيم العائلة', 'success');
      if (isModal && typeof onAuthSuccess === 'function') {
        await onAuthSuccess(prefetchedAuth);
      } else {
        window.location.href = nextPage;
      }
      return { ok: true };
    },

    async signUp({ fullName, email, password }) {
      const { data, error } = await signUpMember({ fullName, email, password });
      if (error) return { error };
      // عند إيقاف تأكيد البريد، ننهي الجلسة المؤقتة للحساب الجديد حتى يفعّله المشرف
      if (data?.session) {
        await signOutUser();
      }
      showToast('تم إرسال طلب إنشاء الحساب بنجاح', 'success');
      return {
        ok: true,
        message: 'تم استلام طلب تسجيلك بنجاح. حسابك بانتظار التفعيل من إدارة المخيم.',
      };
    },

    async resetPassword({ email }) {
      const { error } = await sendPasswordResetEmail(email);
      if (error) return { error };
      return { ok: true };
    },

    async updatePassword({ newPassword }) {
      const { error } = await updateUserPassword(newPassword);
      if (error) return { error };
      showToast('تم تحديث كلمة المرور بنجاح', 'success');
      setTimeout(() => {
        window.location.href = './index.html';
      }, 1100);
      return { ok: true };
    },
  });
}

export function openAuthModal(mode = 'signin') {
  window.CampAuthUI?.openModal(mode);
}

export function closeAuthModal() {
  window.CampAuthUI?.closeModal();
}

/**
 * تهيئة صفحة تسجيل الدخول الاحتياطية (login.html)
 */
export function initLoginPage({ showToast, auth }) {
  wireAuthModalHandlers({ showToast });

  const pageApi = window.CampAuthUI?.getPageApi();
  const params = new URLSearchParams(window.location.search);
  const nextPage = resolveSafeNextPage(params.get('next'));
  const hashStr = window.location.hash || '';
  const isRecoveryFlow = params.get('mode') === 'recovery' || hashStr.includes('type=recovery');

  subscribeAuthChanges((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      pageApi?.setMode('recovery');
      pageApi?.showFeedback('أدخل كلمة المرور الجديدة لتأكيد استعادة حسابك.', 'info');
    }
  });

  if (!isRecoveryFlow && auth?.user) {
    if (auth.profile?.account_status === 'active') {
      window.location.replace(nextPage);
      return;
    }
    if (!auth.profile || auth.profile.account_status === 'pending') {
      pageApi?.showFeedback('حسابك بانتظار التفعيل من إدارة المخيم.', 'warning');
    } else if (auth.profile.account_status === 'suspended') {
      pageApi?.showFeedback('تم إيقاف هذا الحساب. يرجى التواصل مع إدارة المخيم.', 'danger');
    }
  }
}

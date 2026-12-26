/**
 * طبقة مساعدة للتحقق من الصلاحيات وحالة الحساب في الواجهة الأمامية.
 * تنبيه أمني: هذه الدوال لتحسين تجربة المستخدم فقط؛ جميع الصلاحيات الحقيقية
 * مفروضة إلزامياً داخل قاعدة البيانات عبر PostgreSQL RLS و Storage Policies.
 */

import { signOutUser } from './auth.js';

export function isActiveUser(profile) {
  return Boolean(
    profile &&
      profile.account_status === 'active' &&
      (profile.role === 'admin' || profile.role === 'member')
  );
}

export function isAdmin(profile) {
  return Boolean(profile && profile.role === 'admin' && profile.account_status === 'active');
}

export function isPending(profile) {
  return Boolean(profile && profile.account_status === 'pending');
}

export function isSuspended(profile) {
  return Boolean(profile && profile.account_status === 'suspended');
}

export function canAccessGallery(profile, settings) {
  if (isAdmin(profile)) return true;
  return Boolean(isActiveUser(profile) && settings?.gallery_enabled);
}

function createGateIcon(reason) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const addPath = (d) => {
    const p = document.createElementNS(svgNS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  };

  if (reason === 'not_configured') {
    addPath('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z');
    addPath('M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z');
  } else if (reason === 'pending') {
    addPath('M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z');
    addPath('M12 6v6l4 2');
  } else if (reason === 'suspended') {
    addPath('M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z');
    addPath('M4.93 4.93l14.14 14.14');
  } else if (reason === 'profile_error') {
    title.textContent = 'تعذّر قراءة ملف العضو من قاعدة البيانات';
    desc.textContent =
      detailText ||
      'تأكد من تنفيذ ملف policies.sql كاملاً في Supabase SQL Editor ثم أعد المحاولة.';

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'btn btn-primary';
    reloadBtn.textContent = 'إعادة المحاولة';
    reloadBtn.addEventListener('click', () => window.location.reload());

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn btn-outline';
    logoutBtn.textContent = 'تسجيل الخروج';
    logoutBtn.addEventListener('click', async () => {
      await signOutUser();
      window.location.href = './index.html';
    });

    actions.append(reloadBtn, logoutBtn);
  } else if (reason === 'forbidden_admin') {
    addPath('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z');
  } else {
    // unauthenticated lock
    addPath('M7 11V7a5 5 0 0 1 10 0v4');
    addPath('M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z');
  }

  return svg;
}

/**
 * إنشاء عنصر بوابة حالة الحساب بطريقة آمنة ضد XSS (باستخدام textContent فقط)
 */
export function renderAccessGate(container, reason, currentPage = 'index.html', detailText = '') {
  if (!container) return;
  container.replaceChildren();

  const box = document.createElement('div');
  box.className = 'state-box';

  const icon = document.createElement('div');
  icon.className = 'state-box-icon';
  icon.appendChild(createGateIcon(reason));

  const title = document.createElement('h2');
  const desc = document.createElement('p');
  const actions = document.createElement('div');
  actions.className = 'state-box-actions';

  if (reason === 'not_configured') {
    title.textContent = 'يلزم ربط قاعدة البيانات أولاً';
    desc.textContent =
      'أدخل SUPABASE_URL و SUPABASE_ANON_KEY في js/config.js ونفّذ ملفات SQL في مجلد database/.';
    const homeLink = document.createElement('a');
    homeLink.href = './index.html';
    homeLink.className = 'btn btn-outline';
    homeLink.textContent = 'العودة للرئيسية';
    actions.appendChild(homeLink);
  } else if (reason === 'unauthenticated') {
    title.textContent = 'هذا القسم خاص بأفراد العائلة';
    desc.textContent =
      'يرجى تسجيل الدخول للوصول إلى هذا القسم.';
    const loginLink = document.createElement('a');
    loginLink.href = `./login.html?next=${encodeURIComponent(currentPage)}`;
    loginLink.className = 'btn btn-primary';
    loginLink.dataset.openAuth = 'signin';
    loginLink.textContent = 'تسجيل الدخول';

    const signupLink = document.createElement('a');
    signupLink.href = './login.html?tab=signup';
    signupLink.className = 'btn btn-outline';
    signupLink.dataset.openAuth = 'signup';
    signupLink.textContent = 'إنشاء حساب';

    actions.append(loginLink, signupLink);
  } else if (reason === 'pending') {
    title.textContent = 'حسابك بانتظار التفعيل من إدارة المخيم';
    desc.textContent =
      'تم استلام تسجيلك بنجاح، وسيُفعّل الحساب فور اعتماد الإدارة.';

    const homeLink = document.createElement('a');
    homeLink.href = './index.html';
    homeLink.className = 'btn btn-outline';
    homeLink.textContent = 'الرئيسية';

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn btn-ghost';
    logoutBtn.textContent = 'تسجيل الخروج';
    logoutBtn.addEventListener('click', async () => {
      await signOutUser();
      window.location.href = './index.html';
    });

    actions.append(homeLink, logoutBtn);
  } else if (reason === 'suspended') {
    title.textContent = 'تم إيقاف هذا الحساب';
    desc.textContent =
      'يرجى التواصل مع إدارة المخيم لإعادة التفعيل.';

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn btn-dark';
    logoutBtn.textContent = 'تسجيل الخروج';
    logoutBtn.addEventListener('click', async () => {
      await signOutUser();
      window.location.href = './index.html';
    });

    actions.appendChild(logoutBtn);
  } else if (reason === 'profile_error') {
    title.textContent = 'تعذّر قراءة ملف العضو من قاعدة البيانات';
    desc.textContent =
      detailText ||
      'تأكد من تنفيذ ملف policies.sql كاملاً في Supabase SQL Editor ثم أعد المحاولة.';

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'btn btn-primary';
    reloadBtn.textContent = 'إعادة المحاولة';
    reloadBtn.addEventListener('click', () => window.location.reload());

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn btn-outline';
    logoutBtn.textContent = 'تسجيل الخروج';
    logoutBtn.addEventListener('click', async () => {
      await signOutUser();
      window.location.href = './index.html';
    });

    actions.append(reloadBtn, logoutBtn);
  } else if (reason === 'forbidden_admin') {
    title.textContent = 'صلاحية مخصصة للمشرفين';
    desc.textContent =
      'هذا القسم محصور بإدارة المخيم فقط.';

    const homeLink = document.createElement('a');
    homeLink.href = './index.html';
    homeLink.className = 'btn btn-primary';
    homeLink.textContent = 'العودة للرئيسية';
    actions.appendChild(homeLink);
  }

  box.append(icon, title, desc, actions);
  container.appendChild(box);
}

/**
 * فحص صلاحية الوصول لصفحة معينة وعرض البوابة المناسبة عند عدم السماح
 */
export function enforcePageAccess({
  auth,
  requireActive = false,
  requireAdmin = false,
  gateContainer = null,
  pageFile = 'index.html',
}) {
  if (!auth?.configured) {
    if (gateContainer) renderAccessGate(gateContainer, 'not_configured', pageFile);
    return false;
  }

  if (requireActive || requireAdmin) {
    if (!auth.user) {
      if (gateContainer) renderAccessGate(gateContainer, 'unauthenticated', pageFile);
      return false;
    }
    if (auth.error) {
      if (gateContainer) {
        renderAccessGate(
          gateContainer,
          'profile_error',
          pageFile,
          `سبب الخطأ من قاعدة البيانات: ${auth.error.message || auth.error}`
        );
      }
      return false;
    }
    if (!auth.profile) {
      if (gateContainer) {
        renderAccessGate(
          gateContainer,
          'profile_error',
          pageFile,
          'لم يُرجِع جدول profiles أي صف لحسابك — تأكد من تنفيذ ملف policies.sql كاملاً في Supabase.'
        );
      }
      return false;
    }
    if (isPending(auth.profile)) {
      if (gateContainer) renderAccessGate(gateContainer, 'pending', pageFile);
      return false;
    }
    if (isSuspended(auth.profile)) {
      if (gateContainer) renderAccessGate(gateContainer, 'suspended', pageFile);
      return false;
    }
  }

  if (requireAdmin && !isAdmin(auth.profile)) {
    if (gateContainer) renderAccessGate(gateContainer, 'forbidden_admin', pageFile);
    return false;
  }

  return true;
}

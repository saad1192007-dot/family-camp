import {
  DEFAULT_ASSETS,
  DEFAULT_SITE_SETTINGS,
  IMAGE_LIMITS,
  STORAGE_BUCKETS,
} from './config.js';
import {
  initSupabase,
  getSupabase,
  getPublicAssetUrl,
  createSignedUrlsBatch,
} from './supabase.js';
import {
  getAuthContext,
  signOutUser,
  initLoginPage,
  openAuthModal,
  wireAuthModalHandlers,
} from './auth.js';
import { isActiveUser, isAdmin } from './permissions.js';

let cachedSettings = null;
let countdownTimerId = null;
const authRefreshHandlers = new Set();

export function onAuthStateRefresh(handler) {
  if (typeof handler === 'function') {
    authRefreshHandlers.add(handler);
  }
  return () => authRefreshHandlers.delete(handler);
}

function clearSensitiveDomState() {
  const sensitiveIds = [
    'homeMembersContainer',
    'homeAnnouncementsContainer',
    'homeGalleryContainer',
    'membersGrid',
    'announcementsList',
    'albumsStrip',
    'photosGrid',
    'shoppingTableBody',
    'adminMembersTableBody',
    'adminAnnouncementsTableBody',
    'adminAlbumsGrid',
    'auditLogsTableBody',
  ];
  sensitiveIds.forEach((id) => {
    const node = document.getElementById(id);
    if (node) node.replaceChildren();
  });
}

export async function refreshAppAfterAuth(prefetchedAuth = null) {
  const [settings, auth] = await Promise.all([
    loadSiteSettings(false),
    prefetchedAuth && typeof prefetchedAuth === 'object' && 'configured' in prefetchedAuth
      ? Promise.resolve(prefetchedAuth)
      : getAuthContext(),
  ]);
  renderNavbar({ settings, auth });
  renderFooter({ settings, auth });

  if (document.body.dataset.page === 'home') {
    await initHomePage({ settings, auth });
  }

  for (const handler of authRefreshHandlers) {
    try {
      await handler({ settings, auth });
    } catch (err) {
      console.error('Auth refresh handler error:', err);
    }
  }

  return { settings, auth };
}

export function openLoginModal(mode = 'signin') {
  openAuthModal(mode);
}

// ============================================================================
// أدوات DOM الآمنة ضد هجمات XSS
// ============================================================================

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  if (attrs && typeof attrs === 'object') {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'className') {
        node.className = String(value);
      } else if (key === 'dataset' && typeof value === 'object') {
        for (const [dk, dv] of Object.entries(value)) {
          node.dataset[dk] = String(dv);
        }
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'text') {
        node.textContent = String(value);
      } else if (value === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }

  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

export function clearEl(node) {
  if (node) node.replaceChildren();
}

export function setText(target, value) {
  const node = typeof target === 'string' ? document.getElementById(target) : target;
  if (node) node.textContent = value ?? '';
}

/**
 * التحقق الآمن من الروابط الخارجية لمنع مخططات javascript: أو data:
 */
export function safeHttpUrl(rawUrl, fallback = '') {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed, window.location.href);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

// ============================================================================
// تنسيق التواريخ والأرقام والشارات
// ============================================================================

export function formatArabicDate(isoString, includeTime = false) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  const options = includeTime
    ? {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Riyadh',
      }
    : {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'Asia/Riyadh',
      };
  return new Intl.DateTimeFormat('ar-SA', options).format(date);
}

export function formatCurrencySAR(value) {
  const num = Number(value || 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  return `${new Intl.NumberFormat('ar-SA', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(safeNum)} ر.س`;
}

export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '0 ك.ب';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} ك.ب`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} م.ب`;
}

export function getAttendanceBadgeInfo(status) {
  switch (status) {
    case 'confirmed':
      return { label: 'مؤكد الحضور', className: 'badge badge-success' };
    case 'apologized':
      return { label: 'معتذر عن الحضور', className: 'badge badge-danger' };
    default:
      return { label: 'لم يحدّد بعد', className: 'badge badge-warning' };
  }
}

export function getPriorityBadgeInfo(priority) {
  switch (priority) {
    case 'urgent':
      return { label: 'عاجل', className: 'badge badge-danger' };
    case 'important':
      return { label: 'مهم', className: 'badge badge-warning' };
    default:
      return { label: 'عادي', className: 'badge badge-gold' };
  }
}

export function getAnnouncementCategoryInfo(category) {
  if (category === 'activity') {
    return { label: 'فعالية', className: 'badge badge-activity' };
  }
  return { label: 'عام', className: 'badge badge-neutral' };
}

export function getAccountStatusBadgeInfo(status) {
  switch (status) {
    case 'active':
      return { label: 'نشط', className: 'badge badge-success' };
    case 'suspended':
      return { label: 'موقوف', className: 'badge badge-danger' };
    default:
      return { label: 'بانتظار الموافقة', className: 'badge badge-warning' };
  }
}

export function getShoppingStatusBadgeInfo(status) {
  switch (status) {
    case 'purchased':
      return { label: 'تم الشراء', className: 'badge badge-success' };
    case 'in_progress':
      return { label: 'قيد التجهيز', className: 'badge badge-warning' };
    default:
      return { label: 'مطلوب', className: 'badge badge-neutral' };
  }
}

// ============================================================================
// إشعارات Toast ونوافذ التأكيد (Confirmation Dialogs)
// ============================================================================

function ensureToastContainer() {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = el('div', {
      id: 'toastContainer',
      className: 'toast-container',
      role: 'status',
      'aria-live': 'polite',
    });
    document.body.appendChild(container);
  }
  return container;
}

export function showToast(message, type = 'info', duration = 4200) {
  const container = ensureToastContainer();
  const closeBtn = el('button', {
    type: 'button',
    className: 'btn-ghost btn-sm',
    'aria-label': 'إغلاق الإشعار',
    text: '×',
  });
  closeBtn.style.color = '#E8D9BF';
  closeBtn.style.minHeight = '28px';
  closeBtn.style.padding = '0 0.45rem';

  const toast = el(
    'div',
    { className: `toast toast-${type}` },
    el('span', { text: message }),
    closeBtn
  );

  const dismiss = () => {
    toast.remove();
  };

  closeBtn.addEventListener('click', dismiss);
  container.appendChild(toast);

  if (duration > 0) {
    setTimeout(dismiss, duration);
  }
}

export function openModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.add('is-open');
  modalEl.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

export function closeModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.remove('is-open');
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

/**
 * نافذة تأكيد موحدة للعمليات الحساسة (حذف، إيقاف، تغيير صلاحية)
 */
export function confirmDialog({
  title = 'تأكيد الإجراء',
  message = 'هل أنت متأكد من المتابعة؟',
  confirmText = 'تأكيد',
  cancelText = 'إلغاء',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const backdrop = el('div', {
      className: 'modal-backdrop is-open',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'confirmModalTitle',
    });

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      document.body.style.overflow = '';
      resolve(value);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') finish(false);
    };

    const cancelBtn = el('button', {
      type: 'button',
      className: 'btn btn-outline',
      text: cancelText,
      onClick: () => finish(false),
    });

    const okBtn = el('button', {
      type: 'button',
      className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
      text: confirmText,
      onClick: () => finish(true),
    });

    const closeBtn = el('button', {
      type: 'button',
      className: 'modal-close',
      'aria-label': 'إغلاق',
      text: '×',
      onClick: () => finish(false),
    });

    const dialog = el(
      'div',
      { className: 'modal-dialog' },
      el('div', { className: 'modal-header' }, el('h3', { id: 'confirmModalTitle', text: title }), closeBtn),
      el('div', { className: 'modal-body' }, el('p', { text: message })),
      el('div', { className: 'modal-footer' }, cancelBtn, okBtn)
    );

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });

    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    okBtn.focus();
  });
}

// ============================================================================
// التحقق من الصور وضغطها على جهاز المستخدم (تزيل بيانات EXIF أيضاً)
// ============================================================================

async function hasValidImageMagicBytes(file) {
  try {
    const buffer = await file.slice(0, 12).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
    // PNG: 89 50 4E 47
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
    // WEBP: RIFF....WEBP
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function validateImageFile(file, maxRawBytes = IMAGE_LIMITS.MAX_RAW_SIZE_BYTES) {
  if (!file) return { valid: false, error: 'لم يتم اختيار أي ملف صورة.' };
  if (!IMAGE_LIMITS.ALLOWED_MIME_TYPES.includes(file.type)) {
    return { valid: false, error: 'يُسمح فقط بصور JPG و PNG و WebP.' };
  }
  if (file.size > maxRawBytes) {
    return {
      valid: false,
      error: `حجم الملف كبير جداً (${formatFileSize(file.size)}). الحد الأقصى المسموح ${formatFileSize(maxRawBytes)}.`,
    };
  }
  const magicOk = await hasValidImageMagicBytes(file);
  if (!magicOk) {
    return { valid: false, error: 'محتوى الملف لا يطابق صيغة صورة صالحة.' };
  }
  return { valid: true, error: null };
}

export async function compressImageFile(
  file,
  {
    maxDimension = IMAGE_LIMITS.PHOTO_MAX_DIM,
    maxOutputBytes = IMAGE_LIMITS.MAX_PHOTO_UPLOAD_BYTES,
    quality = 0.82,
  } = {}
) {
  const check = await validateImageFile(file);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('تعذّر قراءة الصورة المحددة.'));
      image.src = objectUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;

    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);

    const tryExport = (mime, q) =>
      new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mime, q));

    // تجربة WebP أولاً لصغر حجمه، والعودة إلى JPEG إن لم يدعمه المتصفح
    let mimeType = 'image/webp';
    let ext = 'webp';
    let blob = await tryExport(mimeType, quality);

    if (!blob || blob.type !== 'image/webp') {
      mimeType = 'image/jpeg';
      ext = 'jpg';
      blob = await tryExport(mimeType, quality);
    }

    // تقليل الجودة تدريجياً إن تجاوز الحجم المسموح
    let currentQ = quality;
    while (blob && blob.size > maxOutputBytes && currentQ > 0.45) {
      currentQ -= 0.12;
      blob = await tryExport(mimeType, currentQ);
    }

    if (!blob || blob.size > maxOutputBytes) {
      throw new Error(
        `حجم الصورة بعد الضغط ما زال أكبر من الحد المسموح (${formatFileSize(maxOutputBytes)}).`
      );
    }

    const compressedFile = new File([blob], `compressed.${ext}`, { type: mimeType });
    const previewUrl = URL.createObjectURL(blob);

    return {
      file: compressedFile,
      blob,
      previewUrl,
      mimeType,
      ext,
      originalSize: file.size,
      compressedSize: blob.size,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * أداة تفاعلية لقص وضبط صورة الوجه فقط (1:1) قبل رفعها لملف العضو
 * تدعم السحب بالماوس أو اللمس والتقريب (Zoom) مع إزالة بيانات EXIF تلقائياً.
 */
export function createFacePortraitCropper({ stageEl, canvasEl, zoomInputEl, infoEl }) {
  const PREVIEW_SIZE = 312;
  if (canvasEl) {
    canvasEl.width = PREVIEW_SIZE;
    canvasEl.height = PREVIEW_SIZE;
  }
  const ctx = canvasEl?.getContext('2d') || null;

  let loadedImage = null;
  let sourceFile = null;
  let objectUrl = null;
  let zoom = 1;
  let offsetX = 0;
  let offsetY = 0;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startOffsetX = 0;
  let startOffsetY = 0;

  function computeMetrics(size) {
    if (!loadedImage) return null;
    const iw = loadedImage.naturalWidth || loadedImage.width;
    const ih = loadedImage.naturalHeight || loadedImage.height;
    const baseScale = Math.max(size / iw, size / ih);
    const scale = baseScale * zoom;
    const drawW = iw * scale;
    const drawH = ih * scale;
    const maxOffsetX = Math.max(0, (drawW - size) / 2);
    const maxOffsetY = Math.max(0, (drawH - size) / 2);
    return { drawW, drawH, maxOffsetX, maxOffsetY };
  }

  function clampOffsets() {
    const m = computeMetrics(PREVIEW_SIZE);
    if (!m) return;
    offsetX = Math.max(-m.maxOffsetX, Math.min(m.maxOffsetX, offsetX));
    offsetY = Math.max(-m.maxOffsetY, Math.min(m.maxOffsetY, offsetY));
  }

  function render() {
    if (!ctx) return;
    ctx.clearRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
    ctx.fillStyle = '#E5D7C1';
    ctx.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
    if (!loadedImage) return;

    clampOffsets();
    const m = computeMetrics(PREVIEW_SIZE);
    const x = (PREVIEW_SIZE - m.drawW) / 2 + offsetX;
    const y = (PREVIEW_SIZE - m.drawH) / 2 + offsetY;
    ctx.drawImage(loadedImage, x, y, m.drawW, m.drawH);
  }

  function setInitialFraming() {
    zoom = 1;
    offsetX = 0;
    const m = computeMetrics(PREVIEW_SIZE);
    // إزاحة لطيفة لأعلى الصورة لأن الوجه يكون غالباً في الثلث العلوي من الصور الشخصية
    offsetY = m ? m.maxOffsetY * 0.45 : 0;
    if (zoomInputEl) {
      zoomInputEl.value = '1';
      zoomInputEl.disabled = !sourceFile;
    }
    render();
  }

  function cleanupObjectUrl() {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  }

  zoomInputEl?.addEventListener('input', () => {
    zoom = Number(zoomInputEl.value || 1);
    render();
  });

  stageEl?.addEventListener('pointerdown', (e) => {
    if (!sourceFile || !loadedImage) return;
    dragging = true;
    stageEl.classList.add('is-dragging');
    stageEl.setPointerCapture?.(e.pointerId);
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startOffsetX = offsetX;
    startOffsetY = offsetY;
  });

  stageEl?.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const rect = stageEl.getBoundingClientRect();
    const ratio = rect.width > 0 ? PREVIEW_SIZE / rect.width : 2;
    offsetX = startOffsetX + (e.clientX - dragStartX) * ratio;
    offsetY = startOffsetY + (e.clientY - dragStartY) * ratio;
    render();
  });

  const stopDrag = () => {
    if (!dragging) return;
    dragging = false;
    stageEl?.classList.remove('is-dragging');
  };

  stageEl?.addEventListener('pointerup', stopDrag);
  stageEl?.addEventListener('pointercancel', stopDrag);

  return {
    hasPendingFile() {
      return Boolean(sourceFile && loadedImage);
    },
    reset() {
      cleanupObjectUrl();
      sourceFile = null;
      loadedImage = null;
      zoom = 1;
      offsetX = 0;
      offsetY = 0;
      if (zoomInputEl) {
        zoomInputEl.value = '1';
        zoomInputEl.disabled = true;
      }
      render();
    },
    loadExistingUrl(url) {
      cleanupObjectUrl();
      sourceFile = null;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        loadedImage = img;
        setInitialFraming();
      };
      img.onerror = () => {
        loadedImage = null;
        render();
      };
      img.src = url || DEFAULT_ASSETS.AVATAR;
    },
    async loadFile(file) {
      const check = await validateImageFile(file);
      if (!check.valid) {
        throw new Error(check.error);
      }
      cleanupObjectUrl();
      const nextUrl = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('تعذّر قراءة الصورة المحددة.'));
        image.src = nextUrl;
      });
      objectUrl = nextUrl;
      sourceFile = file;
      loadedImage = img;
      setInitialFraming();
      if (infoEl) {
        infoEl.textContent = 'اسحب الصورة وحرّك شريط التقريب لتوسيط الوجه داخل الإطار.';
      }
    },
    async exportPortrait({
      outputSize = IMAGE_LIMITS.AVATAR_MAX_DIM,
      maxOutputBytes = IMAGE_LIMITS.MAX_AVATAR_UPLOAD_BYTES,
      quality = 0.86,
    } = {}) {
      if (!sourceFile || !loadedImage) return null;

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outputSize;
      outCanvas.height = outputSize;
      const outCtx = outCanvas.getContext('2d');
      const scaleFactor = outputSize / PREVIEW_SIZE;
      const m = computeMetrics(outputSize);
      const x = (outputSize - m.drawW) / 2 + offsetX * scaleFactor;
      const y = (outputSize - m.drawH) / 2 + offsetY * scaleFactor;

      outCtx.fillStyle = '#E5D7C1';
      outCtx.fillRect(0, 0, outputSize, outputSize);
      outCtx.drawImage(loadedImage, x, y, m.drawW, m.drawH);

      const tryExport = (mime, q) =>
        new Promise((resolve) => outCanvas.toBlob((blob) => resolve(blob), mime, q));

      let mimeType = 'image/webp';
      let ext = 'webp';
      let blob = await tryExport(mimeType, quality);
      if (!blob || blob.type !== 'image/webp') {
        mimeType = 'image/jpeg';
        ext = 'jpg';
        blob = await tryExport(mimeType, quality);
      }

      let currentQ = quality;
      while (blob && blob.size > maxOutputBytes && currentQ > 0.45) {
        currentQ -= 0.12;
        blob = await tryExport(mimeType, currentQ);
      }

      if (!blob || blob.size > maxOutputBytes) {
        throw new Error(
          `حجم الصورة بعد الضغط أكبر من المسموح (${formatFileSize(maxOutputBytes)}).`
        );
      }

      return {
        file: new File([blob], `face-portrait.${ext}`, { type: mimeType }),
        blob,
        mimeType,
        ext,
        originalSize: sourceFile.size,
        compressedSize: blob.size,
      };
    },
  };
}

// ============================================================================
// تحميل إعدادات الموقع وحل مسارات الوسائط
// ============================================================================

export function resolveSettingsMedia(settings) {
  const s = settings || DEFAULT_SITE_SETTINGS;
  const logoUrl = s.logo_path
    ? getPublicAssetUrl(STORAGE_BUCKETS.SITE_ASSETS, s.logo_path) || DEFAULT_ASSETS.LOGO
    : DEFAULT_ASSETS.LOGO;

  const heroBgUrl = s.hero_bg_path
    ? getPublicAssetUrl(STORAGE_BUCKETS.SITE_ASSETS, s.hero_bg_path) || DEFAULT_ASSETS.HERO_BG
    : DEFAULT_ASSETS.HERO_BG;

  return { logoUrl, heroBgUrl };
}

const SETTINGS_CACHE_KEY = 'hail-family-camp-site-settings-v1';
const SETTINGS_CACHE_TTL_MS = 60 * 1000;

function readSessionSettingsCache() {
  try {
    const raw = sessionStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.expiresAt > Date.now() && parsed.data) {
      return parsed.data;
    }
  } catch {
    return null;
  }
  return null;
}

function writeSessionSettingsCache(data) {
  try {
    sessionStorage.setItem(
      SETTINGS_CACHE_KEY,
      JSON.stringify({ data, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS })
    );
  } catch {
    // تجاهل امتلاء التخزين المؤقت أو التصفح الخاص
  }
}

export async function loadSiteSettings(forceRefresh = false) {
  if (!forceRefresh) {
    if (cachedSettings) {
      return cachedSettings;
    }
    const sessionCached = readSessionSettingsCache();
    if (sessionCached) {
      cachedSettings = { ...DEFAULT_SITE_SETTINGS, ...sessionCached };
      return cachedSettings;
    }
  }

  const client = getSupabase();
  if (!client) {
    cachedSettings = { ...DEFAULT_SITE_SETTINGS };
    return cachedSettings;
  }

  const { data, error } = await client
    .from('site_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error || !data) {
    cachedSettings = { ...DEFAULT_SITE_SETTINGS };
    return cachedSettings;
  }

  cachedSettings = { ...DEFAULT_SITE_SETTINGS, ...data };
  writeSessionSettingsCache(cachedSettings);
  return cachedSettings;
}

// ============================================================================
// تهيئة شريط التنقل (Navbar) والتذييل (Footer)
// ============================================================================

const NAV_ITEMS = [
  { href: './index.html', label: 'الرئيسية', key: 'home', adminOnly: false },
  { href: './members.html', label: 'الأعضاء', key: 'members', adminOnly: false },
  { href: './announcements.html', label: 'الفعاليات والإعلانات', key: 'announcements', adminOnly: false },
  { href: './gallery.html', label: 'معرض الصور', key: 'gallery', adminOnly: false },
  { href: './shopping.html', label: 'المقاضي', key: 'shopping', adminOnly: true },
  { href: './dashboard.html', label: 'لوحة التحكم', key: 'dashboard', adminOnly: true },
];

const LOGO_URL_CACHE_KEY = 'hail-family-camp-logo-url';

function syncCachedLogoUrl(logoUrl) {
  try {
    if (logoUrl && /^https?:\/\//i.test(logoUrl)) {
      localStorage.setItem(LOGO_URL_CACHE_KEY, logoUrl);
    } else {
      localStorage.removeItem(LOGO_URL_CACHE_KEY);
    }
  } catch {
    // تجاهل أخطاء التخزين في التصفح الخاص
  }
}

function updateDocumentFavicon(logoUrl) {
  syncCachedLogoUrl(logoUrl);
  let iconLink = document.querySelector('link[rel="icon"]');
  if (!iconLink) {
    iconLink = document.createElement('link');
    iconLink.rel = 'icon';
    document.head.appendChild(iconLink);
  }
  if (logoUrl) {
    iconLink.removeAttribute('type');
    iconLink.href = logoUrl;
  } else {
    iconLink.setAttribute('type', 'image/svg+xml');
    iconLink.href = './assets/icons/favicon.svg';
  }

  let appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
  if (logoUrl) {
    if (!appleIcon) {
      appleIcon = document.createElement('link');
      appleIcon.rel = 'apple-touch-icon';
      document.head.appendChild(appleIcon);
    }
    appleIcon.href = logoUrl;
  } else if (appleIcon) {
    appleIcon.remove();
  }
}

let logoLightboxEl = null;
let logoLightboxImgEl = null;
let logoLightboxCaptionEl = null;

export function openLogoLightbox(logoUrl, caption = 'مخيم أبناء وأحفاد عبدالرحمن وإبراهيم البدر رحمهم الله') {
  if (!logoUrl) return;
  if (!logoLightboxEl) {
    const closeBtn = el('button', {
      type: 'button',
      className: 'ann-lightbox-close',
      'aria-label': 'إغلاق عرض الشعار',
      text: '×',
    });
    logoLightboxImgEl = el('img', {
      className: 'logo-lightbox-img',
      src: logoUrl,
      alt: 'شعار المخيم بالحجم الكامل',
    });
    logoLightboxCaptionEl = el('p', {
      className: 'logo-lightbox-caption',
      text: caption,
    });
    logoLightboxEl = el(
      'div',
      {
        className: 'logo-lightbox',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': 'عرض شعار المخيم',
        'aria-hidden': 'true',
      },
      closeBtn,
      el('div', { className: 'logo-lightbox-inner' }, logoLightboxImgEl, logoLightboxCaptionEl)
    );
    document.body.appendChild(logoLightboxEl);

    const closeBox = () => {
      logoLightboxEl.classList.remove('is-open');
      logoLightboxEl.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    };
    closeBtn.addEventListener('click', closeBox);
    logoLightboxEl.addEventListener('click', (e) => {
      if (e.target === logoLightboxEl) closeBox();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && logoLightboxEl?.classList.contains('is-open')) {
        closeBox();
      }
    });
  } else {
    if (logoLightboxImgEl) logoLightboxImgEl.src = logoUrl;
    if (logoLightboxCaptionEl) logoLightboxCaptionEl.textContent = caption;
  }

  logoLightboxEl.classList.add('is-open');
  logoLightboxEl.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

export function renderNavbar({ settings, auth }) {
  const header = document.getElementById('siteNavbar');
  if (!header) return;

  const currentPage = document.body.dataset.page || 'home';
  const userIsAdmin = isAdmin(auth?.profile);
  const userIsActive = isActiveUser(auth?.profile);
  const { logoUrl } = resolveSettingsMedia(settings);
  updateDocumentFavicon(logoUrl);
  const centerNavItems = NAV_ITEMS.filter((item) => !item.adminOnly);
  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || userIsAdmin);

  const createMenuIcon = (kind) => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.85');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const addPath = (d) => {
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    };
    const addRect = (x, y, w, h, rx) => {
      const r = document.createElementNS(svgNS, 'rect');
      r.setAttribute('x', String(x));
      r.setAttribute('y', String(y));
      r.setAttribute('width', String(w));
      r.setAttribute('height', String(h));
      if (rx) r.setAttribute('rx', String(rx));
      svg.appendChild(r);
    };
    if (kind === 'user') {
      const c = document.createElementNS(svgNS, 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '8');
      c.setAttribute('r', '4');
      svg.appendChild(c);
      addPath('M4 20a8 8 0 0 1 16 0');
    } else if (kind === 'chevron') {
      svg.setAttribute('class', 'nav-user-chevron');
      addPath('m6 9 6 6 6-6');
    } else if (kind === 'dashboard') {
      addRect(3, 3, 7, 9, 1.5);
      addRect(14, 3, 7, 5, 1.5);
      addRect(14, 12, 7, 9, 1.5);
      addRect(3, 16, 7, 5, 1.5);
    } else if (kind === 'shopping') {
      addPath('M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z');
      addPath('M3 6h18');
      addPath('M16 10a4 4 0 0 1-8 0');
    } else if (kind === 'logout') {
      addPath('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4');
      addPath('M16 17l5-5-5-5');
      addPath('M21 12H9');
    }
    return svg;
  };

  header.replaceChildren();
  header.className = 'site-navbar';

  const container = el('div', { className: 'container navbar-inner' });

  const toggleBtn = el(
    'button',
    {
      type: 'button',
      className: 'navbar-toggle',
      id: 'mobileMenuToggle',
      'aria-label': 'فتح القائمة',
      'aria-expanded': 'false',
    },
    (() => {
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.9');
      svg.setAttribute('stroke-linecap', 'round');
      ['M4 7h16', 'M4 12h16', 'M4 17h16'].forEach((d) => {
        const p = document.createElementNS(svgNS, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
      });
      return svg;
    })()
  );

  // إجراءات المصادقة في اليمين العلوي (بداية RTL)
  const authWrap = el('div', { className: 'navbar-auth' });
  const handleSignOut = async () => {
    await signOutUser();
    clearSensitiveDomState();
    showToast('تم تسجيل الخروج بنجاح', 'info');
    if (document.body.dataset.page === 'home') {
      await refreshAppAfterAuth();
    } else {
      window.location.href = './index.html';
    }
  };

  const resolvedName =
    auth?.profile?.display_name ||
    auth?.profile?.full_name ||
    auth?.user?.user_metadata?.full_name ||
    'عضو العائلة';

  if (auth?.user) {
    const firstName = String(resolvedName).trim().split(/\s+/)[0] || resolvedName;
    const roleBadgeText = userIsAdmin
      ? 'مشرف المخيم'
      : userIsActive
        ? 'عضو نشط'
        : auth?.error
          ? `خطأ قاعدة البيانات: ${auth.error.message || auth.error.code || 'RLS'}`
          : !auth?.profile
            ? 'تعذّر قراءة ملف العضو (profiles)'
            : auth.profile.account_status === 'suspended'
              ? 'حساب موقوف'
              : 'بانتظار التفعيل';
    const roleBadgeClass = userIsAdmin
      ? 'badge badge-gold'
      : userIsActive
        ? 'badge badge-success'
        : auth?.error || !auth?.profile || auth?.profile?.account_status === 'suspended'
          ? 'badge badge-danger'
          : 'badge badge-warning';

    const userMenu = el('div', { className: 'nav-user-menu' });
    const triggerBtn = el(
      'button',
      {
        type: 'button',
        className: 'nav-user-trigger',
        'aria-expanded': 'false',
        'aria-haspopup': 'menu',
      },
      el('span', { className: 'nav-user-avatar-icon' }, createMenuIcon('user')),
      el('span', { className: 'nav-user-greeting', text: `مرحباً، ${firstName}` }),
      createMenuIcon('chevron')
    );

    const dropdown = el('div', { className: 'nav-user-dropdown', role: 'menu' });
    dropdown.appendChild(
      el(
        'div',
        { className: 'nav-dropdown-header' },
        el('div', { className: 'nav-dropdown-name', text: resolvedName }),
        el('span', { className: roleBadgeClass, text: roleBadgeText })
      )
    );

    if (userIsAdmin) {
      dropdown.appendChild(
        el(
          'a',
          { href: './dashboard.html', className: 'nav-dropdown-item', role: 'menuitem' },
          createMenuIcon('dashboard'),
          el('span', { text: 'لوحة التحكم' })
        )
      );
      dropdown.appendChild(
        el(
          'a',
          { href: './shopping.html', className: 'nav-dropdown-item', role: 'menuitem' },
          createMenuIcon('shopping'),
          el('span', { text: 'المقاضي' })
        )
      );
    }

    if (userIsActive) {
      dropdown.appendChild(
        el(
          'a',
          { href: './members.html', className: 'nav-dropdown-item', role: 'menuitem' },
          createMenuIcon('user'),
          el('span', { text: 'ملفي الشخصي' })
        )
      );
    }

    dropdown.appendChild(el('div', { className: 'nav-dropdown-divider' }));
    dropdown.appendChild(
      el(
        'button',
        {
          type: 'button',
          className: 'nav-dropdown-item nav-dropdown-item-danger',
          role: 'menuitem',
          onClick: handleSignOut,
        },
        createMenuIcon('logout'),
        el('span', { text: 'تسجيل الخروج' })
      )
    );

    const closeMenu = () => {
      userMenu.classList.remove('is-open');
      triggerBtn.setAttribute('aria-expanded', 'false');
    };

    triggerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !userMenu.classList.contains('is-open');
      userMenu.classList.toggle('is-open', willOpen);
      triggerBtn.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('click', (e) => {
      if (!userMenu.contains(e.target)) closeMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeMenu();
    });

    userMenu.append(triggerBtn, dropdown);
    authWrap.appendChild(userMenu);
  } else {
    authWrap.append(
      el('a', {
        href: './login.html',
        className: 'nav-signup-btn',
        dataset: { openAuth: 'signin' },
        text: 'تسجيل الدخول',
      }),
      el('a', {
        href: './login.html?tab=signup',
        className: 'nav-login-link',
        dataset: { openAuth: 'signup' },
        text: 'إنشاء حساب',
      })
    );
  }

  const rightActions = el('div', { className: 'navbar-right-actions' }, toggleBtn, authWrap);

  // الوسط: القوائم الأساسية (بينما لوحة التحكم والمقاضي داخل قائمة حساب المشرف المنسدلة)
  const navList = el('ul', { className: 'nav-links' });
  centerNavItems.forEach((item) => {
    const linkClass = ['nav-link', currentPage === item.key ? 'is-active' : '']
      .filter(Boolean)
      .join(' ');

    navList.appendChild(
      el('li', {}, el('a', { href: item.href, className: linkClass, text: item.label }))
    );
  });

  // اليسار العلوي (نهاية RTL): شعار واسم مخيم البدر (الضغط على الشعار يعرضه بالحجم الكامل)
  const brandLogoNode = logoUrl
    ? el('img', {
        src: logoUrl,
        alt: 'شعار مخيم البدر',
        className: 'navbar-logo',
        id: 'navbarLogoImg',
        title: 'عرض الشعار بالحجم الكامل',
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          openLogoLightbox(logoUrl);
        },
      })
    : null;

  const brandLink = el(
    'a',
    {
      href: './index.html',
      className: 'navbar-brand',
      'aria-label': 'الصفحة الرئيسية',
    },
    el('span', { className: 'navbar-brand-title', text: 'مخيم البدر' }),
    brandLogoNode
  );

  container.append(rightActions, navList, brandLink);
  header.appendChild(container);

  // إنشاء الدرج الجانبي للهواتف (Mobile Drawer)
  document.getElementById('mobileDrawerBackdrop')?.remove();
  document.getElementById('mobileDrawer')?.remove();

  const drawerBackdrop = el('div', {
    id: 'mobileDrawerBackdrop',
    className: 'mobile-drawer-backdrop',
  });
  const drawer = el('aside', {
    id: 'mobileDrawer',
    className: 'mobile-drawer',
    'aria-label': 'قائمة التنقل للهواتف',
  });

  const closeDrawer = () => {
    drawer.classList.remove('is-open');
    drawerBackdrop.classList.remove('is-open');
    toggleBtn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  };

  const openDrawer = () => {
    drawer.classList.add('is-open');
    drawerBackdrop.classList.add('is-open');
    toggleBtn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
  };

  const drawerHeader = el(
    'div',
    { className: 'mobile-drawer-header' },
    el(
      'div',
      { className: 'navbar-brand' },
      logoUrl
        ? el('img', {
            src: logoUrl,
            alt: 'شعار المخيم',
            className: 'navbar-logo',
            title: 'عرض الشعار بالحجم الكامل',
            onClick: () => openLogoLightbox(logoUrl),
          })
        : null,
      el('span', { className: 'navbar-brand-title', text: 'مخيم البدر' })
    ),
    el('button', {
      type: 'button',
      className: 'mobile-drawer-close',
      'aria-label': 'إغلاق القائمة',
      text: '×',
      onClick: closeDrawer,
    })
  );

  const mobileList = el('ul', { className: 'mobile-nav-list' });
  visibleItems.forEach((item) => {
    const linkClass = [
      'nav-link',
      currentPage === item.key ? 'is-active' : '',
      item.adminOnly ? 'nav-link-admin' : '',
    ]
      .filter(Boolean)
      .join(' ');
    mobileList.appendChild(
      el(
        'li',
        {},
        el('a', {
          href: item.href,
          className: linkClass,
          text: item.label,
          onClick: closeDrawer,
        })
      )
    );
  });

  const drawerFooter = el('div', { className: 'mobile-drawer-footer' });
  if (auth?.user) {
    drawerFooter.append(
      el('div', { className: 'badge badge-gold', text: `مرحباً، ${resolvedName}` }),
      el('button', {
        type: 'button',
        className: 'btn btn-outline-light',
        text: 'تسجيل الخروج',
        onClick: handleSignOut,
      })
    );
  } else {
    drawerFooter.append(
      el('a', {
        href: './login.html',
        className: 'btn btn-gold',
        dataset: { openAuth: 'signin' },
        text: 'تسجيل الدخول',
      }),
      el('a', {
        href: './login.html?tab=signup',
        className: 'btn btn-outline-light',
        dataset: { openAuth: 'signup' },
        text: 'إنشاء حساب',
      })
    );
  }

  drawer.append(drawerHeader, mobileList, drawerFooter);
  document.body.append(drawerBackdrop, drawer);

  toggleBtn.addEventListener('click', openDrawer);
  drawerBackdrop.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer.classList.contains('is-open')) {
      closeDrawer();
    }
  });

  // تحويل الشريط من شفاف إلى بني داكن عند التمرير في الصفحة الرئيسية
  if (document.body.classList.contains('has-hero')) {
    const onScroll = () => {
      header.classList.toggle('is-scrolled', window.scrollY > 40);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }
}

export function renderFooter({ settings }) {
  const footer = document.getElementById('siteFooter');
  if (!footer) return;

  const footerText = settings?.footer_note || DEFAULT_SITE_SETTINGS.footer_note;

  footer.replaceChildren();
  footer.className = 'site-footer';

  const inner = el(
    'div',
    { className: 'container' },
    el(
      'div',
      { className: 'footer-inner' },
      el('p', { className: 'footer-note', text: footerText })
    )
  );

  footer.appendChild(inner);
}

/**
 * نقطة الإقلاع الموحدة لكل صفحات التطبيق
 */
export async function bootstrapApp() {
  wireAuthModalHandlers({
    showToast,
    onAuthSuccess: async (prefetchedAuth) => {
      await refreshAppAfterAuth(prefetchedAuth);
    },
    onStatusChanged: async (prefetchedAuth) => {
      await refreshAppAfterAuth(prefetchedAuth);
    },
  });
  await initSupabase();
  const [settings, auth] = await Promise.all([loadSiteSettings(), getAuthContext()]);

  renderNavbar({ settings, auth });
  renderFooter({ settings, auth });

  return { settings, auth };
}

// ============================================================================
// منطق الصفحة الرئيسية (index.html)
// ============================================================================

const SAUDI_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * تحويل نص التاريخ/الوقت إلى ميلي ثانية (UTC) مع افتراض توقيت السعودية (+03:00)
 * في حال عدم وجود إزاحة زمنية صريحة، لضمان تطابق العد التنازلي في كل المناطق الزمنية.
 */
export function parseSaudiTimestampMs(value) {
  if (!value) return Number.NaN;
  if (value instanceof Date) return value.getTime();
  const str = String(value).trim();
  if (!str) return Number.NaN;

  // 1) معالجة التواريخ المجردة (بدون منطقة زمنية) بتوقيت السعودية +03:00
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return Date.parse(`${str}T00:00:00+03:00`);
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(str)) {
    return Date.parse(`${str.replace(' ', 'T')}:00+03:00`);
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(str)) {
    return Date.parse(`${str.replace(' ', 'T')}+03:00`);
  }

  // 2) النصوص التي تتضمن منطقة زمنية صريحة (مثل +03:00 أو +00:00 أو Z أو صيغة PostgreSQL بمسافة)
  const normalized = str.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T').replace(/([+-]\d{2})$/, '$1:00');
  return Date.parse(normalized);
}

/**
 * تحويل تاريخ ISO إلى قيمة حقل datetime-local بتوقيت السعودية (Asia/Riyadh UTC+3)
 */
export function toSaudiDateTimeInput(isoStr) {
  const ms = parseSaudiTimestampMs(isoStr);
  if (Number.isNaN(ms)) return '';
  const shifted = new Date(ms + SAUDI_UTC_OFFSET_MS);
  const pad = (n) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/**
 * تحويل قيمة حقل datetime-local (بتوقيت السعودية) إلى نص ISO صريح بإزاحة +03:00
 */
export function fromSaudiDateTimeInput(localVal) {
  const str = String(localVal || '').trim();
  if (!str) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str)
    ? `${str}:00+03:00`
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(str)
      ? `${str}+03:00`
      : str;
  const ms = parseSaudiTimestampMs(normalized);
  if (Number.isNaN(ms)) return null;
  return normalized;
}

/**
 * إنشاء قيمة datetime-local بتوقيت السعودية بعد عدد محدد من الأيام (للجدولة السريعة)
 */
export function getFutureSaudiDateTimeInput(daysFromNow = 0) {
  const targetMs = Date.now() + Number(daysFromNow || 0) * 24 * 60 * 60 * 1000;
  return toSaudiDateTimeInput(new Date(targetMs).toISOString());
}

/**
 * تحديد حالة نشر الإعلان (مسودة / مجدول / منشور)
 */
export function getAnnouncementPublishState(item) {
  if (!item?.is_published) return 'draft';
  const pubMs = parseSaudiTimestampMs(item.published_at || item.created_at);
  if (!Number.isNaN(pubMs) && pubMs > Date.now()) {
    return 'scheduled';
  }
  return 'published';
}

/**
 * تحديث النص الإرشادي لحقل جدولة الإعلان
 */
export function updateAnnouncementScheduleHint(inputEl, hintEl) {
  if (!hintEl) return;
  const raw = inputEl?.value?.trim() || '';
  if (!raw) {
    hintEl.textContent =
      'اتركه فارغاً للنشر الفوري الآن، أو اختر تاريخاً مستقبلياً لينزل الإعلان تلقائياً في موعده.';
    return;
  }
  const iso = fromSaudiDateTimeInput(raw);
  const ms = parseSaudiTimestampMs(iso);
  if (Number.isNaN(ms)) {
    hintEl.textContent = 'تنسيق التاريخ غير صالح.';
    return;
  }
  const formatted = formatArabicDate(iso, true);
  if (ms > Date.now()) {
    hintEl.textContent = `سيُنشر تلقائياً في ${formatted} (بتوقيت السعودية) ولن يظهر للأعضاء قبل هذا الموعد.`;
  } else {
    hintEl.textContent = `سيظهر الإعلان للأعضاء فوراً بتاريخ ${formatted}.`;
  }
}

function startCountdown(settings) {
  const wrap = document.getElementById('heroCountdownWrap');
  const grid = document.getElementById('countdownGrid');
  const statusBanner = document.getElementById('countdownStatusBanner');
  const labelEl = document.getElementById('countdownLabel');

  if (!wrap || !grid || !statusBanner) return;

  if (window.__campFallbackTimer) {
    clearInterval(window.__campFallbackTimer);
    window.__campFallbackTimer = null;
  }
  if (countdownTimerId) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }

  if (!settings.countdown_enabled) {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  setText(labelEl, settings.countdown_label || 'المتبقي على انطلاق المخيم');

  const startMs = parseSaudiTimestampMs(settings.camp_start_date);
  const endMs = parseSaudiTimestampMs(settings.camp_end_date);

  const updateTick = () => {
    const now = Date.now();
    if (Number.isNaN(startMs)) {
      grid.classList.add('hidden');
      statusBanner.classList.add('hidden');
      labelEl?.classList.add('hidden');
      return;
    }

    if (now < startMs) {
      const diff = startMs - now;
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const seconds = Math.floor((diff / 1000) % 60);

      setText('cdDays', String(days).padStart(2, '0'));
      setText('cdHours', String(hours).padStart(2, '0'));
      setText('cdMinutes', String(minutes).padStart(2, '0'));
      setText('cdSeconds', String(seconds).padStart(2, '0'));

      labelEl?.classList.remove('hidden');
      grid.classList.remove('hidden');
      statusBanner.classList.add('hidden');
    } else if (Number.isNaN(endMs) || now <= endMs) {
      labelEl?.classList.add('hidden');
      grid.classList.add('hidden');
      statusBanner.classList.remove('hidden');
      statusBanner.textContent = 'انطلق المخيم بحمد الله! أهلاً بكم في ربوع حائل';
    } else {
      labelEl?.classList.add('hidden');
      grid.classList.add('hidden');
      statusBanner.classList.remove('hidden');
      statusBanner.textContent = 'انتهى المخيم بحمد الله — نسأل الله أن يجمعنا دائماً على خير';
    }
  };

  updateTick();
  countdownTimerId = setInterval(updateTick, 1000);
}

function renderPrivatePreview(container, message) {
  if (!container) return;
  container.replaceChildren(
    el(
      'div',
      { className: 'private-preview-card' },
      el('p', { text: message }),
      el('a', {
        href: './login.html',
        className: 'btn btn-outline btn-sm',
        dataset: { openAuth: 'signin' },
        text: 'تسجيل الدخول',
      })
    )
  );
}

async function initHomePage({ settings, auth }) {
  const { logoUrl, heroBgUrl } = resolveSettingsMedia(settings);

  // تطبيق خلفية الواجهة والشعار المخصص (إن وُجد) والنصوص
  const heroSection = document.getElementById('heroSection');
  if (heroSection && heroBgUrl) {
    heroSection.style.backgroundImage = `url("${heroBgUrl.replace(/"/g, '%22')}")`;
  }

  const heroCustomLogo = document.getElementById('heroCustomLogo');
  if (heroCustomLogo) {
    if (logoUrl) {
      heroCustomLogo.src = logoUrl;
      heroCustomLogo.classList.remove('hidden');
      heroCustomLogo.setAttribute('role', 'button');
      heroCustomLogo.setAttribute('tabindex', '0');
      heroCustomLogo.setAttribute('title', 'عرض الشعار بالحجم الكامل');
      heroCustomLogo.onclick = () => openLogoLightbox(logoUrl);
      heroCustomLogo.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openLogoLightbox(logoUrl);
        }
      };
    } else {
      heroCustomLogo.classList.add('hidden');
      heroCustomLogo.onclick = null;
      heroCustomLogo.onkeydown = null;
    }
  }

  setText('heroTitleLine1', settings.site_title_line1);
  setText('heroTitleLine2', settings.site_title_line2);
  setText('heroTitleLine3', settings.site_title_line3);
  setText('welcomeTitle', settings.welcome_title);
  setText('welcomeMessage', settings.welcome_message);

  // زر موقع المخيم (Google Maps)
  const mapBtn = document.getElementById('heroMapBtn');
  if (mapBtn) {
    const validMap = safeHttpUrl(settings.map_url);
    setText('heroMapBtnText', settings.map_button_label || 'موقع المخيم');
    if (validMap) {
      mapBtn.href = validMap;
      mapBtn.classList.remove('hidden');
    } else {
      mapBtn.classList.add('hidden');
    }
  }

  startCountdown(settings);

  const activeUser = isActiveUser(auth?.profile);
  const client = getSupabase();

  const createArrowLeftIcon = () => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    ['M19 12H5', 'm12 19-7-7 7-7'].forEach((d) => {
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  };

  const createCalendarIcon = () => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '4');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '18');
    rect.setAttribute('rx', '2');
    svg.appendChild(rect);
    ['M16 2v4', 'M8 2v4', 'M3 10h18'].forEach((d) => {
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  };

  const formatSlashDate = (isoStr) => {
    const ms = parseSaudiTimestampMs(isoStr);
    if (Number.isNaN(ms)) return '—';
    const d = new Date(ms + SAUDI_UTC_OFFSET_MS);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`;
  };

  // تحميل أقسام الصفحة الرئيسية بالتوازي (الإعلانات + الأعضاء + المعرض) لتسريع العرض
  const loadHomeAnnouncements = async () => {
    const annContainer = document.getElementById('homeAnnouncementsContainer');
    if (!annContainer) return;
    if (!auth?.configured || !activeUser) {
      renderPrivatePreview(
        annContainer,
        'الفعاليات والإعلانات مخصّصة لأفراد العائلة المسجّلين.'
      );
      return;
    }
    if (!client) return;

    const { data: items, error } = await client
      .from('announcements')
      .select('id, title, content, category, priority, is_pinned, published_at, image_paths, created_at')
      .eq('is_published', true)
      .lte('published_at', new Date().toISOString())
      .order('is_pinned', { ascending: false })
      .order('published_at', { ascending: false })
      .limit(3);

    clearEl(annContainer);
    if (error || !items || items.length === 0) {
      annContainer.appendChild(
        el(
          'div',
          { className: 'private-preview-card' },
          el('p', { text: 'لا توجد فعاليات أو إعلانات منشورة حالياً.' })
        )
      );
      return;
    }

    const firstImagePaths = items
      .map((ann) => (Array.isArray(ann.image_paths) ? ann.image_paths[0] : null))
      .filter(Boolean);
    const annThumbMap = firstImagePaths.length
      ? await createSignedUrlsBatch(STORAGE_BUCKETS.ANNOUNCEMENTS, firstImagePaths)
      : new Map();

    const stack = el('div', { className: 'announcements-stack' });
    items.forEach((ann, idx) => {
      const prio = getPriorityBadgeInfo(ann.priority);
      const firstImgPath = Array.isArray(ann.image_paths) ? ann.image_paths[0] : null;
      const fallbackThumb =
        idx % 2 === 0 ? './assets/images/hail-hero.jpg' : './assets/images/hail-camp-majlis.jpg';
      const thumbSrc = (firstImgPath && annThumbMap.get(firstImgPath)) || fallbackThumb;
      const isActivity = ann.category === 'activity';
      const showBadge = ann.is_pinned || isActivity || ann.priority !== 'normal';
      const badgeText = ann.is_pinned ? 'مثبّت' : isActivity ? 'فعالية' : prio.label;

      stack.appendChild(
        el(
          'a',
          { href: './announcements.html', className: 'ann-row-card' },
          el(
            'div',
            { className: 'ann-row-main' },
            el(
              'div',
              { className: 'ann-row-thumb' },
              el('img', { src: thumbSrc, alt: ann.title, loading: 'lazy' }),
              showBadge
                ? el('span', { className: 'ann-row-thumb-badge', text: badgeText })
                : null
            ),
            el(
              'div',
              { className: 'ann-row-text' },
              el('h3', { className: 'ann-row-title', text: ann.title }),
              el('p', { className: 'ann-row-excerpt', text: ann.content })
            )
          ),
          el(
            'span',
            { className: 'ann-row-date' },
            el('span', { text: formatSlashDate(ann.published_at || ann.created_at) }),
            createCalendarIcon()
          )
        )
      );
    });
    annContainer.appendChild(stack);
  };

  const loadHomeMembers = async () => {
    const membersContainer = document.getElementById('homeMembersContainer');
    if (!membersContainer) return;
    if (!auth?.configured || !activeUser) {
      renderPrivatePreview(
        membersContainer,
        'قائمة الأعضاء مخصّصة لأفراد العائلة المسجّلين.'
      );
      return;
    }
    if (!client) return;

    const { data: members, error } = await client
      .from('profiles')
      .select('id, full_name, display_name, city, role, avatar_path, attendance_status')
      .eq('account_status', 'active')
      .order('role', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(4);

    clearEl(membersContainer);
    if (error || !members || members.length === 0) {
      membersContainer.appendChild(
        el(
          'div',
          { className: 'private-preview-card' },
          el('p', { text: 'لا يوجد أعضاء نشطون حالياً.' })
        )
      );
      return;
    }

    const avatarUrls = await createSignedUrlsBatch(
      STORAGE_BUCKETS.AVATARS,
      members.map((m) => m.avatar_path)
    );
    const grid = el('div', { className: 'home-members-grid' });
    members.forEach((member) => {
      const avatarSrc = avatarUrls.get(member.avatar_path) || DEFAULT_ASSETS.AVATAR;
      const roleLabel = member.role === 'admin' ? 'مشرف' : 'عضو';
      grid.appendChild(
        el(
          'a',
          { href: './members.html', className: 'member-photo-card' },
          el(
            'div',
            { className: 'member-photo-media' },
            el('img', {
              src: avatarSrc,
              alt: member.full_name,
              loading: 'lazy',
            })
          ),
          el(
            'div',
            { className: 'member-photo-body' },
            el(
              'div',
              { className: 'member-photo-info' },
              el('div', { className: 'member-photo-name', text: member.full_name }),
              el('div', { className: 'member-photo-role', text: roleLabel })
            ),
            el('span', { className: 'member-arrow-circle' }, createArrowLeftIcon())
          )
        )
      );
    });
    membersContainer.appendChild(grid);
  };

  const loadHomeGallery = async () => {
    const gallerySection = document.getElementById('homeGallerySection');
    const galleryContainer = document.getElementById('homeGalleryContainer');
    if (!gallerySection || !galleryContainer) return;

    if (!settings.gallery_enabled) {
      gallerySection.classList.add('hidden');
      return;
    }

    gallerySection.classList.remove('hidden');
    if (!activeUser || !client) {
      renderPrivatePreview(
        galleryContainer,
        'معرض الصور مفتوح حالياً! سجّل دخولك لمشاهدة صور وألبومات المخيم الخاصة بالعائلة.'
      );
      return;
    }

    const { data: photos, error } = await client
      .from('photos')
      .select('id, storage_path, caption, created_at')
      .order('created_at', { ascending: false })
      .limit(4);

    clearEl(galleryContainer);
    if (error || !photos || photos.length === 0) {
      galleryContainer.appendChild(
        el(
          'div',
          { className: 'state-box' },
          el('h3', { text: 'المعرض مفتوح بانتظار أولى الذكريات' }),
          el('p', { text: 'بإمكان أفراد العائلة رفع صور المخيم في صفحة معرض الصور.' }),
          el(
            'div',
            { className: 'state-box-actions' },
            el('a', { href: './gallery.html', className: 'btn btn-primary', text: 'الانتقال إلى المعرض' })
          )
        )
      );
      return;
    }

    const signedMap = await createSignedUrlsBatch(
      STORAGE_BUCKETS.GALLERY,
      photos.map((p) => p.storage_path)
    );
    const grid = el('div', { className: 'home-gallery-grid' });
    photos.forEach((photo) => {
      const imgSrc = signedMap.get(photo.storage_path) || DEFAULT_ASSETS.PHOTO;
      grid.appendChild(
        el(
          'a',
          { href: './gallery.html', className: 'home-gallery-tile' },
          el('img', {
            src: imgSrc,
            alt: photo.caption || 'صورة من ذكريات المخيم',
            loading: 'lazy',
          })
        )
      );
    });
    galleryContainer.appendChild(grid);
  };

  await Promise.all([loadHomeAnnouncements(), loadHomeMembers(), loadHomeGallery()]);
}

// الإقلاع التلقائي لصفحتي index.html و login.html عند استيراد main.js مباشرة
document.addEventListener('DOMContentLoaded', async () => {
  const page = document.body.dataset.page;
  if (page === 'home') {
    const context = await bootstrapApp();
    await initHomePage(context);
  } else if (page === 'login') {
    const context = await bootstrapApp();
    initLoginPage({ showToast, auth: context.auth });
  }
});

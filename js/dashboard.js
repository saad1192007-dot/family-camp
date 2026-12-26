import { APP_LIMITS, DEFAULT_ASSETS, IMAGE_LIMITS, STORAGE_BUCKETS } from './config.js';
import {
  getSupabase,
  createSignedUrlsBatch,
  invalidateSignedUrlCache,
  translateError,
} from './supabase.js';
import { enforcePageAccess } from './permissions.js';
import {
  bootstrapApp,
  clearEl,
  closeModal,
  compressImageFile,
  confirmDialog,
  createFacePortraitCropper,
  el,
  formatArabicDate,
  formatFileSize,
  fromSaudiDateTimeInput,
  getAccountStatusBadgeInfo,
  getAnnouncementCategoryInfo,
  getAnnouncementPublishState,
  getAttendanceBadgeInfo,
  getFutureSaudiDateTimeInput,
  getPriorityBadgeInfo,
  loadSiteSettings,
  onAuthStateRefresh,
  openModal,
  parseSaudiTimestampMs,
  renderFooter,
  renderNavbar,
  resolveSettingsMedia,
  safeHttpUrl,
  setText,
  showToast,
  toSaudiDateTimeInput,
  updateAnnouncementScheduleHint,
} from './main.js';

let currentAuth = null;
let currentSettings = null;
let allMembers = [];
let memberAvatarMap = new Map();
let dashMemberFaceCropper = null;
let allAnnouncements = [];
let dashAnnImageMap = new Map();
let dashAnnExistingPaths = [];
let dashAnnRemovedPaths = [];
let dashAnnPendingImages = [];
let allAlbums = [];
let albumCoverMap = new Map();
let totalPhotosCount = 0;

let memberStatusFilter = 'all';
let memberSearch = '';

let pendingLogoUpload = null;
let pendingHeroUpload = null;
let resetLogoRequested = false;
let resetHeroRequested = false;
let pendingAlbumCoverUpload = null;

function updateGalleryStatusIndicators(enabled) {
  const headerBadge = document.getElementById('dashHeaderGalleryBadge');
  if (headerBadge) {
    headerBadge.className = enabled ? 'badge badge-success' : 'badge badge-danger';
    headerBadge.textContent = enabled ? 'المعرض: مفتوح للأعضاء' : 'المعرض: مغلق على الأعضاء';
  }
  const quickToggle = document.getElementById('dashGalleryQuickToggle');
  if (quickToggle) quickToggle.checked = Boolean(enabled);

  const quickLabel = document.getElementById('dashGalleryQuickLabel');
  if (quickLabel) {
    quickLabel.textContent = enabled
      ? 'المعرض مفتوح حالياً: يمكن للأعضاء النشطين مشاهدة ورفع الصور في الألبومات المرئية.'
      : 'المعرض مغلق حالياً: تمنع سياسات قاعدة البيانات والتخزين الأعضاء العاديين من الوصول للصور والألبومات.';
  }

  const formToggle = document.getElementById('setGalleryEnabled');
  if (formToggle) formToggle.checked = Boolean(enabled);
}

// ============================================================================
// التبويب 1: إعدادات الموقع والمعاينة المباشرة (Live Preview)
// ============================================================================

function updateLivePreview() {
  const { logoUrl, heroBgUrl } = resolveSettingsMedia(currentSettings);
  const effectiveLogo = pendingLogoUpload?.previewUrl || (resetLogoRequested ? DEFAULT_ASSETS.LOGO : logoUrl);
  const effectiveHero = pendingHeroUpload?.previewUrl || (resetHeroRequested ? DEFAULT_ASSETS.HERO_BG : heroBgUrl);

  const previewHeroBox = document.getElementById('previewHeroBox');
  if (previewHeroBox) {
    previewHeroBox.style.backgroundImage = `url("${effectiveHero.replace(/"/g, '%22')}")`;
  }
  const previewLogoImg = document.getElementById('previewLogoImg');
  if (previewLogoImg) {
    if (effectiveLogo) {
      previewLogoImg.src = effectiveLogo;
      previewLogoImg.classList.remove('hidden');
    } else {
      previewLogoImg.classList.add('hidden');
    }
  }

  setText('previewTitleLine1', document.getElementById('setTitleLine1')?.value || '');
  setText('previewTitleLine2', document.getElementById('setTitleLine2')?.value || '');
  setText('previewTitleLine3', document.getElementById('setTitleLine3')?.value || '');
  setText('previewWelcomeTitle', document.getElementById('setWelcomeTitle')?.value || '');
  setText('previewWelcomeMsg', document.getElementById('setWelcomeMessage')?.value || '');
  setText('previewMapBtn', document.getElementById('setMapBtnLabel')?.value || 'موقع المخيم');
  setText('previewFooterNote', document.getElementById('setFooterNote')?.value || '');

  const countdownEnabled = document.getElementById('setCountdownEnabled')?.checked;
  const cdBadge = document.getElementById('previewCountdownBadge');
  if (cdBadge) {
    cdBadge.classList.toggle('hidden', !countdownEnabled);
    cdBadge.textContent = document.getElementById('setCountdownLabel')?.value || 'العد التنازلي';
  }

  const galleryOn = document.getElementById('setGalleryEnabled')?.checked;
  const previewGalleryBadge = document.getElementById('previewGalleryStateBadge');
  if (previewGalleryBadge) {
    previewGalleryBadge.className = galleryOn ? 'badge badge-success' : 'badge badge-danger';
    previewGalleryBadge.textContent = galleryOn ? 'المعرض مفتوح' : 'المعرض مغلق';
  }
}

function hydrateSettingsForm(s) {
  document.getElementById('setTitleLine1').value = s.site_title_line1 || '';
  document.getElementById('setTitleLine2').value = s.site_title_line2 || '';
  document.getElementById('setTitleLine3').value = s.site_title_line3 || '';
  document.getElementById('setLocationName').value = s.location_name || '';
  document.getElementById('setWelcomeTitle').value = s.welcome_title || '';
  document.getElementById('setWelcomeMessage').value = s.welcome_message || '';
  document.getElementById('setCampStart').value = toSaudiDateTimeInput(s.camp_start_date);
  document.getElementById('setCampEnd').value = toSaudiDateTimeInput(s.camp_end_date);
  document.getElementById('setCountdownLabel').value = s.countdown_label || '';
  document.getElementById('setCountdownEnabled').checked = Boolean(s.countdown_enabled);
  document.getElementById('setMapUrl').value = s.map_url || '';
  document.getElementById('setMapBtnLabel').value = s.map_button_label || '';
  document.getElementById('setFooterNote').value = s.footer_note || '';
  document.getElementById('setGalleryEnabled').checked = Boolean(s.gallery_enabled);

  updateGalleryStatusIndicators(s.gallery_enabled);
  updateLivePreview();
}

function setupSettingsTab() {
  const form = document.getElementById('siteSettingsForm');
  const logoInput = document.getElementById('setLogoInput');
  const heroInput = document.getElementById('setHeroBgInput');

  form?.querySelectorAll('input, textarea').forEach((field) => {
    field.addEventListener('input', updateLivePreview);
    field.addEventListener('change', updateLivePreview);
  });

  logoInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (pendingLogoUpload?.previewUrl) URL.revokeObjectURL(pendingLogoUpload.previewUrl);
    pendingLogoUpload = null;
    if (!file) {
      updateLivePreview();
      return;
    }
    try {
      pendingLogoUpload = await compressImageFile(file, {
        maxDimension: 512,
        maxOutputBytes: 2 * 1024 * 1024,
        quality: 0.88,
      });
      resetLogoRequested = false;
      setText(
        'setLogoInfo',
        `تم تجهيز الشعار (${formatFileSize(pendingLogoUpload.originalSize)} ← ${formatFileSize(pendingLogoUpload.compressedSize)})`
      );
      updateLivePreview();
    } catch (err) {
      logoInput.value = '';
      showToast(err.message, 'error');
    }
  });

  heroInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (pendingHeroUpload?.previewUrl) URL.revokeObjectURL(pendingHeroUpload.previewUrl);
    pendingHeroUpload = null;
    if (!file) {
      updateLivePreview();
      return;
    }
    try {
      pendingHeroUpload = await compressImageFile(file, {
        maxDimension: IMAGE_LIMITS.HERO_MAX_DIM,
        maxOutputBytes: IMAGE_LIMITS.MAX_PHOTO_UPLOAD_BYTES,
        quality: 0.82,
      });
      resetHeroRequested = false;
      setText(
        'setHeroBgInfo',
        `تم تجهيز الخلفية (${formatFileSize(pendingHeroUpload.originalSize)} ← ${formatFileSize(pendingHeroUpload.compressedSize)})`
      );
      updateLivePreview();
    } catch (err) {
      heroInput.value = '';
      showToast(err.message, 'error');
    }
  });

  document.getElementById('resetLogoBtn')?.addEventListener('click', () => {
    if (pendingLogoUpload?.previewUrl) URL.revokeObjectURL(pendingLogoUpload.previewUrl);
    pendingLogoUpload = null;
    if (logoInput) logoInput.value = '';
    resetLogoRequested = true;
    setText('setLogoInfo', 'سيتم استعادة الشعار الافتراضي عند الحفظ.');
    updateLivePreview();
  });

  document.getElementById('resetHeroBgBtn')?.addEventListener('click', () => {
    if (pendingHeroUpload?.previewUrl) URL.revokeObjectURL(pendingHeroUpload.previewUrl);
    pendingHeroUpload = null;
    if (heroInput) heroInput.value = '';
    resetHeroRequested = true;
    setText('setHeroBgInfo', 'سيتم استعادة خلفية حائل الافتراضية عند الحفظ.');
    updateLivePreview();
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client) return;

    const saveBtn = document.getElementById('saveSettingsBtn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'جارٍ حفظ الإعدادات...';

    try {
      const campStartIso = fromSaudiDateTimeInput(document.getElementById('setCampStart').value);
      const campEndIso = fromSaudiDateTimeInput(document.getElementById('setCampEnd').value);
      const startMs = parseSaudiTimestampMs(campStartIso);
      const endMs = parseSaudiTimestampMs(campEndIso);
      if (!campStartIso || !campEndIso || Number.isNaN(startMs) || Number.isNaN(endMs)) {
        throw new Error('يرجى إدخال تاريخ بداية ونهاية المخيم بشكل صحيح.');
      }
      if (endMs < startMs) {
        throw new Error('تاريخ نهاية المخيم يجب أن يكون بعد تاريخ البداية.');
      }

      const rawMapUrl = document.getElementById('setMapUrl').value.trim();
      const validatedMapUrl = rawMapUrl ? safeHttpUrl(rawMapUrl) : '';
      if (rawMapUrl && !validatedMapUrl) {
        throw new Error('رابط موقع المخيم غير صالح — يجب أن يبدأ بـ https:// أو http://.');
      }

      let logoPath = resetLogoRequested ? null : currentSettings.logo_path;
      let heroPath = resetHeroRequested ? null : currentSettings.hero_bg_path;

      if (pendingLogoUpload) {
        const path = `branding/logo-${Date.now()}.${pendingLogoUpload.ext}`;
        const { error: upErr } = await client.storage
          .from(STORAGE_BUCKETS.SITE_ASSETS)
          .upload(path, pendingLogoUpload.file, {
            contentType: pendingLogoUpload.mimeType,
            upsert: false,
          });
        if (upErr) throw upErr;
        logoPath = path;
      }

      if (pendingHeroUpload) {
        const path = `branding/hero-${Date.now()}.${pendingHeroUpload.ext}`;
        const { error: upErr } = await client.storage
          .from(STORAGE_BUCKETS.SITE_ASSETS)
          .upload(path, pendingHeroUpload.file, {
            contentType: pendingHeroUpload.mimeType,
            upsert: false,
          });
        if (upErr) throw upErr;
        heroPath = path;
      }

      const payload = {
        site_title_line1: document.getElementById('setTitleLine1').value.trim(),
        site_title_line2: document.getElementById('setTitleLine2').value.trim(),
        site_title_line3: document.getElementById('setTitleLine3').value.trim(),
        location_name: document.getElementById('setLocationName').value.trim(),
        welcome_title: document.getElementById('setWelcomeTitle').value.trim(),
        welcome_message: document.getElementById('setWelcomeMessage').value.trim(),
        camp_start_date: campStartIso,
        camp_end_date: campEndIso,
        countdown_label: document.getElementById('setCountdownLabel').value.trim(),
        countdown_enabled: document.getElementById('setCountdownEnabled').checked,
        map_url: validatedMapUrl,
        map_button_label: document.getElementById('setMapBtnLabel').value.trim(),
        footer_note: document.getElementById('setFooterNote').value.trim(),
        gallery_enabled: document.getElementById('setGalleryEnabled').checked,
        logo_path: logoPath,
        hero_bg_path: heroPath,
        updated_by: currentAuth.user.id,
      };

      const { error } = await client.from('site_settings').update(payload).eq('id', 1);
      if (error) throw error;

      if (pendingLogoUpload?.previewUrl) URL.revokeObjectURL(pendingLogoUpload.previewUrl);
      if (pendingHeroUpload?.previewUrl) URL.revokeObjectURL(pendingHeroUpload.previewUrl);
      pendingLogoUpload = null;
      pendingHeroUpload = null;
      resetLogoRequested = false;
      resetHeroRequested = false;
      if (logoInput) logoInput.value = '';
      if (heroInput) heroInput.value = '';

      currentSettings = await loadSiteSettings(true);
      hydrateSettingsForm(currentSettings);
      renderNavbar({ settings: currentSettings, auth: currentAuth });
      renderFooter({ settings: currentSettings, auth: currentAuth });
      await loadAuditLogs();
      showToast('تم حفظ إعدادات الموقع بنجاح!', 'success');
    } catch (err) {
      showToast(translateError(err), 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'حفظ جميع الإعدادات';
    }
  });
}

// ============================================================================
// التبويب 2: إدارة الأعضاء (مع حماية آخر مشرف نشط)
// ============================================================================

function renderAdminMembers() {
  const tbody = document.getElementById('adminMembersTableBody');
  if (!tbody) return;

  const activeCount = allMembers.filter((m) => m.account_status === 'active').length;
  const pendingCount = allMembers.filter((m) => m.account_status === 'pending').length;
  const activeAdminsCount = allMembers.filter(
    (m) => m.role === 'admin' && m.account_status === 'active'
  ).length;

  setText('dashKpiActiveMembers', `${activeCount} / ${currentSettings?.max_members || 40}`);
  setText('dashKpiPendingMembers', String(pendingCount));

  const q = memberSearch.trim().toLowerCase();
  const filtered = allMembers.filter((m) => {
    if (memberStatusFilter !== 'all' && m.account_status !== memberStatusFilter) return false;
    if (!q) return true;
    return [m.full_name, m.display_name, m.email, m.city, m.phone]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  clearEl(tbody);

  if (filtered.length === 0) {
    tbody.appendChild(
      el('tr', {}, el('td', { colspan: '6', style: 'text-align: center;', text: 'لا توجد حسابات مطابقة.' }))
    );
    return;
  }

  filtered.forEach((member) => {
    const st = getAccountStatusBadgeInfo(member.account_status);
    const att = getAttendanceBadgeInfo(member.attendance_status);
    const isLastActiveAdmin =
      member.role === 'admin' && member.account_status === 'active' && activeAdminsCount <= 1;

    const actions = el('div', { className: 'table-actions' });

    actions.appendChild(
      el('button', {
        type: 'button',
        className: 'btn btn-outline btn-sm',
        text: 'الاسم والصورة',
        onClick: () => openDashMemberModal(member),
      })
    );

    if (member.account_status !== 'active') {
      actions.appendChild(
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          text: 'تفعيل الحساب',
          onClick: () => updateMemberSecurity(member, { account_status: 'active' }, 'تفعيل حساب العضو'),
        })
      );
    } else if (!isLastActiveAdmin) {
      actions.appendChild(
        el('button', {
          type: 'button',
          className: 'btn btn-outline btn-sm',
          text: 'إيقاف',
          onClick: () =>
            updateMemberSecurity(member, { account_status: 'suspended' }, 'إيقاف حساب العضو', true),
        })
      );
    }

    if (member.account_status === 'active') {
      if (member.role === 'member') {
        actions.appendChild(
          el('button', {
            type: 'button',
            className: 'btn btn-gold btn-sm',
            text: 'ترقية لمشرف',
            onClick: () => updateMemberSecurity(member, { role: 'admin' }, 'ترقية العضو إلى مشرف'),
          })
        );
      } else if (!isLastActiveAdmin) {
        actions.appendChild(
          el('button', {
            type: 'button',
            className: 'btn btn-ghost btn-sm',
            text: 'سحب الإشراف',
            onClick: () =>
              updateMemberSecurity(member, { role: 'member' }, 'سحب صلاحية الإشراف', true),
          })
        );
      }
    }

    if (isLastActiveAdmin) {
      actions.appendChild(el('span', { className: 'badge badge-gold', text: 'آخر مشرف نشط (محمي)' }));
    } else if (member.id !== currentAuth.user.id) {
      actions.appendChild(
        el('button', {
          type: 'button',
          className: 'btn btn-danger btn-sm',
          text: 'حذف الملف',
          onClick: () => deleteMemberProfile(member),
        })
      );
    }

    tbody.appendChild(
      el(
        'tr',
        {},
        el(
          'td',
          {},
          el('div', { style: 'font-weight: 700;', text: member.full_name }),
          el('div', {
            style: 'font-size: 0.8rem; color: var(--color-text-muted);',
            text: [member.display_name, member.city].filter(Boolean).join(' • ') || '—',
          })
        ),
        el(
          'td',
          {},
          el('div', { text: member.email }),
          el('div', { style: 'font-size: 0.8rem; color: var(--color-text-muted);', text: member.phone || '—' })
        ),
        el(
          'td',
          {},
          el('span', {
            className: member.role === 'admin' ? 'badge badge-dark' : 'badge badge-neutral',
            text: member.role === 'admin' ? 'مشرف' : 'عضو',
          })
        ),
        el('td', {}, el('span', { className: st.className, text: st.label })),
        el('td', {}, el('span', { className: att.className, text: att.label })),
        el('td', {}, actions)
      )
    );
  });
}

async function updateMemberSecurity(member, changes, actionTitle, danger = false) {
  const ok = await confirmDialog({
    title: actionTitle,
    message: `هل أنت متأكد من تطبيق "${actionTitle}" على الحساب "${member.full_name}"؟`,
    confirmText: 'تأكيد',
    danger,
  });
  if (!ok) return;

  const client = getSupabase();
  if (!client) return;

  const { error } = await client.from('profiles').update(changes).eq('id', member.id);
  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  showToast('تم تحديث صلاحيات/حالة الحساب بنجاح', 'success');
  await Promise.all([loadAdminMembers(), loadAuditLogs()]);
}

async function deleteMemberProfile(member) {
  const ok = await confirmDialog({
    title: 'حذف ملف العضو',
    message: `سيتم حذف ملف "${member.full_name}" من جدول الأعضاء. هل ترغب بالمتابعة؟ (يُفضّل الإيقاف المؤقت للحفاظ على السجل).`,
    confirmText: 'نعم، احذف الملف',
    danger: true,
  });
  if (!ok) return;

  const client = getSupabase();
  if (!client) return;

  const { error } = await client.from('profiles').delete().eq('id', member.id);
  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  showToast('تم حذف ملف العضو', 'success');
  await Promise.all([loadAdminMembers(), loadAuditLogs()]);
}

async function loadAdminMembers() {
  const client = getSupabase();
  if (!client) return;

  const { data, error } = await client
    .from('profiles')
    .select('*')
    .order('account_status', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    showToast(translateError(error), 'error');
    return;
  }
  allMembers = data || [];
  memberAvatarMap = await createSignedUrlsBatch(
    STORAGE_BUCKETS.AVATARS,
    allMembers.map((m) => m.avatar_path)
  );
  renderAdminMembers();
}

function openDashMemberModal(member) {
  if (!member) return;
  document.getElementById('dashMemberEditId').value = member.id;
  document.getElementById('dashMemberEditName').value = member.full_name || '';
  document.getElementById('dashMemberEditDisplayName').value = member.display_name || '';
  const input = document.getElementById('dashMemberAvatarInput');
  if (input) input.value = '';
  setText('dashMemberAvatarInfo', 'اختر صورة الشخص وحرّكها داخل الإطار البيضاوي لضبط الوجه فقط.');
  dashMemberFaceCropper?.loadExistingUrl(
    memberAvatarMap.get(member.avatar_path) || DEFAULT_ASSETS.AVATAR
  );
  openModal(document.getElementById('dashMemberModal'));
}

function setupDashMemberModal() {
  const modal = document.getElementById('dashMemberModal');
  const avatarInput = document.getElementById('dashMemberAvatarInput');
  const infoEl = document.getElementById('dashMemberAvatarInfo');

  dashMemberFaceCropper = createFacePortraitCropper({
    stageEl: document.getElementById('dashMemberFaceStage'),
    canvasEl: document.getElementById('dashMemberFaceCanvas'),
    zoomInputEl: document.getElementById('dashMemberFaceZoom'),
    infoEl,
  });

  const close = () => {
    dashMemberFaceCropper?.reset();
    if (avatarInput) avatarInput.value = '';
    closeModal(modal);
  };

  document.getElementById('closeDashMemberModal')?.addEventListener('click', close);
  document.getElementById('cancelDashMemberBtn')?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  avatarInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await dashMemberFaceCropper.loadFile(file);
    } catch (err) {
      avatarInput.value = '';
      showToast(err.message, 'error');
    }
  });

  document.getElementById('dashMemberForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client) return;

    const btn = document.getElementById('saveDashMemberBtn');
    btn.disabled = true;
    btn.textContent = 'جارٍ الحفظ...';

    try {
      const memberId = document.getElementById('dashMemberEditId').value.trim();
      const existing = allMembers.find((m) => m.id === memberId);
      const fullName = document.getElementById('dashMemberEditName').value.trim();
      const displayName = document.getElementById('dashMemberEditDisplayName').value.trim() || null;

      if (fullName.length < 2) {
        throw new Error('يرجى إدخال الاسم الكامل (حرفين على الأقل).');
      }

      const oldPath = existing?.avatar_path || null;
      let newPath = oldPath;
      let uploadedNew = false;

      if (dashMemberFaceCropper?.hasPendingFile()) {
        const exported = await dashMemberFaceCropper.exportPortrait({
          outputSize: IMAGE_LIMITS.AVATAR_MAX_DIM,
          maxOutputBytes: IMAGE_LIMITS.MAX_AVATAR_UPLOAD_BYTES,
        });
        if (exported) {
          const storagePath = `${memberId}/avatar-${Date.now()}.${exported.ext}`;
          const { error: upErr } = await client.storage
            .from(STORAGE_BUCKETS.AVATARS)
            .upload(storagePath, exported.file, {
              contentType: exported.mimeType,
              upsert: false,
            });
          if (upErr) throw upErr;
          newPath = storagePath;
          uploadedNew = true;
        }
      }

      const { error } = await client
        .from('profiles')
        .update({
          full_name: fullName,
          display_name: displayName,
          avatar_path: newPath,
        })
        .eq('id', memberId);

      if (error) {
        if (uploadedNew && newPath && newPath !== oldPath) {
          await client.storage.from(STORAGE_BUCKETS.AVATARS).remove([newPath]);
        }
        throw error;
      }

      if (uploadedNew && oldPath && oldPath !== newPath) {
        await client.storage.from(STORAGE_BUCKETS.AVATARS).remove([oldPath]);
        invalidateSignedUrlCache(STORAGE_BUCKETS.AVATARS, oldPath);
      }

      showToast('تم تحديث اسم وصورة العضو بنجاح', 'success');
      close();
      await loadAdminMembers();
    } catch (err) {
      showToast(translateError(err), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'حفظ التغييرات';
    }
  });
}

// ============================================================================
// التبويب 3: إدارة الإعلانات (مع الجدولة الزمنية والصور المرفقة)
// ============================================================================

function clearDashAnnPendingImages() {
  dashAnnPendingImages.forEach((img) => {
    if (img?.previewUrl) URL.revokeObjectURL(img.previewUrl);
  });
  dashAnnPendingImages = [];
}

function renderDashAnnUploadPreviews() {
  const grid = document.getElementById('dashAnnImagesPreview');
  if (!grid) return;
  clearEl(grid);

  const total = dashAnnExistingPaths.length + dashAnnPendingImages.length;
  const maxImages = APP_LIMITS.MAX_ANNOUNCEMENT_IMAGES;
  grid.classList.toggle('hidden', total === 0);
  setText(
    'dashAnnImagesInfo',
    total === 0
      ? 'تُضغط الصور تلقائياً وتُحفظ بشكل خاص لأفراد العائلة فقط.'
      : `تم تحديد ${total} من أصل ${maxImages} صور مرفقة.`
  );

  dashAnnExistingPaths.forEach((path, idx) => {
    const src = dashAnnImageMap.get(path) || DEFAULT_ASSETS.PHOTO;
    grid.appendChild(
      el(
        'div',
        { className: 'ann-upload-thumb' },
        el('img', { src, alt: `صورة مرفقة ${idx + 1}` }),
        el('button', {
          type: 'button',
          className: 'ann-upload-remove',
          'aria-label': 'إزالة الصورة',
          text: '×',
          onClick: () => {
            dashAnnExistingPaths.splice(idx, 1);
            dashAnnRemovedPaths.push(path);
            renderDashAnnUploadPreviews();
          },
        })
      )
    );
  });

  dashAnnPendingImages.forEach((imgObj, idx) => {
    grid.appendChild(
      el(
        'div',
        { className: 'ann-upload-thumb' },
        el('img', { src: imgObj.previewUrl, alt: `صورة جديدة ${idx + 1}` }),
        el('button', {
          type: 'button',
          className: 'ann-upload-remove',
          'aria-label': 'إزالة الصورة',
          text: '×',
          onClick: () => {
            if (imgObj.previewUrl) URL.revokeObjectURL(imgObj.previewUrl);
            dashAnnPendingImages.splice(idx, 1);
            renderDashAnnUploadPreviews();
          },
        })
      )
    );
  });
}

function renderAdminAnnouncements() {
  const tbody = document.getElementById('adminAnnouncementsTableBody');
  if (!tbody) return;
  setText('dashKpiAnnouncements', String(allAnnouncements.length));

  clearEl(tbody);
  if (allAnnouncements.length === 0) {
    tbody.appendChild(
      el('tr', {}, el('td', { colspan: '5', style: 'text-align: center;', text: 'لا توجد إعلانات بعد.' }))
    );
    return;
  }

  allAnnouncements.forEach((ann) => {
    const catInfo = getAnnouncementCategoryInfo(ann.category);
    const prio = getPriorityBadgeInfo(ann.priority);
    const pubState = getAnnouncementPublishState(ann);
    const imgCount = Array.isArray(ann.image_paths) ? ann.image_paths.filter(Boolean).length : 0;
    const statusBadge =
      pubState === 'scheduled'
        ? { className: 'badge badge-scheduled', label: 'مجدول' }
        : pubState === 'published'
          ? { className: 'badge badge-success', label: 'منشور' }
          : { className: 'badge badge-neutral', label: 'مسودة' };

    tbody.appendChild(
      el(
        'tr',
        {},
        el(
          'td',
          {},
          el('div', { style: 'font-weight: 700;', text: ann.title }),
          el(
            'div',
            { style: 'display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.25rem;' },
            ann.is_pinned ? el('span', { className: 'badge badge-dark', text: 'مثبّت' }) : null,
            imgCount > 0
              ? el('span', { className: 'badge badge-gold', text: `صور: ${imgCount}` })
              : null
          )
        ),
        el(
          'td',
          {},
          el(
            'div',
            { style: 'display: flex; flex-wrap: wrap; gap: 0.35rem;' },
            el('span', { className: catInfo.className, text: catInfo.label }),
            ann.priority !== 'normal'
              ? el('span', { className: prio.className, text: prio.label })
              : null
          )
        ),
        el('td', {}, el('span', { className: statusBadge.className, text: statusBadge.label })),
        el('td', { text: formatArabicDate(ann.published_at || ann.created_at, true) }),
        el(
          'td',
          {},
          el(
            'div',
            { className: 'table-actions' },
            pubState === 'scheduled'
              ? el('button', {
                  type: 'button',
                  className: 'btn btn-primary btn-sm',
                  text: 'نشر الآن',
                  onClick: () => publishDashAnnNow(ann),
                })
              : null,
            el('button', {
              type: 'button',
              className: 'btn btn-outline btn-sm',
              text: 'تعديل',
              onClick: () => openDashAnnModal(ann),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              text: 'حذف',
              onClick: () => deleteDashAnn(ann),
            })
          )
        )
      )
    );
  });
}

async function loadAdminAnnouncements() {
  const client = getSupabase();
  if (!client) return;
  const { data, error } = await client
    .from('announcements')
    .select('*')
    .order('is_pinned', { ascending: false })
    .order('published_at', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) {
    showToast(translateError(error), 'error');
    return;
  }
  allAnnouncements = data || [];
  const allPaths = allAnnouncements.flatMap((a) =>
    Array.isArray(a.image_paths) ? a.image_paths : []
  );
  dashAnnImageMap = allPaths.length
    ? await createSignedUrlsBatch(STORAGE_BUCKETS.ANNOUNCEMENTS, allPaths)
    : new Map();
  renderAdminAnnouncements();
}

function openDashAnnModal(ann = null) {
  clearDashAnnPendingImages();
  dashAnnExistingPaths = Array.isArray(ann?.image_paths) ? [...ann.image_paths] : [];
  dashAnnRemovedPaths = [];

  setText('dashAnnModalTitle', ann ? 'تعديل الإعلان' : 'إعلان أو فعالية جديدة');
  document.getElementById('dashAnnId').value = ann?.id || '';
  document.getElementById('dashAnnTitle').value = ann?.title || '';
  document.getElementById('dashAnnCategory').value = ann?.category === 'activity' ? 'activity' : 'general';
  document.getElementById('dashAnnPriority').value = ann?.priority || 'normal';
  document.getElementById('dashAnnContent').value = ann?.content || '';
  document.getElementById('dashAnnPinned').checked = Boolean(ann?.is_pinned);
  document.getElementById('dashAnnPublished').checked = ann ? Boolean(ann.is_published) : true;

  const schedInput = document.getElementById('dashAnnScheduledAt');
  if (schedInput) {
    schedInput.value = ann?.published_at ? toSaudiDateTimeInput(ann.published_at) : '';
  }
  updateAnnouncementScheduleHint(schedInput, document.getElementById('dashAnnScheduleHint'));

  const imgInput = document.getElementById('dashAnnImagesInput');
  if (imgInput) imgInput.value = '';
  renderDashAnnUploadPreviews();

  openModal(document.getElementById('dashAnnModal'));
}

async function publishDashAnnNow(ann) {
  const client = getSupabase();
  if (!client) return;
  const { error } = await client
    .from('announcements')
    .update({ is_published: true, published_at: new Date().toISOString() })
    .eq('id', ann.id);
  if (error) {
    showToast(translateError(error), 'error');
    return;
  }
  showToast('تم نشر الإعلان فوراً للأعضاء', 'success');
  await Promise.all([loadAdminAnnouncements(), loadAuditLogs()]);
}

async function deleteDashAnn(ann) {
  const ok = await confirmDialog({
    title: 'حذف الإعلان',
    message: `هل تريد حذف الإعلان "${ann.title}" نهائياً؟`,
    confirmText: 'حذف',
    danger: true,
  });
  if (!ok) return;

  const client = getSupabase();
  const pathsToDelete = Array.isArray(ann.image_paths) ? ann.image_paths.filter(Boolean) : [];
  const { error } = await client.from('announcements').delete().eq('id', ann.id);
  if (error) {
    showToast(translateError(error), 'error');
    return;
  }
  if (pathsToDelete.length > 0) {
    await client.storage.from(STORAGE_BUCKETS.ANNOUNCEMENTS).remove(pathsToDelete);
    pathsToDelete.forEach((p) => invalidateSignedUrlCache(STORAGE_BUCKETS.ANNOUNCEMENTS, p));
  }
  showToast('تم حذف الإعلان', 'success');
  await Promise.all([loadAdminAnnouncements(), loadAuditLogs()]);
}

function setupDashAnnModal() {
  const modal = document.getElementById('dashAnnModal');
  const schedInput = document.getElementById('dashAnnScheduledAt');
  const schedHint = document.getElementById('dashAnnScheduleHint');
  const imgInput = document.getElementById('dashAnnImagesInput');

  const close = () => {
    clearDashAnnPendingImages();
    closeModal(modal);
  };

  document.getElementById('dashNewAnnBtn')?.addEventListener('click', () => openDashAnnModal(null));
  document.getElementById('closeDashAnnModal')?.addEventListener('click', close);
  document.getElementById('cancelDashAnnBtn')?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  schedInput?.addEventListener('input', () => {
    updateAnnouncementScheduleHint(schedInput, schedHint);
  });

  document.querySelectorAll('[data-dash-ann-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.dashAnnSchedule;
      if (schedInput) {
        schedInput.value = val === 'now' ? '' : getFutureSaudiDateTimeInput(Number(val));
        updateAnnouncementScheduleHint(schedInput, schedHint);
      }
    });
  });

  imgInput?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    imgInput.value = '';
    if (!files.length) return;

    const maxImages = APP_LIMITS.MAX_ANNOUNCEMENT_IMAGES;
    const remaining = maxImages - (dashAnnExistingPaths.length + dashAnnPendingImages.length);
    if (remaining <= 0) {
      showToast(`الحد الأقصى للصور في الإعلان الواحد هو ${maxImages} صور.`, 'warning');
      return;
    }

    const toProcess = files.slice(0, remaining);
    if (files.length > remaining) {
      showToast(`سيتم إضافة ${remaining} صورة فقط للالتزام بالحد الأقصى (${maxImages} صور).`, 'warning');
    }

    for (const file of toProcess) {
      try {
        const compressed = await compressImageFile(file, {
          maxDimension: IMAGE_LIMITS.PHOTO_MAX_DIM,
          maxOutputBytes: IMAGE_LIMITS.MAX_PHOTO_UPLOAD_BYTES,
          quality: 0.82,
        });
        dashAnnPendingImages.push(compressed);
      } catch (err) {
        showToast(`${file.name}: ${err.message}`, 'error');
      }
    }

    renderDashAnnUploadPreviews();
  });

  document.getElementById('dashAnnForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client) return;

    const btn = document.getElementById('saveDashAnnBtn');
    btn.disabled = true;
    btn.textContent = 'جارٍ الحفظ...';

    const uploadedPaths = [];
    try {
      const id = document.getElementById('dashAnnId').value.trim();
      const title = document.getElementById('dashAnnTitle').value.trim();
      const content = document.getElementById('dashAnnContent').value.trim();
      if (title.length < 2 || content.length < 2) {
        throw new Error('يرجى تعبئة العنوان ومحتوى الإعلان بشكل كامل.');
      }

      const rawSchedule = schedInput?.value?.trim() || '';
      let publishedAtIso = null;
      if (rawSchedule) {
        publishedAtIso = fromSaudiDateTimeInput(rawSchedule);
        if (!publishedAtIso) {
          throw new Error('يرجى اختيار تاريخ ووقت جدولة صحيحين.');
        }
      } else {
        publishedAtIso = new Date().toISOString();
      }

      if (dashAnnPendingImages.length > 0) {
        const uploadResults = await Promise.all(
          dashAnnPendingImages.map(async (img, i) => {
            const rand = Math.random().toString(36).slice(2, 8);
            const path = `ann-${Date.now()}-${i}-${rand}.${img.ext}`;
            const { error: upErr } = await client.storage
              .from(STORAGE_BUCKETS.ANNOUNCEMENTS)
              .upload(path, img.file, {
                contentType: img.mimeType,
                upsert: false,
              });
            if (upErr) throw upErr;
            return path;
          })
        );
        uploadedPaths.push(...uploadResults);
      }

      const payload = {
        title,
        category: document.getElementById('dashAnnCategory').value === 'activity' ? 'activity' : 'general',
        priority: document.getElementById('dashAnnPriority').value,
        content,
        is_pinned: document.getElementById('dashAnnPinned').checked,
        is_published: document.getElementById('dashAnnPublished').checked,
        published_at: publishedAtIso,
        image_paths: [...dashAnnExistingPaths, ...uploadedPaths],
      };

      if (id) {
        const { error } = await client.from('announcements').update(payload).eq('id', id);
        if (error) throw error;
      } else {
        const { error } = await client
          .from('announcements')
          .insert({ ...payload, author_id: currentAuth.user.id });
        if (error) throw error;
      }

      if (dashAnnRemovedPaths.length > 0) {
        await client.storage.from(STORAGE_BUCKETS.ANNOUNCEMENTS).remove(dashAnnRemovedPaths);
        dashAnnRemovedPaths.forEach((p) => invalidateSignedUrlCache(STORAGE_BUCKETS.ANNOUNCEMENTS, p));
      }

      const pubState = getAnnouncementPublishState(payload);
      showToast(
        pubState === 'scheduled'
          ? `تمت جدولة الإعلان لينزل تلقائياً في ${formatArabicDate(publishedAtIso, true)}`
          : 'تم حفظ الإعلان بنجاح',
        'success'
      );
      close();
      await loadAdminAnnouncements();
      loadAuditLogs();
    } catch (err) {
      if (uploadedPaths.length > 0) {
        await client.storage.from(STORAGE_BUCKETS.ANNOUNCEMENTS).remove(uploadedPaths);
      }
      showToast(translateError(err), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'حفظ';
    }
  });
}

// ============================================================================
// التبويب 4: إدارة المعرض والألبومات + زر الفتح/الإغلاق الفوري
// ============================================================================

function renderAdminAlbums() {
  const grid = document.getElementById('adminAlbumsGrid');
  if (!grid) return;
  setText('dashKpiPhotos', `${allAlbums.length} ألبوم / ${totalPhotosCount} صورة`);

  clearEl(grid);
  if (allAlbums.length === 0) {
    grid.appendChild(
      el(
        'div',
        { className: 'state-box', style: 'grid-column: 1 / -1;' },
        el('h3', { text: 'لا توجد ألبومات بعد' }),
        el('p', { text: 'أضف ألبومات لترتيب صور المخيم (مثل: اليوم الأول، جبال أجا، جلسات السمر).' })
      )
    );
    return;
  }

  allAlbums.forEach((album) => {
    const coverSrc = albumCoverMap.get(album.cover_path) || DEFAULT_ASSETS.PHOTO;
    grid.appendChild(
      el(
        'article',
        { className: 'card admin-album-card' },
        el('img', { src: coverSrc, alt: album.title, loading: 'lazy' }),
        el(
          'div',
          { style: 'display: flex; justify-content: space-between; align-items: center; gap: 0.5rem;' },
          el('h3', { style: 'font-size: 1.05rem; margin: 0;', text: album.title }),
          el('span', {
            className: album.is_visible ? 'badge badge-success' : 'badge badge-warning',
            text: album.is_visible ? 'مرئي' : 'مخفي',
          })
        ),
        album.description
          ? el('p', { style: 'font-size: 0.86rem; color: var(--color-text-muted); margin: 0;', text: album.description })
          : null,
        el(
          'div',
          { className: 'table-actions', style: 'margin-top: auto;' },
          el('button', {
            type: 'button',
            className: 'btn btn-outline btn-sm',
            text: 'تعديل',
            onClick: () => openDashAlbumModal(album),
          }),
          el('a', { href: './gallery.html', className: 'btn btn-ghost btn-sm', text: 'فتح الصور' }),
          el('button', {
            type: 'button',
            className: 'btn btn-danger btn-sm',
            text: 'حذف',
            onClick: () => deleteAlbum(album),
          })
        )
      )
    );
  });
}

async function loadAdminAlbums() {
  const client = getSupabase();
  if (!client) return;

  const [albumsRes, photosCountRes] = await Promise.all([
    client
      .from('albums')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false }),
    client.from('photos').select('id', { count: 'exact', head: true }),
  ]);

  if (albumsRes.error) {
    showToast(translateError(albumsRes.error), 'error');
    return;
  }

  allAlbums = albumsRes.data || [];
  totalPhotosCount = photosCountRes.count || 0;
  albumCoverMap = await createSignedUrlsBatch(
    STORAGE_BUCKETS.GALLERY,
    allAlbums.map((a) => a.cover_path)
  );
  renderAdminAlbums();
}

function clearPendingAlbumCover() {
  if (pendingAlbumCoverUpload?.previewUrl) {
    URL.revokeObjectURL(pendingAlbumCoverUpload.previewUrl);
  }
  pendingAlbumCoverUpload = null;
}

function openDashAlbumModal(album = null) {
  clearPendingAlbumCover();
  setText('dashAlbumModalTitle', album ? 'تعديل الألبوم' : 'إنشاء ألبوم جديد');
  document.getElementById('dashAlbumId').value = album?.id || '';
  document.getElementById('dashAlbumTitle').value = album?.title || '';
  document.getElementById('dashAlbumDesc').value = album?.description || '';
  document.getElementById('dashAlbumOrder').value = album?.display_order ?? 0;
  document.getElementById('dashAlbumVisible').checked = album ? Boolean(album.is_visible) : true;
  document.getElementById('dashAlbumCoverInput').value = '';
  document.getElementById('dashAlbumCoverPreview').src =
    albumCoverMap.get(album?.cover_path) || DEFAULT_ASSETS.PHOTO;
  setText('dashAlbumCoverInfo', 'تُحفظ داخل الحاوية الخاصة gallery-photos.');
  openModal(document.getElementById('dashAlbumModal'));
}

async function deleteAlbum(album) {
  const ok = await confirmDialog({
    title: 'حذف الألبوم وجميع صوره',
    message: `سيتم حذف الألبوم "${album.title}" وجميع الصور المرتبطة به نهائياً. هل أنت متأكد؟`,
    confirmText: 'نعم، احذف الألبوم',
    danger: true,
  });
  if (!ok) return;

  const client = getSupabase();
  if (!client) return;

  // جمع مسارات ملفات الصور لحذفها من Storage أيضاً
  const { data: albumPhotos } = await client
    .from('photos')
    .select('storage_path')
    .eq('album_id', album.id);

  const pathsToDelete = (albumPhotos || []).map((p) => p.storage_path).filter(Boolean);
  if (album.cover_path) pathsToDelete.push(album.cover_path);

  const { error } = await client.from('albums').delete().eq('id', album.id);
  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  if (pathsToDelete.length > 0) {
    await client.storage.from(STORAGE_BUCKETS.GALLERY).remove(pathsToDelete);
  }

  showToast('تم حذف الألبوم بنجاح', 'success');
  await Promise.all([loadAdminAlbums(), loadAuditLogs()]);
}

function setupGalleryTab() {
  // زر الفتح والإغلاق الفوري للمعرض
  document.getElementById('dashGalleryQuickToggle')?.addEventListener('change', async (e) => {
    const enabled = e.target.checked;
    const client = getSupabase();
    if (!client) return;

    const { error } = await client
      .from('site_settings')
      .update({ gallery_enabled: enabled, updated_by: currentAuth.user.id })
      .eq('id', 1);

    if (error) {
      e.target.checked = !enabled;
      showToast(translateError(error), 'error');
      return;
    }

    currentSettings = await loadSiteSettings(true);
    updateGalleryStatusIndicators(currentSettings.gallery_enabled);
    updateLivePreview();
    await loadAuditLogs();
    showToast(
      enabled ? 'تم فتح معرض الصور للأعضاء' : 'تم إغلاق معرض الصور على الأعضاء',
      enabled ? 'success' : 'warning'
    );
  });

  const modal = document.getElementById('dashAlbumModal');
  const close = () => {
    clearPendingAlbumCover();
    closeModal(modal);
  };

  document.getElementById('dashNewAlbumBtn')?.addEventListener('click', () => openDashAlbumModal(null));
  document.getElementById('closeDashAlbumModal')?.addEventListener('click', close);
  document.getElementById('cancelDashAlbumBtn')?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  document.getElementById('dashAlbumCoverInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    clearPendingAlbumCover();
    if (!file) return;
    try {
      pendingAlbumCoverUpload = await compressImageFile(file, {
        maxDimension: 1200,
        maxOutputBytes: IMAGE_LIMITS.MAX_PHOTO_UPLOAD_BYTES,
        quality: 0.82,
      });
      document.getElementById('dashAlbumCoverPreview').src = pendingAlbumCoverUpload.previewUrl;
      setText(
        'dashAlbumCoverInfo',
        `جاهز للرفع (${formatFileSize(pendingAlbumCoverUpload.originalSize)} ← ${formatFileSize(pendingAlbumCoverUpload.compressedSize)})`
      );
    } catch (err) {
      e.target.value = '';
      showToast(err.message, 'error');
    }
  });

  document.getElementById('dashAlbumForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client) return;

    const btn = document.getElementById('saveDashAlbumBtn');
    btn.disabled = true;
    btn.textContent = 'جارٍ الحفظ...';

    try {
      const id = document.getElementById('dashAlbumId').value.trim();
      const existing = allAlbums.find((a) => a.id === id);
      let coverPath = existing?.cover_path || null;

      if (pendingAlbumCoverUpload) {
        const uploadPath = `covers/cover-${Date.now()}.${pendingAlbumCoverUpload.ext}`;
        const { error: upErr } = await client.storage
          .from(STORAGE_BUCKETS.GALLERY)
          .upload(uploadPath, pendingAlbumCoverUpload.file, {
            contentType: pendingAlbumCoverUpload.mimeType,
            upsert: false,
          });
        if (upErr) throw upErr;
        coverPath = uploadPath;
      }

      const payload = {
        title: document.getElementById('dashAlbumTitle').value.trim(),
        description: document.getElementById('dashAlbumDesc').value.trim() || null,
        display_order: Number(document.getElementById('dashAlbumOrder').value || 0),
        is_visible: document.getElementById('dashAlbumVisible').checked,
        cover_path: coverPath,
      };

      if (id) {
        const { error } = await client.from('albums').update(payload).eq('id', id);
        if (error) throw error;
      } else {
        const { error } = await client
          .from('albums')
          .insert({ ...payload, created_by: currentAuth.user.id });
        if (error) throw error;
      }

      showToast('تم حفظ الألبوم بنجاح', 'success');
      close();
      await Promise.all([loadAdminAlbums(), loadAuditLogs()]);
    } catch (err) {
      showToast(translateError(err), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'حفظ الألبوم';
    }
  });
}

// ============================================================================
// التبويب 5: سجل التدقيق الأمني (Audit Logs)
// ============================================================================

const AUDIT_LABELS = {
  'profile.security_updated': 'تعديل صلاحية أو حالة عضو',
  'profile.deleted': 'حذف ملف عضو',
  'settings.updated': 'تحديث إعدادات الموقع',
  'settings.gallery_toggled': 'تغيير حالة المعرض (فتح/إغلاق)',
  'announcement.insert': 'إضافة إعلان',
  'announcement.update': 'تعديل إعلان',
  'announcement.delete': 'حذف إعلان',
  'album.insert': 'إنشاء ألبوم',
  'album.update': 'تعديل ألبوم',
  'album.delete': 'حذف ألبوم',
  'shopping.insert': 'إضافة صنف مقاضي',
  'shopping.update': 'تعديل صنف مقاضي',
  'shopping.delete': 'حذف صنف مقاضي',
};

async function loadAuditLogs() {
  const client = getSupabase();
  const tbody = document.getElementById('auditLogsTableBody');
  if (!client || !tbody) return;

  const { data, error } = await client
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  clearEl(tbody);
  if (error) {
    tbody.appendChild(
      el('tr', {}, el('td', { colspan: '4', text: translateError(error) }))
    );
    return;
  }

  const logs = data || [];
  if (logs.length === 0) {
    tbody.appendChild(
      el('tr', {}, el('td', { colspan: '4', style: 'text-align: center;', text: 'لا توجد سجلات تدقيق بعد.' }))
    );
    return;
  }

  logs.forEach((entry) => {
    tbody.appendChild(
      el(
        'tr',
        {},
        el('td', { text: formatArabicDate(entry.created_at, true) }),
        el('td', { text: AUDIT_LABELS[entry.action] || entry.action }),
        el('td', {}, el('span', { className: 'badge badge-neutral', text: entry.target_table })),
        el(
          'td',
          {},
          el('span', { className: 'audit-details-code', text: JSON.stringify(entry.details || {}) })
        )
      )
    );
  });
}

// ============================================================================
// تهيئة التبويبات والإقلاع
// ============================================================================

function setupDashboardTabs() {
  const tabButtons = document.querySelectorAll('[data-dash-tab]');
  const panels = {
    settings: document.getElementById('panelSettings'),
    members: document.getElementById('panelMembers'),
    announcements: document.getElementById('panelAnnouncements'),
    gallery: document.getElementById('panelGallery'),
    audit: document.getElementById('panelAudit'),
  };

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.dashTab;
      tabButtons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      Object.entries(panels).forEach(([key, panel]) => {
        panel?.classList.toggle('is-active', key === target);
      });
    });
  });
}

let dashboardUiBound = false;

async function syncDashboardPage({ settings, auth }) {
  currentSettings = settings;
  currentAuth = auth;

  const gateContainer = document.getElementById('dashboardGateContainer');
  const appContent = document.getElementById('dashboardAppContent');

  const allowed = enforcePageAccess({
    auth,
    requireAdmin: true,
    gateContainer,
    pageFile: 'dashboard.html',
  });

  if (!allowed) {
    appContent?.classList.add('hidden');
    return;
  }

  clearEl(gateContainer);
  appContent.classList.remove('hidden');

  if (!dashboardUiBound) {
    dashboardUiBound = true;
    setupDashboardTabs();
    setupSettingsTab();
    setupDashMemberModal();
    setupDashAnnModal();
    setupGalleryTab();

    document.getElementById('adminMemberSearch')?.addEventListener('input', (e) => {
      memberSearch = e.target.value || '';
      renderAdminMembers();
    });

    document.querySelectorAll('[data-admin-member-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        memberStatusFilter = btn.dataset.adminMemberFilter;
        document.querySelectorAll('[data-admin-member-filter]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        renderAdminMembers();
      });
    });

    document.getElementById('refreshAuditBtn')?.addEventListener('click', loadAuditLogs);
  }

  hydrateSettingsForm(currentSettings);
  await Promise.all([
    loadAdminMembers(),
    loadAdminAnnouncements(),
    loadAdminAlbums(),
    loadAuditLogs(),
  ]);
}

document.addEventListener('DOMContentLoaded', async () => {
  const context = await bootstrapApp();
  onAuthStateRefresh(syncDashboardPage);
  await syncDashboardPage(context);
});

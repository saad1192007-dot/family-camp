import { APP_LIMITS, IMAGE_LIMITS, STORAGE_BUCKETS } from './config.js';
import {
  getSupabase,
  createSignedUrlsBatch,
  invalidateSignedUrlCache,
  translateError,
} from './supabase.js';
import { enforcePageAccess, isAdmin } from './permissions.js';
import {
  bootstrapApp,
  clearEl,
  closeModal,
  compressImageFile,
  confirmDialog,
  el,
  formatArabicDate,
  formatFileSize,
  fromSaudiDateTimeInput,
  getAnnouncementCategoryInfo,
  getAnnouncementPublishState,
  getFutureSaudiDateTimeInput,
  getPriorityBadgeInfo,
  onAuthStateRefresh,
  openModal,
  setText,
  showToast,
  toSaudiDateTimeInput,
  updateAnnouncementScheduleHint,
} from './main.js';

let currentAuth = null;
let userIsAdmin = false;
let allAnnouncements = [];
let announcementImageMap = new Map();
let activeCategoryFilter = 'all';
let searchQuery = '';

// حالة صور الإعلان داخل نافذة الإضافة/التعديل
let existingImagePaths = [];
let removedImagePaths = [];
let pendingNewImages = [];

// حالة عارض الصور بالحجم الكامل (Lightbox)
let lightboxImages = [];
let lightboxIndex = 0;
let lightboxTitle = '';

function clearPendingNewImages() {
  pendingNewImages.forEach((item) => {
    if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
  });
  pendingNewImages = [];
}

function updateAnnImagesInfo() {
  const total = existingImagePaths.length + pendingNewImages.length;
  const maxImages = APP_LIMITS.MAX_ANNOUNCEMENT_IMAGES;
  if (total === 0) {
    setText('annImagesInfo', 'تُضغط الصور تلقائياً وتُحفظ بشكل خاص لأفراد العائلة فقط.');
  } else {
    setText('annImagesInfo', `تم تحديد ${total} من أصل ${maxImages} صور مرفقة.`);
  }
}

function renderAnnUploadPreviews() {
  const grid = document.getElementById('annImagesPreview');
  if (!grid) return;
  clearEl(grid);

  const total = existingImagePaths.length + pendingNewImages.length;
  grid.classList.toggle('hidden', total === 0);
  updateAnnImagesInfo();

  existingImagePaths.forEach((path, idx) => {
    const src = announcementImageMap.get(path) || './assets/images/photo-placeholder.svg';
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
            existingImagePaths.splice(idx, 1);
            removedImagePaths.push(path);
            renderAnnUploadPreviews();
          },
        })
      )
    );
  });

  pendingNewImages.forEach((imgObj, idx) => {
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
            pendingNewImages.splice(idx, 1);
            renderAnnUploadPreviews();
          },
        })
      )
    );
  });
}

function openAnnLightbox(urls, startIdx, title) {
  const box = document.getElementById('annLightbox');
  if (!box || !urls.length) return;
  lightboxImages = urls;
  lightboxIndex = startIdx;
  lightboxTitle = title || 'صورة الإعلان';
  syncAnnLightbox();
  box.classList.add('is-open');
  box.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeAnnLightbox() {
  const box = document.getElementById('annLightbox');
  if (!box || !box.classList.contains('is-open')) return;
  box.classList.remove('is-open');
  box.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

function syncAnnLightbox() {
  const imgEl = document.getElementById('annLightboxImg');
  const capEl = document.getElementById('annLightboxCaption');
  const prevBtn = document.getElementById('annLightboxPrev');
  const nextBtn = document.getElementById('annLightboxNext');
  if (!imgEl || !lightboxImages.length) return;

  imgEl.src = lightboxImages[lightboxIndex];
  imgEl.alt = lightboxTitle;
  const suffix =
    lightboxImages.length > 1 ? ` (${lightboxIndex + 1} / ${lightboxImages.length})` : '';
  if (capEl) capEl.textContent = `${lightboxTitle}${suffix}`;
  prevBtn?.classList.toggle('hidden', lightboxImages.length <= 1);
  nextBtn?.classList.toggle('hidden', lightboxImages.length <= 1);
}

function setupAnnLightbox() {
  const box = document.getElementById('annLightbox');
  document.getElementById('annLightboxClose')?.addEventListener('click', closeAnnLightbox);
  document.getElementById('annLightboxPrev')?.addEventListener('click', () => {
    if (lightboxImages.length < 2) return;
    lightboxIndex = (lightboxIndex - 1 + lightboxImages.length) % lightboxImages.length;
    syncAnnLightbox();
  });
  document.getElementById('annLightboxNext')?.addEventListener('click', () => {
    if (lightboxImages.length < 2) return;
    lightboxIndex = (lightboxIndex + 1) % lightboxImages.length;
    syncAnnLightbox();
  });
  box?.addEventListener('click', (e) => {
    if (e.target === box) closeAnnLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (!box?.classList.contains('is-open')) return;
    if (e.key === 'Escape') closeAnnLightbox();
    if (e.key === 'ArrowRight' && lightboxImages.length > 1) {
      lightboxIndex = (lightboxIndex - 1 + lightboxImages.length) % lightboxImages.length;
      syncAnnLightbox();
    }
    if (e.key === 'ArrowLeft' && lightboxImages.length > 1) {
      lightboxIndex = (lightboxIndex + 1) % lightboxImages.length;
      syncAnnLightbox();
    }
  });
}

function renderAnnouncements() {
  const list = document.getElementById('announcementsList');
  if (!list) return;

  const q = searchQuery.trim().toLowerCase();
  const filtered = allAnnouncements.filter((item) => {
    const itemCat = item.category === 'activity' ? 'activity' : 'general';
    if (activeCategoryFilter !== 'all' && itemCat !== activeCategoryFilter) {
      return false;
    }
    if (!q) return true;
    return `${item.title} ${item.content}`.toLowerCase().includes(q);
  });

  clearEl(list);

  if (filtered.length === 0) {
    const emptyTitle =
      activeCategoryFilter === 'activity'
        ? 'لا توجد فعاليات حالياً'
        : activeCategoryFilter === 'general'
          ? 'لا توجد إعلانات عامة حالياً'
          : 'لا توجد فعاليات أو إعلانات مطابقة';
    list.appendChild(
      el(
        'div',
        { className: 'state-box' },
        el('h3', { text: emptyTitle }),
        el('p', { text: 'لا توجد عناصر منشورة حالياً ضمن هذا التصنيف.' })
      )
    );
    return;
  }

  filtered.forEach((item) => {
    const catInfo = getAnnouncementCategoryInfo(item.category);
    const prio = getPriorityBadgeInfo(item.priority);
    const pubState = getAnnouncementPublishState(item);
    const displayDate = item.published_at || item.created_at;
    const authorName =
      item.author?.display_name || item.author?.full_name || 'إدارة المخيم';

    const meta = el(
      'div',
      { className: 'announcement-meta' },
      el('span', { className: catInfo.className, text: catInfo.label }),
      item.priority !== 'normal' ? el('span', { className: prio.className, text: prio.label }) : null,
      item.is_pinned ? el('span', { className: 'badge badge-dark', text: 'مثبّت' }) : null,
      pubState === 'draft'
        ? el('span', { className: 'badge badge-neutral', text: 'مسودة (غير ظاهرة للأعضاء)' })
        : null,
      pubState === 'scheduled'
        ? el('span', {
            className: 'badge badge-scheduled',
            text: `مجدول للنشر: ${formatArabicDate(displayDate, true)}`,
          })
        : null,
      el('span', { text: `بواسطة: ${authorName}` }),
      pubState !== 'scheduled' ? el('span', { text: formatArabicDate(displayDate, true) }) : null
    );

    const cardChildren = [
      meta,
      el('h2', { className: 'announcement-title', text: item.title }),
      el('p', { className: 'announcement-content', text: item.content }),
    ];

    const itemPaths = Array.isArray(item.image_paths) ? item.image_paths.filter(Boolean) : [];
    const signedUrls = itemPaths.map((p) => announcementImageMap.get(p)).filter(Boolean);
    if (signedUrls.length > 0) {
      const countClass =
        signedUrls.length === 1 ? 'count-1' : signedUrls.length === 2 ? 'count-2' : 'count-multi';
      const imagesGrid = el(
        'div',
        { className: `announcement-images ${countClass}` },
        ...signedUrls.map((url, idx) =>
          el(
            'button',
            {
              type: 'button',
              className: 'announcement-img-btn',
              'aria-label': `عرض الصورة ${idx + 1} من إعلان ${item.title}`,
              onClick: () => openAnnLightbox(signedUrls, idx, item.title),
            },
            el('img', { src: url, alt: `${item.title} — صورة ${idx + 1}`, loading: 'lazy' })
          )
        )
      );
      cardChildren.push(imagesGrid);
    }

    if (userIsAdmin) {
      const quickPublishBtn =
        pubState === 'scheduled'
          ? el('button', {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              text: 'نشر الآن',
              onClick: () => publishAnnouncementNow(item),
            })
          : el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              text: item.is_published ? 'تحويل لمسودة' : 'نشر الآن',
              onClick: () => toggleAnnouncementField(item, 'is_published', !item.is_published),
            });

      cardChildren.push(
        el(
          'div',
          { className: 'announcement-actions' },
          el('button', {
            type: 'button',
            className: 'btn btn-outline btn-sm',
            text: 'تعديل',
            onClick: () => openAnnouncementEditor(item),
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-ghost btn-sm',
            text: item.is_pinned ? 'إلغاء التثبيت' : 'تثبيت',
            onClick: () => toggleAnnouncementField(item, 'is_pinned', !item.is_pinned),
          }),
          quickPublishBtn,
          el('button', {
            type: 'button',
            className: 'btn btn-danger btn-sm',
            text: 'حذف',
            onClick: () => deleteAnnouncement(item),
          })
        )
      );
    }

    const cardClasses = [
      'card',
      'announcement-card',
      `priority-${item.priority}`,
      pubState === 'scheduled' ? 'is-scheduled' : '',
    ]
      .filter(Boolean)
      .join(' ');

    list.appendChild(el('article', { className: cardClasses }, ...cardChildren));
  });
}

async function fetchAnnouncements() {
  const client = getSupabase();
  if (!client) return;

  const { data, error } = await client
    .from('announcements')
    .select('*, author:profiles!announcements_author_id_fkey(full_name, display_name)')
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
  announcementImageMap = allPaths.length
    ? await createSignedUrlsBatch(STORAGE_BUCKETS.ANNOUNCEMENTS, allPaths)
    : new Map();
  renderAnnouncements();
}

function openAnnouncementEditor(item = null) {
  const modal = document.getElementById('announcementModal');
  clearPendingNewImages();
  existingImagePaths = Array.isArray(item?.image_paths) ? [...item.image_paths] : [];
  removedImagePaths = [];

  setText('announcementModalTitle', item ? 'تعديل الإعلان' : 'إضافة إعلان أو فعالية');
  document.getElementById('annId').value = item?.id || '';
  document.getElementById('annTitle').value = item?.title || '';
  document.getElementById('annCategory').value = item?.category === 'activity' ? 'activity' : 'general';
  document.getElementById('annPriority').value = item?.priority || 'normal';
  document.getElementById('annContent').value = item?.content || '';
  document.getElementById('annPinned').checked = Boolean(item?.is_pinned);
  document.getElementById('annPublished').checked = item ? Boolean(item.is_published) : true;

  const schedInput = document.getElementById('annScheduledAt');
  if (schedInput) {
    schedInput.value = item?.published_at ? toSaudiDateTimeInput(item.published_at) : '';
  }
  updateAnnouncementScheduleHint(schedInput, document.getElementById('annScheduleHint'));

  const imgInput = document.getElementById('annImagesInput');
  if (imgInput) imgInput.value = '';
  renderAnnUploadPreviews();

  openModal(modal);
}

async function publishAnnouncementNow(item) {
  const client = getSupabase();
  if (!client) return;

  const { error } = await client
    .from('announcements')
    .update({ is_published: true, published_at: new Date().toISOString() })
    .eq('id', item.id);

  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  showToast('تم نشر الإعلان فوراً للأعضاء', 'success');
  await fetchAnnouncements();
}

async function toggleAnnouncementField(item, field, value) {
  const client = getSupabase();
  if (!client) return;

  const { error } = await client
    .from('announcements')
    .update({ [field]: value })
    .eq('id', item.id);

  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  showToast('تم تحديث حالة الإعلان', 'success');
  await fetchAnnouncements();
}

async function deleteAnnouncement(item) {
  const ok = await confirmDialog({
    title: 'حذف الإعلان',
    message: `هل أنت متأكد من حذف الإعلان "${item.title}" نهائياً؟`,
    confirmText: 'نعم، احذف',
    danger: true,
  });
  if (!ok) return;

  const client = getSupabase();
  if (!client) return;

  const pathsToDelete = Array.isArray(item.image_paths) ? item.image_paths.filter(Boolean) : [];
  const { error } = await client.from('announcements').delete().eq('id', item.id);
  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  if (pathsToDelete.length > 0) {
    await client.storage.from(STORAGE_BUCKETS.ANNOUNCEMENTS).remove(pathsToDelete);
    pathsToDelete.forEach((p) => invalidateSignedUrlCache(STORAGE_BUCKETS.ANNOUNCEMENTS, p));
  }

  showToast('تم حذف الإعلان بنجاح', 'success');
  await fetchAnnouncements();
}

function setupAdminAnnouncementModal() {
  const modal = document.getElementById('announcementModal');
  const schedInput = document.getElementById('annScheduledAt');
  const schedHint = document.getElementById('annScheduleHint');
  const imgInput = document.getElementById('annImagesInput');

  const close = () => {
    clearPendingNewImages();
    closeModal(modal);
  };

  document.getElementById('openNewAnnouncementBtn')?.addEventListener('click', () => {
    openAnnouncementEditor(null);
  });
  document.getElementById('closeAnnouncementModal')?.addEventListener('click', close);
  document.getElementById('cancelAnnouncementBtn')?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  schedInput?.addEventListener('input', () => {
    updateAnnouncementScheduleHint(schedInput, schedHint);
  });

  document.querySelectorAll('[data-ann-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.annSchedule;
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
    const remaining = maxImages - (existingImagePaths.length + pendingNewImages.length);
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
        pendingNewImages.push(compressed);
      } catch (err) {
        showToast(`${file.name}: ${err.message}`, 'error');
      }
    }

    renderAnnUploadPreviews();
    if (pendingNewImages.length > 0) {
      const totalSize = pendingNewImages.reduce((acc, item) => acc + item.compressedSize, 0);
      setText(
        'annImagesInfo',
        `تم تجهيز ${existingImagePaths.length + pendingNewImages.length} من ${maxImages} صور (الجديدة: ${formatFileSize(totalSize)}).`
      );
    }
  });

  document.getElementById('announcementForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client) return;

    const saveBtn = document.getElementById('saveAnnouncementBtn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'جارٍ الحفظ...';

    const uploadedPaths = [];
    try {
      const id = document.getElementById('annId').value.trim();
      const title = document.getElementById('annTitle').value.trim();
      const content = document.getElementById('annContent').value.trim();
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

      if (pendingNewImages.length > 0) {
        const uploadResults = await Promise.all(
          pendingNewImages.map(async (img, i) => {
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

      const finalImagePaths = [...existingImagePaths, ...uploadedPaths];
      const payload = {
        title,
        category: document.getElementById('annCategory').value === 'activity' ? 'activity' : 'general',
        priority: document.getElementById('annPriority').value,
        content,
        is_pinned: document.getElementById('annPinned').checked,
        is_published: document.getElementById('annPublished').checked,
        published_at: publishedAtIso,
        image_paths: finalImagePaths,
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

      if (removedImagePaths.length > 0) {
        await client.storage.from(STORAGE_BUCKETS.ANNOUNCEMENTS).remove(removedImagePaths);
        removedImagePaths.forEach((p) => invalidateSignedUrlCache(STORAGE_BUCKETS.ANNOUNCEMENTS, p));
      }

      const pubState = getAnnouncementPublishState(payload);
      if (pubState === 'scheduled') {
        showToast(
          `تمت جدولة الإعلان لينزل تلقائياً في ${formatArabicDate(publishedAtIso, true)}`,
          'success'
        );
      } else if (pubState === 'draft') {
        showToast('تم حفظ الإعلان كمسودة', 'success');
      } else {
        showToast(id ? 'تم تحديث الإعلان بنجاح' : 'تم نشر الإعلان بنجاح', 'success');
      }

      close();
      await fetchAnnouncements();
    } catch (err) {
      if (uploadedPaths.length > 0) {
        await client.storage.from(STORAGE_BUCKETS.ANNOUNCEMENTS).remove(uploadedPaths);
      }
      showToast(translateError(err), 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'حفظ الإعلان';
    }
  });
}

let annUiBound = false;
let annAdminBound = false;

async function syncAnnouncementsPage({ auth }) {
  currentAuth = auth;
  userIsAdmin = isAdmin(auth?.profile);

  const gateContainer = document.getElementById('announcementsGateContainer');
  const appContent = document.getElementById('announcementsAppContent');
  const newBtn = document.getElementById('openNewAnnouncementBtn');

  const allowed = enforcePageAccess({
    auth,
    requireActive: true,
    gateContainer,
    pageFile: 'announcements.html',
  });

  if (!allowed) {
    appContent?.classList.add('hidden');
    newBtn?.classList.add('hidden');
    return;
  }

  clearEl(gateContainer);
  appContent.classList.remove('hidden');
  newBtn?.classList.toggle('hidden', !userIsAdmin);

  if (userIsAdmin && !annAdminBound) {
    annAdminBound = true;
    setupAdminAnnouncementModal();
  }

  if (!annUiBound) {
    annUiBound = true;
    setupAnnLightbox();

    document.getElementById('announcementSearchInput')?.addEventListener('input', (e) => {
      searchQuery = e.target.value || '';
      renderAnnouncements();
    });

    document.querySelectorAll('[data-category-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategoryFilter = btn.dataset.categoryFilter;
        document.querySelectorAll('[data-category-filter]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        renderAnnouncements();
      });
    });
  }

  await fetchAnnouncements();
}

document.addEventListener('DOMContentLoaded', async () => {
  const context = await bootstrapApp();
  onAuthStateRefresh(syncAnnouncementsPage);
  await syncAnnouncementsPage(context);
});

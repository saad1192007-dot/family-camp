import { DEFAULT_ASSETS, IMAGE_LIMITS, STORAGE_BUCKETS } from './config.js';
import { getSupabase, createSignedUrlsBatch, translateError } from './supabase.js';
import { canAccessGallery, enforcePageAccess, isAdmin } from './permissions.js';
import {
  bootstrapApp,
  clearEl,
  closeModal,
  compressImageFile,
  confirmDialog,
  el,
  formatArabicDate,
  formatFileSize,
  onAuthStateRefresh,
  openModal,
  setText,
  showToast,
} from './main.js';

let currentAuth = null;
let currentSettings = null;
let userIsAdmin = false;
let albums = [];
let albumCoverSignedMap = new Map();
let selectedAlbumId = null;
let currentPhotos = [];
let photoSignedMap = new Map();
let lightboxIndex = -1;
let pendingPhotoUpload = null;

function generateSafeObjectId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function renderAlbums() {
  const strip = document.getElementById('albumsStrip');
  const uploadAlbumSelect = document.getElementById('uploadAlbumSelect');
  if (!strip) return;

  clearEl(strip);
  if (uploadAlbumSelect) clearEl(uploadAlbumSelect);

  if (albums.length === 0) {
    strip.appendChild(
      el(
        'div',
        { className: 'state-box', style: 'grid-column: 1 / -1;' },
        el('h3', { text: 'لا توجد ألبومات في المعرض بعد' }),
        el('p', {
          text: userIsAdmin
            ? 'أنشئ أول ألبوم باستخدام زر "+ ألبوم جديد" لتتمكن العائلة من مشاركة الصور.'
            : 'ستقوم إدارة المخيم بإضافة ألبومات الذكريات قريباً.',
        })
      )
    );
    document.getElementById('selectedAlbumHeader')?.classList.add('hidden');
    clearEl(document.getElementById('photosGrid'));
    return;
  }

  albums.forEach((album) => {
    const coverSrc = albumCoverSignedMap.get(album.cover_path) || DEFAULT_ASSETS.PHOTO;
    const card = el(
      'button',
      {
        type: 'button',
        className: `card album-card${album.id === selectedAlbumId ? ' is-selected' : ''}`,
        onClick: () => selectAlbum(album.id),
      },
      el('img', {
        src: coverSrc,
        alt: album.title,
        className: 'album-cover',
        loading: 'lazy',
      }),
      el(
        'div',
        { className: 'album-card-body' },
        el(
          'div',
          { className: 'album-card-title' },
          el('span', { text: album.title }),
          !album.is_visible
            ? el('span', { className: 'badge badge-warning', text: 'مخفي' })
            : null
        ),
        album.description
          ? el('p', { className: 'album-card-desc', text: album.description })
          : null
      )
    );
    strip.appendChild(card);

    if (uploadAlbumSelect && (userIsAdmin || album.is_visible)) {
      uploadAlbumSelect.appendChild(el('option', { value: album.id, text: album.title }));
    }
  });

  if (uploadAlbumSelect && selectedAlbumId) {
    uploadAlbumSelect.value = selectedAlbumId;
  }
}

function canDeletePhoto(photo) {
  if (!photo || !currentAuth?.user) return false;
  if (userIsAdmin) return true;
  return Boolean(currentSettings?.gallery_enabled && photo.uploaded_by === currentAuth.user.id);
}

async function deletePhoto(photo) {
  const ok = await confirmDialog({
    title: 'حذف الصورة',
    message: 'هل أنت متأكد من حذف هذه الصورة نهائياً من المعرض؟',
    confirmText: 'نعم، احذف',
    danger: true,
  });
  if (!ok) return;

  const client = getSupabase();
  if (!client) return;

  const { error: dbErr } = await client.from('photos').delete().eq('id', photo.id);
  if (dbErr) {
    showToast(translateError(dbErr), 'error');
    return;
  }

  if (photo.storage_path) {
    await client.storage.from(STORAGE_BUCKETS.GALLERY).remove([photo.storage_path]);
  }

  closeLightbox();
  showToast('تم حذف الصورة بنجاح', 'success');
  await loadAlbumPhotos(selectedAlbumId);
}

function renderPhotos() {
  const grid = document.getElementById('photosGrid');
  if (!grid) return;

  clearEl(grid);
  setText('selectedAlbumCount', `${currentPhotos.length} صورة`);

  if (currentPhotos.length === 0) {
    grid.appendChild(
      el(
        'div',
        { className: 'state-box', style: 'grid-column: 1 / -1;' },
        el('h3', { text: 'لا توجد صور في هذا الألبوم بعد' }),
        el('p', { text: 'كن أول من يشارك صورة جميلة من ذكريات المخيم في هذا الألبوم.' })
      )
    );
    return;
  }

  currentPhotos.forEach((photo, idx) => {
    const imgSrc = photoSignedMap.get(photo.storage_path) || DEFAULT_ASSETS.PHOTO;
    const uploaderName =
      photo.uploader?.display_name || photo.uploader?.full_name || 'أحد أفراد العائلة';

    const thumbBtn = el(
      'button',
      {
        type: 'button',
        className: 'photo-thumb-btn',
        'aria-label': photo.caption || 'عرض الصورة بحجم كبير',
        onClick: () => openLightbox(idx),
      },
      el('img', {
        src: imgSrc,
        alt: photo.caption || 'صورة من مخيم العائلة',
        loading: 'lazy',
      })
    );

    const footer = el(
      'div',
      { className: 'photo-card-footer' },
      el(
        'div',
        {},
        el('p', { className: 'photo-caption', text: photo.caption || 'ذكرى من المخيم' }),
        el('div', {
          className: 'photo-meta',
          text: `${uploaderName} • ${formatArabicDate(photo.created_at)}`,
        })
      ),
      canDeletePhoto(photo)
        ? el('button', {
            type: 'button',
            className: 'btn btn-ghost btn-sm',
            style: 'color: var(--color-danger);',
            text: 'حذف',
            onClick: () => deletePhoto(photo),
          })
        : null
    );

    grid.appendChild(el('article', { className: 'photo-card' }, thumbBtn, footer));
  });
}

async function loadAlbumPhotos(albumId) {
  const client = getSupabase();
  const header = document.getElementById('selectedAlbumHeader');
  const grid = document.getElementById('photosGrid');
  if (!client || !albumId) return;

  const album = albums.find((a) => a.id === albumId);
  if (album && header) {
    header.classList.remove('hidden');
    setText('selectedAlbumTitle', album.title);
    setText('selectedAlbumDesc', album.description || '');
  }

  if (grid) {
    grid.replaceChildren(
      el(
        'div',
        { className: 'state-box', style: 'grid-column: 1 / -1;' },
        el('div', { className: 'loading-spinner' }),
        el('p', { text: 'جارٍ تحميل الصور المحمية...' })
      )
    );
  }

  const { data, error } = await client
    .from('photos')
    .select('*, uploader:profiles!photos_uploaded_by_fkey(full_name, display_name)')
    .eq('album_id', albumId)
    .order('created_at', { ascending: false });

  if (error) {
    showToast(translateError(error), 'error');
    currentPhotos = [];
    renderPhotos();
    return;
  }

  currentPhotos = data || [];
  photoSignedMap = await createSignedUrlsBatch(
    STORAGE_BUCKETS.GALLERY,
    currentPhotos.map((p) => p.storage_path)
  );
  renderPhotos();
}

async function selectAlbum(albumId) {
  selectedAlbumId = albumId;
  renderAlbums();
  await loadAlbumPhotos(albumId);
}

async function loadAlbums() {
  const client = getSupabase();
  if (!client) return;

  const { data, error } = await client
    .from('albums')
    .select('*')
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: false });

  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  albums = data || [];
  albumCoverSignedMap = await createSignedUrlsBatch(
    STORAGE_BUCKETS.GALLERY,
    albums.map((a) => a.cover_path)
  );

  if (albums.length > 0 && !albums.some((a) => a.id === selectedAlbumId)) {
    selectedAlbumId = albums[0].id;
  }

  renderAlbums();
  if (selectedAlbumId) {
    await loadAlbumPhotos(selectedAlbumId);
  }
}

// ============================================================================
// عارض الصور المكبّر (Lightbox)
// ============================================================================

function updateLightboxView() {
  if (lightboxIndex < 0 || lightboxIndex >= currentPhotos.length) return;
  const photo = currentPhotos[lightboxIndex];
  const imgSrc = photoSignedMap.get(photo.storage_path) || DEFAULT_ASSETS.PHOTO;
  const uploaderName =
    photo.uploader?.display_name || photo.uploader?.full_name || 'أحد أفراد العائلة';

  const imgEl = document.getElementById('lightboxImg');
  if (imgEl) {
    imgEl.src = imgSrc;
    imgEl.alt = photo.caption || 'صورة من المخيم';
  }
  setText('lightboxCaption', photo.caption || 'ذكرى من المخيم');
  setText(
    'lightboxMeta',
    `${uploaderName} • ${formatArabicDate(photo.created_at, true)} (${lightboxIndex + 1} / ${currentPhotos.length})`
  );

  const deleteBtn = document.getElementById('lightboxDeleteBtn');
  if (deleteBtn) {
    deleteBtn.classList.toggle('hidden', !canDeletePhoto(photo));
    deleteBtn.onclick = () => deletePhoto(photo);
  }
}

function openLightbox(index) {
  lightboxIndex = index;
  const lb = document.getElementById('galleryLightbox');
  if (!lb) return;
  updateLightboxView();
  lb.classList.add('is-open');
  lb.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  const lb = document.getElementById('galleryLightbox');
  if (!lb) return;
  lb.classList.remove('is-open');
  lb.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  lightboxIndex = -1;
}

function setupLightbox() {
  document.getElementById('lightboxClose')?.addEventListener('click', closeLightbox);
  document.getElementById('lightboxPrev')?.addEventListener('click', () => {
    if (currentPhotos.length === 0) return;
    lightboxIndex = (lightboxIndex - 1 + currentPhotos.length) % currentPhotos.length;
    updateLightboxView();
  });
  document.getElementById('lightboxNext')?.addEventListener('click', () => {
    if (currentPhotos.length === 0) return;
    lightboxIndex = (lightboxIndex + 1) % currentPhotos.length;
    updateLightboxView();
  });
  document.getElementById('galleryLightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'galleryLightbox') closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (lightboxIndex < 0) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowRight') {
      lightboxIndex = (lightboxIndex - 1 + currentPhotos.length) % currentPhotos.length;
      updateLightboxView();
    }
    if (e.key === 'ArrowLeft') {
      lightboxIndex = (lightboxIndex + 1) % currentPhotos.length;
      updateLightboxView();
    }
  });
}

// ============================================================================
// نافذة رفع الصور مع الضغط والمعاينة + إنشاء ألبوم سريع للمشرف
// ============================================================================

function clearPendingPhoto() {
  if (pendingPhotoUpload?.previewUrl) {
    URL.revokeObjectURL(pendingPhotoUpload.previewUrl);
  }
  pendingPhotoUpload = null;
  document.getElementById('uploadPhotoPreviewWrap')?.classList.add('hidden');
  const submitBtn = document.getElementById('submitUploadPhotoBtn');
  if (submitBtn) submitBtn.disabled = true;
}

function setupUploadModal() {
  const modal = document.getElementById('uploadPhotoModal');
  const dropzone = document.getElementById('uploadPhotoDropzone');
  const fileInput = document.getElementById('uploadPhotoInput');
  const previewWrap = document.getElementById('uploadPhotoPreviewWrap');
  const previewImg = document.getElementById('uploadPhotoPreviewImg');
  const compInfo = document.getElementById('uploadPhotoCompressionInfo');
  const submitBtn = document.getElementById('submitUploadPhotoBtn');

  const closeAndReset = () => {
    clearPendingPhoto();
    document.getElementById('uploadPhotoForm')?.reset();
    closeModal(modal);
  };

  async function handleSelectedFile(file) {
    clearPendingPhoto();
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, {
        maxDimension: IMAGE_LIMITS.PHOTO_MAX_DIM,
        maxOutputBytes: IMAGE_LIMITS.MAX_PHOTO_UPLOAD_BYTES,
        quality: 0.82,
      });
      pendingPhotoUpload = compressed;
      previewImg.src = compressed.previewUrl;
      compInfo.textContent = `تم الضغط: ${formatFileSize(compressed.originalSize)} ← ${formatFileSize(compressed.compressedSize)}`;
      previewWrap.classList.remove('hidden');
      submitBtn.disabled = false;
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  document.getElementById('openUploadPhotoBtn')?.addEventListener('click', () => {
    if (albums.length === 0) {
      showToast('يجب إنشاء ألبوم أولاً قبل رفع الصور.', 'warning');
      return;
    }
    clearPendingPhoto();
    const sel = document.getElementById('uploadAlbumSelect');
    if (sel && selectedAlbumId) sel.value = selectedAlbumId;
    openModal(modal);
  });

  document.getElementById('closeUploadPhotoModal')?.addEventListener('click', closeAndReset);
  document.getElementById('cancelUploadPhotoBtn')?.addEventListener('click', closeAndReset);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeAndReset();
  });

  dropzone?.addEventListener('click', () => fileInput?.click());
  dropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput?.click();
    }
  });
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleSelectedFile(file);
  });

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleSelectedFile(file);
  });

  document.getElementById('uploadPhotoForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client || !pendingPhotoUpload || !currentAuth?.user) return;

    const albumId = document.getElementById('uploadAlbumSelect').value;
    const caption = document.getElementById('uploadPhotoCaption').value.trim() || null;

    submitBtn.disabled = true;
    submitBtn.textContent = 'جارٍ رفع الصورة...';

    const storagePath = `${albumId}/${currentAuth.user.id}/${generateSafeObjectId()}.${pendingPhotoUpload.ext}`;

    try {
      const { error: uploadError } = await client.storage
        .from(STORAGE_BUCKETS.GALLERY)
        .upload(storagePath, pendingPhotoUpload.file, {
          contentType: pendingPhotoUpload.mimeType,
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { error: dbError } = await client.from('photos').insert({
        album_id: albumId,
        storage_path: storagePath,
        caption,
        file_size_bytes: pendingPhotoUpload.compressedSize,
        mime_type: pendingPhotoUpload.mimeType,
        uploaded_by: currentAuth.user.id,
      });

      if (dbError) {
        await client.storage.from(STORAGE_BUCKETS.GALLERY).remove([storagePath]);
        throw dbError;
      }

      showToast('تم رفع الصورة بنجاح!', 'success');
      selectedAlbumId = albumId;
      closeAndReset();
      await loadAlbumPhotos(albumId);
    } catch (err) {
      showToast(translateError(err), 'error');
    } finally {
      submitBtn.disabled = !pendingPhotoUpload;
      submitBtn.textContent = 'رفع الصورة';
    }
  });
}

function setupQuickAlbumModal() {
  const modal = document.getElementById('quickAlbumModal');
  const close = () => {
    document.getElementById('quickAlbumForm')?.reset();
    closeModal(modal);
  };

  document.getElementById('openQuickAlbumBtn')?.addEventListener('click', () => openModal(modal));
  document.getElementById('closeQuickAlbumModal')?.addEventListener('click', close);
  document.getElementById('cancelQuickAlbumBtn')?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  document.getElementById('quickAlbumForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client) return;

    const btn = document.getElementById('submitQuickAlbumBtn');
    btn.disabled = true;
    btn.textContent = 'جارٍ الإنشاء...';

    try {
      const title = document.getElementById('quickAlbumTitle').value.trim();
      const description = document.getElementById('quickAlbumDesc').value.trim() || null;
      const isVisible = document.getElementById('quickAlbumVisible').checked;

      const { data, error } = await client
        .from('albums')
        .insert({
          title,
          description,
          is_visible: isVisible,
          created_by: currentAuth.user.id,
        })
        .select('id')
        .single();

      if (error) throw error;

      selectedAlbumId = data?.id || selectedAlbumId;
      showToast('تم إنشاء الألبوم بنجاح', 'success');
      close();
      await loadAlbums();
    } catch (err) {
      showToast(translateError(err), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'إنشاء الألبوم';
    }
  });
}

let galleryUiBound = false;
let galleryAdminBound = false;

async function syncGalleryPage({ settings, auth }) {
  currentSettings = settings;
  currentAuth = auth;
  userIsAdmin = isAdmin(auth?.profile);

  const gateContainer = document.getElementById('galleryGateContainer');
  const appContent = document.getElementById('galleryAppContent');
  const closedState = document.getElementById('galleryClosedState');
  const adminNotice = document.getElementById('galleryAdminClosedNotice');
  const mainView = document.getElementById('galleryMainView');
  const uploadBtn = document.getElementById('openUploadPhotoBtn');
  const albumBtn = document.getElementById('openQuickAlbumBtn');

  const allowed = enforcePageAccess({
    auth,
    requireActive: true,
    gateContainer,
    pageFile: 'gallery.html',
  });

  if (!allowed) {
    appContent?.classList.add('hidden');
    uploadBtn?.classList.add('hidden');
    albumBtn?.classList.add('hidden');
    return;
  }

  clearEl(gateContainer);
  appContent.classList.remove('hidden');

  if (!canAccessGallery(auth.profile, settings)) {
    closedState?.classList.remove('hidden');
    adminNotice?.classList.add('hidden');
    mainView?.classList.add('hidden');
    uploadBtn?.classList.add('hidden');
    albumBtn?.classList.add('hidden');
    return;
  }

  closedState?.classList.add('hidden');
  adminNotice?.classList.toggle('hidden', !(!settings.gallery_enabled && userIsAdmin));
  mainView?.classList.remove('hidden');
  uploadBtn?.classList.remove('hidden');
  albumBtn?.classList.toggle('hidden', !userIsAdmin);

  if (userIsAdmin && !galleryAdminBound) {
    galleryAdminBound = true;
    setupQuickAlbumModal();
  }

  if (!galleryUiBound) {
    galleryUiBound = true;
    setupUploadModal();
    setupLightbox();
  }

  await loadAlbums();
}

document.addEventListener('DOMContentLoaded', async () => {
  const context = await bootstrapApp();
  onAuthStateRefresh(syncGalleryPage);
  await syncGalleryPage(context);
});

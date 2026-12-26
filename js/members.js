import { DEFAULT_ASSETS, IMAGE_LIMITS, STORAGE_BUCKETS } from './config.js';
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
  createFacePortraitCropper,
  el,
  getAttendanceBadgeInfo,
  onAuthStateRefresh,
  openModal,
  setText,
  showToast,
} from './main.js';

let currentAuth = null;
let currentSettings = null;
let allMembers = [];
let avatarSignedMap = new Map();
let activeAttendanceFilter = 'all';
let searchQuery = '';
let profileFaceCropper = null;

function updateMemberStats() {
  const maxMembers = currentSettings?.max_members || 40;
  const total = allMembers.length;
  const confirmed = allMembers.filter((m) => m.attendance_status === 'confirmed').length;
  const undecided = allMembers.filter((m) => m.attendance_status === 'undecided').length;
  const apologized = allMembers.filter((m) => m.attendance_status === 'apologized').length;

  setText('statTotalMembers', `${total} / ${maxMembers}`);
  setText('statConfirmed', String(confirmed));
  setText('statUndecided', String(undecided));
  setText('statApologized', String(apologized));
}

function renderMembersGrid() {
  const grid = document.getElementById('membersGrid');
  if (!grid) return;

  const q = searchQuery.trim().toLowerCase();
  const filtered = allMembers.filter((member) => {
    if (activeAttendanceFilter !== 'all' && member.attendance_status !== activeAttendanceFilter) {
      return false;
    }
    if (!q) return true;
    const haystack = [member.full_name, member.display_name, member.city, member.bio]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  clearEl(grid);

  if (filtered.length === 0) {
    grid.appendChild(
      el(
        'div',
        { className: 'state-box', style: 'grid-column: 1 / -1;' },
        el('h3', { text: 'لا يوجد أعضاء مطابقون للبحث' }),
        el('p', { text: 'جرّب تعديل كلمة البحث أو اختيار تصفية أخرى.' })
      )
    );
    return;
  }

  const myId = currentAuth?.user?.id;

  filtered.forEach((member) => {
    const isSelf = member.id === myId;
    const att = getAttendanceBadgeInfo(member.attendance_status);
    const avatarSrc = avatarSignedMap.get(member.avatar_path) || DEFAULT_ASSETS.AVATAR;
    const cleanPhone = (member.phone || '').replace(/[^\d+\-\s]/g, '').trim();

    const details = el('div', { className: 'member-details' });
    if (member.city) {
      details.appendChild(el('span', { text: `المدينة: ${member.city}` }));
    }
    if (cleanPhone) {
      details.appendChild(
        el(
          'span',
          {},
          'الجوال: ',
          el('a', { href: `tel:${cleanPhone.replace(/\s+/g, '')}`, text: cleanPhone })
        )
      );
    }

    const card = el(
      'article',
      { className: `card card-interactive member-card${isSelf ? ' is-self' : ''}` },
      el(
        'div',
        { className: 'member-avatar-wrap' },
        el('img', {
          src: avatarSrc,
          alt: member.full_name,
          className: 'member-avatar',
          loading: 'lazy',
        })
      ),
      el(
        'div',
        { className: 'member-card-content' },
        el('h3', { className: 'member-name', text: member.full_name }),
        member.display_name
          ? el('div', { className: 'member-nickname', text: member.display_name })
          : null,
        el(
          'div',
          { className: 'member-badges' },
          el('span', { className: att.className, text: att.label }),
          member.role === 'admin'
            ? el('span', { className: 'badge badge-dark', text: 'مشرف' })
            : null,
          isSelf ? el('span', { className: 'badge badge-gold', text: 'حسابي' }) : null
        ),
        member.bio ? el('p', { className: 'member-bio', text: member.bio }) : null,
        details.childElementCount > 0 ? details : null
      )
    );

    grid.appendChild(card);
  });
}

async function fetchMembers() {
  const client = getSupabase();
  if (!client) return;

  const { data, error } = await client
    .from('profiles')
    .select(
      'id, full_name, display_name, phone, city, bio, avatar_path, role, account_status, attendance_status, created_at'
    )
    .eq('account_status', 'active')
    .order('role', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  allMembers = data || [];
  avatarSignedMap = await createSignedUrlsBatch(
    STORAGE_BUCKETS.AVATARS,
    allMembers.map((m) => m.avatar_path)
  );

  // تحديث نسخة ملف المستخدم الحالي محلياً
  const updatedSelf = allMembers.find((m) => m.id === currentAuth?.user?.id);
  if (updatedSelf) {
    currentAuth.profile = { ...currentAuth.profile, ...updatedSelf };
  }

  updateMemberStats();
  renderMembersGrid();
}

function setupEditProfileModal() {
  const modal = document.getElementById('editProfileModal');
  const openBtn = document.getElementById('openEditProfileBtn');
  const closeBtn = document.getElementById('closeEditProfileModal');
  const cancelBtn = document.getElementById('cancelEditProfileBtn');
  const form = document.getElementById('editProfileForm');
  const avatarInput = document.getElementById('editAvatarInput');
  const compressionInfo = document.getElementById('editAvatarCompressionInfo');

  profileFaceCropper = createFacePortraitCropper({
    stageEl: document.getElementById('editFaceStage'),
    canvasEl: document.getElementById('editFaceCanvas'),
    zoomInputEl: document.getElementById('editFaceZoom'),
    infoEl: compressionInfo,
  });

  const closeAndReset = () => {
    profileFaceCropper?.reset();
    if (avatarInput) avatarInput.value = '';
    closeModal(modal);
  };

  openBtn?.addEventListener('click', () => {
    const p = currentAuth?.profile;
    if (!p) return;
    if (avatarInput) avatarInput.value = '';
    document.getElementById('editFullName').value = p.full_name || '';
    document.getElementById('editDisplayName').value = p.display_name || '';
    document.getElementById('editPhone').value = p.phone || '';
    document.getElementById('editCity').value = p.city || '';
    document.getElementById('editAttendance').value = p.attendance_status || 'undecided';
    document.getElementById('editBio').value = p.bio || '';
    profileFaceCropper?.loadExistingUrl(avatarSignedMap.get(p.avatar_path) || DEFAULT_ASSETS.AVATAR);
    compressionInfo.textContent = 'اختر صورتك الشخصية ثم حرّكها داخل الإطار البيضاوي لضبط الوجه فقط.';
    openModal(modal);
  });

  closeBtn?.addEventListener('click', closeAndReset);
  cancelBtn?.addEventListener('click', closeAndReset);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeAndReset();
  });

  avatarInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    compressionInfo.textContent = 'جارٍ تجهيز صورة الوجه...';
    try {
      await profileFaceCropper.loadFile(file);
    } catch (err) {
      avatarInput.value = '';
      compressionInfo.textContent = err.message;
      showToast(err.message, 'error');
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client || !currentAuth?.user) return;

    const saveBtn = document.getElementById('saveProfileBtn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'جارٍ الحفظ...';

    try {
      const fullName = document.getElementById('editFullName').value.trim();
      if (fullName.length < 2) {
        throw new Error('يرجى إدخال الاسم الكامل (حرفين على الأقل).');
      }

      const oldAvatarPath = currentAuth.profile?.avatar_path || null;
      let newAvatarPath = oldAvatarPath;
      let uploadedNewPortrait = false;

      if (profileFaceCropper?.hasPendingFile()) {
        const exported = await profileFaceCropper.exportPortrait({
          outputSize: IMAGE_LIMITS.AVATAR_MAX_DIM,
          maxOutputBytes: IMAGE_LIMITS.MAX_AVATAR_UPLOAD_BYTES,
        });
        if (exported) {
          const storagePath = `${currentAuth.user.id}/avatar-${Date.now()}.${exported.ext}`;
          const { error: uploadError } = await client.storage
            .from(STORAGE_BUCKETS.AVATARS)
            .upload(storagePath, exported.file, {
              contentType: exported.mimeType,
              upsert: false,
            });
          if (uploadError) throw uploadError;
          newAvatarPath = storagePath;
          uploadedNewPortrait = true;
        }
      }

      const payload = {
        full_name: fullName,
        display_name: document.getElementById('editDisplayName').value.trim() || null,
        phone: document.getElementById('editPhone').value.trim() || null,
        city: document.getElementById('editCity').value.trim() || null,
        attendance_status: document.getElementById('editAttendance').value,
        bio: document.getElementById('editBio').value.trim() || null,
        avatar_path: newAvatarPath,
      };

      const { error: updateError } = await client
        .from('profiles')
        .update(payload)
        .eq('id', currentAuth.user.id);

      if (updateError) {
        if (uploadedNewPortrait && newAvatarPath && newAvatarPath !== oldAvatarPath) {
          await client.storage.from(STORAGE_BUCKETS.AVATARS).remove([newAvatarPath]);
        }
        throw updateError;
      }

      if (uploadedNewPortrait && oldAvatarPath && oldAvatarPath !== newAvatarPath) {
        await client.storage.from(STORAGE_BUCKETS.AVATARS).remove([oldAvatarPath]);
        invalidateSignedUrlCache(STORAGE_BUCKETS.AVATARS, oldAvatarPath);
      }

      showToast('تم تحديث ملفك الشخصي بنجاح', 'success');
      closeAndReset();
      await fetchMembers();
    } catch (err) {
      showToast(translateError(err), 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'حفظ التعديلات';
    }
  });
}

let membersUiBound = false;

async function syncMembersPage({ settings, auth }) {
  currentSettings = settings;
  currentAuth = auth;

  const gateContainer = document.getElementById('membersGateContainer');
  const appContent = document.getElementById('membersAppContent');
  const editBtn = document.getElementById('openEditProfileBtn');

  const allowed = enforcePageAccess({
    auth,
    requireActive: true,
    gateContainer,
    pageFile: 'members.html',
  });

  if (!allowed) {
    appContent?.classList.add('hidden');
    editBtn?.classList.add('hidden');
    return;
  }

  clearEl(gateContainer);
  appContent.classList.remove('hidden');
  editBtn?.classList.remove('hidden');

  if (!membersUiBound) {
    membersUiBound = true;
    document.getElementById('memberSearchInput')?.addEventListener('input', (e) => {
      searchQuery = e.target.value || '';
      renderMembersGrid();
    });

    document.querySelectorAll('[data-attendance-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeAttendanceFilter = btn.dataset.attendanceFilter;
        document.querySelectorAll('[data-attendance-filter]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        renderMembersGrid();
      });
    });

    setupEditProfileModal();
  }

  await fetchMembers();
}

document.addEventListener('DOMContentLoaded', async () => {
  const context = await bootstrapApp();
  onAuthStateRefresh(syncMembersPage);
  await syncMembersPage(context);
});

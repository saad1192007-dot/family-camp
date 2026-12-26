import { SHOPPING_CATEGORIES, SHOPPING_UNITS } from './config.js';
import { getSupabase, translateError } from './supabase.js';
import { enforcePageAccess } from './permissions.js';
import {
  bootstrapApp,
  clearEl,
  closeModal,
  confirmDialog,
  el,
  formatCurrencySAR,
  getShoppingStatusBadgeInfo,
  onAuthStateRefresh,
  openModal,
  setText,
  showToast,
} from './main.js';

let currentAuth = null;
let allItems = [];
let statusFilter = 'all';
let categoryFilter = 'all';
let searchQuery = '';

function populateCategoryAndUnitOptions() {
  const catFilter = document.getElementById('shoppingCategoryFilter');
  const catSelect = document.getElementById('shopCategory');
  const unitSelect = document.getElementById('shopUnit');

  SHOPPING_CATEGORIES.forEach((cat) => {
    catFilter?.appendChild(el('option', { value: cat, text: cat }));
    catSelect?.appendChild(el('option', { value: cat, text: cat }));
  });

  SHOPPING_UNITS.forEach((unit) => {
    unitSelect?.appendChild(el('option', { value: unit, text: unit }));
  });
}

function updateSummaryKpis() {
  const estimatedTotal = allItems.reduce((sum, item) => sum + Number(item.estimated_cost || 0), 0);
  const actualTotal = allItems.reduce((sum, item) => sum + Number(item.actual_cost || 0), 0);
  const variance = actualTotal - estimatedTotal;
  const totalCount = allItems.length;
  const purchasedCount = allItems.filter((item) => item.status === 'purchased').length;
  const pct = totalCount > 0 ? Math.round((purchasedCount / totalCount) * 100) : 0;

  setText('kpiEstimatedTotal', formatCurrencySAR(estimatedTotal));
  setText('kpiActualTotal', formatCurrencySAR(actualTotal));

  if (actualTotal === 0 && estimatedTotal > 0) {
    setText('kpiVariance', '—');
    setText('kpiVarianceSub', 'لم تُسجّل مصروفات فعلية بعد');
  } else if (variance > 0) {
    setText('kpiVariance', `+${formatCurrencySAR(variance)}`);
    setText('kpiVarianceSub', 'زيادة عن التقديري');
  } else if (variance < 0) {
    setText('kpiVariance', formatCurrencySAR(Math.abs(variance)));
    setText('kpiVarianceSub', 'وفر أقل من التقديري');
  } else {
    setText('kpiVariance', formatCurrencySAR(0));
    setText('kpiVarianceSub', 'مطابق للتقديري تماماً');
  }

  setText('kpiProgressText', `${purchasedCount} / ${totalCount} (${pct}%)`);
  const fill = document.getElementById('kpiProgressFill');
  if (fill) fill.style.width = `${pct}%`;
}

function renderShoppingTable() {
  const tbody = document.getElementById('shoppingTableBody');
  const emptyState = document.getElementById('shoppingEmptyState');
  if (!tbody) return;

  const q = searchQuery.trim().toLowerCase();
  const filtered = allItems.filter((item) => {
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
    if (!q) return true;
    return [item.item_name, item.category, item.assigned_to, item.notes]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  clearEl(tbody);
  emptyState?.classList.toggle('hidden', filtered.length > 0);

  filtered.forEach((item) => {
    const st = getShoppingStatusBadgeInfo(item.status);
    const nextStatus = item.status === 'purchased' ? 'needed' : 'purchased';
    const toggleLabel = item.status === 'purchased' ? 'إلغاء الشراء' : 'تم الشراء';

    const nameCell = el(
      'td',
      {},
      el('div', { style: 'font-weight: 700;', text: item.item_name }),
      item.notes
        ? el('div', { style: 'font-size: 0.8rem; color: var(--color-text-muted);', text: item.notes })
        : null
    );

    const row = el(
      'tr',
      {},
      nameCell,
      el('td', {}, el('span', { className: 'badge badge-gold', text: item.category })),
      el('td', { text: `${Number(item.quantity)} ${item.unit}` }),
      el('td', { text: formatCurrencySAR(item.estimated_cost) }),
      el('td', {
        text: item.actual_cost !== null && item.actual_cost !== undefined
          ? formatCurrencySAR(item.actual_cost)
          : '—',
      }),
      el('td', {}, el('span', { className: st.className, text: st.label })),
      el('td', { text: item.assigned_to || '—' }),
      el(
        'td',
        {},
        el(
          'div',
          { className: 'table-actions' },
          el('button', {
            type: 'button',
            className: `btn btn-sm ${item.status === 'purchased' ? 'btn-ghost' : 'btn-primary'}`,
            text: toggleLabel,
            onClick: () => quickToggleStatus(item, nextStatus),
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-outline btn-sm',
            text: 'تعديل',
            onClick: () => openItemModal(item),
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-danger btn-sm',
            text: 'حذف',
            onClick: () => deleteItem(item),
          })
        )
      )
    );

    tbody.appendChild(row);
  });
}

async function fetchShoppingItems() {
  const client = getSupabase();
  if (!client) return;

  const { data, error } = await client
    .from('shopping_items')
    .select('*')
    .order('status', { ascending: true })
    .order('created_at', { ascending: false });

  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  allItems = data || [];
  updateSummaryKpis();
  renderShoppingTable();
}

function openItemModal(item = null) {
  const modal = document.getElementById('shoppingModal');
  setText('shoppingModalTitle', item ? 'تعديل صنف مقاضي' : 'إضافة صنف جديد');

  document.getElementById('shopItemId').value = item?.id || '';
  document.getElementById('shopItemName').value = item?.item_name || '';
  document.getElementById('shopCategory').value = item?.category || SHOPPING_CATEGORIES[0];
  document.getElementById('shopQuantity').value = item?.quantity ?? 1;
  document.getElementById('shopUnit').value = item?.unit || SHOPPING_UNITS[0];
  document.getElementById('shopEstimatedCost').value = item?.estimated_cost ?? 0;
  document.getElementById('shopActualCost').value =
    item?.actual_cost !== null && item?.actual_cost !== undefined ? item.actual_cost : '';
  document.getElementById('shopStatus').value = item?.status || 'needed';
  document.getElementById('shopAssignedTo').value = item?.assigned_to || '';
  document.getElementById('shopNotes').value = item?.notes || '';

  openModal(modal);
}

async function quickToggleStatus(item, nextStatus) {
  const client = getSupabase();
  if (!client) return;

  const updatePayload = {
    status: nextStatus,
    updated_by: currentAuth.user.id,
  };
  // عند التحديد كمُشترى دون تكلفة فعلية، ننسخ التقديرية اختيارياً فقط إذا أراد المشرف تعديلها لاحقاً
  if (nextStatus === 'purchased' && (item.actual_cost === null || item.actual_cost === undefined)) {
    updatePayload.actual_cost = item.estimated_cost;
  }

  const { error } = await client
    .from('shopping_items')
    .update(updatePayload)
    .eq('id', item.id);

  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  showToast('تم تحديث حالة الصنف', 'success');
  await fetchShoppingItems();
}

async function deleteItem(item) {
  const ok = await confirmDialog({
    title: 'حذف صنف من المقاضي',
    message: `هل أنت متأكد من حذف "${item.item_name}" من القائمة؟`,
    confirmText: 'نعم، احذف',
    danger: true,
  });
  if (!ok) return;

  const client = getSupabase();
  if (!client) return;

  const { error } = await client.from('shopping_items').delete().eq('id', item.id);
  if (error) {
    showToast(translateError(error), 'error');
    return;
  }

  showToast('تم حذف الصنف بنجاح', 'success');
  await fetchShoppingItems();
}

function setupShoppingModal() {
  const modal = document.getElementById('shoppingModal');
  const close = () => closeModal(modal);

  document.getElementById('openShoppingModalBtn')?.addEventListener('click', () => openItemModal(null));
  document.getElementById('closeShoppingModal')?.addEventListener('click', close);
  document.getElementById('cancelShoppingBtn')?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  document.getElementById('shoppingForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const client = getSupabase();
    if (!client) return;

    const saveBtn = document.getElementById('saveShoppingBtn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'جارٍ الحفظ...';

    try {
      const id = document.getElementById('shopItemId').value.trim();
      const rawActual = document.getElementById('shopActualCost').value.trim();
      const actualCost = rawActual === '' ? null : Number(rawActual);
      const estimatedCost = Number(document.getElementById('shopEstimatedCost').value || 0);
      const quantity = Number(document.getElementById('shopQuantity').value || 1);

      if (Number.isNaN(quantity) || quantity <= 0) {
        throw new Error('يجب أن تكون الكمية أكبر من صفر.');
      }
      if (Number.isNaN(estimatedCost) || estimatedCost < 0) {
        throw new Error('التكلفة التقديرية يجب أن تكون رقماً غير سالب.');
      }
      if (actualCost !== null && (Number.isNaN(actualCost) || actualCost < 0)) {
        throw new Error('التكلفة الفعلية يجب أن تكون رقماً غير سالب.');
      }

      const payload = {
        item_name: document.getElementById('shopItemName').value.trim(),
        category: document.getElementById('shopCategory').value,
        quantity,
        unit: document.getElementById('shopUnit').value,
        estimated_cost: estimatedCost,
        actual_cost: actualCost,
        status: document.getElementById('shopStatus').value,
        assigned_to: document.getElementById('shopAssignedTo').value.trim() || null,
        notes: document.getElementById('shopNotes').value.trim() || null,
        updated_by: currentAuth.user.id,
      };

      if (id) {
        const { error } = await client.from('shopping_items').update(payload).eq('id', id);
        if (error) throw error;
        showToast('تم تحديث الصنف بنجاح', 'success');
      } else {
        const { error } = await client
          .from('shopping_items')
          .insert({ ...payload, created_by: currentAuth.user.id });
        if (error) throw error;
        showToast('تمت إضافة الصنف بنجاح', 'success');
      }

      close();
      await fetchShoppingItems();
    } catch (err) {
      showToast(translateError(err), 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'حفظ الصنف';
    }
  });
}

let shoppingUiBound = false;

async function syncShoppingPage({ auth }) {
  currentAuth = auth;

  const gateContainer = document.getElementById('shoppingGateContainer');
  const appContent = document.getElementById('shoppingAppContent');
  const addBtn = document.getElementById('openShoppingModalBtn');

  const allowed = enforcePageAccess({
    auth,
    requireAdmin: true,
    gateContainer,
    pageFile: 'shopping.html',
  });

  if (!allowed) {
    appContent?.classList.add('hidden');
    addBtn?.classList.add('hidden');
    return;
  }

  clearEl(gateContainer);
  appContent.classList.remove('hidden');
  addBtn?.classList.remove('hidden');

  if (!shoppingUiBound) {
    shoppingUiBound = true;
    populateCategoryAndUnitOptions();
    setupShoppingModal();

    document.getElementById('shoppingSearchInput')?.addEventListener('input', (e) => {
      searchQuery = e.target.value || '';
      renderShoppingTable();
    });

    document.getElementById('shoppingCategoryFilter')?.addEventListener('change', (e) => {
      categoryFilter = e.target.value || 'all';
      renderShoppingTable();
    });

    document.querySelectorAll('[data-shopping-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        statusFilter = btn.dataset.shoppingStatus;
        document.querySelectorAll('[data-shopping-status]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        renderShoppingTable();
      });
    });
  }

  await fetchShoppingItems();
}

document.addEventListener('DOMContentLoaded', async () => {
  const context = await bootstrapApp();
  onAuthStateRefresh(syncShoppingPage);
  await syncShoppingPage(context);
});

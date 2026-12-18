// The stall's menu: add, edit, turn on/off and remove items.
// GET /api/vendor/menu, GET /api/categories, POST /api/vendor/menu,
// PUT /api/vendor/menu/{id}, DELETE /api/vendor/menu/{id}
import { get, post, put, del } from '../api.js';
import {
  html, icon, money, toast, withBusy, loadingState, emptyState, confirmDialog,
  validateForm, required, setFieldError,
} from '../ui.js';

export const title = 'Menu';

export async function render(root, ctx) {
  root.innerHTML = html`<h1>Menu</h1>${loadingState('Loading your menu…')}`;
  const [items, categories] = await Promise.all([get('/vendor/menu'), get('/categories')]);
  if (!ctx.alive()) return;
  let filter = '';

  root.innerHTML = html`
    <div class="page-head">
      <div>
        <h1>Menu</h1>
        <p class="muted">What customers can order from your stall today.</p>
      </div>
      <button type="button" class="btn btn-primary" data-new>${icon('plus')} Add item</button>
    </div>
    <div class="toolbar">
      <div class="search">
        <label class="sr-only" for="menu-search">Search your menu</label>
        ${icon('search')}
        <input id="menu-search" type="search" placeholder="Search items…" autocomplete="off">
      </div>
      <span class="muted small" id="menu-count"></span>
    </div>
    <div id="menu-table"></div>

    <dialog class="dialog dialog-wide" id="item-dialog" aria-labelledby="item-title">
      <form class="form" novalidate>
        <h2 id="item-title">Add item</h2>
        <div class="field">
          <label for="f-name">Item name</label>
          <input id="f-name" name="itemName" maxlength="80" required>
        </div>
        <div class="field">
          <label for="f-desc">Description <span class="muted">(optional)</span></label>
          <textarea id="f-desc" name="description" maxlength="255" rows="2"></textarea>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="f-cat">Category</label>
            <select id="f-cat" name="categoryId" required>
              <option value="">Choose…</option>
              ${categories.map((c) => html`<option value="${c.categoryId}">${c.categoryName}</option>`)}
            </select>
          </div>
          <div class="field">
            <label for="f-price">Price (₱)</label>
            <input id="f-price" name="price" type="number" min="0.01" max="99999" step="0.01" inputmode="decimal" required>
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="f-daily">Servings per day</label>
            <input id="f-daily" name="dailyServings" type="number" min="0" max="1000" step="1" required>
          </div>
          <div class="field">
            <label for="f-stock">Servings left today</label>
            <input id="f-stock" name="stockQty" type="number" min="0" max="1000" step="1" required>
          </div>
        </div>
        <label class="switch-row"><input type="checkbox" name="isAvailable" class="switch" checked> Customers can order it</label>
        <p class="form-error" role="alert" hidden></p>
        <div class="dialog-actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button>
          <button type="submit" class="btn btn-primary">Save</button>
        </div>
      </form>
    </dialog>`;

  const tableBox = root.querySelector('#menu-table');
  const dialog = root.querySelector('#item-dialog');
  const form = dialog.querySelector('form');
  let editing = null;   // the item being edited, or null when adding

  function draw() {
    const q = filter.trim().toLowerCase();
    const shown = items.filter((i) => !q || i.itemName.toLowerCase().includes(q) || i.categoryName.toLowerCase().includes(q));
    root.querySelector('#menu-count').textContent = `${shown.length} of ${items.length} items`;
    if (!items.length) {
      tableBox.innerHTML = emptyState('No items yet', 'Add your first dish so customers can order it.');
      return;
    }
    tableBox.innerHTML = html`
      <div class="card table-wrap">
        <table class="table menu-table">
          <thead><tr>
            <th scope="col">Item</th><th scope="col">Category</th><th scope="col" class="num">Price</th>
            <th scope="col" class="num">Left today</th><th scope="col">On sale</th><th scope="col"><span class="sr-only">Actions</span></th>
          </tr></thead>
          <tbody>${shown.map((i) => html`
            <tr data-id="${i.itemId}" class="${i.isAvailable ? '' : 'row-off'}">
              <td><div class="item-cell">
                ${i.imageUrl ? html`<img src="${i.imageUrl}" alt="" width="44" height="44" loading="lazy">` : html`<span class="thumb-empty">${icon('utensils', 'icon-sm')}</span>`}
                <span><strong>${i.itemName}</strong><br><span class="muted small">${i.description ?? ''}</span></span>
              </div></td>
              <td>${i.categoryName}</td>
              <td class="num">${money(i.price)}</td>
              <td class="num ${i.stockQty === 0 ? 'text-red' : i.stockQty <= 5 ? 'text-amber' : ''}">${i.stockQty} / ${i.dailyServings}</td>
              <td><input type="checkbox" class="switch" data-toggle ${i.isAvailable ? html`checked` : ''} aria-label="${i.itemName} on sale"></td>
              <td class="actions">
                <button type="button" class="btn btn-ghost btn-icon" data-edit aria-label="Edit ${i.itemName}">${icon('edit')}</button>
                <button type="button" class="btn btn-ghost btn-icon btn-danger-text" data-delete aria-label="Remove ${i.itemName}">${icon('trash')}</button>
              </td>
            </tr>`)}</tbody>
        </table>
      </div>`;
  }
  draw();

  root.querySelector('#menu-search').addEventListener('input', (e) => { filter = e.target.value; draw(); });

  // ---------------------------------------------------------- add / edit dialog
  function openDialog(item) {
    editing = item;
    form.reset();
    form.querySelectorAll('.field-error').forEach((n) => { n.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
    form.querySelector('.form-error').hidden = true;
    dialog.querySelector('#item-title').textContent = item ? `Edit ${item.itemName}` : 'Add item';
    const f = form.elements;
    f.itemName.value = item?.itemName ?? '';
    f.description.value = item?.description ?? '';
    f.categoryId.value = item?.categoryId ?? '';
    f.price.value = item?.price ?? '';
    f.dailyServings.value = item?.dailyServings ?? 30;
    f.stockQty.value = item?.stockQty ?? 30;
    f.isAvailable.checked = item?.isAvailable ?? true;
    dialog.showModal();
    f.itemName.focus();
  }

  root.querySelector('[data-new]').addEventListener('click', () => openDialog(null));
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());

  const wholeNumber = (label) => (v) => (!/^\d+$/.test(v) || Number(v) > 1000 ? `${label} must be a whole number from 0 to 1000.` : '');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = validateForm(form, {
      itemName: [required('Enter the item name.')],
      categoryId: [required('Choose a category.')],
      price: [required('Enter the price.'), (v) => (Number(v) > 0 && Number(v) <= 99999 && /^\d+(\.\d{1,2})?$/.test(v) ? '' : 'Price must be more than ₱0, with up to 2 decimals.')],
      dailyServings: [wholeNumber('Servings per day')],
      stockQty: [wholeNumber('Servings left'), (v, all) => (Number(v) > Number(all.dailyServings) ? 'Cannot be more than the servings per day.' : '')],
    });
    if (!values) return;
    const body = {
      itemName: values.itemName.trim(),
      description: values.description.trim() || null,
      categoryId: Number(values.categoryId),
      price: Number(values.price),
      dailyServings: Number(values.dailyServings),
      stockQty: Number(values.stockQty),
      isAvailable: form.elements.isAvailable.checked,
    };
    const errorBox = form.querySelector('.form-error');
    errorBox.hidden = true;
    try {
      const button = form.querySelector('[type=submit]');
      if (editing) {
        const saved = await withBusy(button, 'Saving…', () => put(`/vendor/menu/${editing.itemId}`, body));
        items[items.findIndex((i) => i.itemId === saved.itemId)] = saved;
        toast(`${saved.itemName} updated.`);
      } else {
        const created = await withBusy(button, 'Adding…', () => post('/vendor/menu', body));
        items.push(created);
        items.sort((a, b) => a.categoryName.localeCompare(b.categoryName) || a.itemName.localeCompare(b.itemName));
        toast(`${created.itemName} added to your menu.`);
      }
      dialog.close();
      draw();
    } catch (error) {
      if (error.status === 409) setFieldError(form.elements.itemName, error.message);
      else {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      }
    }
  });

  // ---------------------------------------------------------- row buttons
  tableBox.addEventListener('click', async (e) => {
    const row = e.target.closest('[data-id]');
    if (!row) return;
    const item = items.find((i) => i.itemId === Number(row.dataset.id));
    if (e.target.closest('[data-edit]')) {
      openDialog(item);
    } else if (e.target.closest('[data-delete]')) {
      const ok = await confirmDialog(`Remove ${item.itemName} from your menu? Past orders keep it in their history.`,
        { title: 'Remove item', confirmLabel: 'Remove' });
      if (!ok) return;
      try {
        row.classList.add('is-busy');
        await del(`/vendor/menu/${item.itemId}`);
        items.splice(items.indexOf(item), 1);
        toast(`${item.itemName} removed.`);
        draw();
      } catch (error) {
        row.classList.remove('is-busy');
        toast(error.message, 'error');
      }
    }
  });

  // Turn an item on or off right from the table (PUT with the same values).
  tableBox.addEventListener('change', async (e) => {
    const toggle = e.target.closest('[data-toggle]');
    if (!toggle) return;
    const row = toggle.closest('[data-id]');
    const item = items.find((i) => i.itemId === Number(row.dataset.id));
    toggle.disabled = true;
    try {
      const saved = await put(`/vendor/menu/${item.itemId}`, {
        itemName: item.itemName, description: item.description, categoryId: item.categoryId,
        price: item.price, dailyServings: item.dailyServings, stockQty: item.stockQty,
        isAvailable: toggle.checked,
      });
      Object.assign(item, saved);
      row.classList.toggle('row-off', !saved.isAvailable);
      toast(`${saved.itemName} is ${saved.isAvailable ? 'on sale' : 'hidden from customers'}.`);
    } catch (error) {
      toggle.checked = !toggle.checked;
      toast(error.message, 'error');
    } finally {
      toggle.disabled = false;
    }
  });
}

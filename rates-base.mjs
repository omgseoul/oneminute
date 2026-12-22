import {dates, iso, dayMs} from './rate-model.mjs?v=20261211-rates';

// The API validates the same inclusive 366-day limit (including leap years).
export function limitBaseRange(from, to) {
  to.setCustomValidity('');
  try {
    dates(from.value, from.value);
    to.min = from.value;
    to.max = iso(Date.parse(from.value) + 365 * dayMs);
    if (to.value) dates(from.value, to.value);
  } catch (error) {
    to.setCustomValidity(error.message);
  }
}

export function createBaseRateLoader({api, getState, getProperty, root = document}) {
  const $ = id => root.getElementById(id);
  const dialog = $('baseDialog'), from = $('baseFrom'), slot = $('priceSlot');
  const host = $('baseRooms'), status = $('baseReference');
  const edited = new Set(), cached = new Map(), pending = new Map();
  let sequence = 0;
  host.addEventListener('input', event => {
    if (event.target.matches('[data-price-id]')) edited.add(event.target.dataset.priceId);
  });
  dialog.addEventListener('close', () => { sequence++; });

  function paint(rows, date, field) {
    for (const input of host.querySelectorAll('[data-price-id]')) {
      if (edited.has(input.dataset.priceId)) continue;
      const row = rows.find(row => String(row.room_id) === input.dataset.priceId && row.date === date);
      const price = row?.prices?.[field];
      input.value = typeof price === 'number' && Number.isFinite(price) && price > 0 ? String(price) : '';
      input.placeholder = row ? '미설정' : '요금 없음';
    }
  }

  async function readDay(property, date) {
    const key = property + ':' + date;
    if (!pending.has(key)) {
      const request = (async () => {
        let value = await api('get', {from: date, to: date});
        if (!dialog.open || getProperty() !== property || from.value !== date) return value.days || [];
        const rooms = getState()?.rooms || [];
        // Null prices in an existing row are deliberately unset, not missing data.
        if (rooms.some(room => !value.days?.some(row => row.date === date && Number(row.room_id) === Number(room.id)))) {
          value = await api('refresh', {from: date, to: date});
        }
        const rows = value.days || [];
        cached.set(key, rows);
        return rows;
      })();
      pending.set(key, request);
      request.finally(() => pending.delete(key)).catch(() => {});
    }
    return pending.get(key);
  }

  async function load({reset = false} = {}) {
    const id = ++sequence, property = getProperty(), date = from.value;
    const field = 'price' + slot.value;
    edited.clear();
    if (reset) cached.clear();
    status.classList.remove('error');
    paint([], date, field);
    try { dates(date, date); } catch {
      status.textContent = '시작일을 선택해주세요.';
      return;
    }
    const rows = cached.get(property + ':' + date) || getState()?.days || [];
    paint(rows, date, field);
    const label = date + ' 기준 · Daily Price ' + slot.value;
    status.textContent = label;
    if ((getState()?.rooms || []).every(room => rows.some(row => row.date === date && Number(row.room_id) === Number(room.id)))) return;
    status.textContent = label + ' · 불러오는 중…';
    const current = () => id === sequence && dialog.open && getProperty() === property;
    try {
      const value = await readDay(property, date);
      if (!current()) return;
      paint(value, date, field);
      status.textContent = label;
    } catch (error) {
      if (!current()) return;
      status.textContent = '기존 요금을 불러오지 못했습니다. 직접 입력하거나 다시 열어주세요.';
      status.classList.add('error');
    }
  }
  return {load};
}

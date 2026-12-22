const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), {JSDOM, VirtualConsole} = require('jsdom');
const modulePath = '../../rates-base.mjs';
const day = (date, room_id, price1, price2 = null) => ({date, room_id, prices: {price1, price2}, multiplier: 200});
const deferred = () => {let resolve, reject; const promise = new Promise((a, b) => {resolve = a; reject = b;}); return {promise, resolve, reject};};
async function fixture(api = async () => {throw Error('unexpected request');}) {
  const {createBaseRateLoader, limitBaseRange} = await import(modulePath);
  const w = new JSDOM(fs.readFileSync('rates.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), {virtualConsole: new VirtualConsole()}).window;
  const root = w.document, $ = id => root.getElementById(id);
  $('baseDialog').open = true;
  $('baseFrom').value = '2027-01-01';
  $('baseTo').value = '2027-01-31';
  $('priceSlot').innerHTML = '<option value="1">1</option><option value="2">2</option>';
  $('baseRooms').innerHTML = '<input type="number" data-price-id="1"><input type="number" data-price-id="2">';
  const state = {property: 'one', rooms: [{id: 1}, {id: 2}], days: []};
  const loader = createBaseRateLoader({api, getState: () => state, getProperty: () => state.property, root});
  return {w, $, state, loader, limitBaseRange, values: () => [...root.querySelectorAll('[data-price-id]')].map(e => e.value)};
}

test('opening uses start-day base price, slot changes reload and unset prices remain blank', async () => {
  const f = await fixture();
  try {
    f.state.days = [day('2027-01-01', 1, 80000, 90000), day('2027-01-01', 2, 120000), day('2027-01-02', 1, 999999)];
    await f.loader.load({reset: true}); assert.deepEqual(f.values(), ['80000', '120000']);
    f.$('priceSlot').value = '2'; await f.loader.load();
    assert.deepEqual(f.values(), ['90000', '']);
    assert.match(f.$('baseReference').textContent, /2027-01-01.*Daily Price 2/);
  } finally { f.w.close(); }
});

test('single-day read preserves manual typing and shares a pending read across price slots', async () => {
  const response = deferred(), calls = [];
  const f = await fixture((action, range) => {calls.push({action, range}); return response.promise;});
  try {
    const old = f.loader.load();
    f.$('priceSlot').value = '2'; const latest = f.loader.load();
    const input = f.$('baseRooms').firstElementChild;
    input.value = '123456'; input.dispatchEvent(new f.w.Event('input', {bubbles: true}));
    response.resolve({days: [day('2027-01-01', 1, 80000, 90000), day('2027-01-01', 2, 120000, 130000)]});
    await Promise.all([old, latest]);
    assert.deepEqual(calls, [{action: 'get', range: {from: '2027-01-01', to: '2027-01-01'}}]);
    assert.deepEqual(f.values(), ['123456', '130000']);
  } finally { f.w.close(); }
});

test('missing date reads only that day from provider; stored null prices do not trigger refresh', async () => {
  const calls = [];
  const f = await fixture(async (action, range) => {
    calls.push({action, range});
    return {days: action === 'get' ? [] : [day(range.from, 1, 85000), day(range.from, 2, null)]};
  });
  try {
    await f.loader.load(); assert.deepEqual(f.values(), ['85000', '']);
    assert.deepEqual(calls.map(c => c.action), ['get', 'refresh']);
    assert(calls.every(c => c.range.from === '2027-01-01' && c.range.to === c.range.from));
    f.$('priceSlot').value = '2'; await f.loader.load(); assert.equal(calls.length, 2);
  } finally { f.w.close(); }
});

test('late date responses, closed dialogs and property switches cannot overwrite current inputs', async () => {
  const requests = new Map();
  const f = await fixture((_, range) => {const r = deferred(); requests.set(range.from, r); return r.promise;});
  try {
    const old = f.loader.load();
    f.$('baseFrom').value = '2027-02-01'; const next = f.loader.load();
    requests.get('2027-02-01').resolve({days: [day('2027-02-01', 1, 200), day('2027-02-01', 2, 300)]}); await next;
    requests.get('2027-01-01').resolve({days: [day('2027-01-01', 1, 999), day('2027-01-01', 2, 999)]}); await old;
    assert.deepEqual(f.values(), ['200', '300']);
    f.$('baseFrom').value = '2027-03-01'; const closed = f.loader.load();
    f.$('baseDialog').open = false; f.$('baseDialog').dispatchEvent(new f.w.Event('close'));
    requests.get('2027-03-01').resolve({days: [day('2027-03-01', 1, 999)]}); await closed; assert.deepEqual(f.values(), ['', '']);
    f.$('baseDialog').open = true; f.$('baseFrom').value = '2027-04-01'; const switched = f.loader.load();
    f.state.property = 'two'; requests.get('2027-04-01').resolve({days: [day('2027-04-01', 1, 999)]});
    await switched; assert.deepEqual(f.values(), ['', '']);
  } finally { f.w.close(); }
});

test('failure keeps entered values and shows an explicit load error', async () => {
  const response = deferred(), f = await fixture(() => response.promise);
  try {
    const loading = f.loader.load(), input = f.$('baseRooms').firstElementChild;
    input.value = '50000'; input.dispatchEvent(new f.w.Event('input', {bubbles: true}));
    response.reject(Error('offline')); await loading;
    assert.equal(f.values()[0], '50000'); assert.match(f.$('baseReference').textContent, /불러오지 못/);
  } finally { f.w.close(); }
});

test('inclusive annual range allows leap year, rejects 367 days and clears errors after correction', async () => {
  const f = await fixture();
  try {
    const from = f.$('baseFrom'), to = f.$('baseTo');
    from.value = '2028-01-01'; to.value = '2028-12-31'; f.limitBaseRange(from, to);
    assert.equal(to.max, '2028-12-31'); assert(to.checkValidity());
    to.value = '2029-01-01'; f.limitBaseRange(from, to); assert(!to.checkValidity());
    to.value = '2028-06-01'; f.limitBaseRange(from, to); assert(to.checkValidity());
    to.value = '2027-12-31'; f.limitBaseRange(from, to); assert(!to.checkValidity());
  } finally { f.w.close(); }
});

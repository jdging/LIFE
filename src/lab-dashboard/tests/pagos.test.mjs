// Pagos parciales y deudas en US$ (2026-12-31).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const carry = (row) => ({ fecha: '2026-12-30', deudor: 'Pinki', acreedor: 'JD', nota: 'Notebook', ...row });

function load(respuesta) {
  const el = {};
  const get = (id) => (el[id] ||= { value: '', textContent: '', hidden: false, focus() {}, addEventListener() {}, querySelector: () => null });
  const pedidos = [];
  const ctx = {
    P1: 'JD', P2: 'Pinki', DATA: { arrastres: [] }, Object, Number, Math, Date, Array, Error,
    validDate: () => true, fmtPesos: (n) => `$${Math.round(n)}`, fmtUSD: (n) => `US$${Math.round(n * 100) / 100}`, fmtARSExact: (n) => `$${n}`,
    thisMonth: () => '2026-12', document: { getElementById: get, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
    FormData: class { entries() { return []; } },
    collectForm: () => ({ payload: { fecha: '2026-12-31', pagador: 'Pinki', moneda: 'ARS', monto: 200000, aplica_a: 7 }, errors: {} }),
    writeForm: async (kind, row, payload) => { pedidos.push(payload); return { result: { payment: await respuesta() } }; },
    liveMode: true, writePending: false, reloadPending: false, reloadFailed: false, inventoryAvailable: true, updateAvailability() {},
    activeForm: { kind: 'debt-pago', row: null, confirmed: false, pagoId: 'abc' },
  };
  vm.createContext(ctx);
  vm.runInContext(`${['function adaptCarryovers(', 'function deudaQueda('].map((f) => `${cut(f, '\n}\n')}\n}`).join('\n')}
    ${cut('function quienDebe(', '\n}\n')}
}
    ${cut('function deudaQuedaTexto(', 'function describeForm(')}
    ${cut('async function handleFormSubmit(', "document.getElementById('life-form').addEventListener")}`, ctx);
  ctx.DATA.arrastres = ctx.adaptCarryovers([carry({ id: 7, monto: 827500, moneda: 'USD', monto_usd: 500 })]);
  return { ctx, el, pedidos, revisar: () => ctx.handleFormSubmit({ preventDefault() {}, currentTarget: {} }) };
}
const vista = { antes: 827500, despues: 627500, saldado_todo: false, repetido: false,
  dolar: { venta: 1655, obtenida_en: new Date().toISOString() }, partes: [{ moneda: 'USD', monto: 120.8459, aplica_a: 7, nota: 'Notebook', debia: 500 }] };

test('Revisar simula en el servidor y muestra debía, paga y queda', async () => {
  const f = load(() => vista);
  await Promise.all([f.revisar(), f.revisar()]);
  assert.equal(f.pedidos.length, 1, 'doble toque = una sola revisión');
  assert.equal(f.pedidos[0].simular, true);
  assert.match(f.el['form-confirm'].textContent, /debía US\$500, paga US\$120.85, queda US\$379.15/);
  assert.match(f.el['form-confirm'].textContent, /antes Pinki le debe a JD \$827500; ahora Pinki le debe a JD \$627500/);
  assert.match(f.el['form-confirm'].textContent, /Oficial venta \$1655/);
  assert.equal(JSON.stringify(f.ctx.activeForm.payload.esperado), JSON.stringify({ antes: 827500, dolar: 1655, partes: vista.partes }));
  assert.equal(f.ctx.activeForm.payload.simular, false);
  assert.equal(f.ctx.activeForm.payload.pago_id, 'abc');
});

test('si el servidor rechaza, se queda en el formulario con el motivo', async () => {
  const f = load(() => { throw new Error('HTTP 400: De esa deuda quedan $ 100.'); });
  await f.revisar();
  assert.equal(f.ctx.activeForm.confirmed, false);
  assert.equal(f.el['form-errors'].textContent, 'De esa deuda quedan $ 100.');
});

test('un pago ya guardado no se vuelve a ofrecer', async () => {
  const f = load(() => ({ pago_id: 'abc', repetido: true }));
  await f.revisar();
  assert.equal(f.ctx.activeForm.confirmed, false);
  assert.match(f.el['form-errors'].textContent, /ya había quedado guardado/);
});

test('lo que queda descuenta los pagos en la moneda de la deuda', () => {
  const { ctx } = load(() => vista);
  ctx.DATA.arrastres = ctx.adaptCarryovers([carry({ id: 7, monto: 827500, moneda: 'USD', monto_usd: 500 }),
    carry({ id: 8, deudor: 'JD', acreedor: 'Pinki', monto: 165500, moneda: 'USD', monto_usd: 100, tipo: 'pago', aplica_a: 7, pago_id: 'x' })]);
  assert.equal(ctx.deudaQueda(ctx.DATA.arrastres[0]).usd, 400);
  assert.equal(ctx.deudaQueda(ctx.DATA.arrastres[0]).pesos, 662000);
});

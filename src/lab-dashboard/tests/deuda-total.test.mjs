// La tarjeta de deuda incluye los fijos marcados en meses sin cerrar (2026-12-31).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const slice = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const plain = (value) => JSON.parse(JSON.stringify(value));

// Fijos y proporción reales de diciembre 2026.
const FIJOS = [
  { id: 110, nombre: 'Seguro casa', monto: 21335 },
  { id: 112, nombre: 'Alquiler', monto: 1460140 },
  { id: 124, nombre: 'Expensas', monto: 72644 },
].map((f) => ({ ...f, pct1: 68.6751, pct2: 31.3249 }));
const TODOS = { 110: 'JD', 112: 'JD', 124: 'Pinki' };
const abierto = (mes, pagos, extra = {}) => ({ mes, pagos, yaTransferido: null, cerrado: false, ...extra });

function load({ deuda = { deudor: 'Pinki', acreedor: 'JD', monto: 380533.51 }, fijosAbiertos = [], hoy = '2026-12', fetchJSON } = {}) {
  const elements = {};
  const ctx = {
    DATA: { deudaPendiente: deuda, fijosAbiertos, loadErrors: {} }, FIJOS, fetchJSON,
    document: { getElementById: (id) => (elements[id] ||= { textContent: '', classList: { add() {}, remove() {} } }) },
    thisMonth: () => hoy,
  };
  vm.createContext(ctx);
  vm.runInContext(`const P1 = 'JD', P2 = 'Pinki';
    ${slice('const MESES_LARGO = ', 'const MESES_CORTO = ')}
    ${slice('const escapeHtml = ', 'const fmtARS = ')}
    const fmtARS = (n) => '$ ' + n;
    ${slice('const fmtPesos = ', 'const fmtPct = ')}
    ${slice('function computeArranqueMes(', '// Qué proporción usa el reporte')}
    function buildArranqueReport(month, debt) { return computeArranqueMes(FIJOS, debt); }
    ${slice('const FIJOS_EN_DEUDA_DESDE = ', 'async function loadLive(')}
    ${slice('function renderDeudaCard(', '// ── EN QUÉ SE FUE')}
    Object.assign(this, { deudaTotal, renderDeudaCard, deudaDesgloseHtml, mesParaMarcar, fetchFijosAbiertos, computeArranqueMes, computeArranqueNeto });`, ctx);
  ctx.renderDeudaCard();
  return { ctx, monto: elements['g-deuda'].textContent, quien: elements['g-deuda-quien'].textContent };
}

test('un mes abierto: la tarjeta da lo mismo que la hoja del Arranque', () => {
  const { ctx, monto, quien } = load({ fijosAbiertos: [abierto('2026-12', TODOS)] });
  const hoja = ctx.computeArranqueMes(FIJOS, ctx.DATA.deudaPendiente);
  const neto = plain(ctx.computeArranqueNeto(hoja.lines, TODOS, hoja.deuda).neto);
  assert.deepEqual(neto, { deudor: 'Pinki', acreedor: 'JD', monto: 794716 });
  assert.equal(ctx.deudaTotal().total, 794716);
  assert.equal(monto, '$ 794716');
  assert.match(quien, /Pinki le debe a JD · incluye fijos de diciembre/);
});

test('Pinki paga las expensas de enero: suma parcial y avisa lo que falta', () => {
  const { ctx } = load({ fijosAbiertos: [abierto('2026-12', TODOS), abierto('2027-01', { 124: 'Pinki' })] });
  assert.deepEqual(plain(ctx.deudaTotal().meses.map((m) => [m.mes, m.saldo])), [['2026-12', 414182], ['2027-01', -49888]]);
  assert.equal(ctx.deudaTotal().total, 794716 - 49888);
  const html = ctx.deudaDesgloseHtml();
  assert.match(html, /Expensas <small>· pagó Pinki<\/small><\/span>\s*<span>JD debe \$ 49\.888/);
  assert.match(html, /Parcial: falta marcar Seguro casa, Alquiler\./);
  assert.match(html, /openArranque\('2026-12'\)">Revisar y cerrar diciembre/);
  assert.match(html, /openArranque\('2027-01'\)">Completar fijos de enero/);
});

test('sin deuda de gastos la tarjeta muestra igual los fijos; cerrado o sin marcas no cuenta', () => {
  const cero = { deudor: null, acreedor: null, monto: 0 };
  assert.equal(load({ deuda: cero, fijosAbiertos: [abierto('2026-12', TODOS)] }).monto, '$ 414182');
  for (const mes of [abierto('2026-12', TODOS, { cerrado: true }), abierto('2026-12', {})]) {
    const { monto, quien } = load({ deuda: cero, fijosAbiertos: [mes] });
    assert.deepEqual([monto, quien], ['$0', 'sin deuda pendiente']);
  }
});

test('mes reabierto: descuenta lo ya transferido, también si quedó sin marcas', () => {
  const yaTransferido = { deudor: 'Pinki', acreedor: 'JD', monto: 794716 };
  assert.equal(load({ fijosAbiertos: [abierto('2026-12', TODOS, { yaTransferido })] }).ctx.deudaTotal().total, 0);
  assert.equal(load({ fijosAbiertos: [abierto('2026-12', {}, { yaTransferido })] }).ctx.deudaTotal().total, 380534 - 794716);
});

test('si no se leyeron los fijos nunca muestra el número menor como total', () => {
  const { ctx, monto, quien } = load({ fijosAbiertos: null });
  assert.equal(monto, 'Incompleta');
  assert.match(quien, /Faltan los fijos/);
  assert.match(ctx.deudaDesgloseHtml(), /role="alert"/);
});

test('lee hasta cinco meses, nunca antes de enero 2027, y rechaza una respuesta de otro mes', async () => {
  const pedidos = [];
  const { ctx } = load({ fetchJSON: async (path) => { pedidos.push(path.slice(-7)); return { mes: path.slice(-7), pagos: {}, cierre: null }; } });
  assert.equal((await ctx.fetchFijosAbiertos('2027-11')).length, 5);
  assert.deepEqual(pedidos.splice(0), ['2027-08', '2027-09', '2027-10', '2027-11', '2027-12']);
  // Diciembre 2026 y anteriores ya se arreglaron por fuera: no son deuda.
  await ctx.fetchFijosAbiertos('2026-12');
  assert.deepEqual(pedidos.splice(0), ['2027-01']);
  await ctx.fetchFijosAbiertos('2027-01');
  assert.deepEqual(pedidos, ['2027-01', '2027-02']);
  await assert.rejects(load({ fetchJSON: async () => ({ mes: '2020-01', pagos: {} }) }).ctx.fetchFijosAbiertos('2027-01'));
});

test('marcar abre el primer mes incompleto, no el que ya está completo', () => {
  assert.equal(load({ fijosAbiertos: [abierto('2026-12', TODOS), abierto('2027-01', {})] }).ctx.mesParaMarcar(), '2027-01');
  assert.equal(load({ fijosAbiertos: [abierto('2026-12', {}), abierto('2027-01', {})] }).ctx.mesParaMarcar(), '2026-12');
  // Nada por marcar: sin botón, en vez de ofrecer un mes ya arreglado.
  const { ctx } = load({ fijosAbiertos: [abierto('2027-01', TODOS)] });
  assert.equal(ctx.mesParaMarcar(), null);
  assert.doesNotMatch(ctx.deudaDesgloseHtml(), /Marcar quién|null/);
});

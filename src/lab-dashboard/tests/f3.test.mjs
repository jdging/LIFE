import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Ejecutar desde la raíz del candidato: node --test src/lab-dashboard/tests/f3.test.mjs
// Límite: DOM y Chart.js simulados; la lectura con tecnología asistiva y el
// aspecto visual requieren revisión manual en navegador, sin servicios reales.

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const pure = source.slice(0, source.indexOf('function fijosDateLabel('));
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : ['2026-10-15T12:00:00Z'])); }
}
const elements = new Map();
function element(id) {
  if (!elements.has(id)) elements.set(id, {
    id, hidden: true, style: {}, innerHTML: '', textContent: '', attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
  });
  return elements.get(id);
}
const document = {
  getElementById: element,
  querySelector: () => element('composicion-bar'),
  querySelectorAll: () => [],
};
const api = runInNewContext(`${pure}
${source.slice(source.indexOf('// ── EN QUÉ SE FUE'), source.indexOf('function destroyChart('))}
${source.slice(source.indexOf('const CHART_PANELS = {'), source.indexOf('// ── TABLA DE DETALLE (GASTOS)'))}
${source.slice(source.indexOf('function renderIncomeLines('), source.indexOf('// ── VISTA SUPERMERCADO'))}
${source.slice(source.indexOf('function renderFijosDetail('), source.indexOf('function renderCuotasDetail('))}
${source.slice(source.indexOf('function renderCuotasDetail('), source.indexOf('// Detalle de deuda:'))}
({ DATA, computePeriod, getRowPct, applyPersonaFiltro, expenseAmount, fixedAmount,
  computeFixedForPersona, filterCuotasComprometidas, filterGastosPeriod, getMonthsInPeriod,
  setFilter(value) { personaFiltro = value; fijosPersonaFiltro = value; },
  setIncomeFilter(value) { incomePersonaFiltro = value; },
  setPeriod(value) { period = value; },
  setOpen(value) { grupoAbierto = value; },
  renderGrupos, resumenGrupos, creditoDelPeriodo, toggleChartPanel, renderIncomeLines,
  renderFijosDetail, renderCuotasDetail, renderCreditoDetail })`, {
  document,
  renderChart(key, canvas, config) { element('chart-config-' + key).config = config; },
  destroyChart(key) { element('destroy-' + key).called = true; },
  fmtARS,
  Date: FixedDate,
});

function fmtARS(value) { return '$' + Number(value).toFixed(2); }
const summaries = [
  { mes: '2026-01', proporcion_jd: 69, proporcion_pinki: 31, total_ingresos: 1000 },
  { mes: '2026-02', proporcion_jd: 20, proporcion_pinki: 80, total_ingresos: 1000 },
];
const shared = (fecha, monto, cuota_nro = 1, extra = {}) => ({
  fecha, monto, cuota_nro, cuotas_total: cuota_nro > 1 ? 3 : 1,
  categoria: 'Hogar', subcategoria: 'Alquiler', tipo_proporcion: 'dinamico', ...extra,
});
api.DATA.resumen = summaries;
api.DATA.gastos = [
  shared('2026-01-05', 100),
  shared('2026-01-06', 60, 2, { medio_pago: 'Crédito' }),
  shared('2026-02-05', 100),
  shared('2026-01-07', 50, 1, { tipo_proporcion: 'custom', proporcion_jd: 0 }),
];
api.DATA.fijos = [
  { id: '1', fijo_grupo_id: '1', vigente_desde: '2026-01-01', activo: 1,
    nombre: 'Alquiler', categoria: 'Hogar', periodicidad: 'mensual', responsable: 'Común',
    tipo_proporcion: 'dinamico', medio_pago: 'Crédito', monto_mensual: 100 },
];
api.DATA.ingresos = Array.from({ length: 9 }, (_, i) => ({
  fecha: `2026-${String(i + 1).padStart(2, '0')}-10`, persona: 'JD', monto: 100 + i,
}));
api.setPeriod(api.computePeriod('month', { month: '2026-01' }));
api.setFilter('pinki_comun');
assert.equal(api.getRowPct(api.DATA.gastos[3]).pct1, 0, 'Cero custom se conserva');
assert.equal(api.expenseAmount(api.DATA.gastos[0]), 31, 'Pinki: $31 de $100');
assert.equal(api.expenseAmount(api.DATA.gastos[1]), 18.6, 'Cuota mensual usa reparto del mes');
assert.equal(api.fixedAmount(api.DATA.fijos[0], '2026-01'), 31);
assert.equal(api.fixedAmount(api.DATA.fijos[0], '2026-02'), 80, 'Fijo dinámico cambia de mes');
assert.equal(api.fixedAmount({ ...api.DATA.fijos[0], tipo_proporcion: 'custom', proporcion_jd: 0 }, '2026-01'), 100);
assert.equal(api.expenseAmount(api.DATA.gastos[2]), 80, 'Gasto dinámico cambia de mes');
assert.equal(api.computeFixedForPersona('pinki_comun'), 31);
assert.equal(api.filterCuotasComprometidas('2026-01-01', '2026-01-31').length, 1);
assert.equal(api.filterCuotasComprometidas('2026-02-01', '2026-02-28').length, 0);
assert.equal(api.expenseAmount(api.DATA.gastos[3]), 50, 'Custom 0% JD deja 100% a Pinki');
api.setFilter('jd');
assert.equal(api.applyPersonaFiltro(api.DATA.gastos).length, 0, 'JD puro excluye gastos compartidos');
api.setFilter('jd_comun');
assert.equal(api.expenseAmount(api.DATA.gastos[0]), 69);
assert.equal(api.applyPersonaFiltro(api.DATA.gastos).length, 3, 'JD+Común excluye personal de Pinki');
api.setFilter('pinki');
assert.equal(api.applyPersonaFiltro(api.DATA.gastos).length, 1, 'Pinki pura muestra solo 100% personal');
api.setFilter('comun');
assert.equal(api.applyPersonaFiltro(api.DATA.gastos).length, 3, 'Comunes excluye gasto personal');

// "En qué se fue": fijos primero, suma igual a la tarjeta y sin pagos entre ellos.
const conGrupo = (monto, grupo, extra = {}) => shared('2026-01-05', monto, 1, { id: String(monto), grupo, descripcion_original: `g${monto}`, ...extra });
const gastosPrevios = api.DATA.gastos;
api.DATA.gastos = [conGrupo(100, 'Casa'), conGrupo(300, 'Comida en casa'), conGrupo(20, 'Mascotas'), conGrupo(7, 'Transporte'),
  conGrupo(5, undefined, { descripcion_original: '<img src=x>' }), conGrupo(999, 'Entre nosotros')];
const eneroRows = () => api.applyPersonaFiltro(api.filterGastosPeriod('2026-01-01', '2026-01-31'));
assert.equal(eneroRows().length, 5, 'Un pago entre JD y Pinki no es un gasto del período');
assert.equal(api.filterGastosPeriod('2026-01-01', '2026-01-31', true).length, 1);
const filas = JSON.parse(JSON.stringify(api.resumenGrupos(eneroRows(), 1000)));
assert.deepEqual(filas.map((f) => [f.nombre, f.monto]), [['Fijos', 1000], ['Comida en casa', 300], ['Casa', 100],
  ['Comer afuera', 0], ['Otros', 27], ['Sin grupo', 5]]);
api.setFilter('jd_comun');
assert.equal(api.resumenGrupos(eneroRows(), 0)[1].monto, 207, 'Cada grupo usa la parte de la persona filtrada');
api.setFilter('comun');
element('grupos-lista').querySelectorAll = () => [];
api.setOpen('Sin grupo');
api.renderGrupos(eneroRows(), 1000);
assert.match(element('grupos-total').textContent, /1\.432 · Comunes/);
const gruposHtml = element('grupos-lista').innerHTML;
assert.match(gruposHtml, /data-grupo="Sin grupo" aria-expanded="true"/);
assert.match(gruposHtml, /openForm\('expense-edit'/, 'Un gasto sin grupo se puede ubicar desde el resumen');
assert.match(gruposHtml, /&lt;img src=x&gt;/);
assert.doesNotMatch(gruposHtml, /<img/);
assert.match(gruposHtml, /Pagos entre ustedes: [^·]*999 · no suman como gasto/);
// La tarjeta de crédito cobra todo: un pago entre ellos con Crédito sigue en su total.
api.DATA.gastos = [conGrupo(50, 'Casa', { medio_pago: 'Crédito' }), conGrupo(999, 'Entre nosotros', { medio_pago: 'Crédito' })];
assert.deepEqual(Array.from(api.creditoDelPeriodo(), (r) => r.monto), [50, 999]);
api.DATA.gastos = gastosPrevios;

api.setFilter('pinki_comun');
api.renderFijosDetail();
assert.match(element('fijos-detail-inner').innerHTML, /31[^<]* de [^<]*100/);
assert.match(element('fijos-detail-inner').innerHTML, /2026-01/);
api.renderCuotasDetail();
assert.match(element('cuotas-detail-inner').innerHTML, /18,6[^<]* de [^<]*60/);
api.renderCreditoDetail();
assert.match(element('credito-detail-inner').innerHTML, /18,6[^<]* de [^<]*60/);
assert.match(element('credito-detail-inner').innerHTML, /Alquiler · fijo[\s\S]*31[^<]* de [^<]*100/);

for (const viejo of ['gastos-pie', 'gastos-bar', 'comp-legend', 'gastos-drilldown-box', 'filtro-cat-tabla']) {
  assert.ok(!html.includes(viejo), `${viejo} ya no existe`);
}
assert.ok(html.indexOf('id="grupos-panel"') < html.indexOf('id="tabla-panel"'));
assert.match(html, /id="inc-lines-body" hidden/);
assert.match(source, /id="fijos-evolution-body" hidden/);
for (const name of ['incLines']) {
  assert.match(html, new RegExp(`toggleChartPanel\\('${name}'\\)`));
}
assert.match(source, /function setFijosPersonaFiltro\(/);
assert.match(source, /function setIncomePersonaFiltro\(/);
assert.match(source, /function toggleFijosEvolutionChart\(/);
for (const label of ['Filtrar tabla de gastos']) {
  assert.ok(html.includes(label));
}
for (const id of ['chart-inc-lines']) {
  assert.match(html, new RegExp(`<canvas id="${id}"[^>]*role="img"[^>]*aria-label="[^"]+"[^>]*aria-describedby="${id}-data"`));
  assert.match(html, new RegExp(`<details class="chart-data" id="${id}-data"><summary>`));
}
assert.match(source, /id="fijos-evolution-chart"[^>]*aria-describedby="fijos-evolution-chart-data"/);
assert.match(source, /id="fijos-evolution-chart-data"><summary>/);
api.toggleChartPanel('incLines');
assert.equal(element('inc-lines-body').hidden, false);
assert.equal(element('inc-lines-show').attributes['aria-expanded'], 'true');
api.toggleChartPanel('incLines');
assert.equal(element('inc-lines-body').hidden, true);
assert.equal(element('inc-lines-show').attributes['aria-expanded'], 'false');

api.setPeriod({ from: '2026-01-01', to: '2026-09-30' });
element('inc-lines-body').hidden = false;
api.renderIncomeLines();
assert.equal(element('chart-config-inc-lines').config.data.labels.length, 9, 'La evolución acepta más de seis meses');
assert.equal(element('inc-lines-range-note').textContent, '9 meses del período seleccionado');
assert.match(element('chart-inc-lines-data').innerHTML, /2026-09-30/);
assert.match(element('chart-inc-lines-data').innerHTML, /<th scope="col">JD<\/th>/);
assert.match(element('chart-inc-lines-data').innerHTML, /<th scope="col">Pinki<\/th>/);
assert.match(element('chart-inc-lines-data').innerHTML, /\$\s*108/);
api.setIncomeFilter('jd');
api.renderIncomeLines();
assert.equal(element('chart-config-inc-lines').config.data.datasets.length, 1, 'Filtro de ingresos reduce la serie visible');
assert.doesNotMatch(element('chart-inc-lines-data').innerHTML, /<th scope="col">Pinki<\/th>/);
assert.match(element('chart-inc-lines').attributes['aria-label'], /Persona: JD/);
api.setIncomeFilter('pinki');
api.setPeriod({ from: '2026-01-01', to: '2026-01-31' });
api.renderIncomeLines();
assert.match(element('chart-inc-lines-data').innerHTML, /<th scope="col">Pinki<\/th>/);
assert.doesNotMatch(element('chart-inc-lines-data').innerHTML, /2026-09/);
assert.match(element('chart-inc-lines-data').innerHTML, /\$\s*0/);
api.DATA.resumen = [summaries[0], { mes: '2026-02', proporcion_jd: 50, proporcion_pinki: 50, total_ingresos: 0 }];
assert.equal(api.getRowPct(api.DATA.gastos[2]).pct2, 31, 'Mes sin salarios hereda último mes con ingresos');

// La evolución desplegable usa la proporción de cada mes y debe caer a cero
// desde la baja; una versión inactiva conserva el monto histórico en la fila.
let fixedEvolutionConfig;
class MarchDate extends Date {
  constructor(...args) { super(...(args.length ? args : ['2026-03-16T12:00:00Z'])); }
}
const fixedEvolutionApi = runInNewContext(`${pure}
function fijosDateLabel(date) { return date; }
${source.slice(source.indexOf('function renderChartData('), source.indexOf('// ── TABLA DE DETALLE (GASTOS)'))}
${source.slice(source.indexOf('function toggleFijosEvolutionChart('), source.indexOf('function openFijosInfo('))}
({ DATA, toggleFijosEvolutionChart, selectGroup(id) { fijosSelectedGroup = id; },
   selectFilter(value) { fijosPersonaFiltro = value; } })`, {
  Date: MarchDate,
  document,
  Chart: class { constructor(_canvas, config) { fixedEvolutionConfig = config; } destroy() {} },
});
fixedEvolutionApi.DATA.fijos = [
  { id: '41', fijo_grupo_id: '41', vigente_desde: '2026-01-01', activo: 1,
    monto_mensual: 100, responsable: 'Común', tipo_proporcion: 'dinamico' },
  { id: '42', fijo_grupo_id: '41', vigente_desde: '2026-03-01', activo: 0,
    monto_mensual: 100, responsable: 'Común', tipo_proporcion: 'dinamico' },
];
fixedEvolutionApi.DATA.resumen = [
  { mes: '2026-01', proporcion_jd: 60, proporcion_pinki: 40, total_ingresos: 1000 },
  { mes: '2026-02', proporcion_jd: 20, proporcion_pinki: 80, total_ingresos: 1000 },
];
fixedEvolutionApi.selectGroup('41');
fixedEvolutionApi.selectFilter('jd_comun');
fixedEvolutionApi.toggleFijosEvolutionChart();
assert.deepEqual(Array.from(fixedEvolutionConfig.data.datasets[0].data), [60, 20, 0]);
assert.equal(element('fijos-evolution-show').attributes['aria-expanded'], 'true');
assert.match(element('fijos-evolution-chart-data').innerHTML, /2026-01[\s\S]*\$\s*60/);
assert.match(element('fijos-evolution-chart-data').innerHTML, /2026-02[\s\S]*\$\s*20/);
assert.match(element('fijos-evolution-chart-data').innerHTML, /2026-03[\s\S]*\$\s*0/);
assert.match(element('fijos-evolution-chart').attributes['aria-label'], /JD\+Común/);

assert.match(source, /fetchJSON\('\/api\/expenses'\), fetchJSON\('\/api\/income'\)/,
  'La carga en vivo pide movimientos históricos sin filtro mensual');
assert.match(source, /fetchJSON\('\/api\/fixed\/versions'\), fetchJSON\('\/api\/summary'\)/,
  'La carga en vivo pide versiones y porcentajes históricos');
console.log('F3: cuotas, filtros, reparto mensual, controles y rango: OK');

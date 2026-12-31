import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const block = source.slice(source.indexOf('const ALQUILER = {'), source.indexOf('function alquilerFijo('));
const api = runInNewContext(`${block}\n({ alquilerFechas, alquilerMonto, alquilerEstado, iclFilasValidas, alquilerDesde })`);

// 30,03 / 36,54 / 39,19 son publicados por el BCRA; el de febrero 2027 es sintético.
const serie = [['2027-01-16', 39.19], ['2026-10-01', 36.54], ['2026-02-01', 30.03]]
  .map(([fecha, valor]) => ({ fecha, valor }));
const conFebrero = [{ fecha: '2027-02-01', valor: 39.67 }, ...serie];
const cargado = (monto) => () => monto;

assert.equal(api.alquilerFechas('2026-12-25').proximo, '2027-02-01');
assert.equal(api.alquilerFechas('2027-02-01').proximo, '2027-06-01');
assert.equal(api.alquilerFechas('2027-02-01').anterior, '2027-02-01');
assert.equal(api.alquilerMonto(serie, '2026-10-01').monto, 1460140);
assert.equal(api.alquilerMonto(serie, '2026-10-01').oficial, true);

const parcial = api.alquilerEstado('2026-12-25', serie, cargado(1460140), true);
assert.deepEqual([parcial.objetivo, parcial.calculo.monto, parcial.calculo.oficial, parcial.destacado, parcial.dias].join(),
  ['2027-02-01', 1566034, false, true, 38].join());

const oficial = api.alquilerEstado('2027-01-20', conFebrero, cargado(1460140), true);
assert.equal(oficial.calculo.oficial, true);
assert.equal(oficial.destacado, true);

const vencido = api.alquilerEstado('2027-02-05', conFebrero, cargado(1460140), true);
assert.equal([vencido.objetivo, vencido.vencido].join(), '2027-02-01,true');

const monto = api.alquilerMonto(conFebrero, '2027-02-01').monto;
const aplicado = api.alquilerEstado('2027-02-05', conFebrero, cargado(monto), true);
assert.equal([aplicado.objetivo, aplicado.destacado].join(), '2027-06-01,false');

const anticipado = api.alquilerEstado('2027-01-20', conFebrero,
  (fecha) => (fecha >= '2027-02-01' ? monto : 1460140), true);
assert.equal([anticipado.objetivo, anticipado.destacado].join(), '2027-06-01,false');

const sinVivo = api.alquilerEstado('2027-02-05', conFebrero, cargado(1460140), false);
assert.equal(sinVivo.vencido, false);
assert.equal(sinVivo.actual, null);

const sinApi = api.alquilerEstado('2026-12-25', null, cargado(1460140), true);
assert.equal(sinApi.objetivo, '2027-02-01');
assert.equal(sinApi.calculo, null);

// Respuesta externa rara o maliciosa: se descarta, no se pinta ni rompe.
assert.equal(JSON.stringify(api.iclFilasValidas([{ fecha: '2026-02-01', valor: 30.03 }, null, { fecha: '2027-01-<img src=x>', valor: 39 },
  { fecha: '2027-01-02', valor: 'x' }, { fecha: '2027-01-03', valor: 0 }, { valor: 1 }])), '[{"fecha":"2026-02-01","valor":30.03}]');
assert.equal(api.iclFilasValidas({}).length, 0);
// Vencido: se carga desde el mes en curso; a futuro, desde la fecha del ajuste.
assert.equal(api.alquilerDesde('2026-10-01', '2026-12-31'), '2026-12-01');
assert.equal(api.alquilerDesde('2027-02-01', '2027-02-05'), '2027-02-01');
assert.equal(api.alquilerDesde('2027-02-01', '2027-01-20'), '2027-02-01');
// Un monto redondeado cuenta como cargado.
assert.equal(api.alquilerEstado('2026-12-25', serie, cargado(1460000), true).vencido, false);
assert.match(source, /try \{ renderAlquilerAviso\(\); \} catch/);

// Render completo con DOM falso: parcial, oficial y API caída.
const ui = source.slice(source.indexOf('const ALQUILER = {'), source.indexOf('loadAll().then('));
const box = { classList: { toggle() {} } };
const view = runInNewContext(`${ui}\n({ renderAlquilerAviso, set(rows, estado) { iclCache = rows; iclEstado = estado; } })`, {
  document: { getElementById: () => box },
  currentView: 'gastos', liveMode: true, writePending: false, reloadPending: false, reloadFailed: false,
  DATA: { fijos: [] },
  fijosVigentes: () => [{ id: 1, subcategoria: 'Alquiler', monto_estimado: 1460140 }],
  fmtARS: (n) => `$${n}`,
  todayLocalISO: () => '2027-01-20',
  fijosLastDay: (month) => `${month}-31`,
});
view.set(serie, 'ok');
view.renderAlquilerAviso();
assert.match(box.innerHTML, /parcial con ICL al 16\/01/);
assert.doesNotMatch(box.innerHTML, /Actualizar alquiler/);
view.set(conFebrero, 'ok');
view.renderAlquilerAviso();
assert.match(box.innerHTML, /oficial \(ICL del BCRA\)/);
assert.match(box.innerHTML, /Actualizar alquiler/);
view.set(null, 'error');
view.renderAlquilerAviso();
assert.match(box.innerHTML, /No pudimos consultar/);
assert.match(box.innerHTML, /arquiler\.com\/\?amount=1200000/);

console.log('alquiler-icl: OK');

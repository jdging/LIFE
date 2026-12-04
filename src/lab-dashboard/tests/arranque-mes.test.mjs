import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

// Arranque de mes: cálculo puro (registros SINTÉTICOS salvo los montos de
// dic-2026 que Juan validó en el plan). Slice estándar de los tests de app.js.
const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const start = source.indexOf('function getMonthProportion(');
const end = source.indexOf('// ── ESTADO', start);
assert.ok(start >= 0 && end > start);
const sliceCode = source.slice(start, end);

function load(resumen = []) {
  const ctx = { DATA: { resumen, gastos: [] }, P1: 'JD', P2: 'Pinki', getRowPct: () => ({ pct1: 50, pct2: 50 }) };
  runInNewContext(`${sliceCode}
    this.computeArranqueMes = computeArranqueMes; this.isArranqueFijo = isArranqueFijo;
    this.arranqueProportionInfo = arranqueProportionInfo; this.arranqueIcon = arranqueIcon;
    this.arranqueDebtPesos = arranqueDebtPesos; this.computeArranqueNeto = computeArranqueNeto; this.arranquePagoReparto = arranquePagoReparto;`, ctx);
  return ctx;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const dyn = (nombre, monto, pct1 = 68.6751, medio = 'Transferencia') => ({ nombre, monto, pct1, pct2: 100 - pct1, medio_pago: medio });

// Desde 2026-12-04 el arranque ya no asume un pozo común: cada uno paga
// fijos ENTEROS y computeArranqueNeto calcula la transferencia final.
const DIC = [
  { ...dyn('Alquiler', 1460140), id: '11' },
  { ...dyn('expensas noviembre', 72644), id: '12' },
  { ...dyn('Seguro casa', 21335, 68.6751, 'Débito'), id: '13' },
];
const DEUDA_DIC = { deudor: 'Pinki', acreedor: 'JD', monto: 381881.91 };

test('dic-2026 real: lo que le toca a cada uno', () => {
  const { computeArranqueMes } = load();
  const r = plain(computeArranqueMes(DIC, DEUDA_DIC));
  assert.equal(r.total, 1554119);
  assert.deepEqual(r.parte, { JD: 1067293, Pinki: 486826 });
  assert.deepEqual(r.deuda, { deudor: 'Pinki', acreedor: 'JD', monto: 381882 });
  r.lines.forEach((line) => assert.equal(line.jd + line.pinki, line.total));
});

test('dic-2026 real: JD paga alquiler + seguro, Pinki expensas → Pinki le transfiere 796.064 a JD', () => {
  const { computeArranqueMes, computeArranqueNeto } = load();
  const r = computeArranqueMes(DIC, DEUDA_DIC);
  const n = plain(computeArranqueNeto(r.lines, { 11: 'JD', 12: 'Pinki', 13: 'JD' }, r.deuda));
  assert.deepEqual(n.pagado, { JD: 1481475, Pinki: 72644 });
  assert.deepEqual(n.fijos, { deudor: 'Pinki', acreedor: 'JD', monto: 414182 });
  assert.deepEqual(n.neto, { deudor: 'Pinki', acreedor: 'JD', monto: 796064 });
  assert.equal(n.completo, true);
  // Con la deuda ya saldada antes (como hicieron en diciembre): sólo los fijos.
  const sinDeuda = computeArranqueMes(DIC, null);
  assert.equal(computeArranqueNeto(sinDeuda.lines, { 11: 'JD', 12: 'Pinki', 13: 'JD' }, sinDeuda.deuda).neto.monto, 414182);
});

test('la transferencia se da vuelta si Pinki paga lo grande', () => {
  const { computeArranqueMes, computeArranqueNeto } = load();
  const r = computeArranqueMes(DIC, DEUDA_DIC);
  const n = plain(computeArranqueNeto(r.lines, { 11: 'Pinki', 12: 'Pinki', 13: 'JD' }, r.deuda));
  assert.deepEqual(n.fijos, { deudor: 'JD', acreedor: 'Pinki', monto: 1045958 });
  assert.deepEqual(n.neto, { deudor: 'JD', acreedor: 'Pinki', monto: 664076 });
});

test('fijo sin elegir: provisorio y no entra en la cuenta', () => {
  const { computeArranqueMes, computeArranqueNeto } = load();
  const r = computeArranqueMes(DIC, DEUDA_DIC);
  const n = plain(computeArranqueNeto(r.lines, { 12: 'Pinki', 13: 'JD' }, r.deuda));
  assert.equal(n.completo, false);
  assert.deepEqual(n.pendientes.map((l) => l.nombre), ['Alquiler']);
  assert.deepEqual(n.fijos, { deudor: 'JD', acreedor: 'Pinki', monto: 43205 });
  assert.deepEqual(n.neto, { deudor: 'Pinki', acreedor: 'JD', monto: 338677 });
  const vacio = plain(computeArranqueNeto(r.lines, {}, r.deuda));
  assert.equal(vacio.asignados, 0);
  assert.equal(vacio.completo, false);
});

test('a mano: la deuda compensa justo los fijos', () => {
  const { computeArranqueMes, computeArranqueNeto } = load();
  const r = computeArranqueMes([{ id: '1', nombre: 'x', monto: 100, pct1: 50, pct2: 50 }], { deudor: 'JD', acreedor: 'Pinki', monto: 50 });
  const n = plain(computeArranqueNeto(r.lines, { 1: 'JD' }, r.deuda));
  assert.deepEqual(n.neto, { deudor: null, acreedor: null, monto: 0 });
  assert.equal(n.completo, true);
});

test('simetría y saldo cero: pagar cada uno lo suyo no genera transferencia', () => {
  const { computeArranqueMes, computeArranqueNeto } = load();
  const r = computeArranqueMes([
    { id: '1', nombre: 'a', monto: 700, pct1: 70, pct2: 30 }, { id: '2', nombre: 'b', monto: 300, pct1: 0, pct2: 100 },
  ], null);
  // JD paga a (700, le tocan 490 + 0), Pinki paga b (300, le tocan 210 + 300).
  const n = plain(computeArranqueNeto(r.lines, { 1: 'JD', 2: 'Pinki' }, r.deuda));
  assert.deepEqual(n.neto, { deudor: 'Pinki', acreedor: 'JD', monto: 210 });
  assert.equal(n.pagado.JD - n.parteAsignada.JD, -(n.pagado.Pinki - n.parteAsignada.Pinki));
});

test('entre los dos: JD pone una parte del alquiler y Pinki el resto', () => {
  const { computeArranqueMes, computeArranqueNeto, arranquePagoReparto } = load();
  const r = computeArranqueMes(DIC, null);
  // Alquiler: JD 1.000.000 + Pinki 460.140; seguro JD; expensas Pinki.
  const n = plain(computeArranqueNeto(r.lines, { 11: { monto_jd: 1000000 }, 12: 'Pinki', 13: 'JD' }, r.deuda));
  assert.deepEqual(n.pagado, { JD: 1021335, Pinki: 532784 });
  assert.deepEqual(n.neto, { deudor: 'JD', acreedor: 'Pinki', monto: 45958 });
  // "Los dos" arranca con lo que le toca a cada uno: no mueve la cuenta.
  const neutro = plain(computeArranqueNeto(r.lines, { 11: { monto_jd: r.lines[0].jd }, 12: 'JD', 13: 'JD' }, r.deuda));
  const soloJd = plain(computeArranqueNeto(r.lines.slice(1), { 12: 'JD', 13: 'JD' }, r.deuda));
  assert.deepEqual(neutro.neto, soloJd.neto);
  // Montos inválidos = sin elegir.
  const line = r.lines[0];
  for (const bad of [{ monto_jd: -1 }, { monto_jd: 1.5 }, { monto_jd: line.total + 1 }, {}, 'Ambos', null]) {
    assert.equal(arranquePagoReparto(bad, line), null, JSON.stringify(bad));
  }
  assert.deepEqual(plain(arranquePagoReparto({ monto_jd: 0 }, line)), { JD: 0, Pinki: line.total });
});

test('reabierto con la transferencia hecha: sólo la diferencia', () => {
  const { computeArranqueMes, computeArranqueNeto } = load();
  const r = computeArranqueMes(DIC, DEUDA_DIC);
  const ya = { deudor: 'Pinki', acreedor: 'JD', monto: 796064 };
  const igual = plain(computeArranqueNeto(r.lines, { 11: 'JD', 12: 'Pinki', 13: 'JD' }, r.deuda, ya));
  assert.deepEqual(igual.neto, { deudor: null, acreedor: null, monto: 0 });
  assert.deepEqual(igual.previo, ya);
  // Corrigen: las expensas las pagó JD → faltan 72.644 de Pinki.
  const corregido = plain(computeArranqueNeto(r.lines, { 11: 'JD', 12: 'JD', 13: 'JD' }, r.deuda, ya));
  assert.deepEqual(corregido.neto, { deudor: 'Pinki', acreedor: 'JD', monto: 72644 });
  // Y si al final Pinki había pagado de más, la diferencia vuelve.
  const vuelta = plain(computeArranqueNeto(r.lines, { 11: 'JD', 12: 'Pinki', 13: 'Pinki' }, r.deuda, ya));
  assert.deepEqual(vuelta.neto, { deudor: 'JD', acreedor: 'Pinki', monto: 21335 });
});

test('sin deuda (o deuda inválida) la deuda es 0', () => {
  const { computeArranqueMes } = load();
  const items = [dyn('Alquiler', 1000, 70)];
  for (const debt of [null, { deudor: null, acreedor: null, monto: 0 }, { deudor: 'JD', acreedor: 'JD', monto: 5 }]) {
    const r = plain(computeArranqueMes(items, debt));
    assert.deepEqual(r.parte, { JD: 700, Pinki: 300 });
    assert.equal(r.deuda.monto, 0);
  }
});

test('reparto inválido no se suma en silencio', () => {
  const { computeArranqueMes } = load();
  const r = plain(computeArranqueMes([dyn('Alquiler', 1000, 60), { nombre: 'roto', monto: 500, pct1: 0, pct2: 0 }], null));
  assert.equal(r.total, 1000);
  assert.deepEqual(r.invalid.map((i) => i.nombre), ['roto']);
});

test('centavos: cada fila y el total cierran exacto en pesos', () => {
  const { computeArranqueMes } = load();
  const r = plain(computeArranqueMes([dyn('a', 115997.54, 33.3333), dyn('b', 0.5, 50), dyn('c', 99.49, 70.1)], { deudor: 'JD', acreedor: 'Pinki', monto: 10.5 }));
  r.lines.forEach((line) => assert.equal(line.jd + line.pinki, line.total));
  assert.equal(r.parte.JD + r.parte.Pinki, r.total);
  assert.ok(Object.values(r.parte).every(Number.isInteger));
  assert.equal(r.deuda.monto, 11, 'deuda en pesos hacia arriba');
});

test('qué fijos entran: sólo Común y transferencia/efectivo/débito', () => {
  const { isArranqueFijo } = load();
  assert.equal(isArranqueFijo({ responsable: 'Común', medio_pago: 'Transferencia' }), true);
  assert.equal(isArranqueFijo({ responsable: 'Común', medio_pago: 'Efectivo' }), true);
  assert.equal(isArranqueFijo({ responsable: 'Común', medio_pago: 'Débito' }), true);
  assert.equal(isArranqueFijo({ responsable: 'Común', medio_pago: 'Crédito' }), false, 'gas/epe/internet van con la tarjeta');
  assert.equal(isArranqueFijo({ responsable: 'JD', medio_pago: 'Efectivo' }), false, 'personales afuera');
  assert.equal(isArranqueFijo({ responsable: 'Pinki', medio_pago: 'Transferencia' }), false);
});

test('proporción: exacta, con fallback al mes anterior y sin datos', () => {
  const resumen = [
    { mes: '2026-11', total_ingresos: 100, proporcion_jd: 70, proporcion_pinki: 30 },
    { mes: '2026-12', total_ingresos: 50, proporcion_jd: 100, proporcion_pinki: 0 },
  ];
  const { arranqueProportionInfo } = load(resumen);
  assert.deepEqual(plain(arranqueProportionInfo('2026-11')), { mes: '2026-11', fallback: false, missing: false, pct1: 70, pct2: 30 });
  assert.deepEqual(plain(arranqueProportionInfo('2026-12')), { mes: '2026-11', fallback: true, missing: false, pct1: 70, pct2: 30 });
  assert.equal(load([]).arranqueProportionInfo('2026-12').missing, true);
});

test('deuda en pesos hacia arriba: los centavos no desaparecen', () => {
  const { arranqueDebtPesos, computeArranqueMes } = load();
  assert.equal(arranqueDebtPesos(381881.91), 381882);
  assert.equal(arranqueDebtPesos(100.0000000001), 100);
  assert.equal(arranqueDebtPesos(0.3), 1);
  assert.equal(arranqueDebtPesos(0), 0);
  assert.equal(arranqueDebtPesos(-5), 0);
  const r = plain(computeArranqueMes([{ nombre: 'x', monto: 100, pct1: 50, pct2: 50 }], { deudor: 'JD', acreedor: 'Pinki', monto: 0.3 }));
  assert.equal(r.deuda.monto, 1);
});

test('íconos por fijo', () => {
  const { arranqueIcon } = load();
  assert.equal(arranqueIcon({ nombre: 'Alquiler' }), '🏠');
  assert.equal(arranqueIcon({ nombre: 'expensas noviembre' }), '🏢');
  assert.equal(arranqueIcon({ nombre: 'Seguro casa' }), '🛡️');
  assert.equal(arranqueIcon({ nombre: 'Algo raro' }), '📌');
});

test('el botón de Gastos abre el Arranque y la hoja imprimible existe', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /onclick="openArranque\(\)"[^>]*>🌅 Arranque de mes</);
  assert.match(html, /id="arranque-print"/);
  assert.match(html, /printGastosResumen\(\)/, 'el resumen viejo sigue accesible como link secundario');
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  assert.match(css, /print-color-adjust:\s*exact/);
  assert.doesNotMatch(source, /arrastre_monto/, 'el arranque ya no deja arrastres: la transferencia neta cubre toda la deuda');
  assert.match(source, /arranqueSend\('POST', '\/api\/arranque\/cierre'/, 'el saldado va atado al cierre del mes');
  assert.doesNotMatch(source, /Ya pusimos la plata/, 'no queda el botón que saldaba sin transferencia');
});

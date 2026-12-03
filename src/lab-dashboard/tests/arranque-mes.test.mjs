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
    this.arranqueDebtPesos = arranqueDebtPesos;`, ctx);
  return ctx;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const dyn = (nombre, monto, pct1 = 68.6751, medio = 'Transferencia') => ({ nombre, monto, pct1, pct2: 100 - pct1, medio_pago: medio });

test('ejemplo de Juan: JD 100 / Pinki 50 y JD debe 50 → JD 150 / Pinki 0', () => {
  const { computeArranqueMes } = load();
  const r = plain(computeArranqueMes([{ nombre: 'x', monto: 150, pct1: 200 / 3, pct2: 100 / 3 }], { deudor: 'JD', acreedor: 'Pinki', monto: 50 }));
  assert.deepEqual(r.parte, { JD: 100, Pinki: 50 });
  assert.deepEqual(r.pone, { JD: 150, Pinki: 0 });
  assert.equal(r.deuda.remanente, 0);
});

test('dic-2026 real: alquiler + expensas + seguro con deuda Pinki → JD', () => {
  const { computeArranqueMes } = load();
  const r = plain(computeArranqueMes([
    dyn('Seguro casa', 21335, 68.6751, 'Débito'), dyn('Alquiler', 1460140), dyn('expensas noviembre', 72644),
  ], { deudor: 'Pinki', acreedor: 'JD', monto: 381881.91 }));
  assert.equal(r.total, 1554119);
  assert.deepEqual(r.parte, { JD: 1067293, Pinki: 486826 });
  assert.deepEqual(r.pone, { JD: 685411, Pinki: 868708 });
  assert.equal(r.pone.JD + r.pone.Pinki, r.total);
  r.lines.forEach((line) => assert.equal(line.jd + line.pinki, line.total));
});

test('deuda mayor que la parte del acreedor: acreedor pone 0 y queda remanente', () => {
  const { computeArranqueMes } = load();
  const r = plain(computeArranqueMes([{ nombre: 'x', monto: 150, pct1: 200 / 3, pct2: 100 / 3 }], { deudor: 'JD', acreedor: 'Pinki', monto: 80 }));
  assert.deepEqual(r.pone, { JD: 150, Pinki: 0 });
  assert.equal(r.deuda.compensado, 50);
  assert.equal(r.deuda.remanente, 30);
});

test('sin deuda (o deuda inválida) los aportes son la parte proporcional', () => {
  const { computeArranqueMes } = load();
  const items = [dyn('Alquiler', 1000, 70)];
  for (const debt of [null, { deudor: null, acreedor: null, monto: 0 }, { deudor: 'JD', acreedor: 'JD', monto: 5 }]) {
    const r = plain(computeArranqueMes(items, debt));
    assert.deepEqual(r.pone, { JD: 700, Pinki: 300 });
    assert.equal(r.deuda.monto, 0);
  }
});

test('simetría: deudor JD vs deudor Pinki', () => {
  const { computeArranqueMes } = load();
  const items = [{ nombre: 'x', monto: 1000, pct1: 50, pct2: 50 }];
  assert.deepEqual(plain(computeArranqueMes(items, { deudor: 'JD', acreedor: 'Pinki', monto: 100 }).pone), { JD: 600, Pinki: 400 });
  assert.deepEqual(plain(computeArranqueMes(items, { deudor: 'Pinki', acreedor: 'JD', monto: 100 }).pone), { JD: 400, Pinki: 600 });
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
  assert.equal(r.pone.JD + r.pone.Pinki, r.total);
  assert.ok(Object.values(r.pone).every(Number.isInteger));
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
  assert.deepEqual(r.pone, { JD: 51, Pinki: 49 });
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
  assert.match(source, /if \(report\.deuda\.remanente > 0\) query\.set\('arrastre_monto'/, 'compensación parcial deja el resto como deuda arrastrada');
  assert.match(source, /hasta_mes: report\.month, esperado_deudor: report\.deuda\.deudor, esperado_monto:/,
    'saldar desde el arranque corta en el mes y exige la deuda que se mostró');
});

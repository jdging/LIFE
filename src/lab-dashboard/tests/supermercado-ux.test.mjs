// Rediseño UX Supermercado 2026-12: modos, compra en lote, alta de varios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const source = script.slice(script.indexOf('let supermercadoData = null;'), script.indexOf('// ── VISTA RECETAS'));
const escapeHtml = value => String(value ?? '—').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const counts = rows => {
  const vacios = rows.filter(row => row.estado === 'Vacío').length;
  return { productos: rows.length, a_reponer: rows.filter(row => row.a_comprar > 0).length, vacios,
    reponer: rows.filter(row => row.estado === 'Reponer').length, ok: rows.filter(row => row.estado === 'OK').length,
    porcentaje_vacio: rows.length ? 100 * vacios / rows.length : 0, porcentaje_lleno: rows.length ? 100 * (rows.length - vacios) / rows.length : 0 };
};
const product = (id, stock, desired, category, name, version = 1, unidad = 'u') => ({ id, categoria_id: category,
  categoria: category === 1 ? 'Almacén' : category === 2 ? 'Limpieza' : null, producto: name, unidad, stock_actual: stock,
  stock_deseado: desired, a_comprar: Math.max(0, desired - stock), porcentaje_faltante: desired ? Math.max(0, desired - stock) / desired * 100 : 0,
  estado: stock <= 0 ? 'Vacío' : stock < desired ? 'Reponer' : 'OK', version });
const categories = [{ id: 1, nombre: 'Almacén', orden: 0 }, { id: 2, nombre: 'Limpieza', orden: 1 }];
const snapshot = rows => ({ categorias: categories, productos: rows, resumen: { global: counts(rows),
  categorias: [...categories.map(cat => ({ ...cat, ...counts(rows.filter(row => row.categoria_id === cat.id)) })),
    { id: null, nombre: 'Sin categoría', orden: null, ...counts(rows.filter(row => row.categoria_id === null)) }] } });

function harness({ reads = [], writes = [], storage = null } = {}) {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, value: '', innerHTML: '', textContent: '', hidden: false, disabled: false, open: false,
      dataset: {}, classList: { toggle() {} }, addEventListener() {}, focus() {}, showModal() { this.open = true; }, close() { this.open = false; } });
    return elements.get(id);
  };
  const requests = [];
  const store = storage || new Map();
  const localStorage = { getItem: key => store.has(key) ? store.get(key) : null, setItem: (key, value) => store.set(key, String(value)) };
  const context = vm.createContext({ document: { activeElement: null, getElementById: element, querySelectorAll: () => [] },
    navigator: { onLine: true }, localStorage, Intl, Number, Error, JSON, Object, escapeHtml, clearTimeout, setTimeout, confirm: () => true,
    crypto: { randomUUID: () => 'lote-0000-test' },
    fetchJSON: async () => { const next = reads.shift(); if (next instanceof Error) throw next; return next; },
    fetch: async (path, options) => { requests.push({ path, options, body: options?.body ? JSON.parse(options.body) : null });
      const next = writes.shift(); if (next instanceof Error) throw next; return next; } });
  vm.runInContext(source, context);
  return { context, element, requests, store };
}
const ok = body => ({ ok: true, status: 201, json: async () => body });

test('la pestaña abre en Comprar si falta algo y en Revisar si no falta nada', async () => {
  const faltan = harness({ reads: [snapshot([product(1, 0, 2, 1, 'Yerba')])] });
  await vm.runInContext('ensureComprasLoaded()', faltan.context);
  assert.equal(vm.runInContext('superMode', faltan.context), 'comprar');
  assert.equal(faltan.element('super-panel-comprar').hidden, false);
  assert.equal(faltan.element('super-panel-revisar').hidden, true);
  const completo = harness({ reads: [snapshot([product(1, 2, 2, 1, 'Yerba')])] });
  await vm.runInContext('ensureComprasLoaded()', completo.context);
  assert.equal(vm.runInContext('superMode', completo.context), 'revisar');
  assert.match(completo.element('supermercado-compras').innerHTML, /No falta nada/);
  // Una elección manual no se pisa en la próxima recarga.
  vm.runInContext("setSuperMode('catalogo')", faltan.context);
  faltan.context.fetchJSON = async () => snapshot([product(1, 0, 2, 1, 'Yerba')]);
  await vm.runInContext('ensureComprasLoaded(true)', faltan.context);
  assert.equal(vm.runInContext('superMode', faltan.context), 'catalogo');
});

test('Comprar lista solo lo que falta, agrupado, con cuánto llevar; los tildes sobreviven a una recarga', async () => {
  const rows = [product(1, 0, 2, 1, 'Yerba', 1, 'kg'), product(2, 1, 1, 1, 'Sal'), product(3, 1, 3, 2, 'Lavandina', 1, 'L')];
  const storage = new Map();
  const first = harness({ reads: [snapshot(rows)], storage });
  await vm.runInContext('ensureComprasLoaded()', first.context);
  const list = first.element('supermercado-compras').innerHTML;
  assert.match(list, /Yerba.*llevar 2 kg/s);
  assert.match(list, /Lavandina.*llevar 2 L/s);
  assert.doesNotMatch(list, /Sal/);
  assert.ok(list.indexOf('Almacén') < list.indexOf('Limpieza'));
  vm.runInContext('toggleSuperCompra(1)', first.context);
  assert.match(first.element('super-compra-count').textContent, /1 de 2 en el carrito/);
  assert.equal(first.element('super-compra-save').disabled, false);
  assert.match(first.element('supermercado-compras').innerHTML, /super-buy-row done/);
  const second = harness({ reads: [snapshot(rows)], storage });
  await vm.runInContext('ensureComprasLoaded()', second.context);
  assert.match(second.element('super-compra-save').textContent, /Guardar compra \(1\)/);
  assert.match(second.element('supermercado-compras').innerHTML, /data-super-buy="1" checked/);
});

test('Guardar compra manda un único lote; un corte de red reintenta el MISMO lote y no suma dos veces', async () => {
  const rows = [product(1, 0, 2, 1, 'Yerba', 1, 'kg'), product(3, 1, 3, 2, 'Lavandina', 1, 'L')];
  const after = [product(1, 2, 2, 1, 'Yerba', 2, 'kg'), product(3, 3, 3, 2, 'Lavandina', 2, 'L')];
  const result = { lote_id: 'lote-0000-test', repetido: false, resultados: [
    { id: 1, producto: 'Yerba', estado: 'actualizado' }, { id: 3, producto: 'Lavandina', estado: 'sin_cambios' }] };
  const { context, element, requests, store } = harness({ reads: [snapshot(rows), snapshot(after)],
    writes: [new TypeError('Failed to fetch'), ok(result)] });
  await vm.runInContext('ensureComprasLoaded()', context);
  vm.runInContext('toggleSuperCompra(1); toggleSuperCompra(3)', context);
  assert.equal(await vm.runInContext('saveSuperCompra()', context), false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, '/api/supermercado/compras');
  assert.equal(JSON.stringify(requests[0].body), JSON.stringify({ lote_id: 'lote-0000-test', items: [{ id: 1 }, { id: 3 }] }));
  assert.match(element('supermercado-status').textContent, /Tus tildes quedan guardados.*no se suma dos veces/);
  assert.match(element('super-compra-save').textContent, /Reintentar guardado/);
  assert.equal(JSON.parse(store.get('life.supermercado.compra.v1')).pending.lote_id, 'lote-0000-test');
  vm.runInContext('toggleSuperCompra(1)', context);
  assert.match(JSON.stringify(JSON.parse(store.get('life.supermercado.compra.v1')).items), /"1"/, 'un ítem en vuelo no se destilda');
  assert.equal(await vm.runInContext('saveSuperCompra()', context), true);
  assert.equal(requests.length, 2);
  assert.equal(JSON.stringify(requests[1].body), JSON.stringify(requests[0].body), 'reintento idéntico (mismo lote_id)');
  assert.equal(store.get('life.supermercado.compra.v1'), JSON.stringify({ items: {}, pending: null }));
  assert.match(element('super-compra-result').textContent, /1 producto actualizado.*Lavandina ya estaba completo \(lo cargó otro celular\)/);
  assert.equal(vm.runInContext('supermercadoData.productos[0].stock_actual', context), 2, 'relee el stock después del lote');
  assert.equal(vm.runInContext('supermercadoMutationPending', context), false);
});

test('una cantidad distinta en el diálogo se manda como «sumar» y el resto como «completar»', async () => {
  const rows = [product(1, 0, 2, 1, 'Yerba', 1, 'kg'), product(3, 1, 3, 2, 'Lavandina', 1, 'L')];
  const { context, requests } = harness({ reads: [snapshot(rows), snapshot(rows)],
    writes: [ok({ lote_id: 'lote-0000-test', resultados: [] })] });
  await vm.runInContext('ensureComprasLoaded()', context);
  vm.runInContext('toggleSuperCompra(1); toggleSuperCompra(3)', context);
  context.document.querySelectorAll = selector => selector === '[data-super-compra-id]' ? [
    { dataset: { superCompraId: '1', superCompraDefault: '2' }, value: '2' },
    { dataset: { superCompraId: '3', superCompraDefault: '2' }, value: '0,5' }] : [];
  await vm.runInContext('saveSuperCompra()', context);
  assert.equal(JSON.stringify(requests[0].body.items), JSON.stringify([{ id: 1 }, { id: 3, cantidad: 0.5 }]));
});

test('sin escritura verificada no se manda la compra y los tildes quedan', async () => {
  const { context, requests, store } = harness({ reads: [new Error('sin API')] });
  await vm.runInContext('ensureComprasLoaded()', context);
  vm.runInContext('saveSuperCompraState({ items: { 1: null }, pending: null })', context);
  assert.equal(await vm.runInContext('saveSuperCompra()', context), false);
  assert.equal(requests.length, 0);
  assert.match(store.get('life.supermercado.compra.v1'), /"1":null/);
});

test('Revisar: filtros por estado, la fila tocada no desaparece y la hoja ofrece «Se acabó»', async () => {
  const rows = [product(1, 0, 2, 1, 'Yerba'), product(2, 2, 2, 1, 'Sal'), product(3, 1, 3, 2, 'Lavandina')];
  const { context, element } = harness({ reads: [snapshot(rows)] });
  await vm.runInContext('ensureComprasLoaded()', context);
  vm.runInContext("setSuperMode('revisar')", context);
  assert.match(element('supermercado-filters').innerHTML, /Todos 3.*Faltan 2.*Vacíos 1/s);
  vm.runInContext("setSuperFilter('faltan')", context);
  let content = element('supermercado-content').innerHTML;
  assert.match(content, /Yerba/);
  assert.doesNotMatch(content, />Sal</);
  vm.runInContext("setSuperFilter('vacios')", context);
  content = element('supermercado-content').innerHTML;
  assert.match(content, /Yerba/);
  assert.doesNotMatch(content, /Lavandina/);
  vm.runInContext('superFilterKeep.add(2); renderSupermercadoList()', context);
  assert.match(element('supermercado-content').innerHTML, />Sal</, 'lo que se está editando sigue visible');
  assert.doesNotMatch(element('supermercado-content').innerHTML, /Dar de baja|Historial/, 'la fila es compacta');
  vm.runInContext('openSuperProductSheet(1)', context);
  assert.equal(element('supermercado-product-sheet').open, true);
  const actions = element('super-sheet-actions').innerHTML;
  for (const label of ['Se acabó (poner en 0)', 'Lo tengo completo (2 u)', 'Editar producto', 'Historial', 'Dar de baja']) assert.ok(actions.includes(label), label);
});

test('alta de varios: interpreta cantidades y unidades, marca duplicados y repetidos', () => {
  const { context } = harness();
  const rows = JSON.parse(JSON.stringify(vm.runInContext(`parseSuperBulk(${JSON.stringify(
    'Yerba 2 kg\nLavandina, 1 litro\n- fideos 3\n• Papel higiénico 4 rollos\nArroz\n\nyerba\nAceite; 1,5; L\nleche 0,5 lts\nRaro x')}, [{ producto: 'Arroz', categoria: 'Almacén' }])`, context)));
  assert.deepEqual(rows.map(row => [row.producto, row.stock_deseado, row.unidad, row.include]), [
    ['Yerba', 2, 'kg', true], ['Lavandina', 1, 'L', true], ['Fideos', 3, 'u', true], ['Papel higiénico', 4, 'rollo', true],
    ['Arroz', 1, 'u', false], ['Yerba', 1, 'u', false], ['Aceite', 1.5, 'L', true], ['Leche', 0.5, 'L', true], ['Raro x', 1, 'u', true]]);
  assert.equal(rows[4].warning, 'Ya existe en Almacén');
  assert.equal(rows[5].warning, 'Repetido en la lista');
});

test('alta de varios crea cada producto con stock 0 en la categoría elegida y relee una sola vez', async () => {
  const { context, element, requests } = harness({ reads: [snapshot([]), snapshot([product(9, 0, 2, 2, 'Yerba')])],
    writes: [ok({ registro: { id: 9 } }), { ok: false, status: 409, json: async () => ({ error: 'categoría duplicada o referencia inválida' }) }] });
  await vm.runInContext('ensureComprasLoaded()', context);
  element('super-bulk-text').value = 'Yerba 2 kg\nSal';
  element('super-bulk-category').value = '2';
  vm.runInContext('renderSuperBulkPreview()', context);
  assert.match(element('super-bulk-save').textContent, /Agregar 2/);
  assert.equal(await vm.runInContext('saveSuperBulk()', context), false);
  assert.equal(JSON.stringify(requests.map(request => request.body)), JSON.stringify([
    { producto: 'Yerba', unidad: 'kg', categoria_id: 2, stock_deseado: 2, stock_actual: 0 },
    { producto: 'Sal', unidad: 'u', categoria_id: 2, stock_deseado: 1, stock_actual: 0 }]));
  assert.equal(element('super-bulk-text').value, 'Sal 1 u', 'lo que falló queda para reintentar');
  assert.match(element('super-bulk-status').textContent, /Se agregaron 1 producto en Limpieza\. No se pudieron agregar 1: Sal/);
  assert.equal(vm.runInContext('supermercadoMutationPending', context), false);
});

test('compartir arma texto por categoría sin lo ya tildado', async () => {
  const rows = [product(1, 0, 2, 1, 'Yerba', 1, 'kg'), product(3, 1, 3, 2, 'Lavandina', 1, 'L'), product(4, 0, 1, 1, 'Sal')];
  const { context } = harness({ reads: [snapshot(rows)] });
  await vm.runInContext('ensureComprasLoaded()', context);
  vm.runInContext('toggleSuperCompra(4)', context);
  assert.equal(vm.runInContext('superListaTexto()', context), 'Lista del súper (2)\n\nAlmacén\n• Yerba: 2 kg\n\nLimpieza\n• Lavandina: 2 L');
});

test('HTML: tres modos, Estado general eliminado, diálogos y ruta de compra en el proxy', () => {
  for (const mode of ['comprar', 'revisar', 'catalogo']) assert.match(html, new RegExp(`data-super-mode="${mode}"`));
  assert.doesNotMatch(html, /Estado general|supermercado-general-chart/);
  for (const id of ['supermercado-product-editor', 'supermercado-product-sheet', 'supermercado-bulk-dialog', 'supermercado-compra-dialog']) {
    assert.match(html, new RegExp(`<dialog id="${id}"`));
  }
  assert.match(html, /id="super-product-another" value="otro"/);
  assert.match(readFileSync(new URL('../middleware.js', import.meta.url), 'utf8'), /\\\/api\\\/supermercado\\\/compras\$\/, methods: \['POST'\]/);
});

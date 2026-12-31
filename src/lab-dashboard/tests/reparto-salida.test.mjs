// Las salidas nuevas vienen mitad y mitad, sin pisar una elección manual (2026-12-31).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const start = source.indexOf('const GRUPOS_SALIDA = ');
const block = source.slice(start, source.indexOf("document.getElementById('form-fields').addEventListener('input'", start));

function load(kind = 'expense') {
  const el = { 'field-tipo_proporcion': { value: 'dinamico' }, 'field-grupo': { value: '' }, 'reparto-salida-hint': { hidden: true } };
  let onChange;
  el['form-fields'] = { addEventListener: (type, handler) => { onChange = handler; } };
  const ctx = { document: { getElementById: (id) => el[id] || null }, syncCustomProportion() {}, activeForm: { kind }, grupoSugerido: '' };
  vm.createContext(ctx);
  vm.runInContext(block, ctx);
  return {
    ctx, el,
    detectar(grupo) { ctx.grupoSugerido = grupo; ctx.aplicarRepartoSalida(); return el['field-tipo_proporcion'].value; },
    cambiar(id, value) { el[id].value = value; onChange({ target: { id } }); return el['field-tipo_proporcion'].value; },
  };
}

test('una salida detectada o elegida va mitad y mitad; si deja de serlo vuelve a sueldos', () => {
  const f = load();
  assert.equal(f.detectar('Comer afuera'), '50/50');
  assert.equal(f.el['reparto-salida-hint'].hidden, false);
  assert.equal(f.detectar('Comida en casa'), 'dinamico');
  assert.equal(f.el['reparto-salida-hint'].hidden, true);
  assert.equal(f.cambiar('field-grupo', 'Salidas y viajes'), '50/50');
  assert.equal(f.cambiar('field-grupo', 'Casa'), 'dinamico');
});

test('la elección manual del reparto nunca se pisa', () => {
  const f = load();
  f.detectar('Comer afuera');
  assert.equal(f.cambiar('field-tipo_proporcion', 'jd_100'), 'jd_100');
  assert.equal(f.el['reparto-salida-hint'].hidden, true);
  assert.equal(f.detectar('Salidas y viajes'), 'jd_100');
  assert.equal(f.cambiar('field-grupo', 'Comer afuera'), 'jd_100');
});

test('no toca una edición ni un gasto que ya se está confirmando', () => {
  assert.equal(load('expense-edit').detectar('Comer afuera'), 'dinamico');
  const f = load();
  f.ctx.activeForm.confirmed = true;
  assert.equal(f.detectar('Comer afuera'), 'dinamico');
});

// Flujo real con tiempos: Revisar apenas se escribe la descripción.
function loadSubmit(responder) {
  const el = {};
  const get = (id) => (el[id] ||= { value: '', hidden: false, textContent: '', handlers: [], options: [{ textContent: '' }],
    focus() {}, addEventListener(type, handler) { this.handlers.push([type, handler]); } });
  get('field-tipo_proporcion').value = 'dinamico';
  const vistas = [];
  const ctx = {
    document: { getElementById: get, querySelectorAll: () => [] }, setTimeout, AbortSignal, Object,
    fetch: async (path, options) => ({ ok: true, json: async () => ({ grupo: await responder(JSON.parse(options.body).descripcion) }) }),
    FormData: class { entries() { return Object.entries({ reparto: get('field-tipo_proporcion').value }); } },
    collectForm: (kind, row, values) => ({ payload: values, errors: {} }), describeForm: (kind, row, payload) => { vistas.push(payload.reparto); return ''; },
    syncCustomProportion() {}, grupoIcon: () => '', SIN_GRUPO: 'Sin grupo',
    liveMode: true, writePending: false, reloadPending: false, reloadFailed: false, inventoryAvailable: true,
    activeForm: { kind: 'expense', row: null, confirmed: false }, grupoSugerido: '',
  };
  vm.createContext(ctx);
  const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
  vm.runInContext(`${cut('async function handleFormSubmit(', "document.getElementById('life-form').addEventListener")}
    ${cut('async function updateGrupoSugerido(', '// ── VISTA GASTOS')}`, ctx);
  return {
    vistas,
    escribir(texto) {
      get('field-descripcion_original').value = texto;
      get('form-fields').handlers.filter(([type]) => type === 'input')
        .forEach(([, handler]) => handler({ target: { id: 'field-descripcion_original', value: texto } }));
    },
    revisar: () => ctx.handleFormSubmit({ preventDefault() {}, currentTarget: {} }),
  };
}

test('Revisar espera la detección: entra a 50/50, sale de 50/50 y no confirma dos veces', async () => {
  const grupos = { cena: 'Comer afuera', 'super coto': 'Comida en casa' };
  const rapido = loadSubmit((texto) => grupos[texto]);
  rapido.escribir('cena');
  await Promise.all([rapido.revisar(), rapido.revisar()]);
  assert.deepEqual(rapido.vistas, ['50/50']);

  const cambia = loadSubmit((texto) => grupos[texto]);
  cambia.escribir('cena');
  await new Promise((resolve) => { setTimeout(resolve, 400); });
  cambia.escribir('super coto');
  await cambia.revisar();
  assert.deepEqual(cambia.vistas, ['dinamico']);
});

test('si la detección falla, Revisar funciona igual', async () => {
  const caida = loadSubmit(() => { throw new Error('sin red'); });
  caida.escribir('cena');
  await caida.revisar();
  assert.deepEqual(caida.vistas, ['dinamico']);
});

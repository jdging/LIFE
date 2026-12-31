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

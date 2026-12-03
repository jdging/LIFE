import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const script = source.slice(0, source.indexOf('function fijosDateLabel(')) + '\n'
  + source.slice(source.indexOf('function renderCuotasDetail('), source.indexOf('// Detalle de deuda:'));
const close = (cierre, id = 1, vencimiento_pago = null) => ({ id, mes: cierre.slice(0, 7), cierre, vencimiento_pago });
const expense = (fecha, descripcion_original, monto = 10) => ({ fecha, descripcion_original, monto,
  medio_pago: 'Crédito', tipo_proporcion: '50/50', categoria: 'Hogar', cuota_nro: 1 });
function harness(cierres = [], gastos = []) {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { value: '', innerHTML: '', textContent: '', hidden: false,
      style: {}, dataset: {}, classList: {toggle() {}}, setAttribute() {} });
    return elements.get(id);
  };
  const context = vm.createContext({ document: { getElementById: element,
    querySelector: (selector) => element(selector),
    querySelectorAll: (selector) => selector === '[data-write-action]' ? [element('global-write')] : [] },
    confirm: () => true, fetch: async () => { throw Error('unexpected fetch'); } });
  vm.runInContext(script, context);
  vm.runInContext(`Object.assign(DATA, {tarjetaVencimientos:${JSON.stringify(cierres)}, gastos:${JSON.stringify(gastos)}});
    liveMode = true; period = {from:'2026-11-01',to:'2026-11-30'}; personaFiltro = 'comun';`, context);
  context.loadLive = async () => {};
  return { context, element, run: (code) => vm.runInContext(code, context), html: () => element('credito-detail-inner').innerHTML };
}

test('onboarding empty state asks previous/next close and optional payment', () => {
  const h = harness(); h.run('renderCreditoDetail()');
  assert.match(h.html(), /vencimiento-cierre-anterior/);
  assert.match(h.html(), /vencimiento-cierre-proximo/);
  assert.match(h.html(), /opcional/);
  assert.match(h.html(), /Sin cargos/);
});

test('exclusive previous close, inclusive current close and year rollover', () => {
  const h = harness([close('2026-12-31'), close('2027-01-25', 2, '2027-02-05')]);
  assert.equal(h.run("creditCycleForDate('2026-12-31', creditCycles())"), null);
  assert.equal(h.run("creditCycleForDate('2027-01-01', creditCycles())"), '2027-01-25');
  assert.equal(h.run("creditCycleForDate('2027-01-25', creditCycles())"), '2027-01-25');
  assert.equal(h.run("creditCycleForDate('2027-01-26', creditCycles())"), null);
  const admin = h.run('renderVencimientosAdmin()');
  assert.match(admin, /01\/01\/2027 → 25\/01\/2027/);
  assert.doesNotMatch(admin, /Desde siempre/);
});

test('missing month remains unassigned until historical backfill', () => {
  const h = harness([close('2026-09-24'), close('2026-11-24', 3)]);
  assert.equal(h.run("creditCycleForDate('2026-10-25', creditCycles())"), null);
  assert.match(h.run('renderVencimientosAdmin()'), /faltan cierres/i);
  h.run("DATA.tarjetaVencimientos.push({id:2,mes:'2026-10',cierre:'2026-10-24'})");
  assert.equal(h.run("creditCycleForDate('2026-10-25', creditCycles())"), '2026-11-24');
  assert.equal(h.run("creditCycleForDate('2026-10-24', creditCycles())"), '2026-10-24');
});

test('cycle selector defaults current and keeps history independent of global calendar', () => {
  const h = harness([close('2026-09-24'), close('2026-10-24', 2), close('2026-11-24', 3)], [
    expense('2026-10-25', 'octubre-en-noviembre'), expense('2026-11-24', 'ultimo-dia'),
    expense('2026-11-25', 'abierto'), expense('2026-10-10', 'historico')]);
  h.context.todayLocalISO = () => '2026-11-05';
  h.run('renderCreditoDetail()');
  assert.match(h.html(), /credito-cycle-select/);
  assert.match(h.html(), /octubre-en-noviembre/);
  assert.match(h.html(), /ultimo-dia/);
  assert.doesNotMatch(h.html(), />abierto</);
  assert.match(h.html(), /Resumen de noviembre/);
  assert.match(h.html(), /resumen, no del mes calendario/);
  h.run("setCreditoCycle('2026-10-24')");
  assert.match(h.html(), /historico/);
  assert.doesNotMatch(h.html(), /octubre-en-noviembre<\/td>/);
  h.run("period = {from:'2030-01-01',to:'2030-01-31'}; renderCreditoDetail()");
  assert.match(h.html(), /historico/);
  h.run("setCreditoCycle('abierto')"); assert.match(h.html(), />abierto</);
});

// Juan 2026-12-03: los fijos en crédito SÍ suman al total del resumen (mes
// del cierre), con desglose cargos + fijos; nunca se inventa una fecha de cargo.
test('fixed recurring estimates are undated but included in the statement total', () => {
  const h = harness([close('2026-10-24'), close('2026-11-24', 2)], [expense('2026-10-25', 'compra', 10)]);
  h.context.todayLocalISO = () => '2026-11-05';
  h.run(`DATA.fijos = [{id:'1',fijo_grupo_id:'1',nombre:'Netflix',medio_pago:'Crédito',
    responsable:'Común',tipo_proporcion:'50/50',vigente_desde:'2026-01-01',activo:1,monto_mensual:100}];
    period = {from:'2030-01-01',to:'2030-01-31'}; renderCreditoDetail()`);
  assert.match(h.html(), /Netflix/);
  assert.match(h.html(), /estimad[oa]s?.*sin fecha real de cargo/is);
  assert.match(h.html(), /incluidos en el total/);
  const cargos = h.run("expenseAmount(DATA.gastos[0])");
  const fijo = h.run("fixedAmount(DATA.fijos[0], '2026-11', personaFiltro)");
  assert.ok(fijo > 0);
  assert.match(h.html(), new RegExp(`credito-hero-total">${h.run(`fmtARS(${cargos + fijo})`).replace(/[$.]/g, '\\$&')}<`));
  assert.match(h.html(), /1 cargo .* \+ 1 fijo estimado/);
  assert.doesNotMatch(h.html(), /2026-11-01<\/td>/);
  h.run("DATA.gastos.push({...DATA.gastos[0], fecha:'2026-12-01', descripcion_original:'despues'}); setCreditoCycle('abierto')");
  assert.match(h.html(), />despues</);
  assert.doesNotMatch(h.html(), /Netflix/, 'no double counting outside a real statement');
});

test('legacy unconfirmed due date never defines a close', () => {
  const h = harness([{id:1,mes:'2026-10',cierre:null,vencimiento_pago:'2026-11-04'}]);
  assert.equal(h.run('creditCycles().length'), 0);
  assert.match(h.run('renderVencimientosAdmin()'), /confirmar.*cierre/i);
});

test('POST stores close and optional due date separately', async () => {
  const h = harness(); const payloads = [];
  h.context.fetch = async (url, options) => { payloads.push(JSON.parse(options.body)); return {ok:true,json:async()=>({})}; };
  await h.run("saveTarjetaVencimiento('2026-11','2026-11-24',null)");
  await h.run("saveTarjetaVencimiento('2026-12','2026-12-24','2027-01-04')");
  assert.deepEqual(payloads, [{mes:'2026-11',cierre:'2026-11-24'},
    {mes:'2026-12',cierre:'2026-12-24',vencimiento_pago:'2027-01-04'}]);
});

test('single save prevents double submit and rerenders unlocked after completion', async () => {
  const h = harness([close('2026-10-24')]);
  h.element('vencimiento-fecha').value = '2026-11-24';
  let resolve; let writes = 0;
  h.context.saveTarjetaVencimiento = async () => { writes++; await new Promise((r) => { resolve = r; }); };
  const first = h.run('handleVencimientoFormSubmit({preventDefault(){}})');
  await h.run('handleVencimientoFormSubmit({preventDefault(){}})');
  assert.equal(writes, 1);
  assert.equal(h.element('global-write').disabled, true);
  resolve(); await first;
  assert.equal(h.run('writePending'), false);
  assert.equal(h.element('global-write').disabled, false);
  assert.doesNotMatch(h.run('renderVencimientosAdmin()'), /disabled/);
});

test('initial second POST failure reads back partial success and exposes recoverable missing close', async () => {
  const h = harness();
  h.element('vencimiento-cierre-anterior').value = '2026-10-24';
  h.element('vencimiento-cierre-proximo').value = '2026-11-24';
  let writes = 0; let reads = 0;
  h.context.saveTarjetaVencimiento = async () => { if (++writes === 2) throw Error('network'); };
  h.context.fetch = async () => { reads++; return {ok:true,json:async()=>({vencimientos:[close('2026-10-24')]})}; };
  const submitting = h.run('handleVencimientoFormInicialSubmit({preventDefault(){}})');
  await h.run('handleVencimientoFormInicialSubmit({preventDefault(){}})');
  await submitting;
  assert.equal(writes, 2, 'double submit must not start another onboarding pair');
  assert.equal(reads, 1);
  assert.equal(h.run('DATA.tarjetaVencimientos.length'), 1);
  assert.match(h.element('vencimiento-form-error').textContent, /Revisá.*faltante/s);
  assert.match(h.html(), /id="vencimiento-fecha"/);
  assert.doesNotMatch(h.run('renderVencimientosAdmin()'), /disabled/);
});

test('delete asks inline confirmation (no native confirm) and rerenders unlocked', async () => {
  const h = harness([close('2026-10-24'), close('2026-11-24',2)]);
  let writes=0; h.context.deleteTarjetaVencimientoRequest = async () => {writes++;};
  h.context.confirm = () => { throw Error('native confirm must not be used'); };
  h.run('creditoEditar(1)');
  assert.match(h.html(), /Borrar cierre/);
  assert.doesNotMatch(h.html(), /Sí, borrar/);
  h.run('creditoPedirBorrar(1)');
  assert.match(h.html(), /Sí, borrar el cierre del 24\/10\/2026/);
  assert.equal(writes,0);
  await h.run('handleVencimientoDelete(1)'); assert.equal(writes,1);
  assert.equal(h.run('creditoEditId'), null);
  assert.doesNotMatch(h.run('renderVencimientosAdmin()'), /disabled/);
});

test('legacy unconfirmed month can be confirmed without deleting preserved payment', async () => {
  const h = harness([{id:1,mes:'2026-10',cierre:null,vencimiento_pago:'2026-11-04'}]);
  h.element('vencimiento-fecha').value = '2026-10-24';
  let payload;
  h.context.fetch = async (url, options) => { payload = JSON.parse(options.body); return {ok:true,json:async()=>({})}; };
  await h.run('handleVencimientoFormSubmit({preventDefault(){}})');
  assert.equal(payload.cierre, '2026-10-24');
  assert.equal(payload.vencimiento_pago, '2026-11-04');
});

test('initial pair POST/readback/retry uses real handlers and idempotent monthly payloads', async () => {
  const h = harness(); const stored = new Map(); const requests = [];
  let failNext = true;
  h.context.fetch = async (url, options = {}) => {
    if (options.method === 'POST') {
      const p = JSON.parse(options.body); requests.push(p);
      if (p.mes === '2026-11' && failNext) { failNext = false; return {ok:false,json:async()=>({error:'reintentar'})}; }
      const row = {...p,id:stored.get(p.mes)?.id || stored.size+1}; stored.set(p.mes,row);
      return {ok:true,json:async()=>({vencimiento:row})};
    }
    return {ok:true,json:async()=>({vencimientos:[...stored.values()]})};
  };
  h.context.loadLive = async () => h.run("fetchJSON('/api/tarjeta-vencimientos').then(r => { DATA.tarjetaVencimientos = r.vencimientos; })");
  h.element('vencimiento-cierre-anterior').value = '2026-10-24';
  h.element('vencimiento-cierre-proximo').value = '2026-11-24';
  h.element('vencimiento-pago-inicial').value = '2026-12-04';
  await h.run('handleVencimientoFormInicialSubmit({preventDefault(){}})');
  assert.equal(stored.size,1);
  assert.match(h.element('vencimiento-form-error').textContent, /24\/11\/2026/);
  h.element('vencimiento-fecha').value = '2026-11-24';
  h.element('vencimiento-pago-fecha').value = '2026-12-04';
  await h.run('handleVencimientoFormSubmit({preventDefault(){}})');
  assert.equal(stored.size,2);
  assert.equal(stored.get('2026-11').vencimiento_pago,'2026-12-04');
  assert.equal(h.run("creditCycleForDate('2026-10-25',creditCycles())"),'2026-11-24');
  assert.equal(requests.length,3);
  assert.equal(h.element('vencimiento-form-error').textContent,'');
});

test('failed first POST and failed readback explain uncertainty and unlock retry', async () => {
  const h = harness();
  h.element('vencimiento-cierre-anterior').value = '2026-10-24';
  h.element('vencimiento-cierre-proximo').value = '2026-11-24';
  h.context.fetch = async () => {throw Error('offline');};
  await h.run('handleVencimientoFormInicialSubmit({preventDefault(){}})');
  assert.equal(h.run('writePending'),false);
  assert.match(h.element('vencimiento-form-error').textContent,/No se pudo verificar/);
  assert.doesNotMatch(h.html(), /disabled/);
});

test('empty historical cycle still keeps selector; unassigned and due dates never fabricate charges', () => {
  const h = harness([close('2026-09-24'),close('2026-11-24',2,'2027-03-20')], [expense('2026-10-25','gap-charge')]);
  h.run("setCreditoCycle('2026-11-24')");
  assert.match(h.html(),/Sin cargos/); assert.match(h.html(),/credito-cycle-select/);
  assert.doesNotMatch(h.html(),/>gap-charge</);
  h.run("setCreditoCycle('sin-asignar')"); assert.match(h.html(),/>gap-charge</);
});

test('duplicate month and invalid onboarding order perform no writes', async () => {
  const h = harness([close('2026-10-24')]); let writes=0;
  h.context.saveTarjetaVencimiento = async () => {writes++;};
  h.element('vencimiento-fecha').value = '2026-10-30';
  await h.run('handleVencimientoFormSubmit({preventDefault(){}})');
  assert.match(h.element('vencimiento-form-error').textContent,/Ya hay un cierre/);
  h.element('vencimiento-cierre-anterior').value = '2026-11-24';
  h.element('vencimiento-cierre-proximo').value = '2026-10-24';
  await h.run('handleVencimientoFormInicialSubmit({preventDefault(){}})');
  assert.match(h.element('vencimiento-form-error').textContent,/antes/);
  assert.equal(writes,0);
});

// ── Rediseño 2026-12-03: edición, nombres de resumen, sugerencias ─────────
const juan = () => [close('2026-10-22', 1), close('2026-11-19', 2, '2026-12-02'), close('2026-12-23', 3)];

test('Juan real closes: named by closing month, first close is not a broken cycle', () => {
  const h = harness(juan(), [expense('2026-11-19', 'ultimo-nov'), expense('2026-11-20', 'primero-dic'), expense('2026-10-10', 'viejo')]);
  h.context.todayLocalISO = () => '2026-12-03';
  h.run('renderCreditoDetail()');
  assert.match(h.html(), /Resumen de diciembre/);
  assert.match(h.html(), /20\/11\/2026 → 23\/12\/2026/);
  assert.match(h.html(), /cierra en 20 días/);
  assert.match(h.html(), />primero-dic</);
  assert.doesNotMatch(h.html(), />ultimo-nov</);
  assert.match(h.html(), /Vencimiento de pago sin cargar/);
  assert.doesNotMatch(h.html(), /Inicio desconocido|incompleto|2026-12 ·/);
  assert.match(h.html(), /Primer cierre cargado · 22\/10\/2026/);
  assert.doesNotMatch(h.html(), /<option value="2026-10-22"/);
  assert.match(h.html(), /<option value="sin-asignar"/, 'pre-first-close charge stays reachable');
  h.run("setCreditoCycle('2026-11-19')");
  assert.match(h.html(), /Resumen de noviembre/);
  assert.match(h.html(), /23\/10\/2026 → 19\/11\/2026/);
  assert.match(h.html(), /Vencimiento de pago: 02\/12\/2026/);
  assert.match(h.html(), />ultimo-nov</);
});

test('cycle completeness uses day gap, not consecutive calendar months', () => {
  const h = harness([close('2026-10-31'), close('2026-12-01', 2)]);
  assert.equal(h.run("creditCycleForDate('2026-11-15', creditCycles())"), '2026-12-01');
});

test('add form suggests last close + 1 month with live range preview and pay chip', () => {
  const h = harness(juan(), [expense('2027-01-04', 'cuota')]);
  h.context.todayLocalISO = () => '2026-12-03';
  const admin = h.run('renderVencimientosAdmin()');
  assert.match(admin, /id="vencimiento-fecha" value="2027-01-23"/);
  assert.match(admin, /del 24\/12\/2026 al 23\/01\/2027 \(1 cargo/);
  assert.match(admin, /13 días después del cierre/);
  h.element('vencimiento-fecha').value = '2027-01-23';
  h.run("creditoSugerirPago('vencimiento-fecha','vencimiento-pago-fecha')");
  assert.equal(h.element('vencimiento-pago-fecha').value, '2027-02-05');
  assert.equal(h.run("creditAddMonth('2027-01-31')"), '2027-02-28');
});

test('edit sends PATCH with only changed fields and closes the editor', async () => {
  const h = harness(juan()); const calls = [];
  h.context.fetch = async (url, options = {}) => { calls.push({ url, method: options.method, body: options.body && JSON.parse(options.body) });
    return { ok: true, json: async () => ({ vencimiento: {} }) }; };
  h.run('creditoEditar(3)');
  assert.match(h.html(), /id="vencimiento-edit-cierre" value="2026-12-23"/);
  h.element('vencimiento-edit-cierre').value = '2026-12-23';
  h.element('vencimiento-edit-pago').value = '2027-01-05';
  await h.run('handleVencimientoEditSubmit({preventDefault(){}}, 3)');
  assert.deepEqual(calls, [{ url: '/api/tarjeta-vencimientos/3', method: 'PATCH', body: { vencimiento_pago: '2027-01-05' } }]);
  assert.equal(h.run('creditoEditId'), null);
});

test('edit validations: payment after close, duplicate month, reorder needs second tap', async () => {
  const h = harness(juan()); const bodies = [];
  h.context.patchTarjetaVencimiento = async (id, body) => { bodies.push([id, body]); };
  const err = () => h.element('vencimiento-form-error').textContent;
  h.run('creditoEditar(3)');
  h.element('vencimiento-edit-cierre').value = '2026-12-23';
  h.element('vencimiento-edit-pago').value = '2026-12-20';
  await h.run('handleVencimientoEditSubmit({preventDefault(){}}, 3)');
  assert.match(err(), /después del cierre/);
  h.element('vencimiento-edit-pago').value = '';
  h.element('vencimiento-edit-cierre').value = '2026-11-25';
  await h.run('handleVencimientoEditSubmit({preventDefault(){}}, 3)');
  assert.match(err(), /Ya hay un cierre en noviembre 2026/);
  h.run('creditoEditar(1)');
  h.element('vencimiento-edit-pago').value = '';
  h.element('vencimiento-edit-cierre').value = '2027-01-10';
  await h.run('handleVencimientoEditSubmit({preventDefault(){}}, 1)');
  assert.match(err(), /cambia el orden/);
  assert.equal(bodies.length, 0);
  await h.run('handleVencimientoEditSubmit({preventDefault(){}}, 1)');
  assert.equal(JSON.stringify(bodies), JSON.stringify([[1, { cierre: '2027-01-10' }]]));
});

test('add on a month that already has a close offers to edit that close', async () => {
  const h = harness(juan()); let writes = 0;
  h.context.saveTarjetaVencimiento = async () => { writes++; };
  h.element('vencimiento-fecha').value = '2026-12-28';
  await h.run('handleVencimientoFormSubmit({preventDefault(){}})');
  assert.equal(writes, 0);
  assert.match(h.element('vencimiento-form-error').innerHTML, /Editar ese cierre/);
  assert.match(h.element('vencimiento-form-error').innerHTML, /creditoEditar\(3\)/);
});

test('missing next close shows a reminder banner after the last close passed', () => {
  const h = harness(juan());
  h.context.todayLocalISO = () => '2026-12-26';
  h.run("creditoCycleSelection = ''; renderCreditoDetail()");
  assert.match(h.html(), /El resumen de diciembre ya cerró el 23\/12\/2026/);
  assert.match(h.html(), /Cargar próximo cierre/);
  h.context.todayLocalISO = () => '2026-12-03';
  h.run('renderCreditoDetail()');
  assert.doesNotMatch(h.html(), /ya cerró/);
});

test('review fixes: stale edit id clears, failed save keeps typed draft, lone first close hero', async () => {
  const h = harness(juan());
  h.run('creditoEditar(3)');
  h.run('DATA.tarjetaVencimientos = DATA.tarjetaVencimientos.filter((v) => v.id !== 3); renderCreditoDetail()');
  assert.equal(h.run('creditoEditId'), null);
  assert.match(h.html(), /id="vencimiento-fecha"/, 'add form comes back');

  const g = harness(juan());
  g.context.patchTarjetaVencimiento = async () => { throw Error('ya hay otro cierre'); };
  g.context.fetch = async () => ({ ok: true, json: async () => ({ vencimientos: juan() }) });
  g.run('creditoEditar(3)');
  g.element('vencimiento-edit-cierre').value = '2026-12-23';
  g.element('vencimiento-edit-pago').value = '2027-01-07';
  await g.run('handleVencimientoEditSubmit({preventDefault(){}}, 3)');
  assert.equal(g.run('creditoEditId'), 3);
  assert.match(g.html(), /id="vencimiento-edit-pago" value="2027-01-07"/);
  assert.match(g.element('vencimiento-form-error').textContent, /ya hay otro cierre/);

  const k = harness([close('2026-12-23', 5)]);
  k.context.todayLocalISO = () => '2026-12-03';
  k.run("creditoCycleSelection = ''; renderCreditoDetail()");
  assert.match(k.html(), /falta el cierre anterior/);
  assert.doesNotMatch(k.html(), /cierre en el medio/);
});

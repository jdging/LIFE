'use strict';

// Nombres de persona: no existe data/config.json en este snapshot, así que se
// hardcodean según docs/CONTEXTO.md (Config: persona1=JD, persona2=Pinki).
const P1 = 'JD';
const P2 = 'Pinki';
const PERSONA_FILTRO_LABELS = {
  comun: 'Comunes', jd_comun: `${P1}+Común`, jd: P1, pinki_comun: `${P2}+Común`, pinki: P2,
};

const ENTRE_NOSOTROS = 'Entre nosotros';
const SIN_GRUPO = 'Sin grupo';
// Mismos nombres que clasificador.GRUPOS (backend), que es quien los asigna.
const GRUPO_ICONS = {
  'Comer afuera': '🍽️', 'Comida en casa': '🛒', Casa: '🔧', 'Salidas y viajes': '🎟️',
  Transporte: '🚗', 'Salud y cuidado': '💊', Mascotas: '🐾', Personal: '👤',
};
const GRUPOS = Object.keys(GRUPO_ICONS);
// Con fila propia en "En qué se fue"; el resto se junta en "Otros".
const GRUPOS_PRINCIPALES = GRUPOS.slice(0, 4);
const MESES_LARGO = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const INK = '#332d22';
const LINE = '#e6dcc4';
const FONT = { family: 'Work Sans', size: 11 };
const INVENTARIO_ESTADOS = ['Activo', 'Vendido', 'Donado', 'Desechado'];
const INVENTARIO_COTIZACION_STORAGE_KEY = 'life_inventario_cotizacion_usd_ars';
const INVENTARIO_COTIZACION_DEFAULT = 1200;

const grupoIcon = (grupo) => GRUPO_ICONS[grupo] || (grupo === ENTRE_NOSOTROS ? '🤝' : '❔');
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const escapeHtml = (s) =>
  String(s ?? '—').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtARS = (n) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(parseFloat(n) || 0);
const fmtARSExact = (n) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));
const fmtARSCompact = (n) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', notation: 'compact', maximumFractionDigits: 1 }).format(parseFloat(n) || 0);
const fmtUSD = (n) =>
  'U$D ' + new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(parseFloat(n) || 0);

function thisMonth() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function todayLocalISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function firstAvailableDate() {
  const dates = [
    ...DATA.gastos.map((row) => row.fecha),
    ...DATA.ingresos.map((row) => row.fecha),
    ...DATA.fijos.map((row) => row.vigente_desde),
  ].filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= todayLocalISO());
  return dates.length ? dates.sort()[0] : todayLocalISO();
}
// Sugerencias del selector de mes: incluye meses futuros con datos (cuotas
// pendientes, ingresos o fijos con vigente_desde futuro) para que el usuario
// sepa que puede navegarlos, sin restringir el input a esa lista.
function monthsWithData() {
  const months = new Set([
    ...DATA.gastos.map((row) => (row.fecha || '').slice(0, 7)),
    ...DATA.ingresos.map((row) => (row.fecha || '').slice(0, 7)),
    ...DATA.fijos.map((row) => (row.vigente_desde || '').slice(0, 7)),
  ].filter((m) => /^\d{4}-\d{2}$/.test(m)));
  return [...months].sort();
}
function mesLabel(mesStr) {
  const [y, m] = mesStr.split('-').map(Number);
  return `${capitalize(MESES_LARGO[m - 1])} ${y}`;
}
function shortMonth(ym) {
  const [y, m] = ym.split('-');
  return MESES_CORTO[parseInt(m, 10) - 1] + " '" + y.slice(2);
}
function cuotaLabel(r) {
  const total = parseInt(r.cuotas_total, 10) || 1;
  const nro = parseInt(r.cuota_nro, 10) || 1;
  return total > 1 ? `${nro}/${total}` : '—';
}
function pillClassFor(persona) {
  if (persona === 'JD') return 'pill-jd';
  if (persona === 'Pinki') return 'pill-pinki';
  return 'pill-comun';
}
function sum(rows, field) {
  return rows.reduce((acc, r) => acc + (parseFloat(r[field]) || 0), 0);
}
// Resuelve el resumen mensual a usar para un mes dado: el propio mes si existe
// en DATA.resumen, o si no, el último mes anterior (o igual) con ingresos reales.
// Nunca devuelve un mes posterior al consultado. Si no hay ninguno anterior con
// datos, devuelve undefined — cada consumidor define su propio fallback de "sin datos".
// Un mes solo sirve de referencia si ya tiene ingresos y AMBOS aportan (> 0%):
// al inicio de un mes puede estar cargado solo un sueldo (100/0), y con eso los
// gastos comunes de reparto dinámico dejaban de aparecer en Comunes y Pinki+Común.
// En ese caso se usa el último mes anterior con reparto completo.
function getMonthProportion(month) {
  const sorted = [...DATA.resumen].sort((a, b) => a.mes.localeCompare(b.mes));
  const exact = sorted.find((r) => r.mes === month);
  if (exact && hasFullProportion(exact)) return exact;
  const previous = sorted.filter((r) => r.mes <= month && hasFullProportion(r));
  return previous.length ? previous[previous.length - 1] : undefined;
}

function hasFullProportion(r) {
  return Number(r.total_ingresos) > 0 && Number(r.proporcion_jd) > 0 && Number(r.proporcion_pinki) > 0;
}

// Gastos que generan deuda ENTRE JD y Pinki y todavía no fueron saldados:
// pagados por una sola persona (nunca 'Común') y sin `saldado`. Atemporal
// — no respeta el período activo, igual que el saldo que muestra la card
// (DATA.deudaPendiente): una deuda de un mes anterior sigue vigente hasta
// que se salda explícitamente.
// La tarjeta de deuda llega hasta este mes; las cuotas futuras van aparte.
const esCuotaFutura = (row) => (row.fecha || '').slice(0, 7) > thisMonth();
function saldarTodasTexto() {
  const rows = getDebtRows().filter((row) => !esCuotaFutura(row));
  const futuras = getDebtRows().length - rows.length;
  const deuda = DATA.deudaPendiente;
  const anotadas = (DATA.arrastres || []).length ? ', las deudas anotadas y sus pagos' : '';
  return `${deuda?.monto ? `${deuda.deudor} le paga a ${deuda.acreedor} ${fmtPesos(arranqueDebtPesos(deuda.monto))}` : 'Están a mano'}. `
    + `Se saldan ${rows.length} gasto${rows.length === 1 ? '' : 's'}${anotadas}. No incluye los fijos del Arranque de mes`
    + `${futuras ? ` ni ${futuras} cuota${futuras === 1 ? '' : 's'} de los próximos meses` : ''}.`
    + `${DATA.dolar && DATA.arrastres.some((a) => a.usd !== null) ? ` ${dolarTexto(DATA.dolar)}` : ''}`;
}
function getDebtRows() {
  return DATA.gastos.filter((r) => {
    if (r.saldado) return false;
    if (r.pagado_por !== P1 && r.pagado_por !== P2) return false;
    const { pct1, pct2 } = getRowPct(r);
    if (r.pagado_por === P1 && pct2 === 0) return false;
    if (r.pagado_por === P2 && pct1 === 0) return false;
    return true;
  });
}

// ── ARRANQUE DE MES (cálculo puro) ─────────────────────────────────────────
// Pedido de Juan (2026-12-03): a principio de mes hay fijos COMUNES que se
// pagan por transferencia, efectivo o débito (alquiler, expensas, seguro…).
// Los fijos en crédito van en el resumen de la tarjeta y los personales los
// paga cada uno: no entran.
// 2026-12-04: no hay pozo común. Cada uno paga facturas ENTERAS (JD el
// alquiler, Pinki las expensas…); el arranque dice quién pagó cada fijo y
// cuánto le transfiere uno al otro al final, con la deuda pendiente incluida.
const ARRANQUE_MEDIOS = ['Transferencia', 'Efectivo', 'Débito'];

function isArranqueFijo(row) {
  return row?.responsable === 'Común' && ARRANQUE_MEDIOS.includes(row?.medio_pago);
}

// items: [{id, nombre, monto, pct1, pct2, …}] con el reparto ya resuelto
// (pct1 = JD, pct2 = Pinki, escala 0–100). debt: {deudor, acreedor, monto}.
// Todo en pesos enteros: la parte de Pinki de cada fila es total − JD, así
// cada fila y el total cierran exacto. Devuelve lo que le toca a cada uno.
function computeArranqueMes(items, debt) {
  const lines = [];
  const invalid = [];
  items.forEach((item) => {
    const total = Math.round(Number(item.monto) || 0);
    const pct1 = Number(item.pct1);
    const pct2 = Number(item.pct2);
    if (!Number.isFinite(pct1) || !Number.isFinite(pct2) || Math.abs(pct1 + pct2 - 100) > 0.001) {
      invalid.push({ ...item, total });
      return;
    }
    const jd = Math.round(total * pct1 / 100);
    lines.push({ ...item, total, jd, pinki: total - jd });
  });
  const parte = {
    [P1]: lines.reduce((acc, line) => acc + line.jd, 0),
    [P2]: lines.reduce((acc, line) => acc + line.pinki, 0),
  };
  const valid = debt && [P1, P2].includes(debt.deudor) && [P1, P2].includes(debt.acreedor)
    && debt.deudor !== debt.acreedor && arranqueDebtPesos(debt.monto) > 0;
  const deuda = valid
    ? { deudor: debt.deudor, acreedor: debt.acreedor, monto: arranqueDebtPesos(debt.monto) }
    : { deudor: null, acreedor: null, monto: 0 };
  return { lines, invalid, total: parte[P1] + parte[P2], parte, deuda };
}

// Cuánto puso cada uno en un fijo según su pago guardado: 'JD' | 'Pinki'
// (lo pagó entero) | {monto_jd: n} (entre los dos: JD n, Pinki el resto).
// null = sin elegir o monto inválido (no entra en la cuenta).
function arranquePagoReparto(value, line) {
  if (value === P1) return { [P1]: line.total, [P2]: 0 };
  if (value === P2) return { [P1]: 0, [P2]: line.total };
  const n = value && typeof value === 'object' ? value.monto_jd : NaN;
  if (Number.isSafeInteger(n) && n >= 0 && n <= line.total) return { [P1]: n, [P2]: line.total - n };
  return null;
}

// Transferencia final. pagos: {fijo_grupo_id: pago} (ver arranquePagoReparto).
// Sólo cuentan los fijos con pago elegido: los demás quedan en `pendientes`
// y el resultado es provisorio. Por cada fijo pagado, cada uno debía su
// parte: saldo de JD = lo que puso − su parte. La deuda se suma en la
// dirección que corresponde y se descuenta lo ya transferido en un cierre
// que después se reabrió. Misma fórmula que db.calcular_transferencia_arranque
// (el backend la verifica al cerrar).
function computeArranqueNeto(lines, pagos, deuda, yaTransferido = null) {
  const pagado = { [P1]: 0, [P2]: 0 };
  const parteAsignada = { [P1]: 0, [P2]: 0 };
  const pendientes = [];
  lines.forEach((line) => {
    const reparto = arranquePagoReparto(pagos?.[String(line.id)], line);
    if (!reparto) { pendientes.push(line); return; }
    pagado[P1] += reparto[P1];
    pagado[P2] += reparto[P2];
    parteAsignada[P1] += line.jd;
    parteAsignada[P2] += line.pinki;
  });
  const dir = (saldoJd) => (saldoJd > 0 ? { deudor: P2, acreedor: P1, monto: saldoJd }
    : saldoJd < 0 ? { deudor: P1, acreedor: P2, monto: -saldoJd }
      : { deudor: null, acreedor: null, monto: 0 });
  const towardJd = (x) => (x?.monto > 0 ? (x.acreedor === P1 ? x.monto : -x.monto) : 0);
  const saldoFijos = pagado[P1] - parteAsignada[P1];
  const d = towardJd(deuda);
  const ya = towardJd(yaTransferido);
  return {
    pagado, parteAsignada, pendientes,
    asignados: lines.length - pendientes.length,
    completo: lines.length > 0 && pendientes.length === 0,
    fijos: dir(saldoFijos),
    previo: dir(ya),
    // Términos con signo hacia JD (para explicar el resultado).
    terms: { fijos: saldoFijos, deuda: d, previo: -ya },
    neto: dir(saldoFijos + d - ya),
  };
}

// Deuda en pesos enteros hacia arriba (una deuda de centavos no desaparece);
// mismo criterio que db.saldar_todas_las_deudas(esperado=...).
function arranqueDebtPesos(monto) {
  const value = Number(monto);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.ceil(Math.round(value * 1e6) / 1e6);
}

// Qué proporción usa el reporte para `month` y cómo contarlo.
// getMonthProportion ya cae al último mes con los dos sueldos cargados.
function arranqueProportionInfo(month) {
  const entry = getMonthProportion(month);
  if (!entry) return { mes: null, fallback: false, missing: true, pct1: 50, pct2: 50 };
  return {
    mes: entry.mes, fallback: entry.mes !== month, missing: false,
    pct1: Number(entry.proporcion_jd), pct2: Number(entry.proporcion_pinki),
  };
}

function arranqueIcon(row) {
  const text = `${row.nombre || ''} ${row.subcategoria || ''}`.toLowerCase();
  if (text.includes('alquiler')) return '🏠';
  if (text.includes('expensa')) return '🏢';
  if (text.includes('seguro')) return '🛡️';
  if (text.includes('gas')) return '🔥';
  if (text.includes('electric') || text.includes('epe') || text.includes('luz')) return '⚡';
  if (text.includes('internet') || text.includes('wifi')) return '🌐';
  if (text.includes('agua')) return '💧';
  return '📌';
}

const ARRANQUE_MEDIO_ICON = { Transferencia: '🏦', Débito: '💳', Efectivo: '💵', Crédito: '💳' };

// ── ESTADO ────────────────────────────────────────────────────────────────

const DATA = {
  gastos: [], ingresos: [], fijos: [], resumen: [], deudaPendiente: null, arrastres: [],
  fijosAbiertos: null, // pagadores de fijos por mes del Arranque; null = no se pudieron leer
  loadErrors: {}, compras: null, comprasError: null, recetas: null, recetasError: null,
  inventario: [], tarjetaVencimientos: [],
};
const charts = {};
let period = null;
let currentView = 'gastos';
// Destinos con pestaña visible en nav.view-tabs. 'inversiones' y 'presupuesto'
// siguen en el DOM (código/panel conservado) pero switchView los ignora: no
// tienen botón de tab y no deben quedar accesibles desde la navegación.
const VISIBLE_VIEWS = ['gastos', 'ingresos', 'fijos', 'supermercado', 'recetas', 'inventario'];
const ALL_VIEWS = [...VISIBLE_VIEWS, 'inversiones', 'presupuesto'];
let comprasLoaded = false;
let personaFiltro = 'comun';
let fijosPersonaFiltro = 'comun';
let incomePersonaFiltro = 'all';
let grupoAbierto = null;
let gastosTableRows = [];
let tableFiltroGrupo = '';
let tableFiltroMedioPago = '';
let sortState = { key: 'fecha', dir: 'desc' };
let fijosMode = 'vigentes';
let fijosSelectedGroup = null;
let fijosChart = null;
let liveMode = false;
// Independiente de liveMode: 'inventory' puede faltar en /api/health.capabilities
// (API más vieja o versión parcialmente desplegada) sin que el resto del dashboard
// deje de estar en vivo — ver loadAll/updateAvailability.
let inventoryAvailable = false;
let authState = 'unknown';
let writePending = false;
let reloadPending = false;
let reloadFailed = false;
let activeForm = null;
let categoriesGastoCache = null;
let activeFixedCatalog = null;
let inventarioFiltroEstado = 'Activo';
// Filas de la tabla de inventario actualmente en el DOM: {id, usd, pctJD}.
// setInventarioCotizacion() la recorre para recalcular Reventa/Venta JD/Pinki
// por id (document.getElementById) en vez de reconstruir la tabla — así un
// cambio de cotización (global o en cualquier fila) no le hace perder el foco
// al input que el usuario está tipeando (brief t_0e38e74e v2, punto 1).
let inventarioRowsRendered = [];
// True si el usuario tipeó directamente en el campo USD de compra del
// formulario de inventario abierto: mientras esté en true, la sugerencia
// automática (onInventoryUsdSugerido) no pisa lo que escribió (t_0e38e74e,
// hallazgo 4 del revisor 46d4f3d5). Se resetea en cada apertura del form.
let inventoryUsdEditedManually = false;
const TABLE_KEY_MAP = { monto_total: 'monto_propio', pago: 'pagado_por' };

// ── CARGA DE DATOS ───────────────────────────────────────────────────────

async function fetchJSON(path) {
  const res = await fetch(path, { credentials: 'same-origin' });
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status} al cargar ${path}`);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

function requireList(value, key) {
  if (!value || !Array.isArray(value[key])) throw new Error(`Respuesta inválida: ${key}`);
  return value[key];
}

const MAX_SQLITE_ID = '9223372036854775807';
function canonicalId(value) {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id) ||
      id.length > MAX_SQLITE_ID.length ||
      (id.length === MAX_SQLITE_ID.length && id > MAX_SQLITE_ID)) {
    throw new Error('ID inválido o numérico inseguro: la identidad no se puede verificar.');
  }
  return id;
}

function compareIds(left, right) {
  const a = canonicalId(left);
  const b = canonicalId(right);
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

function fixedGroupId(row) {
  return canonicalId(row.fijo_grupo_id == null ? row.id : row.fijo_grupo_id);
}

function adaptLiveMovement(row) {
  const date = typeof row?.fecha === 'string' ? row.fecha.slice(0, 10) : '';
  if (!validDate(date)) throw new Error('Movimiento con fecha inválida.');
  return { ...row, id: canonicalId(row.id), fecha: date };
}

function adaptLiveFixed(row) {
  const id = canonicalId(row?.id);
  return { ...row, id, fijo_grupo_id: row.fijo_grupo_id == null ? null : canonicalId(row.fijo_grupo_id) };
}

function adaptLiveInventario(row) {
  const id = canonicalId(row?.id);
  if (typeof row?.nombre !== 'string' || !row.nombre.trim()) throw new Error('Bien de inventario sin nombre.');
  if (typeof row?.valor_estimado !== 'number' || !Number.isFinite(row.valor_estimado) || row.valor_estimado <= 0) {
    throw new Error('Bien de inventario con valor estimado inválido.');
  }
  return { ...row, id };
}

function adaptSummary(row) {
  if (!row || typeof row.month !== 'string' || !validDate(`${row.month}-01`) ||
      !row.proportion || typeof row.proportion !== 'object') {
    throw new Error('Resumen mensual inválido');
  }
  // El dominio devuelve los nombres de persona como claves; cero es un porcentaje válido.
  const jd = row.proportion.JD;
  const pinki = row.proportion.Pinki;
  const valid = typeof jd === 'number' && typeof pinki === 'number' &&
    Number.isFinite(jd) && Number.isFinite(pinki) && jd >= 0 && pinki >= 0 &&
    Math.abs(jd + pinki - 100) < .001;
  if (!valid) throw new Error('La proporción de la API no tiene porcentajes verificables.');
  if (![row.income_total, row.expenses_total, row.fixed_total_mensual]
      .every((amount) => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0)) {
    throw new Error('Los totales del resumen mensual no son verificables.');
  }
  const debtMonth = adaptCurrentDebt(row.debt_month);
  const debtPending = adaptCurrentDebt(row.debt_pending_through_month);
  if (!debtMonth || !debtPending || typeof row.debt_status !== 'string' || !row.debt_status) {
    throw new Error('La deuda del resumen mensual no es verificable.');
  }
  return {
    mes: row.month, total_ingresos: row.income_total, total_gastos: row.expenses_total,
    total_fijos: row.fixed_total_mensual,
    proporcion_jd: jd, proporcion_pinki: pinki,
    debt_month: debtMonth, debt_pending_through_month: debtPending,
    debt_status: row.debt_status,
    debt_carryovers: adaptCarryovers(row.debt_carryovers_pending), dollar: row.dollar || null,
    pagosCerrados: adaptCarryovers(row.debt_payments_undoable),
  };
}

// Deuda arrastrada (compensación parcial de un Arranque de mes). Campo
// opcional: un backend anterior no lo manda y queda como lista vacía.
function adaptCarryovers(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('La deuda arrastrada no es verificable.');
  return value.map((row) => {
    if (!row || !['JD', 'Pinki'].includes(row.deudor) || !['JD', 'Pinki'].includes(row.acreedor) ||
        row.deudor === row.acreedor || typeof row.monto !== 'number' || !Number.isFinite(row.monto) ||
        row.monto <= 0 || !validDate(row.fecha)) {
      throw new Error('La deuda arrastrada no es verificable.');
    }
    return { id: row.id, fecha: row.fecha, deudor: row.deudor, acreedor: row.acreedor, monto: row.monto, nota: row.nota || '',
      usd: row.moneda === 'USD' ? Number(row.monto_usd) : null, tipo: row.tipo || 'deuda',
      aplica_a: row.aplica_a ?? null, pago_id: row.pago_id || null };
  });
}
// Lo que falta de una deuda anotada, en pesos y (si es en US$) en dólares.
function deudaQueda(deuda) {
  const pagos = (DATA.arrastres || []).filter((a) => a.tipo === 'pago' && a.aplica_a === deuda.id);
  const falta = (campo) => deuda[campo] - pagos.reduce((acc, pago) => acc + pago[campo], 0);
  return { pagos, pesos: falta('monto'), usd: deuda.usd === null ? null : falta('usd') };
}

function adaptCurrentDebt(value) {
  if (!value || typeof value !== 'object') return null;
  if (value.deudor === null && value.acreedor === null && value.monto === 0) {
    return { deudor: null, acreedor: null, monto: 0 };
  }
  if (!['JD', 'Pinki'].includes(value.deudor) || !['JD', 'Pinki'].includes(value.acreedor) ||
      value.deudor === value.acreedor || typeof value.monto !== 'number' ||
      !Number.isFinite(value.monto) || value.monto <= 0) return null;
  return { deudor: value.deudor, acreedor: value.acreedor, monto: value.monto };
}

// Los fijos entran a la deuda desde este mes: lo anterior Juan y Pinki ya lo
// arreglaron por fuera, aunque esos Arranques nunca se cerraron (2026-12-31).
const FIJOS_EN_DEUDA_DESDE = '2027-01';

// Quién pagó cada fijo en los meses del Arranque sin cerrar: los tres
// anteriores (para que un mes olvidado no desaparezca), el actual y el próximo.
async function fetchFijosAbiertos(currentMonth) {
  const [y, m] = currentMonth.split('-').map(Number);
  const months = [-3, -2, -1, 0, 1].map((delta) => {
    const index = y * 12 + m - 1 + delta;
    return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;
  }).filter((mes) => mes >= FIJOS_EN_DEUDA_DESDE);
  return Promise.all(months.map(async (mes) => {
    const data = await fetchJSON(`/api/arranque?mes=${mes}`);
    if (data?.mes !== mes || !data.pagos || typeof data.pagos !== 'object') throw new Error('Respuesta inválida: arranque');
    return { mes, pagos: data.pagos, yaTransferido: data.ya_transferido || null, cerrado: !!data.cierre };
  }));
}

async function loadLive() {
  const currentMonth = thisMonth();
  // Las rutas sin `month` devuelven todos los movimientos; `fixed/versions`
  // conserva la vigencia histórica y `summary` los porcentajes mensuales.
  // La serie de 1–24 meses se calcula localmente con estas respuestas completas:
  // consultar sólo el mes del período global ocultaría los meses anteriores.
  const [expenses, income, inventory, versions, summary, currentSummary, tarjetaVencimientos, fijosAbiertos] = await Promise.all([
    fetchJSON('/api/expenses'), fetchJSON('/api/income'),
    inventoryAvailable ? fetchJSON('/api/inventory') : Promise.resolve(null),
    fetchJSON('/api/fixed/versions'), fetchJSON('/api/summary'),
    fetchJSON(`/api/summary?month=${currentMonth}`),
    fetchJSON('/api/tarjeta-vencimientos'),
    // Si falla, el panel carga igual y la deuda avisa que faltan los fijos.
    fetchFijosAbiertos(currentMonth).catch(() => null),
  ]);
  const months = requireList(summary, 'months').map(adaptSummary);
  const current = adaptSummary(currentSummary);
  if (current.mes !== currentMonth) throw new Error('El resumen actual no coincide con el mes solicitado.');
  const currentIndex = months.findIndex((row) => row.mes === currentMonth);
  if (currentIndex >= 0) months[currentIndex] = current;
  else months.push(current);
  months.sort((a, b) => a.mes.localeCompare(b.mes));
  const next = {
    gastos: requireList(expenses, 'expenses').map(adaptLiveMovement),
    ingresos: requireList(income, 'income').map(adaptLiveMovement),
    // Si la API no declaró la capability 'inventory', la pestaña queda vacía
    // y en solo lectura/aviso (ver renderInventarioView) sin afectar liveMode.
    inventario: inventoryAvailable ? requireList(inventory, 'inventory').map(adaptLiveInventario) : [],
    fijos: requireList(versions, 'versions').map(adaptLiveFixed),
    resumen: months,
    tarjetaVencimientos: requireList(tarjetaVencimientos, 'vencimientos'),
  };
  Object.assign(DATA, next, {
    loadErrors: {}, deudaPendiente: current.debt_pending_through_month, arrastres: current.debt_carryovers, dolar: current.dollar, pagosCerrados: current.pagosCerrados,
    fijosAbiertos,
  });
  liveMode = true;
  authState = 'authenticated';
  reloadFailed = false;
  updateAvailability();
  renderMonthOptions();
  if (period) renderView(currentView);
}

async function loadSnapshot() {
  // El modo snapshot sólo tiene historia si están presentes los JSON completos
  // de `data/`. En este candidato no vienen incluidos: un fetch fallido marca
  // loadErrors y la serie informa falta de datos, en vez de mostrar ceros falsos.
  const [g, i, f, r, d] = await Promise.allSettled([
    fetchJSON('data/gastos.json'),
    fetchJSON('data/ingresos.json'),
    fetchJSON('data/gastos_fijos.json'),
    fetchJSON('data/resumen_meses.json'),
    fetchJSON('data/deuda_pendiente.json'),
  ]);
  DATA.gastos = g.status === 'fulfilled' ? g.value : [];
  DATA.ingresos = i.status === 'fulfilled' ? i.value : [];
  DATA.fijos = f.status === 'fulfilled' ? f.value : [];
  DATA.resumen = r.status === 'fulfilled' ? r.value : [];
  DATA.deudaPendiente = d.status === 'fulfilled' ? d.value : null;
  DATA.arrastres = [];
  DATA.pagosCerrados = [];
  DATA.fijosAbiertos = null;
  // Sin equivalente de snapshot para inventario (tabla nueva, sin archivo
  // data/inventario.json): esta pestaña queda vacía y de solo lectura hasta
  // que vuelva la conexión autenticada (ver renderInventarioView).
  DATA.inventario = [];
  DATA.loadErrors = {
    gastos: g.status === 'rejected',
    ingresos: i.status === 'rejected',
    fijos: f.status === 'rejected',
    resumen: r.status === 'rejected',
    deudaPendiente: d.status === 'rejected',
  };
  updateAvailability();
  renderMonthOptions();
  if (period) renderView(currentView);
}

// Caché en memoria durante la sesión: una vez resuelto el catálogo con éxito,
// no se vuelve a pedir aunque se abra el formulario de gasto varias veces.
async function loadCategoriasGasto() {
  if (categoriesGastoCache) return categoriesGastoCache;
  const data = await fetchJSON('/api/categories?tipo=Gasto');
  const list = requireList(data, 'categories');
  if (!list.length) throw new Error('Catálogo de categorías de gasto vacío.');
  if (!list.every((item) => item && typeof item === 'object' && !Array.isArray(item) &&
      typeof item.categoria === 'string' && item.categoria.trim() &&
      Array.isArray(item.subcategorias) &&
      item.subcategorias.every((name) => typeof name === 'string' && name.trim()))) {
    throw new Error('Catálogo de categorías de gasto inválido.');
  }
  categoriesGastoCache = list.map((item) => ({
    categoria: item.categoria.trim(),
    subcategorias: item.subcategorias.map((name) => name.trim()),
  }));
  return categoriesGastoCache;
}

async function loadAll() {
  authState = 'unavailable';
  liveMode = false;
  inventoryAvailable = false;
  updateAvailability();
  try {
    const health = await fetchJSON('/api/health');
    // 'inventory' queda afuera de este chequeo a propósito: el modo live del
    // resto del dashboard no puede depender de una capability que es propia
    // de una sola pestaña (ver inventoryAvailable, más abajo).
    if (health?.ok !== true || health.mode !== 'live' ||
        !Array.isArray(health.capabilities) ||
        !['expenses', 'income', 'fixed'].every((cap) => health.capabilities.includes(cap))) {
      throw new Error('API no disponible para formularios');
    }
    inventoryAvailable = health.capabilities.includes('inventory');
    authState = 'authenticated';
    await loadLive();
  } catch (error) {
    if (error.status === 401) authState = 'unavailable';
    liveMode = false;
    inventoryAvailable = false;
    reloadFailed = false;
    await loadSnapshot();
  }

  period = computePeriod('month', { month: thisMonth() });
  document.getElementById('month-picker').value = period.refMonth;
  switchView('gastos');
}

function renderMonthOptions() {
  const list = document.getElementById('month-options');
  if (!list) return;
  list.innerHTML = monthsWithData().map((m) => `<option value="${m}">${escapeHtml(mesLabel(m))}</option>`).join('');
}

function updateAvailability() {
  const status = document.getElementById('api-status');
  status.textContent = liveMode
    ? (reloadFailed
      ? 'Finanzas y otros módulos · conexión autenticada; guardado confirmado, pero el panel no pudo actualizarse. Nuevas escrituras pausadas hasta reintentar la lectura. Supermercado informa su propio estado.'
      : (writePending || reloadPending)
        ? 'Finanzas y otros módulos · conexión autenticada; procesando el cambio y actualizando el panel. Supermercado informa su propio estado.'
        : 'Finanzas y otros módulos · conexión autenticada; datos en vivo. Escrituras disponibles. Supermercado informa su propio estado.')
    : (authState === 'authenticated'
      ? 'Finanzas y otros módulos · los datos live no se pudieron verificar. Snapshot de solo lectura; no se pueden guardar cambios en esas vistas. Supermercado informa su propio estado.'
      : 'Finanzas y otros módulos · modo snapshot de solo lectura. Su conexión autenticada no está disponible; no se pueden guardar cambios en esas vistas. Supermercado informa su propio estado.');
  status.classList.toggle('status-live', liveMode);
  document.querySelectorAll('[data-write-action]').forEach((button) => {
    // Los botones marcados data-requires="inventory" (alta/edición/baja de
    // bienes) se deshabilitan también si falta esa capability puntual, sin
    // afectar al resto de los botones de escritura (ver inventoryAvailable).
    const needsInventory = button.dataset.requires === 'inventory';
    button.disabled = !liveMode || (needsInventory && !inventoryAvailable)
      || writePending || reloadPending || reloadFailed;
  });
  const invNotice = document.getElementById('inventario-notice');
  if (invNotice) {
    invNotice.hidden = !liveMode || inventoryAvailable;
    invNotice.textContent = 'La API no informó la capability "inventory": esta pestaña queda en solo lectura hasta que esté disponible. El resto del dashboard sigue en vivo.';
  }
  document.querySelector('.fijos-snapshot').textContent = liveMode
    ? (reloadFailed ? 'La recarga falló; los datos visibles pueden estar desactualizados.'
      : 'Datos en vivo. Cada cambio de un fijo conserva las versiones anteriores.')
    : 'Snapshot de lectura. Los formularios se habilitan al restablecer la conexión autenticada.';
  document.getElementById('footer-status').textContent = liveMode
    ? (reloadFailed ? 'Recarga pendiente' : 'Datos en vivo') : 'Snapshot de solo lectura';
}

// ── NAVEGACIÓN ───────────────────────────────────────────────────────────

// Solo los destinos en VISIBLE_VIEWS son alcanzables por esta función — evita
// que un onclick mal formado o un enlace viejo deje 'inversiones'/'presupuesto'
// visibles sin su pestaña correspondiente.
function switchView(v) {
  if (!VISIBLE_VIEWS.includes(v)) return;
  const enteringView = currentView !== v;
  const focusWasInPanel = document.getElementById('view-' + currentView)?.contains(document.activeElement);
  currentView = v;
  ALL_VIEWS.forEach((name) => {
    const tab = document.getElementById('tab-' + name);
    const panel = document.getElementById('view-' + name);
    const isActive = name === v;
    if (tab) {
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
      tab.tabIndex = isActive ? 0 : -1;
    }
    if (panel) {
      panel.classList.toggle('active', isActive);
      panel.hidden = !isActive;
    }
  });
  const topbar = document.getElementById('finanzas-topbar');
  if (topbar) topbar.hidden = !(v === 'gastos' || v === 'ingresos');
  renderView(v, enteringView);
  if (focusWasInPanel) document.getElementById('tab-' + v).focus();
}

function renderView(v, enteringView = false) {
  if (v === 'gastos') renderGastosView();
  else if (v === 'ingresos') renderIngresosView();
  else if (v === 'fijos') renderFijosView();
  else if (v === 'supermercado') ensureComprasLoaded(true);
  else if (v === 'recetas') ensureRecetasLoaded(enteringView);
  else if (v === 'inventario') renderInventarioView();
  // Inversiones y Presupuesto se quedan en el estado vacío ya maquetado en index.html.
  // Un aviso accesorio nunca debe cortar la recarga del panel ni los guardados.
  try { renderAlquilerAviso(); } catch (error) { console.warn('Aviso de alquiler no disponible', error); }
}

// ── PERÍODO ──────────────────────────────────────────────────────────────

// 'month' y 'range' pueden ser futuros (cuotas y fijos vigentes de un mes que
// todavía no llegó); el resto de los períodos agregados ('quarter', 'semester',
// 'year', 'all') siguen recortados a hoy para no inflar totales con gasto futuro.
function computePeriod(type, opts = {}) {
  const todayDate = todayLocalISO();
  const today = todayDate.slice(0, 7);
  const [cy, cm] = today.split('-').map(Number);
  function nMonthsAgo(n) {
    let m = cm - n;
    let y = cy;
    while (m < 1) { m += 12; y--; }
    return y + '-' + String(m).padStart(2, '0');
  }
  let from, to, refMonth, capToToday = true;
  switch (type) {
    case 'month': {
      const m = opts.month || today;
      from = m + '-01'; to = fijosLastDay(m); refMonth = m; capToToday = false; break;
    }
    case 'quarter':
      from = nMonthsAgo(2) + '-01'; to = todayDate; refMonth = today; break;
    case 'semester':
      from = nMonthsAgo(5) + '-01'; to = todayDate; refMonth = today; break;
    case 'year':
      from = cy + '-01-01'; to = todayDate; refMonth = today; break;
    case 'all':
      from = firstAvailableDate(); to = todayDate; refMonth = today; break;
    case 'range':
      from = opts.from || firstAvailableDate(); to = opts.to || todayDate;
      refMonth = to.substring(0, 7); capToToday = false; break;
    default:
      from = null; to = null; refMonth = today;
  }
  if (capToToday && to && to > todayDate) to = todayDate;
  return { type, from, to, refMonth };
}

function getMonthsInPeriod(from, to) {
  if (!from || !to || from > to) return [];
  let [y, m] = from.substring(0, 7).split('-').map(Number);
  const [ey, em] = to.substring(0, 7).split('-').map(Number);
  const months = [];
  while (y < ey || (y === ey && m <= em)) {
    months.push(y + '-' + String(m).padStart(2, '0'));
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return months;
}

function selectPeriodType(type) {
  const monthVal = document.getElementById('month-picker').value || thisMonth();
  const fromVal = document.getElementById('range-from')?.value || null;
  const toVal = document.getElementById('range-to')?.value || null;
  period = computePeriod(type, { month: monthVal, from: fromVal, to: toVal });

  document.querySelectorAll('.period-btn').forEach((b) => {
    const active = b.dataset.period === type;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  document.getElementById('month-picker').style.display = type === 'month' ? '' : 'none';
  document.getElementById('range-pickers').hidden = type !== 'range';

  renderView(currentView);
}

function onMonthChange(val) {
  period = computePeriod('month', { month: val });
  renderView(currentView);
}

function onRangeChange() {
  const from = document.getElementById('range-from')?.value || null;
  const to = document.getElementById('range-to')?.value || null;
  period = computePeriod('range', { from, to });
  renderView(currentView);
}

// ── PROPORCIÓN / FILTRO PERSONA ─────────────────────────────────────────

// tipo_proporcion viene por fila en gastos.json. Para "dinamico"/vacío se usa
// la proporción ya calculada para ese mes en resumen_meses.json (no hay endpoint
// de historial de proporciones en este snapshot estático).
function getRowPct(row) {
  const tipo = (row.tipo_proporcion || '').toLowerCase().trim();
  if (tipo === '50/50') return { pct1: 50, pct2: 50 };
  if (tipo === 'custom') {
    const raw = row.proporcion_jd;
    const pjd = (raw !== undefined && raw !== null && raw !== '') ? Number(raw) : NaN;
    return Number.isFinite(pjd) && pjd >= 0 && pjd <= 100
      ? { pct1: pjd, pct2: 100 - pjd } : { pct1: 0, pct2: 0 };
  }
  const mes = row.fecha ? String(row.fecha).slice(0, 7) : null;
  const entry = mes ? getMonthProportion(mes) : null;
  if (entry && Number.isFinite(entry.proporcion_jd) && Number.isFinite(entry.proporcion_pinki)) {
    return { pct1: entry.proporcion_jd, pct2: entry.proporcion_pinki };
  }
  return { pct1: 50, pct2: 50 };
}

function applyPersonaFiltro(rows) {
  switch (personaFiltro) {
    case 'comun':
      return rows.filter((r) => { const { pct1, pct2 } = getRowPct(r); return pct1 > 0 && pct2 > 0; });
    case 'jd_comun':
      return rows.filter((r) => getRowPct(r).pct1 > 0);
    case 'jd':
      return rows.filter((r) => getRowPct(r).pct1 === 100);
    case 'pinki_comun':
      return rows.filter((r) => getRowPct(r).pct2 > 0);
    case 'pinki':
      return rows.filter((r) => getRowPct(r).pct2 === 100);
    default:
      return rows;
  }
}

function applyPersonaMonto(rows) {
  if (personaFiltro === 'comun') return rows;
  return rows.map((r) => {
    const { pct1, pct2 } = getRowPct(r);
    const pct = (personaFiltro === 'jd_comun' || personaFiltro === 'jd') ? pct1 : pct2;
    return { ...r, monto: (parseFloat(r.monto) || 0) * pct / 100 };
  });
}

function allocationAmount(amount, pct1, pct2, filtro) {
  if (filtro === 'comun') return pct1 > 0 && pct2 > 0 ? amount : null;
  if (filtro === 'jd') return pct1 === 100 ? amount : null;
  if (filtro === 'pinki') return pct2 === 100 ? amount : null;
  if (filtro === 'jd_comun') return pct1 > 0 ? amount * pct1 / 100 : null;
  if (filtro === 'pinki_comun') return pct2 > 0 ? amount * pct2 / 100 : null;
  return null;
}

function expenseAmount(row, filtro = personaFiltro) {
  const { pct1, pct2 } = getRowPct(row);
  return allocationAmount(Number(row.monto) || 0, pct1, pct2, filtro);
}

function amountWithReference(amount, reference) {
  return `${fmtARS(amount)} de ${fmtARS(reference)}`;
}

function expenseAmountLabel(row, filtro = personaFiltro) {
  return amountWithReference(expenseAmount(row, filtro), Number(row.monto) || 0);
}

function fixedAmount(row, month, filtro = fijosPersonaFiltro) {
  const { pct1, pct2 } = fixedAllocation(row, month);
  return allocationAmount(Number(row.monto_mensual) || 0, pct1, pct2, filtro);
}

function fixedAmountLabel(row, month, filtro = fijosPersonaFiltro) {
  return amountWithReference(fixedAmount(row, month, filtro), Number(row.monto_mensual) || 0);
}

function setPersonaFiltro(filtro) {
  if (!Object.hasOwn(PERSONA_FILTRO_LABELS, filtro)) return;
  personaFiltro = filtro;
  document.querySelectorAll('.gastos-persona-filter .persona-btn').forEach((b) => {
    const active = b.dataset.filter === filtro;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('.gastos-persona-select').forEach((select) => { select.value = filtro; });
  if (currentView === 'gastos') renderGastosView();
}

function setFijosPersonaFiltro(filtro) {
  if (!Object.hasOwn(PERSONA_FILTRO_LABELS, filtro)) return;
  fijosPersonaFiltro = filtro;
  if (fijosSelectedGroup !== null) closeFijosDetail();
  document.querySelectorAll('#fijos-persona-filter .persona-btn').forEach((button) => {
    const active = button.dataset.filter === filtro;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  renderFijosView();
}

function setIncomePersonaFiltro(filtro) {
  if (!['all', 'jd', 'pinki'].includes(filtro)) return;
  incomePersonaFiltro = filtro;
  document.querySelectorAll('.income-persona-select').forEach((select) => { select.value = filtro; });
  if (currentView === 'ingresos') renderIngresosView();
}

// ── FILTROS DE DATOS ─────────────────────────────────────────────────────

// Un pago entre JD y Pinki ("te paso lo de la tarjeta") no es consumo: queda
// fuera de totales, grupos y tabla. La deuda se calcula aparte (getDebtRows).
function filterGastosPeriod(from, to, entreNosotros = false) {
  return DATA.gastos.filter((r) => {
    if ((r.grupo === 'Entre nosotros') !== entreNosotros) return false;
    if (from && (r.fecha || '') < from) return false;
    if (to && (r.fecha || '') > to) return false;
    return true;
  });
}

function creditoDelPeriodo() {
  return applyPersonaFiltro([false, true].flatMap((entreNosotros) => filterGastosPeriod(period.from, period.to, entreNosotros))
    .filter((r) => r.medio_pago === 'Crédito'));
}

function filterCuotasComprometidas(from, to) {
  return filterGastosPeriod(from, to).filter((r) => {
    const nro = parseInt(r.cuota_nro, 10) || 1;
    return nro > 1;
  });
}

function filterIngresosPeriod(from, to) {
  return DATA.ingresos.filter((r) => {
    if (from && (r.fecha || '') < from) return false;
    if (to && (r.fecha || '') > to) return false;
    return true;
  });
}

// ── GASTOS FIJOS ─────────────────────────────────────────────────────────

function fijosLastDay(month) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

function fijosPreviousDay(date) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

function fijosVersionVigente(rows, grupoId, fecha) {
  return rows.filter((row) => fixedGroupId(row) === canonicalId(grupoId) && row.vigente_desde <= fecha)
    .sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde) || compareIds(b.id, a.id))[0] || null;
}

function fijosVigentes(rows, fecha) {
  const ids = [...new Set(rows.map(fixedGroupId))];
  return ids.map((id) => fijosVersionVigente(rows, id, fecha))
    .filter((row) => row && Number(row.activo) === 1)
    .sort((a, b) => compareIds(fixedGroupId(a), fixedGroupId(b)));
}

function fijosHistorial(rows, grupoId) {
  const sorted = rows.filter((row) => fixedGroupId(row) === canonicalId(grupoId))
    .sort((a, b) => a.vigente_desde.localeCompare(b.vigente_desde) || compareIds(a.id, b.id));
  return sorted.map((row, index) => {
    const next = sorted[index + 1];
    const sameDay = !!next && next.vigente_desde === row.vigente_desde;
    return {
      ...row,
      supersedida_mismo_dia: sameDay,
      tiene_intervalo_vigencia: !sameDay,
      vigente_hasta: sameDay ? null : next ? fijosPreviousDay(next.vigente_desde) : null,
    };
  });
}

function fijosTramos(rows, desde, hasta) {
  if (desde > hasta) return [];
  const ids = [...new Set(rows.map(fixedGroupId))].sort(compareIds);
  return ids.flatMap((id) => fijosHistorial(rows, id)
    .filter((row) => (row.tiene_intervalo_vigencia !== false)
      && row.vigente_desde <= hasta && (!row.vigente_hasta || row.vigente_hasta >= desde))
    .map((row) => ({
      ...row,
      fijo_grupo_id: fixedGroupId(row),
      tramo_desde: row.vigente_desde > desde ? row.vigente_desde : desde,
      tramo_hasta: row.vigente_hasta && row.vigente_hasta < hasta ? row.vigente_hasta : hasta,
    })));
}

function fijosTotalMes(rows, month) {
  return fijosVigentes(rows, fijosLastDay(month))
    .reduce((total, row) => total + Number(row.monto_mensual || 0), 0);
}

function fijosEvolutionData(versions) {
  const points = versions.filter((row) => row.tiene_intervalo_vigencia !== false);
  return {
    dates: points.map((row) => row.vigente_desde),
    amounts: points.map((row) => Number(row.activo) === 0 ? 0 : Number(row.monto_mensual)),
  };
}

function gastosTotalState(varTotal, fixedTotal, cuotasTotal, fixedAvailable) {
  return fixedAvailable
    ? { total: varTotal + fixedTotal + cuotasTotal, partial: null }
    : { total: null, partial: varTotal + cuotasTotal };
}

function fixedCutoffDate() {
  return period.to || todayLocalISO();
}

function activeFijos() {
  return fijosVigentes(DATA.fijos, fixedCutoffDate());
}

function fixedMonths() {
  return getMonthsInPeriod(period.from, period.to);
}

function fixedMonthCutoff(month) {
  const lastDay = fijosLastDay(month);
  return period.to && period.to < lastDay ? period.to : lastDay;
}

function creditFixedItems(months = null) {
  if (DATA.loadErrors.fijos) return [];
  return (months || fixedMonths()).flatMap((month) => fijosVigentes(DATA.fijos, months ? fijosLastDay(month) : fixedMonthCutoff(month))
    .filter((row) => row.medio_pago === 'Crédito' && fixedAmount(row, month, personaFiltro) !== null)
    .map((row) => ({ row, month })));
}

// Only confirmed closes define cycles. Missing previous boundaries remain
// unknown until backfilled; payment dates never define membership.
// Rediseño 2026-12-03 (Juan: "está difícil ponerlo y no tiene la opción de
// editarlo"): un ciclo está completo si tiene cierre anterior a <= 45 días
// (antes se exigían meses calendario consecutivos, que falla con cierres
// tipo 31/10 → 01/12). Cada resumen se nombra por el MES DEL CIERRE
// ("Resumen de diciembre" = el que cierra el 23/12), decisión de Juan.
let creditoCycleSelection = '';
let creditoCierresOpen = false;   // <details> "Gestionar cierres"
let creditoEditId = null;         // fila de cierre en edición
let creditoDeleteId = null;       // fila con confirmación de borrado
let creditoReorderAck = '';       // 2º toque confirma un cierre que reordena
let creditoEditDraft = null;      // {id, cierre, pago} tipeado, se conserva ante error
const CREDIT_MAX_GAP_DAYS = 45;
const CREDIT_MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function creditMonthIndex(mes) {
  const [year, month] = mes.split('-').map(Number);
  return year * 12 + month - 1;
}
function creditAddDays(iso, days) {
  const day = new Date(`${iso}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}
function creditNextDay(iso) {
  return creditAddDays(iso, 1);
}
function creditDaysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 86400000);
}
// Mismo día del mes siguiente (31/01 → 28/02): sugerencia del próximo cierre.
function creditAddMonth(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m, 1, 12));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}
function creditMonthName(iso, withYear = null) {
  const [y, m] = String(iso).split('-').map(Number);
  const showYear = withYear === null ? String(y) !== todayLocalISO().slice(0, 4) : withYear;
  return `${CREDIT_MESES[m - 1]}${showYear ? ` ${y}` : ''}`;
}
function creditCycles() {
  return [...(DATA.tarjetaVencimientos || [])].filter((v) => v.cierre)
    .sort((a, b) => a.cierre.localeCompare(b.cierre))
    .map((v, i, sorted) => ({
      id: v.id, mes: v.mes, label: v.cierre,
      from: i === 0 ? null : sorted[i - 1].cierre,
      to: v.cierre,
      known: i > 0 && creditDaysBetween(sorted[i - 1].cierre, v.cierre) <= CREDIT_MAX_GAP_DAYS,
      vencimientoPago: v.vencimiento_pago || null,
    }));
}
// dd/mm; agrega el año (dd/mm/aa) si no es el año en curso (cuotas futuras).
function creditFechaCargo(iso) {
  const full = fmtFechaCorta(iso);
  return String(iso).slice(0, 4) === todayLocalISO().slice(0, 4) ? full.slice(0, 5) : `${full.slice(0, 6)}${full.slice(8)}`;
}
function creditCycleName(cycle) {
  return `Resumen de ${creditMonthName(cycle.to)}`;
}
function creditCycleRange(cycle) {
  if (!cycle.from) return `Primer cierre cargado: ${fmtFechaCorta(cycle.to)}`;
  if (!cycle.known) return `Faltan cierres entre ${fmtFechaCorta(cycle.from)} y ${fmtFechaCorta(cycle.to)}`;
  return `${fmtFechaCorta(creditNextDay(cycle.from))} → ${fmtFechaCorta(cycle.to)}`;
}
function setCreditoCycle(label) {
  creditoCycleSelection = label;
  renderCreditoDetail();
}
let creditoNavValues = [];
function setCreditoCycleIndex(i) {
  if (creditoNavValues[i] !== undefined) setCreditoCycle(creditoNavValues[i]);
}

// Solo para mostrar (dd/mm/aaaa, como lee cualquier factura argentina); el
// valor que viaja al backend sigue siendo el ISO nativo del <input date>.
function fmtFechaCorta(iso) {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
}

function fmtMesCorto(iso) {
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  return d && m ? `${d} ${meses[m - 1].slice(0, 3)}` : '';
}

// `null` = no confirmed cycle: before the first boundary, inside a gap,
// after the latest close, or missing date. The view separates open/unassigned.
function creditCycleForDate(fecha, cycles) {
  const dia = String(fecha || '').slice(0, 10);
  if (!dia) return null;
  for (const cycle of cycles) {
    if (cycle.known && dia > cycle.from && dia <= cycle.to) return cycle.label;
  }
  return null;
}

function fixedAllocation(row, month) {
  if (row.responsable === 'JD') return { pct1: 100, pct2: 0 };
  if (row.responsable === 'Pinki') return { pct1: 0, pct2: 100 };
  if (row.responsable !== 'Común') return { pct1: 0, pct2: 0 };
  const type = String(row.tipo_proporcion || '').toLowerCase().trim();
  if (type === '50/50') return { pct1: 50, pct2: 50 };
  if (type === 'custom') {
    const raw = row.proporcion_jd;
    const pct1 = raw !== null && raw !== undefined && raw !== '' ? Number(raw) : NaN;
    return Number.isFinite(pct1) && pct1 >= 0 && pct1 <= 100
      ? { pct1, pct2: 100 - pct1 } : { pct1: 0, pct2: 0 };
  }
  const entry = getMonthProportion(month);
  const pct1 = Number(entry?.proporcion_jd);
  const pct2 = Number(entry?.proporcion_pinki);
  return Number.isFinite(pct1) && Number.isFinite(pct2) && pct1 + pct2 === 100
    ? { pct1, pct2 } : { pct1: 50, pct2: 50 };
}

function computeFixedForPersona(filtro) {
  return fixedMonths().reduce((total, month) => {
    const monthRows = fijosVigentes(DATA.fijos, fixedMonthCutoff(month));
    return total + monthRows.reduce((subtotal, row) => {
      return subtotal + (fixedAmount(row, month, filtro) ?? 0);
    }, 0);
  }, 0);
}

function fijosDateLabel(date) {
  if (!date) return 'vigente';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'fecha no disponible';
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function fijosResponsable(row) {
  return row.responsable || 'Sin asignar';
}

function fijosRepartoLabel(row) {
  if (row.responsable === 'JD' || row.responsable === 'Pinki') return '100% personal';
  if (row.responsable !== 'Común') return 'Sin reparto asignado';
  if (row.tipo_proporcion === 'custom' && row.proporcion_jd !== null && Number.isFinite(Number(row.proporcion_jd))) {
    return `${row.proporcion_jd}% JD / ${100 - Number(row.proporcion_jd)}% Pinki`;
  }
  return 'Dinámico según salarios';
}

function setFijosMode(mode) {
  if (mode !== 'vigentes' && mode !== 'historial') return;
  fijosMode = mode;
  for (const name of ['vigentes', 'historial']) {
    const active = name === mode;
    const button = document.getElementById(`fijos-mode-${name}`);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    document.getElementById(`fijos-${name}`).hidden = !active;
  }
  renderFijosView();
}

// Solo invierte el orden de VISUALIZACIÓN (más nuevo primero). El cálculo de
// tramos (fijosTramos/fijosHistorial) sigue cronológico, como lo necesita el
// gráfico de evolución y el cómputo de vigente_hasta de cada tramo.
function renderFijosHistoryGroup(id, group, latest) {
  return `<article class="panel fijos-history-group">
    <div class="fijos-history-head"><h3>${escapeHtml(latest.nombre)}${Number(latest.activo) === 0 ? ' <span class="pill">Dado de baja</span>' : ''}</h3>
      <button type="button" class="fijos-secondary" data-id="${escapeHtml(id)}" onclick="openFijosDetail(this.dataset.id)">Ver detalle</button></div>
    <div class="fijos-tramos">${[...group].reverse().map((row) => `<div class="fijos-tramo">
      <strong>${fijosDateLabel(row.tramo_desde)} a ${fijosDateLabel(row.tramo_hasta)}</strong>
      <span>${escapeHtml(row.nombre)} · ${fmtARS(row.monto_mensual)}/mes${row.periodicidad === 'bimestral' ? ` · bruto ${fmtARS(row.monto_estimado)} bimestral` : ''}</span>
      <span class="pill ${pillClassFor(row.responsable)}">${escapeHtml(fijosResponsable(row))}</span>
      ${Number(row.activo) === 0 ? '<span class="pill">Baja</span>' : ''}
    </div>`).join('')}</div>
  </article>`;
}

function renderFijosView() {
  const current = document.getElementById('fijos-current-list');
  const history = document.getElementById('fijos-history-list');
  const detail = document.getElementById('fijos-series-detail');
  if (DATA.loadErrors.fijos) {
    const error = '<div class="section-error" role="alert">No se pudo cargar data/gastos_fijos.json. La lectura no está confirmada; el listado puede estar desactualizado.</div>';
    current.innerHTML = error;
    history.innerHTML = error;
    document.getElementById('fijos-totals').innerHTML = '';
    detail.hidden = true;
    return;
  }

  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const currentRows = fijosVigentes(DATA.fijos, todayIso)
    .filter((row) => fixedAmount(row, todayIso.slice(0, 7)) !== null)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const split = { 'Común': 0, JD: 0, Pinki: 0, 'Sin asignar': 0 };
  currentRows.forEach((row) => { split[fijosResponsable(row)] += fixedAmount(row, todayIso.slice(0, 7)); });
  const total = Object.values(split).reduce((value, amount) => value + amount, 0);
  document.getElementById('fijos-totals').innerHTML = `
    <div class="fijos-total-main"><span>${escapeHtml(PERSONA_FILTRO_LABELS[fijosPersonaFiltro])} · ${fijosDateLabel(todayIso)}</span><strong>${fmtARS(total)}</strong></div>
    <div class="fijos-total-split">${Object.entries(split).map(([name, amount]) => `<span><span class="pill ${pillClassFor(name)}">${name}</span> ${fmtARS(amount)}</span>`).join('')}</div>`;
  current.innerHTML = currentRows.length ? currentRows.map((row) => `
    <article class="fijos-item">
      <div class="fijos-item-head"><h3>${escapeHtml(row.nombre)}</h3><strong>${fixedAmountLabel(row, todayIso.slice(0, 7))} <small>/ mes</small></strong></div>
      <p>${capitalize(escapeHtml(row.periodicidad))}${row.periodicidad === 'bimestral' ? ` · bruto ${fmtARS(row.monto_estimado)} cada 2 meses` : ''}</p>
      <p><span class="pill ${pillClassFor(row.responsable)}">${escapeHtml(fijosResponsable(row))}</span> <span class="td-muted">desde ${fijosDateLabel(row.vigente_desde)}</span></p>
      <div class="fijos-actions">
        <button type="button" class="fijos-secondary" data-id="${escapeHtml(fixedGroupId(row))}" onclick="openFijosDetail(this.dataset.id)">Ver detalle e historial</button>
        <button type="button" class="fijos-secondary" data-write-action data-id="${escapeHtml(fixedGroupId(row))}" onclick="openFijosInfo('editar', this.dataset.id)" ${!liveMode || writePending || reloadPending || reloadFailed ? 'disabled' : ''}>Editar</button>
        <button type="button" class="fijos-secondary" data-write-action data-id="${escapeHtml(fixedGroupId(row))}" onclick="openFijosInfo('baja', this.dataset.id)" ${!liveMode || writePending || reloadPending || reloadFailed ? 'disabled' : ''}>Dar de baja</button>
      </div>
    </article>`).join('') : '<div class="empty-state-panel">No hay gastos fijos vigentes a hoy.</div>';

  const startInput = document.getElementById('fijos-desde');
  const endInput = document.getElementById('fijos-hasta');
  if (!startInput.value) startInput.value = DATA.fijos.reduce((first, row) => !first || row.vigente_desde < first ? row.vigente_desde : first, todayIso).slice(0, 7);
  if (!endInput.value) endInput.value = todayIso.slice(0, 7);
  const errorEl = document.getElementById('fijos-range-error');
  const invalid = startInput.value > endInput.value;
  errorEl.hidden = !invalid;
  errorEl.textContent = invalid ? 'El mes inicial debe ser anterior o igual al mes final.' : '';
  if (invalid) history.innerHTML = '';
  else {
    const months = getMonthsInPeriod(`${startInput.value}-01`, fijosLastDay(endInput.value));
    const monthly = months.flatMap((month) => fijosVigentes(DATA.fijos, fijosLastDay(month))
      .filter((row) => fixedAmount(row, month) !== null)
      .map((row) => ({ month, row })));
    history.innerHTML = monthly.length ? `<div class="panel table-scroll"><table><thead><tr><th>Mes</th><th>Fijo</th><th>Responsable</th><th>Importe filtrado de total</th><th>Historial</th></tr></thead><tbody>${monthly.map(({ month, row }) => `<tr>
      <td>${escapeHtml(month)}</td><td>${escapeHtml(row.nombre)}</td><td>${escapeHtml(fijosResponsable(row))}</td>
      <td class="td-amount">${fixedAmountLabel(row, month)}</td>
      <td><button type="button" class="fijos-secondary" data-id="${escapeHtml(fixedGroupId(row))}" onclick="openFijosDetail(this.dataset.id)">Ver versiones</button></td>
    </tr>`).join('')}</tbody></table></div>` : '<div class="empty-state-panel">No hay fijos para este filtro y período.</div>';
  }
  if (fijosSelectedGroup !== null) renderFijosSeriesDetail(fijosSelectedGroup);
}

function openFijosDetail(groupId) {
  fijosSelectedGroup = groupId;
  renderFijosSeriesDetail(groupId);
  document.getElementById('fijos-series-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeFijosDetail() {
  fijosSelectedGroup = null;
  document.getElementById('fijos-series-detail').hidden = true;
  if (fijosChart) { fijosChart.destroy(); fijosChart = null; }
}

function renderFijosSeriesDetail(groupId) {
  const versions = fijosHistorial(DATA.fijos, groupId);
  if (!versions.length) return closeFijosDetail();
  const detail = document.getElementById('fijos-series-detail');
  detail.hidden = false;
  const latest = versions.at(-1);
  if (fijosChart) { fijosChart.destroy(); fijosChart = null; }
  detail.innerHTML = `<div class="fijos-history-head"><h2>Historial de ${escapeHtml(latest.nombre)}</h2>
    <button type="button" class="fijos-secondary" onclick="closeFijosDetail()">Cerrar detalle</button></div>
    <p class="td-muted">Serie #${escapeHtml(groupId)}. Cada cambio crea una versión; las anteriores se conservan.</p>
    <div class="fijos-version-list"><table class="fijos-versions-table">
      <thead><tr><th>Desde</th><th>Hasta</th><th>Descripción</th><th>Categoría</th><th>Subcategoría</th><th>Monto mensual</th><th>Responsable</th><th>Reparto</th><th>Estado</th><th>Cambios</th></tr></thead>
      <tbody>${[...versions].reverse().map((row) => {
      const previous = versions[versions.findIndex((item) => canonicalId(item.id) === canonicalId(row.id)) - 1];
      const changes = previous ? [
        previous.nombre !== row.nombre ? 'Descripción' : null,
        (previous.categoria || '') !== (row.categoria || '') ? 'Categoría' : null,
        (previous.subcategoria || '') !== (row.subcategoria || '') ? 'Subcategoría' : null,
        previous.monto_mensual !== row.monto_mensual ? 'Monto' : null,
        previous.responsable !== row.responsable ? 'Responsable' : null,
        previous.tipo_proporcion !== row.tipo_proporcion || previous.proporcion_jd !== row.proporcion_jd ? 'Reparto' : null,
        previous.periodicidad !== row.periodicidad ? 'Periodicidad' : null,
        Number(previous.activo) !== Number(row.activo) ? 'Estado' : null,
      ].filter(Boolean) : [];
      const status = Number(row.activo) === 0 ? 'Baja' : canonicalId(row.id) === canonicalId(latest.id) ? 'Vigente' : 'Histórica';
      return `<tr>
        <td data-label="Desde">${fijosDateLabel(row.vigente_desde)}</td>
        <td data-label="Hasta">${row.supersedida_mismo_dia ? 'reemplazada ese día' : row.vigente_hasta ? fijosDateLabel(row.vigente_hasta) : 'vigente'}</td>
        <td data-label="Descripción">${escapeHtml(row.nombre)}</td>
        <td data-label="Categoría">${escapeHtml(row.categoria || 'Sin categoría')}</td>
        <td data-label="Subcategoría">${escapeHtml(row.subcategoria || 'Sin subcategoría')}</td>
        <td data-label="Monto mensual">${fmtARS(row.monto_mensual)}${row.periodicidad === 'bimestral' ? `<small>bruto ${fmtARS(row.monto_estimado)}</small>` : ''}</td>
        <td data-label="Responsable"><span class="pill ${pillClassFor(row.responsable)}">${escapeHtml(fijosResponsable(row))}</span></td>
        <td data-label="Reparto">${escapeHtml(fijosRepartoLabel(row))}</td>
        <td data-label="Estado"><span class="pill">${status}</span></td>
        <td data-label="Cambios" class="fijos-changes">${changes.length ? changes.join(', ') : previous ? 'Sin cambio en los campos mostrados' : 'Alta inicial'}</td>
      </tr>`;
    }).join('')}</tbody></table></div>
    <div class="panel-title-row"><h3>Evolución del importe mensual filtrado</h3>
      <button type="button" class="btn-chart-toggle" id="fijos-evolution-show" aria-label="Mostrar gráfico de evolución de ${escapeHtml(latest.nombre)}" aria-expanded="false" aria-controls="fijos-evolution-body" onclick="toggleFijosEvolutionChart()">Mostrar gráfico</button></div>
    <div id="fijos-evolution-body" hidden><div class="fijos-chart-wrap"><canvas id="fijos-evolution-chart" aria-label="Evolución del importe mensual filtrado de ${escapeHtml(latest.nombre)}" aria-describedby="fijos-evolution-chart-data" role="img"></canvas></div>
      <details class="chart-data" id="fijos-evolution-chart-data"><summary>Ver datos mensuales de este fijo</summary></details></div>
    <p class="chart-error" id="fijos-chart-error" role="alert" hidden>No se pudo mostrar el gráfico. El historial sigue disponible arriba.</p>`;
}

function toggleFijosEvolutionChart() {
  const body = document.getElementById('fijos-evolution-body');
  const button = document.getElementById('fijos-evolution-show');
  if (!body || !button || fijosSelectedGroup === null) return;
  const opening = body.hidden;
  body.hidden = !opening;
  button.setAttribute('aria-expanded', String(opening));
  button.textContent = opening ? 'Ocultar gráfico' : 'Mostrar gráfico';
  button.setAttribute('aria-label', `${opening ? 'Ocultar' : 'Mostrar'} gráfico de evolución de ${fijosHistorial(DATA.fijos, fijosSelectedGroup).at(-1).nombre}`);
  if (!opening) {
    if (fijosChart) { fijosChart.destroy(); fijosChart = null; }
    return;
  }
  try {
    const versions = fijosHistorial(DATA.fijos, fijosSelectedGroup);
    const months = getMonthsInPeriod(versions[0].vigente_desde, todayLocalISO());
    const evolution = {
      dates: months.map((month) => month + '-01'),
      amounts: months.map((month) => {
        const row = fijosVersionVigente(versions, fijosSelectedGroup, fijosLastDay(month));
        return row && Number(row.activo) === 1 ? fixedAmount(row, month) ?? 0 : 0;
      }),
    };
    const fixedCanvas = document.getElementById('fijos-evolution-chart');
    renderChartData(fixedCanvas, `Evolución de ${versions.at(-1).nombre}`,
      `Filtro: ${PERSONA_FILTRO_LABELS[fijosPersonaFiltro]}. Desde ${versions[0].vigente_desde} hasta ${todayLocalISO()}.`,
      ['Mes', 'Importe mensual'], months.map((month, i) => [month, fmtARS(evolution.amounts[i])]));
    if (typeof Chart === 'undefined') {
      fixedCanvas.hidden = true;
      document.getElementById('fijos-chart-error').hidden = false;
      return;
    }
    fijosChart = new Chart(fixedCanvas, {
      type: 'line',
      data: { labels: evolution.dates.map(fijosDateLabel), datasets: [{
        label: `Importe ${PERSONA_FILTRO_LABELS[fijosPersonaFiltro]}`, data: evolution.amounts,
        // Cada punto inicia una versión: el monto previo llega hasta esa fecha.
        stepped: 'after', borderColor: '#5f7d52', backgroundColor: '#7c9a6b', tension: 0, pointRadius: 4,
      }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } },
    });
    fixedCanvas.hidden = false;
    document.getElementById('fijos-chart-error').hidden = true;
  } catch (error) {
    document.getElementById('fijos-evolution-chart').hidden = true;
    document.getElementById('fijos-chart-error').hidden = false;
  }
}

function openFijosInfo(action, groupId = null) {
  const row = groupId === null ? null : fijosVersionVigente(DATA.fijos, groupId, todayLocalISO());
  if (action === 'agregar') openForm('fixed');
  if (action === 'editar' && row) openForm('fixed-edit', row.id);
  if (action === 'baja' && row) openForm('fixed-delete', row.id);
}

function formField(name, label, value = '', type = 'text', extra = '') {
  return `<label class="form-field" for="field-${name}">${label}
    <input id="field-${name}" name="${name}" type="${type}" value="${escapeHtml(value)}" ${extra} aria-describedby="error-${name}">
    <span class="field-error" id="error-${name}"></span></label>`;
}

function formSelect(name, label, choices, value) {
  return `<label class="form-field" for="field-${name}">${label}<select id="field-${name}" name="${name}" aria-describedby="error-${name}">
    ${choices.map((choice) => {
      const key = typeof choice === 'string' ? choice : choice.value;
      const title = typeof choice === 'string' ? choice : choice.label;
      return `<option value="${escapeHtml(key)}" ${key === value ? 'selected' : ''}>${escapeHtml(title)}</option>`;
    }).join('')}
    </select><span class="field-error" id="error-${name}"></span></label>`;
}

// Categoría y subcategoría sólo existen en el form de FIJO. El gasto lleva un
// grupo que detecta el backend por la descripción (ver updateGrupoSugerido).
function formExpenseGrupo(row = null) {
  const manual = row?.grupo_origen === 'manual' ? row.grupo : '';
  const automatico = !row ? 'Se detecta con la descripción'
    : manual ? 'Volver a automático' : `${grupoIcon(row.grupo)} ${row.grupo || SIN_GRUPO} · automático`;
  const opciones = row ? [...GRUPOS, ENTRE_NOSOTROS] : GRUPOS;
  return formSelect('grupo', 'Grupo (podés dejarlo así)', [{ value: '', label: automatico },
    ...opciones.map((g) => ({ value: g, label: `${grupoIcon(g)} ${g}${g === ENTRE_NOSOTROS ? ' (no es un gasto)' : ''}` }))], manual);
}

// Catálogo del form de FIJO (brief t_38a7253f hallazgo A), desde
// /api/categories?tipo=Gasto:
//   - categoría/subcategoría quedan OPCIONALES (sin `required`), porque
//     `validar_gasto_fijo` las trata como opcionales -- un fijo legacy sin
//     categoría asignada sigue siendo válido.
//   - si el valor actual de la fila no está en el catálogo (fijo legacy con
//     una categoría libre, o el catálogo cambió desde que se guardó), se
//     agrega como opción extra seleccionada en vez de perderse en silencio.
function formFixedCategorySelects(catalog, row = null) {
  const categoriaEnCatalogo = !row?.categoria || catalog.some((c) => c.categoria === row.categoria);
  const options = catalog.map((c) => {
    const selected = c.categoria === row?.categoria ? ' selected' : '';
    return `<option value="${escapeHtml(c.categoria)}"${selected}>${escapeHtml(c.categoria)}</option>`;
  }).join('') + (row?.categoria && !categoriaEnCatalogo
    ? `<option value="${escapeHtml(row.categoria)}" selected>${escapeHtml(row.categoria)}</option>` : '');
  const entry = row?.categoria ? catalog.find((c) => c.categoria === row.categoria) : null;
  const subcategorias = entry ? entry.subcategorias : [];
  const subcategoriaEnCatalogo = !row?.subcategoria || subcategorias.includes(row.subcategoria);
  const subOptions = subcategorias.map((s) => {
    const selected = s === row?.subcategoria ? ' selected' : '';
    return `<option value="${escapeHtml(s)}"${selected}>${escapeHtml(s)}</option>`;
  }).join('') + (row?.subcategoria && !subcategoriaEnCatalogo
    ? `<option value="${escapeHtml(row.subcategoria)}" selected>${escapeHtml(row.subcategoria)}</option>` : '');
  const categoriaPlaceholderSelected = row?.categoria ? '' : ' selected';
  const subcategoriaPlaceholderSelected = row?.subcategoria ? '' : ' selected';
  return `<label class="form-field" for="field-categoria">Categoría
    <select id="field-categoria" name="categoria" aria-describedby="error-categoria">
      <option value=""${categoriaPlaceholderSelected}>Sin categoría</option>
      ${options}
    </select>
    <span class="field-error" id="error-categoria"></span></label>
    <label class="form-field" for="field-subcategoria">Subcategoría
    <select id="field-subcategoria" name="subcategoria" aria-describedby="error-subcategoria">
      <option value=""${subcategoriaPlaceholderSelected}>Sin subcategoría</option>
      ${subOptions}
    </select>
    <span class="field-error" id="error-subcategoria"></span></label>`;
}

// Texto libre + datalist para el formulario de fijo SIN catálogo (brief
// t_38a7253f F1b, hallazgo A). Desde F1b-fix2 (hallazgo 1 del revisor),
// `openForm()` ya NO toma este camino en producción: sin catálogo válido
// bloquea el form entero (ver `renderFixedCatalogBlocked`) en vez de caer a
// texto libre. `formMarkup` conserva esta rama como función pura para quien
// la invoque directamente sin catálogo (ver su propia cobertura de tests,
// brief F1 #5) -- las sugerencias del datalist vienen de los fijos ya
// cargados, ya que no hay otro origen posible sin el catálogo.
function formFixedCategoryText(row = null) {
  const categories = [...new Set(DATA.fijos.map((item) => item.categoria).filter(Boolean))].sort();
  const subcategories = [...new Set(DATA.fijos.map((item) => item.subcategoria).filter(Boolean))].sort();
  return `${formField('categoria', 'Categoría', row?.categoria || '', 'text', 'list="fixed-categorias"')}
    <datalist id="fixed-categorias">${categories.map((v) => `<option value="${escapeHtml(v)}"></option>`).join('')}</datalist>
    ${formField('subcategoria', 'Subcategoría', row?.subcategoria || '', 'text', 'list="fixed-subcategorias"')}
    <datalist id="fixed-subcategorias">${subcategories.map((v) => `<option value="${escapeHtml(v)}"></option>`).join('')}</datalist>`;
}

// Repuebla #field-subcategoria con las subcategorías de la categoría elegida,
// solo esas (nunca las de otra categoría). Sin selección, o sin subcategorías
// para esa categoría, queda únicamente la opción "Sin subcategoría".
function onFixedCategoriaChange() {
  const categoriaSelect = document.getElementById('field-categoria');
  const subcategoriaSelect = document.getElementById('field-subcategoria');
  if (!categoriaSelect || !subcategoriaSelect || !activeFixedCatalog) return;
  const entry = activeFixedCatalog.find((c) => c.categoria === categoriaSelect.value);
  const subcategorias = entry ? entry.subcategorias : [];
  subcategoriaSelect.innerHTML = '<option value="">Sin subcategoría</option>' +
    subcategorias.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  subcategoriaSelect.value = '';
}

function formMarkup(kind, row, categoriesCatalog) {
  if (kind === 'expense-delete') return `<p>Se dará de baja únicamente esta fila: ${escapeHtml(row.descripcion_original || row.categoria)} · ${escapeHtml(row.fecha)} · cuota ${cuotaLabel(row)} · ${fmtARSExact(row.monto)}. Las demás cuotas permanecen.</p>`;
  if (kind === 'expense-saldar') {
    const { pct1, pct2 } = getRowPct(row);
    const monto = Number(row.monto) || 0;
    return `<p>Se marcará como saldado: ${escapeHtml(row.descripcion_original || row.categoria)} · ${escapeHtml(row.fecha)} · ${fmtARSExact(monto)}, pagado por ${escapeHtml(row.pagado_por)} (reparto ${pct1}% ${P1} / ${pct2}% ${P2}). Deja de computar en la deuda neta; no se puede deshacer desde el dashboard.</p>`;
  }
  if (kind === 'expense-saldar-todas') return `<p>${escapeHtml(saldarTodasTexto())} No se puede deshacer desde el dashboard.</p>`;
  if (kind === 'income-delete') return `<p>Se dará de baja el ingreso de ${escapeHtml(row.persona)}: ${escapeHtml(row.descripcion_original || row.categoria)} · ${escapeHtml(row.fecha)} · ${fmtARSExact(row.monto)}.${row.categoria === 'Salario' ? ' Es un ingreso de Salario: esta baja puede cambiar la proporción del mes y las deudas.' : ''}</p>`;
  if (kind === 'fixed-delete') return `<p>La baja de ${escapeHtml(row.nombre)} crea una versión inactiva. El historial permanece.</p>${formField('fecha_baja', 'Fecha de baja', todayLocalISO(), 'date', 'required')}`;
  if (kind === 'inventory-delete') return `<p>Se dará de baja el bien "${escapeHtml(row.nombre)}"${row.categoria ? ` (${escapeHtml(row.categoria)})` : ''}, valor estimado ${fmtARSExact(row.valor_estimado)}.</p>`;
  if (kind === 'inventory' || kind === 'inventory-edit') {
    const categorias = [...new Set(DATA.inventario.map((it) => it.categoria).filter(Boolean))].sort();
    const ubicaciones = [...new Set(DATA.inventario.map((it) => it.ubicacion).filter(Boolean))].sort();
    // proporcion_jd=null en edición (hallazgo 4 del revisor fc195491): el campo
    // queda vacío con placeholder, nunca precargado en 50 — precargarlo en 50
    // haría que editar cualquier otro campo lo mande como un 50/50 declarado,
    // perdiendo el estado "sin dato" que la tabla preserva. En el alta (row
    // null) sigue el default 50 que ya existía.
    const proporcionSinDato = kind === 'inventory-edit' && row && row.proporcion_jd === null;
    const pctJD = proporcionSinDato ? '' : (row?.proporcion_jd ?? 50);
    const pctJDExtra = 'min="0" max="100" step="any" inputmode="decimal" oninput="onInventoryProporcionChange()"' +
      (proporcionSinDato ? ' placeholder="sin dato, 50/50 por defecto en cálculos"' : '');
    return `${formField('nombre', 'Descripción', row?.nombre || '', 'text', 'required')}
      ${formField('categoria', 'Categoría', row?.categoria || '', 'text', 'list="inventario-categorias"')}
      <datalist id="inventario-categorias">${categorias.map((v) => `<option value="${escapeHtml(v)}"></option>`).join('')}</datalist>
      ${formField('ubicacion', 'Ubicación', row?.ubicacion || '', 'text', 'list="inventario-ubicaciones"')}
      <datalist id="inventario-ubicaciones">${ubicaciones.map((v) => `<option value="${escapeHtml(v)}"></option>`).join('')}</datalist>
      ${formField('valor_estimado', 'Valor estimado (ARS)', row?.valor_estimado ?? '', 'text', 'required inputmode="decimal" min="0.01" max="1000000000000" step="0.01"')}
      ${formField('fecha_adquisicion', 'Fecha de compra (opcional)', row?.fecha_adquisicion || '', 'date')}
      ${formField('precio_ars', 'ARS pagado en la compra (opcional)', row?.precio_ars ?? '', 'text', 'inputmode="decimal" min="0" max="1000000000000" step="0.01" oninput="onInventoryUsdSugerido()"')}
      ${formField('cotizacion_usd_compra', 'Cotización USD al comprar (opcional)', row?.cotizacion_usd_compra ?? '', 'text', 'inputmode="decimal" min="0" max="1000000000000" step="0.01" oninput="onInventoryUsdSugerido()"')}
      ${formField('precio_usd_compra', 'USD de compra (sugerido = ARS / cotización)', row?.precio_usd_compra ?? '', 'text', 'inputmode="decimal" min="0" max="1000000000000" step="0.01" oninput="onInventoryUsdEdited()"')}
      <div id="inventory-proportion">${formField('proporcion_jd', 'JD (%)', pctJD, 'number', pctJDExtra)}
      <p class="form-help">Pinki: <output id="inventory-pinki-percent" aria-live="polite">${pctJD !== '' && Number.isFinite(Number(pctJD)) ? `${100 - Number(pctJD)}%` : '—'}</output></p></div>
      ${formField('precio_venta_estimado_usd', 'Precio de reventa estimado (USD, opcional)', row?.precio_venta_estimado_usd ?? '', 'text', 'inputmode="decimal" min="0" max="1000000000000" step="0.01"')}
      ${formSelect('estado', 'Estado', INVENTARIO_ESTADOS, row?.estado || 'Activo')}
      ${formField('notas', 'Notas', row?.notas || '')}`;
  }
  if (kind === 'debt-pago-delete') return `<p>${escapeHtml(row.nota)} · ${escapeHtml(row.fecha)}.</p>
    <p>Se borra el pago completo y la deuda vuelve a subir. Usalo si lo cargaste mal.</p>`;
  if (kind === 'debt-pago') {
    const deudas = (DATA.arrastres || []).filter((a) => a.tipo === 'deuda');
    return `${formField('monto', '¿Cuánto pagó?', '', 'text', 'required inputmode="decimal"')}
      ${formSelect('moneda', 'Moneda', [{ value: 'ARS', label: 'Pesos' }, { value: 'USD', label: 'Dólares' }], 'ARS')}
      ${formSelect('pagador', '¿Quién pagó?', [P2, P1], row?.deudor || DATA.deudaPendiente?.deudor || P2)}
      ${formSelect('aplica_a', '¿Qué está pagando?', [{ value: '', label: 'A cuenta de todo' },
        ...deudas.map((a) => ({ value: String(a.id), label: `${a.nota || 'Deuda anotada'} (${a.usd === null ? fmtPesos(deudaQueda(a).pesos) : fmtUSD(deudaQueda(a).usd)})` }))], row ? String(row.id) : '')}
      ${formField('fecha', 'Fecha', todayLocalISO(), 'date', `required max="${todayLocalISO()}"`)}`;
  }
  if (kind === 'debt-saldar' || kind === 'debt-delete') {
    return `<p>${escapeHtml(row.deudor)} le debe a ${escapeHtml(row.acreedor)} ${deudaQuedaTexto(row)} · ${escapeHtml(row.nota)} · ${escapeHtml(row.fecha)}.</p>
      <p>${kind === 'debt-saldar' ? 'Se marca como pagada y deja de sumar en la deuda.' : 'Se elimina como si no se hubiera anotado. Usalo sólo si fue un error.'}</p>`;
  }
  if (kind === 'debt') return `<p class="form-help">Para plata que uno puso por el otro, como la parte de una tarjeta. Suma a la deuda, no a los gastos.</p>
    ${formSelect('deudor', '¿Quién debe?', [
      { value: P2, label: `${P2} le debe a ${P1}` }, { value: P1, label: `${P1} le debe a ${P2}` }], P2)}
    ${formField('monto', 'Monto', '', 'text', 'required inputmode="decimal"')}
    ${formSelect('moneda', 'Moneda', [{ value: 'ARS', label: 'Pesos' }, { value: 'USD', label: 'Dólares: sigue al oficial' }], 'ARS')}
    ${formField('nota', '¿De qué es?', '', 'text', 'required maxlength="200" placeholder="Ej.: tarjetas de diciembre"')}
    ${formField('fecha', 'Fecha', todayLocalISO(), 'date', `required max="${todayLocalISO()}"`)}`;
  if (kind === 'expense' || kind === 'expense-edit') {
    const isEdit = kind === 'expense-edit';
    const tipoProporcion = row?.tipo_proporcion || 'dinamico';
    const proporcionJd = tipoProporcion === 'custom' && row?.proporcion_jd != null ? row.proporcion_jd : '50';
    const proporcionPinki = tipoProporcion === 'custom' && row?.proporcion_pinki != null ? row.proporcion_pinki : '50';
    return `${isEdit ? `<p class="form-help">Esta edición aplica solo a esta fila (cuota ${escapeHtml(cuotaLabel(row))} de ${escapeHtml(String(row.cuotas_total))}); las demás cuotas de este gasto no cambian. La cantidad de cuotas no se puede editar desde aquí.</p>` : ''}
      ${formField('monto', 'Monto total (ARS)', row?.monto ?? '', 'text', 'required inputmode="decimal" min="0.01" max="1000000000000" step="0.01" oninput="updateExpenseMonedaHint()"')}
      ${formSelect('moneda_ingreso', 'Moneda', ['ARS', 'USD'], 'ARS')}
      <p class="form-help" id="expense-moneda-hint" aria-live="polite"></p>
      ${formField('descripcion_original', '¿Qué fue?', row?.descripcion_original || '', 'text', !row || row.descripcion_original ? 'required' : '')}
      ${formExpenseGrupo(row)}
      ${formField('fecha', 'Fecha', row?.fecha || todayLocalISO(), 'date', 'required')}
      ${formSelect('medio_pago', 'Medio de pago', ['Efectivo', 'Transferencia', 'Débito', 'Crédito'], row?.medio_pago || 'Efectivo')}
      ${formSelect('pagado_por', 'Pagó', ['Común', 'JD', 'Pinki'], row?.pagado_por || 'Común')}
      ${formSelect('tipo_proporcion', 'Reparto', [
        { value: 'dinamico', label: 'Dinámico según salarios del mes' },
        { value: '50/50', label: 'Mitad y mitad' },
        { value: 'jd_100', label: '100% JD' },
        { value: 'pinki_100', label: '100% Pinki' },
        { value: 'custom', label: 'Manual por porcentajes' },
      ], tipoProporcion)}
      ${isEdit ? '' : '<p class="form-help" id="reparto-salida-hint" aria-live="polite" hidden>Es una salida: va mitad y mitad. Podés cambiarlo.</p>'}
      <div id="custom-proportion" hidden>${formField('proporcion_jd', 'JD (%)', proporcionJd, 'number', 'min="0" max="100" step="0.01"')}
      ${formField('proporcion_pinki', 'Pinki (%)', proporcionPinki, 'number', 'min="0" max="100" step="0.01"')}</div>
      ${isEdit ? '' : formField('cuotas_total', 'Cantidad de cuotas', '1', 'number', 'required min="1" max="120" step="1"')}`;
  }
  if (kind === 'income' || kind === 'income-edit') return `
    ${formField('monto', 'Monto (ARS)', row?.monto ?? '', 'text', 'required inputmode="decimal" min="0.01" max="1000000000000" step="0.01"')}
    ${formField('fecha', 'Fecha', row?.fecha || todayLocalISO(), 'date', 'required')}
    ${formSelect('persona', 'Persona', ['JD', 'Pinki'], row?.persona || 'JD')}
    ${formSelect('categoria', 'Categoría', ['Salario', 'Extra', 'Freelance', 'Otro'], row?.categoria || 'Salario')}
    ${formField('descripcion_original', 'Descripción', row?.descripcion_original || '')}`;
  const fixedSplit = row?.responsable === 'Común' && row.tipo_proporcion === 'custom' ? 'custom' : 'dinamica';
  const fixedCategoryFields = categoriesCatalog ? formFixedCategorySelects(categoriesCatalog, row) : formFixedCategoryText(row);
  return `${formField('nombre', 'Descripción', row?.nombre || '', 'text', 'required')}
    ${fixedCategoryFields}
    ${formSelect('moneda_ingreso', 'Moneda', ['ARS', 'USD'], 'ARS')}
    ${formField('monto_estimado', 'Monto bruto (ARS)', row?.monto_estimado ?? '', 'text', 'required inputmode="decimal" min="0.01" max="1000000000000" step="0.01" oninput="updateExpenseMonedaHint()"')}
    <p class="form-help" id="expense-moneda-hint" aria-live="polite"></p>
    ${formSelect('periodicidad', 'Periodicidad', ['mensual', 'bimestral'], row?.periodicidad || 'mensual')}
    ${formSelect('medio_pago', 'Medio de pago', ['Efectivo', 'Transferencia', 'Débito', 'Crédito'], row?.medio_pago || 'Efectivo')}
    ${formSelect('responsable', 'Responsable', ['Común', 'JD', 'Pinki'], row?.responsable || 'Común')}
    <div id="fixed-split-fields">
      ${formSelect('fixed_tipo_proporcion', 'Reparto del fijo común', [
        { value: 'dinamica', label: 'Dinámico según salarios del mes' },
        { value: 'custom', label: 'Personalizado' },
      ], fixedSplit)}
      <div id="fixed-custom-proportion" hidden>
        ${formField('proporcion_jd', 'JD (%)', fixedSplit === 'custom' ? row.proporcion_jd : '', 'number', 'min="0" max="100" step="any" inputmode="decimal"')}
        <p class="form-help">Pinki: <output id="fixed-pinki-percent" aria-live="polite">—</output></p>
      </div>
    </div>
    ${formField('vigente_desde', 'Vigente desde', todayLocalISO(), 'date', 'required')}`;
}

async function openForm(kind, id = null) {
  if (!liveMode || writePending || reloadPending || reloadFailed) return;
  if (kind.startsWith('inventory') && !inventoryAvailable) return;
  const source = kind.startsWith('expense') ? DATA.gastos
    : kind === 'debt-pago-delete' ? [...DATA.arrastres, ...(DATA.pagosCerrados || [])]
    : kind.startsWith('debt') ? DATA.arrastres
    : kind.startsWith('income') ? DATA.ingresos
    : kind.startsWith('inventory') ? DATA.inventario
    : DATA.fijos;
  const row = id === null ? null : source.find((item) => canonicalId(item.id) === canonicalId(id));
  if (id !== null && !row) return;
  // Si el bien ya tiene precio_usd_compra != null al abrir el formulario de
  // edición (hallazgo 3 del revisor fc195491), arranca en `true`: no se
  // autosugiere sobre un USD ya explícito. Solo se arranca en `false` (y se
  // autosugiere) cuando el campo está vacío — alta, o edición sin ese dato.
  if (kind.startsWith('inventory')) {
    inventoryUsdEditedManually = row != null && row.precio_usd_compra !== null && row.precio_usd_compra !== undefined;
  }
  // Si ya hay una apertura en curso (modal abierto o cargando), el foco actual
  // está dentro del modal (ej: #form-close) y no es un disparador real: se
  // conserva el returnFocus original en vez de reemplazarlo.
  const returnFocus = activeForm ? activeForm.returnFocus : document.activeElement;
  const form = activeForm = { kind, row, returnFocus, confirmed: false, payload: null };
  // Un mismo formulario es un solo pago aunque se toque dos veces.
  if (kind === 'debt-pago') form.pagoId = crypto.randomUUID();
  const titles = {
    expense: 'Agregar gasto', 'expense-edit': 'Editar gasto', 'expense-delete': 'Dar de baja una cuota', 'expense-saldar': 'Saldar gasto',
    'expense-saldar-todas': 'Saldar gastos y deudas',
    debt: 'Anotar una deuda', 'debt-pago': 'Registrar un pago', 'debt-pago-delete': 'Deshacer pago', 'debt-saldar': 'Marcar deuda como pagada', 'debt-delete': 'Eliminar deuda',
    income: 'Agregar ingreso', 'income-edit': 'Editar ingreso', 'income-delete': 'Dar de baja ingreso',
    inventory: 'Agregar bien', 'inventory-edit': 'Editar bien', 'inventory-delete': 'Dar de baja bien',
    fixed: 'Agregar fijo', 'fixed-edit': 'Crear versión de fijo', 'fixed-delete': 'Dar de baja fijo',
  };
  document.getElementById('form-title').textContent = titles[kind];
  document.getElementById('form-intro').textContent = kind.includes('delete') || kind.includes('saldar')
    ? 'Revisá qué cambio se aplicará.' : 'Completá los datos y revisá el resumen antes de guardar.';
  document.getElementById('form-errors').textContent = '';
  document.getElementById('form-confirm').hidden = true;
  document.getElementById('form-back').hidden = true;
  document.getElementById('form-back').disabled = false;
  document.getElementById('form-close').disabled = false;
  document.getElementById('form-submit').hidden = false;
  document.getElementById('form-submit').disabled = false;
  let catalog = null;
  grupoSugerido = '';
  if (kind === 'fixed' || kind === 'fixed-edit') {
    // Mostrar el modal YA, en estado de carga: así Escape/Cancelar operan sobre el
    // listener del modal mientras el catálogo todavía no resolvió, en vez de dejar
    // el foco afuera en el disparador durante el fetch.
    document.getElementById('form-fields').innerHTML = '<p class="form-loading" role="status" aria-live="polite">Cargando categorías…</p>';
    document.getElementById('form-fields').hidden = false;
    document.getElementById('form-submit').textContent = 'Revisar';
    document.getElementById('form-submit').disabled = true;
    document.getElementById('form-modal').hidden = false;
    document.getElementById('form-close').focus();
    try {
      catalog = await loadCategoriasGasto();
    } catch {
      catalog = null;
    }
    // El modal pudo cerrarse, o reabrirse (mismo u otro tipo), mientras esperaba el
    // fetch: esta apertura ya no es la vigente. Comparar identidad, no `kind`,
    // porque dos aperturas de 'fixed' en carrera comparten el mismo kind.
    if (activeForm !== form) return;
    activeFixedCatalog = catalog;
    // Fail-closed para fijos (brief t_38a7253f F1b-fix2, hallazgo 1 del revisor):
    // sin catálogo válido no hay texto libre de respaldo -- se bloquea el
    // formulario entero (ni nombre ni monto quedan editables) hasta reintentar.
    if (!catalog) {
      form.catalogBlocked = true;
      renderFixedCatalogBlocked();
      return;
    }
  }
  document.getElementById('form-fields').innerHTML = formMarkup(kind, row, catalog);
  document.getElementById('form-fields').hidden = false;
  document.getElementById('form-submit').textContent = 'Revisar';
  document.getElementById('form-submit').disabled = false;
  document.getElementById('form-modal').hidden = false;
  document.getElementById('form-modal').querySelector('input, select, button').focus();
  syncCustomProportion();
}

function closeForm() {
  if (writePending) return;
  document.getElementById('form-modal').hidden = true;
  document.getElementById('form-fields').hidden = false;
  document.getElementById('form-confirm').hidden = true;
  document.getElementById('form-back').hidden = true;
  document.getElementById('form-back').disabled = false;
  document.getElementById('form-submit').textContent = 'Revisar';
  document.getElementById('form-submit').hidden = false;
  document.getElementById('form-submit').disabled = false;
  document.getElementById('form-close').disabled = false;
  document.getElementById('form-errors').textContent = '';
  document.querySelectorAll('.field-error').forEach((el) => { el.textContent = ''; });
  const focus = activeForm?.returnFocus;
  activeForm = null;
  if (focus?.isConnected) focus.focus();
  else document.getElementById('tab-' + currentView)?.focus();
}

// Pinta el bloqueo fail-closed del form de fijo sin catálogo (ver openForm):
// solo el aviso y "Reintentar" -- ni nombre, monto ni ningún otro campo del
// fijo quedan expuestos mientras no haya categorías confiables.
function renderFixedCatalogBlocked() {
  document.getElementById('form-fields').innerHTML =
    '<p class="form-warning" role="alert">No se pudo cargar el catálogo de categorías. No es posible crear ni editar fijos sin él.</p>' +
    '<button type="button" id="fixed-catalog-retry" onclick="retryFixedCatalog()">Reintentar</button>';
  document.getElementById('form-fields').hidden = false;
  document.getElementById('form-submit').hidden = true;
  document.getElementById('form-submit').disabled = true;
  document.getElementById('form-modal').hidden = false;
  document.getElementById('form-modal').querySelector('input, select, button').focus();
}

// Vuelve a pedir el catálogo desde el botón "Reintentar" del bloqueo
// fail-closed. Si vuelve a fallar, se mantiene bloqueado; si llega, recién
// ahí se pinta el form real (categoría/subcategoría + el resto de los campos).
async function retryFixedCatalog() {
  if (!activeForm?.catalogBlocked) return;
  const form = activeForm;
  document.getElementById('form-fields').innerHTML = '<p class="form-loading" role="status" aria-live="polite">Cargando categorías…</p>';
  let catalog = null;
  try {
    catalog = await loadCategoriasGasto();
  } catch {
    catalog = null;
  }
  if (activeForm !== form) return;
  activeFixedCatalog = catalog;
  if (!catalog) {
    renderFixedCatalogBlocked();
    return;
  }
  form.catalogBlocked = false;
  document.getElementById('form-submit').hidden = false;
  document.getElementById('form-fields').innerHTML = formMarkup(form.kind, form.row, catalog);
  document.getElementById('form-fields').hidden = false;
  document.getElementById('form-submit').textContent = 'Revisar';
  document.getElementById('form-submit').disabled = false;
  document.getElementById('form-modal').querySelector('input, select, button').focus();
  syncCustomProportion();
}

function syncCustomProportion() {
  const choice = document.getElementById('field-tipo_proporcion');
  const fields = document.getElementById('custom-proportion');
  if (choice && fields) {
    fields.hidden = choice.value !== 'custom';
    fields.querySelectorAll('input').forEach((input) => { input.disabled = fields.hidden; });
  }
  const responsable = document.getElementById('field-responsable');
  const fixedFields = document.getElementById('fixed-split-fields');
  const fixedChoice = document.getElementById('field-fixed_tipo_proporcion');
  const fixedCustom = document.getElementById('fixed-custom-proportion');
  if (!responsable || !fixedFields || !fixedChoice || !fixedCustom) return;
  fixedFields.hidden = responsable.value !== 'Común';
  fixedChoice.disabled = fixedFields.hidden;
  fixedCustom.hidden = fixedFields.hidden || fixedChoice.value !== 'custom';
  const jd = document.getElementById('field-proporcion_jd');
  jd.disabled = fixedCustom.hidden;
  const pinki = document.getElementById('fixed-pinki-percent');
  const raw = jd.value;
  const value = Number(raw);
  pinki.textContent = !fixedCustom.hidden && validFixedPercent(raw) ? `${100 - value}%` : '—';
}

// Sugerencia en vivo de precio_usd_compra = precio_ars / cotizacion_usd_compra
// (brief t_0e38e74e punto 3: "sugerencia de USD = ARS / cotización"). Solo
// sugiere — nunca pisa un USD que el usuario ya haya completado a mano
// (hallazgo 4 del revisor 46d4f3d5): si el campo tiene contenido Y el
// usuario lo tocó directamente (ver onInventoryUsdEdited), se deja intacto.
function onInventoryUsdSugerido() {
  const arsInput = document.getElementById('field-precio_ars');
  const cotInput = document.getElementById('field-cotizacion_usd_compra');
  const usdInput = document.getElementById('field-precio_usd_compra');
  if (!arsInput || !cotInput || !usdInput) return;
  if (usdInput.value.trim() && inventoryUsdEditedManually) return;
  const ars = Number(arsInput.value);
  const cot = Number(cotInput.value);
  if (Number.isFinite(ars) && ars > 0 && Number.isFinite(cot) && cot > 0) {
    usdInput.value = (ars / cot).toFixed(2);
  }
}

// Marca que el usuario escribió directamente en el campo USD de compra, para
// que onInventoryUsdSugerido deje de pisarlo mientras tenga contenido.
function onInventoryUsdEdited() {
  inventoryUsdEditedManually = true;
}

// Muestra el % de Pinki al lado del de JD, igual que en el reparto de fijos
// (ver syncCustomProportion) pero sin deshabilitar nada: proporcion_jd es
// siempre editable en el formulario de inventario.
function onInventoryProporcionChange() {
  const jdInput = document.getElementById('field-proporcion_jd');
  const pinkiOutput = document.getElementById('inventory-pinki-percent');
  if (!jdInput || !pinkiOutput) return;
  const value = Number(jdInput.value);
  pinkiOutput.textContent = validFixedPercent(jdInput.value) ? `${100 - value}%` : '—';
}

function validFixedPercent(raw) {
  if (typeof raw !== 'string' || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) return false;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

function validMoney(raw) {
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(String(normalizeDecimalInput(raw)))) return false;
  const value = Number(normalizeDecimalInput(raw));
  return Number.isFinite(value) && value > 0 && value <= 1e12;
}

// Mejora Juan 2026-11-05 (#1 lista de mejoras): el teclado/locale de cada
// dispositivo decide si "," o "." es el separador decimal válido para
// montos; sin esto, tipear el que no espera el input dejaba el campo
// vacío/inválido sin aviso claro. Se acepta cualquiera de los dos como
// separador decimal (no se admiten separadores de miles) antes de validar
// o convertir a Number. Declarada como function (hoisted) para que quede
// disponible sin importar en qué orden la lean los slices de tests.
function normalizeDecimalInput(raw) {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  // Sólo se normaliza la coma cuando funciona como separador decimal (una
  // sola, sin puntos de miles mezclados) — mantiene el mensaje de error
  // existente para entradas realmente inválidas en vez de aceptar cualquier
  // combinación de separadores.
  if (/^\d*,\d{1,2}$/.test(trimmed)) return trimmed.replace(',', '.');
  // "100.000" o "1.234.567,89": puntos de miles. Con tres cifras tras el punto
  // nunca fue un decimal válido, así que no hay ambigüedad.
  if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{1,2})?$/.test(trimmed)) return trimmed.replaceAll('.', '').replace(',', '.');
  return trimmed;
}

// Igual que validMoney, pero admite 0 — para los campos monetarios opcionales
// de paridad con el legacy (precio_ars, cotizacion_usd_compra, etc.), que en
// el servidor se validan con positive=False (ver api.py, INVENTORY_MONEY_OPTIONAL_FIELDS).
function validMoneyOptional(raw) {
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(String(normalizeDecimalInput(raw)))) return false;
  const value = Number(normalizeDecimalInput(raw));
  return Number.isFinite(value) && value >= 0 && value <= 1e12;
}

// Mejora Juan 2026-11-05 (#3 lista de mejoras): cotización del dólar oficial
// (dolarapi.com, sin API key) para poder cargar un gasto en USD y que el
// sistema lo convierta a ARS solo (único que agregan totales/gráficos
// existentes), mostrando siempre la otra moneda en chiquito como referencia.
// Cache simple en memoria -- no hace falta persistir entre sesiones, y evita
// pegarle a la API en cada tecla.
const DOLAR_CACHE_MS = 10 * 60 * 1000;
let DOLAR_OFICIAL_CACHE = { venta: null, fetchedAt: 0 };

async function fetchDolarOficialVenta() {
  const now = Date.now();
  if (DOLAR_OFICIAL_CACHE.venta && (now - DOLAR_OFICIAL_CACHE.fetchedAt) < DOLAR_CACHE_MS) {
    return DOLAR_OFICIAL_CACHE.venta;
  }
  try {
    const res = await fetch('https://dolarapi.com/v1/dolares/oficial');
    if (!res.ok) throw new Error(`dolarapi status ${res.status}`);
    const data = await res.json();
    const venta = Number(data?.venta);
    if (!Number.isFinite(venta) || venta <= 0) throw new Error('cotización inválida');
    DOLAR_OFICIAL_CACHE = { venta, fetchedAt: now };
    return venta;
  } catch (error) {
    return null;
  }
}

// Muestra siempre la moneda "chica" complementaria a la elegida (USD si se
// tipeó en ARS, ARS si se tipeó en USD) -- pedido explícito de Juan de ver
// ambas, sin bloquear la carga si la API externa falla (se avisa y se puede
// seguir en pesos). Generalizada a "monto" (gasto variable) y
// "monto_estimado" (gasto fijo, mejora 2026-11-05 ampliando #3 de la
// lista): el id del input de monto activo en el form se detecta solo,
// así una sola función/hint sirve para ambos formularios.
async function updateExpenseMonedaHint() {
  const hint = document.getElementById('expense-moneda-hint');
  const monedaField = document.getElementById('field-moneda_ingreso');
  const montoField = document.getElementById('field-monto') || document.getElementById('field-monto_estimado');
  if (!hint || !monedaField || !montoField) return;
  const rawMonto = normalizeDecimalInput(montoField.value || '');
  const monto = Number(rawMonto);
  if (!rawMonto || !Number.isFinite(monto) || monto <= 0) { hint.textContent = ''; return; }
  hint.textContent = 'Buscando cotización oficial…';
  const venta = await fetchDolarOficialVenta();
  if (!venta) {
    hint.textContent = 'No se pudo obtener la cotización oficial ahora; se puede seguir cargando en pesos.';
    return;
  }
  hint.textContent = monedaField.value === 'USD'
    ? `≈ ${fmtARSExact(monto * venta)} (dólar oficial venta ${fmtARSExact(venta)})`
    : `≈ ${fmtUSD(monto / venta)} (dólar oficial venta ${fmtARSExact(venta)})`;
}

function validDate(raw) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const date = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === raw;
}

function collectForm(kind, row, values) {
  const errors = {};
  // Normaliza coma/punto una sola vez acá, así todo lo de abajo (validMoney,
  // Number(values.X) directo al armar el payload) ya trabaja con el valor
  // correcto sin tener que acordarse de hacerlo en cada campo monetario.
  for (const moneyField of ['monto', 'monto_estimado', 'valor_estimado', 'precio_ars',
    'cotizacion_usd_compra', 'precio_usd_compra', 'precio_venta_estimado_usd']) {
    if (typeof values[moneyField] === 'string') values[moneyField] = normalizeDecimalInput(values[moneyField]);
  }
  if (kind === 'expense-saldar' || kind === 'expense-saldar-todas' || kind === 'debt-saldar' || kind === 'debt-delete' || kind === 'debt-pago-delete') return { payload: null, errors };
  // Inventario tiene su propia forma (campos y fecha opcional distintos de
  // gastos/ingresos/fijos): se resuelve aparte en vez de forzarla en la
  // lógica genérica de dateKey/moneyKey de abajo, pensada para esos tres.
  if (kind.startsWith('inventory')) {
    if (kind === 'inventory-delete') return { payload: null, errors };
    if (!values.nombre?.trim()) errors.nombre = 'Ingresá una descripción.';
    if (!validMoney(values.valor_estimado)) {
      errors.valor_estimado = 'Ingresá un valor positivo, finito, de hasta 2 decimales y máximo 1 billón.';
    }
    if (values.fecha_adquisicion?.trim() && !validDate(values.fecha_adquisicion)) {
      errors.fecha_adquisicion = 'Ingresá una fecha válida o dejala vacía.';
    }
    // Campos de paridad con el legacy (t_0e38e74e): todos opcionales. Si se
    // completan, deben respetar el mismo formato de monto que valor_estimado,
    // pero admitiendo 0 (ver validMoneyOptional / INVENTORY_MONEY_OPTIONAL_FIELDS en api.py).
    for (const field of ['precio_ars', 'cotizacion_usd_compra', 'precio_usd_compra', 'precio_venta_estimado_usd']) {
      if (values[field]?.trim() && !validMoneyOptional(values[field])) {
        errors[field] = 'Ingresá un monto válido (≥ 0, hasta 2 decimales, máximo 1 billón) o dejalo vacío.';
      }
    }
    if (values.proporcion_jd?.trim() && !validFixedPercent(values.proporcion_jd)) {
      errors.proporcion_jd = 'Ingresá un porcentaje de JD entre 0 y 100, o dejalo vacío.';
    }
    if (values.estado && !INVENTARIO_ESTADOS.includes(values.estado)) {
      errors.estado = 'Elegí un estado válido.';
    }
    const payload = { nombre: values.nombre.trim(), valor_estimado: Number(values.valor_estimado) };
    // En edición, vaciar un campo opcional lo manda explícito en `null` para
    // que el PATCH lo borre (api.py acepta `null` para todos los opcionales
    // de inventario, t_0e38e74e hallazgo 3 del revisor 46d4f3d5); en el alta
    // se sigue omitiendo sin más — no hay nada previo que borrar.
    const isEdit = kind === 'inventory-edit';
    if (values.categoria?.trim()) payload.categoria = values.categoria.trim();
    else if (isEdit) payload.categoria = null;
    if (values.ubicacion?.trim()) payload.ubicacion = values.ubicacion.trim();
    else if (isEdit) payload.ubicacion = null;
    if (values.fecha_adquisicion?.trim()) payload.fecha_adquisicion = values.fecha_adquisicion;
    else if (isEdit) payload.fecha_adquisicion = null;
    if (values.notas?.trim()) payload.notas = values.notas.trim();
    else if (isEdit) payload.notas = null;
    if (values.precio_ars?.trim()) payload.precio_ars = Number(values.precio_ars);
    else if (isEdit) payload.precio_ars = null;
    if (values.cotizacion_usd_compra?.trim()) payload.cotizacion_usd_compra = Number(values.cotizacion_usd_compra);
    else if (isEdit) payload.cotizacion_usd_compra = null;
    if (values.precio_usd_compra?.trim()) payload.precio_usd_compra = Number(values.precio_usd_compra);
    else if (isEdit) payload.precio_usd_compra = null;
    if (values.precio_venta_estimado_usd?.trim()) payload.precio_venta_estimado_usd = Number(values.precio_venta_estimado_usd);
    else if (isEdit) payload.precio_venta_estimado_usd = null;
    if (values.proporcion_jd?.trim()) payload.proporcion_jd = Number(values.proporcion_jd);
    else if (isEdit) payload.proporcion_jd = null;
    if (values.estado) payload.estado = values.estado;
    return { payload, errors };
  }
  const dateKey = kind === 'fixed-delete' ? 'fecha_baja' : kind.startsWith('fixed') ? 'vigente_desde' : 'fecha';
  if (kind !== 'expense-delete' && kind !== 'income-delete' && !validDate(values[dateKey])) errors[dateKey] = 'Ingresá una fecha válida.';
  if (kind.endsWith('delete')) return { payload: kind === 'fixed-delete' ? { fecha_baja: values.fecha_baja } : null, errors };
  const moneyKey = kind.startsWith('fixed') ? 'monto_estimado' : 'monto';
  if (!validMoney(values[moneyKey])) errors[moneyKey] = 'Ingresá un monto positivo, finito, de hasta 2 decimales y máximo 1 billón.';
  // Mejora Juan 2026-11-05 (#3 lista de mejoras, ampliada a gastos fijos):
  // si el monto se tipeó en USD (gasto variable o fijo), el que viaja al
  // backend sigue siendo ARS (único que agregan los totales/gráficos
  // existentes) -- se convierte acá con la cotización oficial ya cacheada
  // por updateExpenseMonedaHint(). Si no hay cotización fresca todavía
  // (usuario tipeó rápido sin esperar el fetch), se bloquea el envío en
  // vez de guardar un monto a medio convertir.
  const monedaAplica = kind === 'expense' || kind === 'expense-edit' || kind === 'fixed' || kind === 'fixed-edit';
  if (monedaAplica && values.moneda_ingreso === 'USD' && !errors[moneyKey]) {
    const venta = DOLAR_OFICIAL_CACHE.venta && (Date.now() - DOLAR_OFICIAL_CACHE.fetchedAt) < DOLAR_CACHE_MS
      ? DOLAR_OFICIAL_CACHE.venta : null;
    if (!venta) {
      errors[moneyKey] = 'No se pudo confirmar la cotización oficial todavía; esperá un instante y volvé a tocar el monto.';
    } else {
      values[`${moneyKey}_usd_original`] = values[moneyKey];
      values[moneyKey] = String(Math.round(Number(values[moneyKey]) * venta * 100) / 100);
      values.dolar_oficial_venta = String(venta);
    }
  }
  if (kind === 'debt') {
    if (!values.nota?.trim()) errors.nota = 'Poné de qué es, así después se entiende.';
    if (!errors.fecha && values.fecha > todayLocalISO()) errors.fecha = 'La fecha no puede ser futura.';
    return { payload: { fecha: values.fecha, deudor: values.deudor, monto: Number(values.monto), nota: (values.nota || '').trim(),
      ...(values.moneda === 'USD' ? { moneda: 'USD' } : {}) }, errors };
  }
  if (kind === 'debt-pago') {
    if (!errors.fecha && values.fecha > todayLocalISO()) errors.fecha = 'La fecha no puede ser futura.';
    return { payload: { fecha: values.fecha, pagador: values.pagador, moneda: values.moneda, monto: Number(values.monto),
      aplica_a: values.aplica_a ? Number(values.aplica_a) : null }, errors };
  }
  if (kind === 'expense' || kind === 'expense-edit') {
    const isEdit = kind === 'expense-edit';
    if (!values.descripcion_original?.trim() && (!isEdit || row?.descripcion_original)) errors.descripcion_original = 'Poné qué fue: con eso se agrupa solo.';
    const descripcionBase = values.descripcion_original.trim();
    const descripcionFinal = values.monto_usd_original
      ? `${descripcionBase}${descripcionBase ? ' ' : ''}[USD ${values.monto_usd_original} @ $${values.dolar_oficial_venta} oficial]`
      : descripcionBase;
    const payload = { fecha: values.fecha, monto: Number(values.monto), descripcion_original: descripcionFinal,
      medio_pago: values.medio_pago, pagado_por: values.pagado_por, tipo_proporcion: values.tipo_proporcion };
    // Sólo viaja una elección manual nueva; null = volver a automático.
    const grupoManual = row?.grupo_origen === 'manual' ? row.grupo : '';
    if ((values.grupo || '') !== grupoManual) payload.grupo = values.grupo || null;
    if (!isEdit) {
      const cuotas = Number(values.cuotas_total);
      if (!/^\d+$/.test(values.cuotas_total) || !Number.isInteger(cuotas) || cuotas < 1 || cuotas > 120 ||
          Math.round(Number(values.monto) * 100) < cuotas) errors.cuotas_total = 'Entre 1 y 120 cuotas, con al menos un centavo por cuota.';
      payload.cuotas_total = cuotas;
    }
    if (values.tipo_proporcion === 'custom') {
      const jd = Number(values.proporcion_jd), pinki = Number(values.proporcion_pinki);
      if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(values.proporcion_jd) ||
          !/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(values.proporcion_pinki) ||
          !Number.isFinite(jd) || !Number.isFinite(pinki) ||
          jd < 0 || pinki < 0 || jd > 100 || pinki > 100 || Math.abs(jd + pinki - 100) > .001) {
        errors.proporcion_jd = 'JD y Pinki deben sumar 100%, admitiendo 0%.';
      }
      payload.proporcion_jd = jd;
      payload.proporcion_pinki = pinki;
    } else if (values.tipo_proporcion === 'jd_100' || values.tipo_proporcion === 'pinki_100' || values.tipo_proporcion === '50/50') {
      // Atajos de reparto (brief F1 #6, y fix4 hallazgo 6 del revisor para
      // 'Mitad y mitad'): el backend solo conoce 'dinamico'/'custom' (ver
      // validaciones.TIPO_PROPORCION_VALIDOS) -- enviar '50/50' tal cual lo
      // rechaza. Los tres presets viajan como 'custom' con el porcentaje ya
      // resuelto, sin pasar por los campos manuales (ocultos y deshabilitados
      // para estas opciones, ver syncCustomProportion).
      const jd = values.tipo_proporcion === 'jd_100' ? 100 : values.tipo_proporcion === 'pinki_100' ? 0 : 50;
      payload.tipo_proporcion = 'custom';
      payload.proporcion_jd = jd;
      payload.proporcion_pinki = 100 - jd;
    } else if (isEdit) {
      // Al editar, cambiar de 'custom' a otro reparto debe limpiar explícitamente
      // los porcentajes guardados -- sin esto, validar_expense rechaza la edición
      // (tipo_proporcion='dinamico' no admite proporcion_jd/proporcion_pinki, y
      // el servidor valida la fila RESULTANTE: fila actual + estos cambios).
      payload.proporcion_jd = null;
      payload.proporcion_pinki = null;
    }
    return { payload, errors };
  }
  if (kind.startsWith('income')) {
    if (!['JD', 'Pinki'].includes(values.persona)) errors.persona = 'Elegí JD o Pinki.';
    if (!values.categoria?.trim()) errors.categoria = 'Ingresá una categoría.';
    return { payload: { fecha: values.fecha, monto: Number(values.monto), persona: values.persona,
      categoria: values.categoria, descripcion_original: values.descripcion_original.trim() }, errors };
  }
  if (!values.nombre?.trim()) errors.nombre = 'Ingresá una descripción.';
  if (!['mensual', 'bimestral'].includes(values.periodicidad)) errors.periodicidad = 'Elegí una periodicidad válida.';
  if (!['Común', 'JD', 'Pinki'].includes(values.responsable)) errors.responsable = 'Elegí un responsable.';
  if (!['Efectivo', 'Transferencia', 'Débito', 'Crédito'].includes(values.medio_pago)) errors.medio_pago = 'Elegí un medio de pago válido.';
  const payload = { nombre: values.nombre.trim(), monto_estimado: Number(values.monto_estimado),
    periodicidad: values.periodicidad, responsable: values.responsable, vigente_desde: values.vigente_desde,
    medio_pago: values.medio_pago };
  // Semántica explícita omitido/null (brief t_38a7253f F1b-fix2, hallazgo 2
  // del revisor; espejo de `db.resolve_fixed_categoria`): en edición, elegir
  // "Sin categoría/subcategoría" cuando antes había un valor envía `null`
  // EXPLÍCITO (vacía); si no cambió respecto a la versión vigente, se omite
  // el campo (hereda). En alta no hay versión anterior: un valor vacío
  // simplemente se omite, igual que siempre.
  const isEditFixed = kind === 'fixed-edit';
  const nuevaCategoria = values.categoria?.trim() || '';
  const categoriaAnterior = row?.categoria || '';
  if (nuevaCategoria) {
    if (!isEditFixed || nuevaCategoria !== categoriaAnterior) payload.categoria = nuevaCategoria;
  } else if (isEditFixed && categoriaAnterior) {
    payload.categoria = null;
  }
  const nuevaSubcategoria = values.subcategoria?.trim() || '';
  const subcategoriaAnterior = row?.subcategoria || '';
  if (nuevaSubcategoria) {
    if (!isEditFixed || nuevaSubcategoria !== subcategoriaAnterior) payload.subcategoria = nuevaSubcategoria;
  } else if (isEditFixed && subcategoriaAnterior) {
    payload.subcategoria = null;
  }
  // Regla de dominio (válida tanto en alta como en edición, espejo del
  // backend): no puede quedar subcategoría sin categoría. El <select>
  // dependiente (onFixedCategoriaChange) ya lo evita en el uso normal --
  // esto es la segunda capa de defensa en el propio formulario.
  if (nuevaSubcategoria && !nuevaCategoria) {
    errors.subcategoria = 'No podés elegir una subcategoría sin categoría.';
  }
  if (values.responsable === 'Común') {
    const split = values.fixed_tipo_proporcion;
    if (!['dinamica', 'custom'].includes(split)) errors.fixed_tipo_proporcion = 'Elegí un reparto válido.';
    if (split === 'custom') {
      if (!validFixedPercent(values.proporcion_jd)) errors.proporcion_jd = 'Ingresá un porcentaje de JD entre 0 y 100.';
      const jd = Number(values.proporcion_jd);
      if (kind === 'fixed' || row?.responsable !== 'Común' || row?.tipo_proporcion !== 'custom' ||
          Number(row.proporcion_jd) !== jd) {
        payload.tipo_proporcion = 'custom';
        if (!errors.proporcion_jd) payload.proporcion_jd = jd;
      }
    } else if (split === 'dinamica' && (kind === 'fixed' || row?.responsable !== 'Común' || row?.tipo_proporcion !== 'dinamica')) {
      payload.tipo_proporcion = 'dinamica';
      payload.proporcion_jd = null;
    }
  }
  return { payload, errors };
}

// Último grupo que el backend detectó para la descripción que se está cargando.
let grupoSugerido = '';

function deudaQuedaTexto(deuda) {
  const { pesos, usd } = deudaQueda(deuda);
  return usd === null ? fmtPesos(pesos) : `${fmtUSD(usd)} (hoy ${fmtPesos(pesos)})`;
}
// Qué va a pasar con el pago, con los números que calculó el servidor.
function describePago(payload, vista) {
  const { antes, despues, partes, dolar } = vista;
  const debe = (saldo) => Math.abs(saldo) < 1 ? 'están a mano' : `${quienDebe(saldo)} ${fmtPesos(Math.abs(saldo))}`;
  const monto = payload.moneda === 'USD' ? fmtUSD(payload.monto) : fmtPesos(payload.monto);
  const lineas = [`${payload.pagador} paga ${monto} (${payload.fecha}).`];
  for (const parte of partes) {
    if (parte.aplica_a === null) continue;
    const fmt = parte.moneda === 'USD' ? fmtUSD : fmtPesos;
    const queda = Math.max(0, parte.debia - parte.monto);
    lineas.push(`${parte.nota || 'Deuda anotada'}: debía ${fmt(parte.debia)}, paga ${fmt(parte.monto)}, ${queda * (parte.moneda === 'USD' ? dolar.venta : 1) < 1 ? 'queda saldada' : `queda ${fmt(queda)}`}.`);
  }
  lineas.push(`Gastos y deudas anotadas: antes ${debe(antes)}; ahora ${debe(despues)}.`);
  if (vista.saldado_todo) lineas.push('Con esto se marcan como saldados todos los gastos y deudas anotadas. No se puede deshacer.');
  if (dolar && (payload.moneda === 'USD' || partes.some((parte) => parte.moneda === 'USD'))) lineas.push(dolarTexto(dolar));
  return lineas.join('\n');
}
function dolarTexto(dolar) {
  const fecha = new Date(dolar.obtenida_en);
  const viejo = Date.now() - fecha.getTime() > 24 * 3600 * 1000;
  return `${viejo ? '⚠️ No se pudo actualizar el dólar. ' : ''}Oficial venta ${fmtPesos(dolar.venta)}, del ${fecha.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}`;
}

function describeForm(kind, row, payload) {
  if (kind === 'debt') return `${payload.deudor} le debe a ${payload.deudor === P1 ? P2 : P1} ${payload.moneda === 'USD' ? fmtUSD(payload.monto) : fmtARSExact(payload.monto)}: ${payload.nota} (${payload.fecha}).${payload.moneda === 'USD' ? ' El valor en pesos sigue al dólar oficial hasta que se salde.' : ''} Suma a la deuda pendiente; no cuenta como gasto.`;
  if (kind === 'debt-pago-delete') return `Deshacer: ${row.nota} (${row.fecha}).`;
  if (kind === 'debt-saldar') return `Marcar como pagada la deuda de ${row.deudor}: ${deudaQuedaTexto(row)} (${row.nota}).`;
  if (kind === 'debt-delete') return `Eliminar la deuda de ${row.deudor} por ${fmtARSExact(row.monto)} (${row.nota}).`;
  const recalcula = row && row.grupo_origen !== 'manual' && payload?.descripcion_original !== (row.descripcion_original || '');
  const grupoTexto = payload?.grupo || (recalcula ? 'se recalcula al guardar' : null) || (payload?.grupo === null ? 'automático' : row?.grupo || grupoSugerido || 'automático');
  if (kind === 'expense-saldar') return `Saldar el gasto #${canonicalId(row.id)}, ${fmtARSExact(row.monto)} pagado por ${row.pagado_por}. Deja de computar en la deuda neta.`;
  if (kind === 'expense-saldar-todas') return saldarTodasTexto();
  if (kind === 'expense-delete') return `Baja solo de la cuota ${cuotaLabel(row)} del gasto #${row.id}, ${fmtARSExact(row.monto)}. Otras cuotas no se borran.`;
  if (kind === 'fixed-delete') return `Baja de ${row.nombre} desde ${payload.fecha_baja}. Se crea una versión inactiva; el historial permanece.`;
  if (kind === 'expense') return `${payload.descripcion_original}: ${fmtARSExact(payload.monto)}, ${payload.fecha}, ${payload.cuotas_total} cuota(s). Grupo: ${grupoTexto}. Medio: ${payload.medio_pago}. Pagó ${payload.pagado_por}; reparto ${payload.tipo_proporcion}${payload.tipo_proporcion === 'custom' ? ` (${payload.proporcion_jd}% JD / ${payload.proporcion_pinki}% Pinki)` : ''}.`;
  if (kind === 'expense-edit') return `Editar gasto #${canonicalId(row.id)} (cuota ${cuotaLabel(row)} de ${row.cuotas_total}): ${payload.descripcion_original}, ${fmtARSExact(payload.monto)}, ${payload.fecha}. Grupo: ${grupoTexto}. Medio: ${payload.medio_pago}. Pagó ${payload.pagado_por}; reparto ${payload.tipo_proporcion}${payload.tipo_proporcion === 'custom' ? ` (${payload.proporcion_jd}% JD / ${payload.proporcion_pinki}% Pinki)` : ''}. Las demás cuotas de este gasto no cambian.`;
  if (kind === 'income-delete') return `Baja del ingreso de ${row.persona} del ${row.fecha}, ${fmtARSExact(row.monto)}.${row.categoria === 'Salario' ? ' Es un ingreso de Salario: puede cambiar la proporción del mes y las deudas.' : ''}`;
  if (kind.startsWith('income')) return `${kind === 'income-edit' ? 'Editar' : 'Agregar'} ingreso ${payload.categoria} de ${payload.persona}: ${fmtARSExact(payload.monto)} el ${payload.fecha}. ${payload.descripcion_original || 'Sin descripción'}.${row?.categoria === 'Salario' || payload.categoria === 'Salario' ? ' Este cambio salarial puede modificar las proporciones de los meses afectados y sus deudas.' : ''}`;
  if (kind === 'inventory-delete') return `Baja del bien "${row.nombre}"${row.categoria ? ` (${row.categoria})` : ''}, valor estimado ${fmtARSExact(row.valor_estimado)}, estado ${row.estado || 'Activo'}.`;
  if (kind.startsWith('inventory')) return `${kind === 'inventory-edit' ? 'Editar' : 'Agregar'} bien "${payload.nombre}"${payload.categoria ? ` · ${payload.categoria}` : ''}${payload.ubicacion ? ` · ${payload.ubicacion}` : ''}: ${fmtARSExact(payload.valor_estimado)}${payload.fecha_adquisicion ? ` · adquirido ${payload.fecha_adquisicion}` : ''}. Estado ${payload.estado || 'Activo'}${payload.precio_usd_compra != null ? `, U$D ${payload.precio_usd_compra} de compra` : ''}${payload.proporcion_jd != null ? `, reparto ${payload.proporcion_jd}% JD / ${100 - payload.proporcion_jd}% Pinki` : ''}.`;
  const fixedSplit = payload.responsable === 'Común'
    ? payload.tipo_proporcion === 'custom' ? `${payload.proporcion_jd}% JD / ${100 - payload.proporcion_jd}% Pinki`
      : payload.tipo_proporcion === 'dinamica' ? 'dinámico según salarios' : fijosRepartoLabel(row)
    : '100% personal';
  const fixedCategoria = Object.prototype.hasOwnProperty.call(payload, 'categoria') ? payload.categoria : row?.categoria;
  const fixedSubcategoria = Object.prototype.hasOwnProperty.call(payload, 'subcategoria') ? payload.subcategoria
    : fixedCategoria ? row?.subcategoria : null;
  const fixedCategoryLabel = kind === 'fixed-edit'
    ? ` (categoría: ${fixedCategoria || 'Sin categoría'}; subcategoría: ${fixedSubcategoria || 'Sin subcategoría'})`
    : fixedCategoria ? ` (${fixedCategoria}${fixedSubcategoria ? ` / ${fixedSubcategoria}` : ''})` : '';
  return `${kind === 'fixed-edit' ? 'Nueva versión de' : 'Nuevo fijo'} ${payload.nombre}${fixedCategoryLabel}: ${fmtARSExact(payload.monto_estimado)} ${payload.periodicidad}, responsable ${payload.responsable}, reparto ${fixedSplit}, desde ${payload.vigente_desde}. ${kind === 'fixed-edit' ? 'Se crea una nueva versión; la anterior queda en el historial.' : ''}`;
}

function routeForForm(kind, row) {
  if (kind === 'expense') return ['POST', '/api/expenses'];
  if (kind === 'expense-edit') return ['PATCH', `/api/expenses/${encodeURIComponent(canonicalId(row.id))}`];
  if (kind === 'expense-delete') return ['DELETE', `/api/expenses/${encodeURIComponent(canonicalId(row.id))}`];
  if (kind === 'expense-saldar') return ['POST', `/api/expenses/${encodeURIComponent(canonicalId(row.id))}/saldar`];
  if (kind === 'expense-saldar-todas') {
    // Sólo lo que muestra la tarjeta: ni cuotas futuras ni una deuda que cambió.
    const { deudor, monto } = DATA.deudaPendiente || {};
    return ['POST', `/api/expenses/saldar-todas?hasta_mes=${thisMonth()}${monto ? `&esperado_deudor=${deudor}&esperado_monto=${arranqueDebtPesos(monto)}` : ''}`];
  }
  if (kind === 'debt') return ['POST', '/api/debts'];
  if (kind === 'debt-pago') return ['POST', '/api/debts/pagos'];
  if (kind === 'debt-pago-delete') return ['DELETE', `/api/debts/pagos/${encodeURIComponent(row.pago_id)}`];
  if (kind === 'debt-saldar') return ['POST', `/api/debts/${encodeURIComponent(canonicalId(row.id))}/saldar`];
  if (kind === 'debt-delete') return ['DELETE', `/api/debts/${encodeURIComponent(canonicalId(row.id))}`];
  if (kind === 'income') return ['POST', '/api/income'];
  if (kind === 'income-edit') return ['PATCH', `/api/income/${encodeURIComponent(canonicalId(row.id))}`];
  if (kind === 'income-delete') return ['DELETE', `/api/income/${encodeURIComponent(canonicalId(row.id))}`];
  if (kind === 'inventory') return ['POST', '/api/inventory'];
  if (kind === 'inventory-edit') return ['PATCH', `/api/inventory/${encodeURIComponent(canonicalId(row.id))}`];
  if (kind === 'inventory-delete') return ['DELETE', `/api/inventory/${encodeURIComponent(canonicalId(row.id))}`];
  if (kind === 'fixed') return ['POST', '/api/fixed'];
  return [kind === 'fixed-delete' ? 'DELETE' : 'PATCH', `/api/fixed/${encodeURIComponent(canonicalId(row.id))}`];
}

function verifiedWriteEnvelope(kind, row, result) {
  try {
    if (kind === 'debt') return !!canonicalId(result?.debt?.id);
    if (kind === 'debt-pago') return !!result?.payment?.pago_id;
    if (kind === 'debt-pago-delete') return result?.deleted === true && result.pago_id === row.pago_id;
    if (kind === 'debt-saldar') return canonicalId(result?.debt?.id) === canonicalId(row.id) && result.debt.saldado != null;
    if (kind === 'expense-delete' || kind === 'income-delete' || kind === 'inventory-delete' || kind === 'debt-delete') {
      return result?.deleted === true && canonicalId(result.id) === canonicalId(row.id);
    }
    if (kind === 'expense') return Array.isArray(result?.expenses) && result.expenses.length > 0 &&
      result.expenses.every((expense) => !!canonicalId(expense?.id));
    if (kind === 'expense-edit') return !!canonicalId(result?.expense?.id) &&
      canonicalId(result.expense.id) === canonicalId(row.id);
    if (kind === 'expense-saldar') return !!canonicalId(result?.expense?.id) &&
      canonicalId(result.expense.id) === canonicalId(row.id) && result.expense.saldado != null;
    if (kind === 'expense-saldar-todas') return Array.isArray(result?.expenses) &&
      typeof result?.count === 'number' && result.count === result.expenses.length &&
      result.expenses.every((expense) => !!canonicalId(expense?.id) && expense.saldado != null);
    if (kind.startsWith('income')) return !!canonicalId(result?.income?.id);
    if (kind.startsWith('inventory')) return !!canonicalId(result?.inventory?.id);
    canonicalId(result?.fixed?.id);
    if (result.fixed.fijo_grupo_id != null) canonicalId(result.fixed.fijo_grupo_id);
    return true;
  } catch {
    return false;
  }
}

async function writeForm(kind, row, payload) {
  const [method, path] = routeForForm(kind, row);
  const options = { method, credentials: 'same-origin' };
  if (payload !== null) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(payload);
  }
  const response = await fetch(path, options);
  let result;
  try { result = await response.json(); } catch {
    if (!response.ok) {
      const error = new Error(`Respuesta inválida (HTTP ${response.status}). No se confirmó la escritura.`);
      error.status = response.status;
      throw error;
    }
    result = null;
  }
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}: ${result?.error || 'No se pudo guardar.'}`);
    error.status = response.status;
    throw error;
  }
  // Un 2xx confirma la escritura aunque el JSON haya perdido precisión de ID.
  // La identidad sólo se recupera con una lectura nueva y verificable.
  return { result, identityVerified: verifiedWriteEnvelope(kind, row, result) };
}

async function saveAndReload(kind, row, payload) {
  const writeResult = await writeForm(kind, row, payload);
  const grupo = kind === 'expense' ? writeResult.result?.expenses?.[0]?.grupo : undefined;
  reloadPending = true;
  try {
    await loadLive();
    return { saved: true, reloaded: true, identityVerified: writeResult.identityVerified, grupo };
  } catch (error) {
    if (error.status === 401) { authState = 'unavailable'; liveMode = false; }
    reloadFailed = true;
    return { saved: true, reloaded: false, identityVerified: writeResult.identityVerified };
  } finally {
    reloadPending = false;
  }
}

function showWriteNotice(message, canRetry = false) {
  const notice = document.getElementById('write-notice');
  notice.textContent = message;
  if (canRetry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Reintentar actualización del panel';
    button.addEventListener('click', handleRetryReload);
    notice.appendChild(button);
  }
  notice.hidden = false;
}

async function handleRetryReload() {
  if (reloadPending) return;
  reloadPending = true;
  updateAvailability();
  try {
    await loadLive();
    showWriteNotice('Panel actualizado con los datos en vivo.');
  } catch (error) {
    if (error.status === 401) { authState = 'unavailable'; liveMode = false; }
    reloadFailed = true;
    showWriteNotice('Guardado confirmado, pero no se pudo verificar la identidad en el panel. Revisá los datos; reintentá solo la lectura.', true);
  } finally {
    reloadPending = false;
    updateAvailability();
  }
}

async function handleFormSubmit(event) {
  event.preventDefault();
  if (!activeForm || !liveMode || writePending || reloadPending || reloadFailed) return;
  // Defensa en profundidad del fail-closed de fijos (ver renderFixedCatalogBlocked):
  // sin esto, un bug que reactivara #form-submit igual no alcanzaría a armar un payload.
  if (activeForm.catalogBlocked) return;
  const { kind, row } = activeForm;
  if (kind.startsWith('inventory') && !inventoryAvailable) return;
  const errorBox = document.getElementById('form-errors');
  errorBox.textContent = '';
  if (!activeForm.confirmed) {
    const form = activeForm;
    const formElement = event.currentTarget;
    // El reparto depende del grupo: no revisar con una detección a medias.
    for (let vista; vista !== form.deteccion;) {
      vista = form.deteccion;
      await vista;
    }
    if (activeForm !== form || form.confirmed) return;
    const values = Object.fromEntries(new FormData(formElement).entries());
    const { payload, errors } = collectForm(kind, row, values);
    document.querySelectorAll('.field-error').forEach((el) => { el.textContent = ''; });
    for (const [key, message] of Object.entries(errors)) {
      const target = document.getElementById(`error-${key}`);
      if (target) target.textContent = message;
    }
    if (Object.keys(errors).length) {
      errorBox.textContent = 'Corregí los campos marcados.';
      document.getElementById(`field-${Object.keys(errors)[0]}`)?.focus();
      return;
    }
    let texto = kind === 'debt-pago' ? '' : describeForm(kind, row, payload);
    if (kind === 'debt-pago') {
      // El servidor calcula el resultado exacto; al confirmar se exige el mismo.
      if (form.revisando) return;
      form.revisando = true;
      Object.assign(payload, { pago_id: form.pagoId, mes: thisMonth() });
      try {
        const { result } = await writeForm(kind, row, { ...payload, simular: true });
        if (activeForm !== form) return;
        const vista = result.payment;
        if (vista.repetido) throw new Error('Ese pago ya había quedado guardado. Recargá la página para verlo.');
        texto = describePago(payload, vista);
        Object.assign(payload, { simular: false, esperado: { antes: vista.antes, dolar: vista.dolar?.venta ?? null, partes: vista.partes } });
      } catch (error) {
        if (activeForm === form) errorBox.textContent = error.message.replace(/^HTTP \d+: /, '');
        return;
      } finally { form.revisando = false; }
    }
    activeForm.payload = payload;
    activeForm.confirmed = true;
    const confirm = document.getElementById('form-confirm');
    confirm.textContent = texto;
    confirm.hidden = false;
    document.getElementById('form-fields').hidden = true;
    document.getElementById('form-back').hidden = false;
    document.getElementById('form-submit').textContent = 'Confirmar y guardar';
    document.getElementById('form-submit').focus();
    return;
  }
  writePending = true;
  document.getElementById('form-submit').disabled = true;
  document.getElementById('form-close').disabled = true;
  document.getElementById('form-back').disabled = true;
  updateAvailability();
  try {
    const result = await saveAndReload(kind, row, activeForm.payload);
    writePending = false;
    closeForm();
    showWriteNotice(result.reloaded
      ? `Guardado confirmado. Panel actualizado.${result.grupo === SIN_GRUPO ? ' Quedó sin grupo: podés elegirlo en «En qué se fue».' : result.grupo ? ` Grupo: ${result.grupo}.` : ''}`
      : 'Guardado confirmado, pero no se pudo verificar la identidad en el panel. Revisá los datos; reintentá solo la lectura.', !result.reloaded);
  } catch (error) {
    if (error.status === 401) { authState = 'unavailable'; liveMode = false; }
    errorBox.textContent = `No se confirmó el cambio. ${error.message}`;
    if (kind === 'debt-pago' && error.status === 409) backToForm();
  } finally {
    writePending = false;
    reloadPending = false;
    document.getElementById('form-submit').disabled = !liveMode || reloadFailed;
    document.getElementById('form-close').disabled = false;
    document.getElementById('form-back').disabled = false;
    updateAvailability();
  }
}

document.getElementById('life-form').addEventListener('submit', handleFormSubmit);
document.getElementById('form-close').addEventListener('click', closeForm);
document.getElementById('form-back').addEventListener('click', () => { if (activeForm && !writePending) backToForm(); });
function backToForm() {
  activeForm.confirmed = false;
  document.getElementById('form-fields').hidden = false;
  document.getElementById('form-confirm').hidden = true;
  document.getElementById('form-back').hidden = true;
  document.getElementById('form-submit').textContent = 'Revisar';
  document.getElementById('form-fields').querySelector('input, select')?.focus();
}
document.getElementById('form-fields').addEventListener('change', (event) => {
  // La deuda elegida define quién la paga.
  const deuda = event.target?.id === 'field-aplica_a' && (DATA.arrastres || []).find((a) => String(a.id) === event.target.value);
  if (deuda) document.getElementById('field-pagador').value = deuda.deudor;
});
document.getElementById('form-fields').addEventListener('change', syncCustomProportion);
document.getElementById('form-fields').addEventListener('input', syncCustomProportion);
document.getElementById('form-fields').addEventListener('change', (event) => {
  if (event.target?.id === 'field-categoria') onFixedCategoriaChange();
  if (event.target?.id === 'field-moneda_ingreso') updateExpenseMonedaHint();
});
document.getElementById('form-modal').addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !writePending) { event.preventDefault(); closeForm(); return; }
  if (event.key !== 'Tab') return;
  const focusable = [...event.currentTarget.querySelectorAll('input, select, button')]
    .filter((el) => !el.disabled && !el.closest('[hidden]'));
  if (!focusable.length) { event.preventDefault(); return; }
  const first = focusable[0], last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});

// Pregunta el grupo mientras se escribe la descripción de un gasto NUEVO. Es
// una ayuda (el backend lo recalcula al guardar), pero define el 50/50 de las
// salidas: por eso Revisar la espera, como mucho 3 s.
async function updateGrupoSugerido(texto) {
  const form = activeForm;
  const input = document.getElementById('field-descripcion_original');
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  if (activeForm !== form || input.value !== texto) return; // siguió escribiendo
  let grupo = '';
  if (texto.trim()) {
    try {
      const response = await fetch('/api/expenses/grupo-sugerido', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ descripcion: texto.trim().slice(0, 500) }),
        signal: AbortSignal.timeout(3000) });
      if (response.ok) grupo = (await response.json()).grupo || '';
    } catch { /* sin sugerencia */ }
  }
  const option = document.getElementById('field-grupo')?.options[0];
  if (activeForm !== form || !option || input.value !== texto) return;
  grupoSugerido = grupo;
  option.textContent = !grupo ? 'Se detecta con la descripción'
    : grupo === SIN_GRUPO ? '❔ No lo reconozco: elegí uno o dejalo así' : `${grupoIcon(grupo)} ${grupo} · detectado`;
  aplicarRepartoSalida();
}

// Las salidas van mitad y mitad (Juan, 2026-12-31). Sólo en el alta, y sólo
// mientras nadie haya tocado el reparto: la elección manual siempre gana.
const GRUPOS_SALIDA = ['Comer afuera', 'Salidas y viajes'];
function aplicarRepartoSalida() {
  const reparto = document.getElementById('field-tipo_proporcion');
  const grupo = document.getElementById('field-grupo');
  const aviso = document.getElementById('reparto-salida-hint');
  if (activeForm?.kind !== 'expense' || activeForm.confirmed || activeForm.repartoElegido || !reparto || !grupo || !aviso) return;
  const esSalida = GRUPOS_SALIDA.includes(grupo.value || grupoSugerido);
  reparto.value = esSalida ? '50/50' : 'dinamico';
  aviso.hidden = !esSalida;
  syncCustomProportion();
}
document.getElementById('form-fields').addEventListener('change', (event) => {
  if (event.target?.id === 'field-grupo') aplicarRepartoSalida();
  if (event.target?.id === 'field-tipo_proporcion' && activeForm?.kind === 'expense') {
    activeForm.repartoElegido = true;
    document.getElementById('reparto-salida-hint').hidden = true;
  }
});
document.getElementById('form-fields').addEventListener('input', (event) => {
  if (event.target?.id !== 'field-descripcion_original' || activeForm?.kind !== 'expense') return;
  grupoSugerido = '';
  activeForm.deteccion = updateGrupoSugerido(event.target.value);
});

// ── VISTA GASTOS ─────────────────────────────────────────────────────────

function renderGastosView() {
  const rows = filterGastosPeriod(period.from, period.to);
  const filteredRows = applyPersonaFiltro(rows);
  const varRows = filteredRows.filter((r) => (parseInt(r.cuota_nro, 10) || 1) === 1);
  const varTotal = varRows.reduce((total, row) => total + (expenseAmount(row) ?? 0), 0);
  const fixTotal = computeFixedForPersona(personaFiltro);
  const cuotasRows = applyPersonaFiltro(filterCuotasComprometidas(period.from, period.to));
  const cuotasAdjusted = applyPersonaMonto(cuotasRows);
  const cuotasTotal = sum(cuotasAdjusted, 'monto');
  const { total, partial } = gastosTotalState(varTotal, fixTotal, cuotasTotal, !DATA.loadErrors.fijos);

  document.getElementById('g-total').textContent = total === null ? 'No disponible' : fmtARS(total);
  if (partial !== null) {
    const subEl = document.getElementById('g-total-sub');
    subEl.hidden = false;
    subEl.textContent = `Parcial sin fijos: ${fmtARS(partial)}`;
  } else renderTotalSub(varRows, fixTotal, cuotasRows);

  document.getElementById('g-fijos').textContent = DATA.loadErrors.fijos ? 'No disponible' : fmtARS(fixTotal);
  const fijosCount = activeFijos().filter((row) => fixedAmount(row, fixedCutoffDate().slice(0, 7), personaFiltro) !== null).length;
  document.getElementById('g-fijos-count').textContent = DATA.loadErrors.fijos
    ? 'No se pudo cargar el listado'
    : `${fijosCount} ítem${fijosCount !== 1 ? 's' : ''} · ver detalle`;

  document.getElementById('g-cuotas').textContent = fmtARS(cuotasTotal);
  document.getElementById('g-cuotas-count').textContent =
    `${cuotasRows.length} cuota${cuotasRows.length !== 1 ? 's' : ''} activa${cuotasRows.length !== 1 ? 's' : ''} · ver detalle`;

  // La tarjeta cobra también lo que no es consumo propio: acá sí entra "Entre nosotros".
  const creditoRows = creditoDelPeriodo();
  const creditoFijos = creditFixedItems();
  const creditoTotal = creditoRows.reduce((total, row) => total + (expenseAmount(row) ?? 0), 0)
    + creditoFijos.reduce((total, item) => total + fixedAmount(item.row, item.month, personaFiltro), 0);
  document.getElementById('g-credito').textContent = fmtARS(creditoTotal);
  document.getElementById('g-credito-sub').textContent =
    `${creditoRows.length + creditoFijos.length} ítem${creditoRows.length + creditoFijos.length !== 1 ? 's' : ''} · ver detalle`;

  renderDeudaCard();
  renderGrupos(filteredRows, fixTotal);

  setupTablaGrupoSelect(rows);
  setupTablaMedioPagoSelect(rows);
  // monto_propio conserva el monto ORIGINAL del gasto (antes de applyPersonaMonto
  // recortarlo a la porción de la persona filtrada): la columna de reparto de la
  // tabla siempre usa el % y el monto propios del gasto, nunca el filtro activo.
  const personaFilteredRows = applyPersonaFiltro(rows);
  gastosTableRows = applyPersonaMonto(personaFilteredRows)
    .map((r, i) => ({ ...r, monto_propio: personaFilteredRows[i].monto }));
  renderGastosTable();

  if (!document.getElementById('fijos-detail').hidden) renderFijosDetail();
  if (!document.getElementById('cuotas-detail').hidden) renderCuotasDetail();
  if (!document.getElementById('credito-detail').hidden) renderCreditoDetail();
  if (!document.getElementById('deuda-detail').hidden) renderDeudaDetail();
}

function renderTotalSub(varRows, fixTotal, cuotasRows) {
  const subEl = document.getElementById('g-total-sub');
  if (personaFiltro !== 'comun' || (varRows.length === 0 && cuotasRows.length === 0 && fixTotal === 0)) {
    subEl.hidden = true;
    return;
  }
  let sub1 = 0, sub2 = 0;
  varRows.forEach((r) => {
    const monto = parseFloat(r.monto) || 0;
    const { pct1, pct2 } = getRowPct(r);
    sub1 += monto * pct1 / 100;
    sub2 += monto * pct2 / 100;
  });
  let unassigned = 0;
  fixedMonths().forEach((month) => {
    fijosVigentes(DATA.fijos, fixedMonthCutoff(month)).forEach((row) => {
      if (fixedAmount(row, month, 'comun') === null) return;
      const amount = Number(row.monto_mensual || 0);
      const { pct1, pct2 } = fixedAllocation(row, month);
      sub1 += amount * pct1 / 100;
      sub2 += amount * pct2 / 100;
      if (pct1 + pct2 === 0) unassigned += amount;
    });
  });
  cuotasRows.forEach((r) => {
    const monto = parseFloat(r.monto) || 0;
    const { pct1, pct2 } = getRowPct(r);
    sub1 += monto * pct1 / 100;
    sub2 += monto * pct2 / 100;
  });
  subEl.hidden = false;
  subEl.textContent = `${P1}: ${fmtARS(sub1)} · ${P2}: ${fmtARS(sub2)}${unassigned ? ` · Sin asignar: ${fmtARS(unassigned)}` : ''}`;
}

// La deuda neta se muestra SIEMPRE como el saldo pendiente actual (no varía
// según el período/mes seleccionado en la vista) — Juan pidió explícitamente
// no ver deudas de meses ya saldados, solo lo que sigue pendiente hoy. Viene
// precalculado en data/deuda_pendiente.json (db.calcular_deudas_pendientes,
// suma todos los gastos JD/Pinki con saldado=NULL, sin importar el mes).
function renderDeudaCard() {
  const d = DATA.deudaPendiente;
  const el = document.getElementById('g-deuda');
  const sub = document.getElementById('g-deuda-quien');
  if (!d) {
    el.textContent = 'No disponible';
    el.classList.remove('danger');
    sub.textContent = 'No hay un saldo confirmado para mostrar';
    return;
  }
  const { total, meses, fijosOk } = deudaTotal();
  if (!fijosOk) {
    // Nunca el número menor como si fuera el total.
    el.textContent = 'Incompleta';
    el.classList.add('danger');
    sub.textContent = `Faltan los fijos: no se pudieron leer. Sin ellos, ${d.deudor ? `${d.deudor} le debe ${fmtARS(d.monto)} a ${d.acreedor}` : 'no hay deuda'}`;
    return;
  }
  if (!meses.length && !d.deudor) {
    el.textContent = '$0';
    el.classList.remove('danger');
    sub.textContent = 'sin deuda pendiente';
    return;
  }
  el.textContent = fmtARS(meses.length ? Math.abs(total) : d.monto);
  if (total) el.classList.add('danger');
  else el.classList.remove('danger');
  const incluye = meses.length ? ` · incluye fijos de ${meses.map((m) => mesNombre(m.mes)).join(' y ')}` : '';
  sub.textContent = `${quienDebe(total)}${incluye} · ver detalle`;
}

// Deuda real entre JD y Pinki: gastos y deudas anotadas + fijos marcados en
// meses del Arranque sin cerrar. Pesos enteros con signo (positivo = Pinki le
// debe a JD), con la misma cuenta y redondeo que la hoja del Arranque.
// `fijosOk` false = no se pudieron leer los fijos: el total está incompleto.
function deudaTotal() {
  const d = DATA.deudaPendiente;
  if (!d) return null;
  const pesos = arranqueDebtPesos(d.monto);
  const gastos = d.deudor === P1 ? -pesos : pesos;
  const fijosOk = Array.isArray(DATA.fijosAbiertos) && !DATA.loadErrors.fijos;
  const meses = (fijosOk ? DATA.fijosAbiertos : [])
    .filter(({ pagos, yaTransferido, cerrado }) => !cerrado && (Object.keys(pagos).length || yaTransferido?.monto > 0))
    .map(({ mes, pagos, yaTransferido }) => {
      const { lines } = buildArranqueReport(mes, null);
      const neto = computeArranqueNeto(lines, pagos, null, yaTransferido);
      return { mes, lines, pagos, neto, saldo: neto.terms.fijos + neto.terms.previo };
    })
    .filter(({ neto }) => neto.asignados > 0 || neto.previo.monto > 0);
  return { gastos, meses, fijosOk, total: meses.reduce((acc, m) => acc + m.saldo, gastos) };
}

function quienDebe(saldo) {
  if (!saldo) return 'están a mano';
  return saldo > 0 ? `${P2} le debe a ${P1}` : `${P1} le debe a ${P2}`;
}

function mesNombre(ym) {
  return MESES_LARGO[Number(ym.slice(5, 7)) - 1];
}

// Desglose del número de la tarjeta, arriba del detalle de deuda.
function deudaDesgloseHtml() {
  const deuda = deudaTotal();
  if (!deuda) return '';
  const { gastos, meses, fijosOk, total } = deuda;
  if (!fijosOk) {
    return '<p class="section-error" role="alert">No se pudieron leer los fijos: la deuda está incompleta. Recargá la página antes de transferir.</p>';
  }
  const fila = (texto, saldo, extra = '') => `<div class="deuda-fila${extra}"><span>${texto}</span>
    <span>${saldo ? `${saldo > 0 ? P2 : P1} debe ${fmtPesos(Math.abs(saldo))}` : fmtPesos(0)}</span></div>`;
  const bloques = meses.map(({ mes, lines, pagos, neto, saldo }) => {
    const detalle = lines.map((line) => {
      const reparto = arranquePagoReparto(pagos[String(line.id)], line);
      if (!reparto) return '';
      const pago = reparto[P1] && reparto[P2] ? 'pagaron los dos' : `pagó ${reparto[P1] ? P1 : P2}`;
      return fila(`${escapeHtml(line.nombre)} <small>· ${pago}</small>`, reparto[P1] - line.jd, ' deuda-sub');
    }).join('');
    const previo = neto.terms.previo ? fila('Ya transferido en el cierre anterior', neto.terms.previo, ' deuda-sub') : '';
    const faltan = neto.pendientes.length
      ? `<p class="form-help">Parcial: falta marcar ${neto.pendientes.map((line) => escapeHtml(line.nombre)).join(', ')}.</p>` : '';
    return `${fila(`Fijos de ${mesNombre(mes)}, sin cerrar`, saldo)}${detalle}${previo}${faltan}
      <button type="button" class="fijos-secondary" onclick="openArranque('${mes}')">${neto.completo ? 'Revisar y cerrar' : 'Completar fijos de'} ${mesNombre(mes)}</button>`;
  }).join('');
  const marcar = mesParaMarcar();
  return `<section class="deuda-desglose" aria-label="Cómo se compone la deuda">
    ${meses.length ? `${fila(`<strong>${total ? 'Total' : 'Están a mano'}</strong>`, total, ' deuda-total')}
      ${fila('Gastos y deudas anotadas', gastos)}${bloques}` : ''}
    ${!marcar || meses.some((m) => m.mes === marcar) ? '' : `<button type="button" class="fijos-secondary" onclick="openArranque('${marcar}')">Marcar quién pagó un fijo de ${mesNombre(marcar)}</button>`}
  </section>`;
}

// Primer mes (actual o próximo) con algún fijo sin marcar: "Pinki pagó las
// expensas" a fin de mes abre el mes que viene y no pisa el que ya está completo.
function mesParaMarcar() {
  const actual = thisMonth();
  const incompleto = (DATA.fijosAbiertos || []).find(({ mes, pagos, cerrado }) => mes >= actual && !cerrado
    && !computeArranqueNeto(buildArranqueReport(mes, null).lines, pagos, null).completo);
  return incompleto ? incompleto.mes : null;
}

// ── EN QUÉ SE FUE ────────────────────────────────────────────────────────

// Filas del resumen. Fijos primero, después los grupos de mayor a menor, y al
// final Otros y Sin grupo. La suma es exactamente la tarjeta "Total gastos".
function resumenGrupos(rows, fixTotal) {
  const porGrupo = {};
  rows.forEach((row) => {
    const grupo = GRUPOS.includes(row.grupo) ? row.grupo : SIN_GRUPO;
    (porGrupo[grupo] ||= []).push({ row, monto: expenseAmount(row) ?? 0 });
  });
  const fila = (nombre, items) => ({ nombre, items: items.sort((a, b) => b.monto - a.monto),
    monto: items.reduce((total, item) => total + item.monto, 0) });
  const principales = GRUPOS_PRINCIPALES.map((g) => fila(g, porGrupo[g] || []))
    .filter((f) => f.items.length || f.nombre === 'Comer afuera')
    .sort((a, b) => b.monto - a.monto);
  const otros = fila('Otros', GRUPOS.filter((g) => !GRUPOS_PRINCIPALES.includes(g)).flatMap((g) => porGrupo[g] || []));
  const sinGrupo = fila(SIN_GRUPO, porGrupo[SIN_GRUPO] || []);
  return [
    ...(fixTotal === null ? [] : [{ nombre: 'Fijos', items: [], monto: fixTotal }]),
    ...principales, ...[otros, sinGrupo].filter((f) => f.items.length),
  ];
}

function renderGrupos(rows, fixTotal) {
  const lista = document.getElementById('grupos-lista');
  const encabezado = document.getElementById('grupos-total');
  if (DATA.loadErrors.gastos) {
    encabezado.textContent = '';
    lista.innerHTML = '<div class="section-error" role="alert">No se pudieron cargar los gastos.</div>';
    return;
  }
  const filas = resumenGrupos(rows, DATA.loadErrors.fijos ? null : fixTotal);
  const total = sum(filas, 'monto');
  encabezado.textContent = `${fmtARS(total)} · ${PERSONA_FILTRO_LABELS[personaFiltro]}${DATA.loadErrors.fijos ? ' · sin fijos (no cargaron)' : ''}`;
  lista.innerHTML = filas.map((f, index) => {
    const pct = total ? f.monto / total * 100 : 0;
    const abierto = grupoAbierto === f.nombre;
    const icono = f.nombre === 'Fijos' ? '🏠' : f.nombre === 'Otros' ? '📦' : grupoIcon(f.nombre);
    return `<div class="grupo${f.nombre === 'Fijos' ? ' grupo-fijos' : ''}">
      <button type="button" class="grupo-fila" data-grupo="${escapeHtml(f.nombre)}" aria-expanded="${abierto}" aria-controls="grupo-detalle-${index}">
        <span class="grupo-nombre"><span aria-hidden="true">${icono}</span> ${escapeHtml(f.nombre)}</span>
        <span class="grupo-monto">${fmtARS(Math.round(f.monto))}</span>
        <span class="grupo-pct">${f.monto > 0 && pct < 1 ? '<1' : Math.round(pct)}%</span>
        <span class="grupo-barra" aria-hidden="true"><span style="width:${Math.min(100, pct).toFixed(1)}%"></span></span>
      </button>
      <div class="grupo-detalle" id="grupo-detalle-${index}" ${abierto ? '' : 'hidden'}>${abierto ? grupoDetalle(f) : ''}</div>
    </div>`;
  }).join('') + entreNosotrosMarkup();
  lista.querySelectorAll('.grupo-fila').forEach((button) => button.addEventListener('click', () => {
    const nombre = button.dataset.grupo;
    grupoAbierto = grupoAbierto === nombre ? null : nombre;
    renderGrupos(rows, fixTotal);
    [...lista.querySelectorAll('.grupo-fila')].find((b) => b.dataset.grupo === nombre)?.focus();
  }));
  lista.querySelectorAll('[data-ver-grupo]').forEach((button) => button.addEventListener('click', () => verGrupoEnTabla(button.dataset.verGrupo)));
}

function grupoItem(row, monto, accion = '') {
  return `<li><span>${escapeHtml(row.descripcion_original || 'Sin descripción')} <small>${escapeHtml((row.fecha || '').slice(8, 10))}/${escapeHtml((row.fecha || '').slice(5, 7))}</small></span><span>${fmtARS(Math.round(monto))}</span>${accion}</li>`;
}

function editarGrupoButton(row, texto) {
  const canWrite = liveMode && !writePending && !reloadPending && !reloadFailed;
  return `<button type="button" class="fijos-secondary table-action" data-write-action data-id="${escapeHtml(canonicalId(row.id))}" onclick="openForm('expense-edit', this.dataset.id)" aria-label="${texto}: ${escapeHtml(row.descripcion_original)}" ${canWrite ? '' : 'disabled'}>${texto}</button>`;
}

function grupoDetalle(f) {
  if (f.nombre === 'Fijos') return '<button type="button" class="fijos-link" onclick="switchView(\'fijos\')">Ver pestaña Fijos →</button>';
  if (!f.items.length) return '<p class="form-help">Nada en este período.</p>';
  if (f.nombre === 'Otros') {
    const nombres = GRUPOS.filter((g) => f.items.some((item) => item.row.grupo === g));
    return `<ul class="grupo-items">${nombres.map((g) => `<li><button type="button" class="fijos-link" data-ver-grupo="${g}">${grupoIcon(g)} ${g} →</button>
      <span>${fmtARS(Math.round(f.items.filter((item) => item.row.grupo === g).reduce((total, item) => total + item.monto, 0)))}</span></li>`).join('')}</ul>`;
  }
  const sinGrupo = f.nombre === SIN_GRUPO;
  const visibles = f.items.slice(0, sinGrupo ? 10 : 5);
  return `${sinGrupo ? '<p class="form-help">No se reconoció qué son. Si elegís el grupo, la próxima igual se ubica sola.</p>' : ''}
    <ul class="grupo-items">${visibles.map(({ row, monto }) => grupoItem(row, monto, sinGrupo ? editarGrupoButton(row, 'Elegir') : '')).join('')}</ul>
    <button type="button" class="fijos-link" data-ver-grupo="${escapeHtml(f.nombre)}">Ver ${f.items.length === 1 ? 'el gasto' : `los ${f.items.length}`} en la tabla →</button>`;
}

function entreNosotrosMarkup() {
  const pagos = filterGastosPeriod(period.from, period.to, true);
  if (!pagos.length) return '';
  return `<details class="grupo-aparte"><summary>🤝 Pagos entre ustedes: ${fmtARS(Math.round(sum(pagos, 'monto')))} · no suman como gasto</summary>
    <ul class="grupo-items">${pagos.map((row) => grupoItem(row, Number(row.monto), editarGrupoButton(row, 'Editar'))).join('')}</ul></details>`;
}

function verGrupoEnTabla(grupo) {
  tableFiltroGrupo = grupo;
  document.getElementById('filtro-grupo-tabla').value = grupo;
  renderGastosTable();
  const titulo = document.querySelector('#tabla-panel h2');
  titulo.tabIndex = -1;
  titulo.focus({ preventScroll: true });
  titulo.scrollIntoView({ block: 'start' });
}

function destroyChart(key) {
  if (charts[key]) { charts[key].destroy(); delete charts[key]; }
}

function showChartError(key, canvas, message) {
  canvas.hidden = true;
  let error = canvas.parentElement.querySelector(`[data-chart-error="${key}"]`);
  if (!error) {
    error = document.createElement('p');
    error.className = 'chart-error';
    error.setAttribute('role', 'status');
    error.dataset.chartError = key;
    canvas.insertAdjacentElement('afterend', error);
  }
  error.textContent = message;
  error.hidden = false;
}

function renderChart(key, canvas, config) {
  if (typeof Chart === 'undefined') {
    showChartError(key, canvas, 'Gráfico no disponible: Chart.js no cargó. Totales y tablas siguen disponibles.');
    return;
  }
  try {
    charts[key] = new Chart(canvas, config);
    canvas.hidden = false;
    const error = canvas.parentElement.querySelector(`[data-chart-error="${key}"]`);
    if (error) error.hidden = true;
  } catch (error) {
    showChartError(key, canvas, 'No se pudo mostrar el gráfico. Totales y tablas siguen disponibles.');
  }
}

const CHART_PANELS = {
  incLines: ['inc-lines-body', 'inc-lines-show', renderIncomeLines, 'inc-lines', 'evolución de ingresos'],
};

function toggleChartPanel(name) {
  const config = CHART_PANELS[name];
  if (!config) return;
  const [bodyId, buttonId, render, chartKey, title] = config;
  const body = document.getElementById(bodyId);
  const button = document.getElementById(buttonId);
  const opening = body.hidden;
  body.hidden = !opening;
  button.setAttribute('aria-expanded', String(opening));
  button.textContent = opening ? 'Ocultar gráfico' : 'Mostrar gráfico';
  button.setAttribute('aria-label', `${opening ? 'Ocultar' : 'Mostrar'} gráfico de ${title}`);
  if (opening) render();
  else destroyChart(chartKey);
}

// La tabla usa los mismos valores ya calculados para Chart.js. Se conserva el
// estado abierto del details cuando cambia el filtro o el período.
function renderChartData(canvas, title, context, headings, rows, emptyMessage = 'Sin datos para este filtro y período.') {
  if (!canvas?.id || typeof canvas.setAttribute !== 'function') return;
  const details = document.getElementById(`${canvas.id}-data`);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${title}. ${context} Datos en la tabla siguiente.`);
  details.innerHTML = `<summary>Ver datos de ${escapeHtml(title)}</summary>
    <p class="chart-data-context">${escapeHtml(context)}</p>
    ${rows.length ? `<div class="table-scroll"><table><thead><tr>${headings.map((heading) => `<th scope="col">${escapeHtml(heading)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((row) => `<tr>${row.map((value, index) => `<${index === 0 ? 'th scope="row"' : 'td'}>${escapeHtml(value)}</${index === 0 ? 'th' : 'td'}>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : `<p>${escapeHtml(emptyMessage)}</p>`}`;
}

// ── TABLA DE DETALLE (GASTOS) ────────────────────────────────────────────

function setupTablaGrupoSelect(periodRows) {
  const select = document.getElementById('filtro-grupo-tabla');
  const presentes = new Set(periodRows.map((r) => r.grupo || SIN_GRUPO));
  const grupos = [...GRUPOS, SIN_GRUPO].filter((g) => presentes.has(g));
  select.innerHTML = '<option value="">Todos</option>' + grupos.map((g) => `<option value="${g}">${g}</option>`).join('');
  if (!grupos.includes(tableFiltroGrupo)) tableFiltroGrupo = '';
  select.value = tableFiltroGrupo;
  select.onchange = () => { tableFiltroGrupo = select.value; renderGastosTable(); };
}

// Mejora Juan 2026-11-05 (#4 lista de mejoras, "gastos del fondo"): mismo
// patrón que el filtro de categoría -- opciones derivadas de los datos del
// período actual, no una lista fija, así nunca queda un medio de pago
// vacío/inexistente seleccionable.
function setupTablaMedioPagoSelect(periodRows) {
  const select = document.getElementById('filtro-medio-pago-tabla');
  const medios = [...new Set(periodRows.map((r) => r.medio_pago).filter(Boolean))].sort();
  const prev = tableFiltroMedioPago;
  select.innerHTML = '<option value="">Todos</option>' +
    medios.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('');
  select.value = medios.includes(prev) ? prev : '';
  tableFiltroMedioPago = select.value;
  select.onchange = () => { tableFiltroMedioPago = select.value; renderGastosTable(); };
}

function renderGastosTable() {
  const data = gastosTableRows
    .filter((r) => !tableFiltroGrupo || (r.grupo || SIN_GRUPO) === tableFiltroGrupo)
    .filter((r) => !tableFiltroMedioPago || r.medio_pago === tableFiltroMedioPago);
  const key = TABLE_KEY_MAP[sortState.key] || sortState.key;
  const sorted = [...data].sort((a, b) => {
    const va = a[key], vb = b[key];
    const cmp = key === 'monto_propio'
      ? (parseFloat(va) || 0) - (parseFloat(vb) || 0)
      : String(va || '').localeCompare(String(vb || ''));
    return sortState.dir === 'asc' ? cmp : -cmp;
  });

  // Con filtro de persona activo resaltamos la columna de esa persona, pero la
  // columna "Monto" siempre muestra el TOTAL del gasto (monto_propio) -- "$ JD"
  // y "$ Pinki" ya muestran la parte de cada uno; mostrar ahí también el monto
  // recortado por el filtro duplicaba la confusión (brief F1b, hallazgo B).
  const jdHighlight = personaFiltro === 'jd' || personaFiltro === 'jd_comun';
  const pinkiHighlight = personaFiltro === 'pinki' || personaFiltro === 'pinki_comun';

  document.getElementById('tabla-body').innerHTML = sorted.map((g) => {
    const { pct1, pct2 } = getRowPct(g);
    const montoPropio = parseFloat(g.monto_propio ?? g.monto) || 0;
    const montoP1 = montoPropio * pct1 / 100;
    const montoP2 = montoPropio * pct2 / 100;
    return `
    <tr>
      <td data-label="Fecha" class="td-muted">${escapeHtml(g.fecha || '—')}</td>
      <td data-label="Grupo"><span class="pill">${grupoIcon(g.grupo)} ${escapeHtml(g.grupo || SIN_GRUPO)}</span></td>
      <td data-label="Descripción">${escapeHtml(g.descripcion_original)}</td>
      <td data-label="Monto" class="td-amount td-accent">${fmtARS(montoPropio)}</td>
      <td data-label="Importe filtrado" class="td-amount">${amountWithReference(expenseAmount({ ...g, monto: montoPropio }), montoPropio)}</td>
      <td data-label="Proporción" class="td-muted">${pct1}% ${P1} / ${pct2}% ${P2}</td>
      <td data-label="$ JD" class="td-amount${jdHighlight ? ' td-persona-jd' : ''}">${fmtARS(montoP1)}</td>
      <td data-label="$ Pinki" class="td-amount${pinkiHighlight ? ' td-persona-pinki' : ''}">${fmtARS(montoP2)}</td>
      <td data-label="Medio de pago" class="td-muted">${escapeHtml(g.medio_pago)}</td>
      <td data-label="Pagó"><span class="pill ${pillClassFor(g.pagado_por)}">${escapeHtml(g.pagado_por)}</span></td>
      <td data-label="Cuota" class="td-muted">${cuotaLabel(g)}</td>
      <td data-label="Acción">
        <button type="button" class="fijos-secondary table-action" data-write-action data-id="${escapeHtml(canonicalId(g.id))}" onclick="openForm('expense-edit', this.dataset.id)" aria-label="Editar la cuota ${escapeHtml(cuotaLabel(g))} del gasto ${escapeHtml(canonicalId(g.id))}" ${!liveMode || writePending || reloadPending || reloadFailed ? 'disabled' : ''}>Editar</button>
        <button type="button" class="fijos-secondary table-action" data-write-action data-id="${escapeHtml(canonicalId(g.id))}" onclick="openForm('expense-delete', this.dataset.id)" aria-label="Dar de baja solo la cuota ${escapeHtml(cuotaLabel(g))} del gasto ${escapeHtml(canonicalId(g.id))}" ${!liveMode || writePending || reloadPending || reloadFailed ? 'disabled' : ''}>Dar de baja</button>
      </td>
    </tr>`;
  }).join('');

  document.getElementById('tabla-count').textContent = `${sorted.length} de ${gastosTableRows.length} gastos`;

  document.querySelectorAll('#tabla-gastos thead th').forEach((th) => {
    th.querySelector('.arrow')?.remove();
    if (th.dataset.key === sortState.key) {
      th.insertAdjacentHTML('beforeend', `<span class="arrow">${sortState.dir === 'asc' ? '↑' : '↓'}</span>`);
    }
  });
}

document.querySelectorAll('#tabla-gastos thead th[data-key]').forEach((th) => {
  th.addEventListener('click', () => {
    const key = th.dataset.key;
    if (sortState.key === key) sortState.dir = sortState.dir === 'asc' ? 'desc' : 'asc';
    else sortState = { key, dir: 'asc' };
    renderGastosTable();
  });
});

// ── PANELES DE DETALLE (fijos / cuotas / crédito / deuda) ──────────────

// Las 4 cards con panel desplegable (fijos/cuotas/credito/deuda) comparten
// un único slot visible: abrir una cierra cualquier otra que haya quedado
// abierta, en vez de apilarse debajo de la vista.
const DETAIL_KINDS = ['fijos', 'cuotas', 'credito', 'deuda'];

function closeDetail(kind) {
  const panel = document.getElementById(kind + '-detail');
  const card = document.getElementById('card-' + kind + '-wrap');
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  if (card) card.setAttribute('aria-expanded', 'false');
}

function toggleDetail(kind) {
  const panel = document.getElementById(kind + '-detail');
  const card = document.getElementById('card-' + kind + '-wrap');
  if (!panel) return;
  const opening = panel.hidden;
  for (const other of DETAIL_KINDS) {
    if (other !== kind) closeDetail(other);
  }
  panel.hidden = !opening;
  if (card) card.setAttribute('aria-expanded', String(opening));
  if (!opening) return;
  if (kind === 'fijos') renderFijosDetail();
  else if (kind === 'cuotas') renderCuotasDetail();
  else if (kind === 'credito') renderCreditoDetail();
  else if (kind === 'deuda') renderDeudaDetail();
}

function renderFijosDetail() {
  const inner = document.getElementById('fijos-detail-inner');
  if (DATA.loadErrors.fijos) {
    inner.innerHTML = '<div class="section-error" role="alert">No se pudo cargar data/gastos_fijos.json — no se puede confirmar el listado de fijos.</div>';
    return;
  }
  const items = fixedMonths().flatMap((month) => fijosVigentes(DATA.fijos, fixedMonthCutoff(month))
    .filter((row) => fixedAmount(row, month, personaFiltro) !== null)
    .map((row) => ({ row, month })));
  if (!items.length) {
    inner.innerHTML = '<div class="empty-state">Sin gastos fijos activos.</div>';
    return;
  }
  const sorted = [...items].sort((a, b) => Number(b.row.monto_mensual) - Number(a.row.monto_mensual));
  const total = sorted.reduce((amount, item) => amount + fixedAmount(item.row, item.month, personaFiltro), 0);
  inner.innerHTML = `
    <table>
      <thead><tr><th>Mes</th><th>Nombre</th><th>Categoría</th><th>Periodicidad</th><th style="text-align:right">Filtrado de total</th></tr></thead>
      <tbody>
        ${sorted.map(({ row, month }) => `<tr>
          <td>${escapeHtml(month)}</td>
          <td>${escapeHtml(row.nombre)}</td>
          <td class="td-muted">${escapeHtml(row.categoria)}${row.subcategoria ? ' / ' + escapeHtml(row.subcategoria) : ''}</td>
          <td class="td-muted">${capitalize(escapeHtml(row.periodicidad))}</td>
          <td class="td-amount td-accent">${fixedAmountLabel(row, month, personaFiltro)}</td>
        </tr>`).join('')}
      </tbody>
      <tfoot><tr>
        <td colspan="4" class="td-muted">Total del período (${fixedMonths().length} mes${fixedMonths().length === 1 ? '' : 'es'})</td>
        <td class="td-amount td-accent">${fmtARS(total)}</td>
      </tr></tfoot>
    </table>
    <p class="td-muted" style="font-size:11px;margin-top:8px">Cada mes usa su versión vigente y su reparto correspondiente.</p>`;
}

function renderCuotasDetail() {
  const inner = document.getElementById('cuotas-detail-inner');
  const rows = applyPersonaFiltro(filterCuotasComprometidas(period.from, period.to))
    .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  if (!rows.length) {
    inner.innerHTML = '<div class="empty-state">Sin cuotas comprometidas en este período.</div>';
    return;
  }
  const total = rows.reduce((value, row) => value + expenseAmount(row), 0);
  inner.innerHTML = `
    <table>
      <thead><tr><th>Fecha</th><th>Descripción</th><th>Cuota</th><th style="text-align:right">Monto</th></tr></thead>
      <tbody>
        ${rows.map((r) => `<tr>
          <td class="td-muted">${r.fecha || '—'}</td>
          <td>${escapeHtml(r.descripcion_original)}</td>
          <td class="td-muted">${cuotaLabel(r)}</td>
          <td class="td-amount td-accent">${expenseAmountLabel(r)}</td>
        </tr>`).join('')}
      </tbody>
      <tfoot><tr>
        <td colspan="3" class="td-muted">Total cuotas</td>
        <td class="td-amount td-accent">${fmtARS(total)}</td>
      </tr></tfoot>
    </table>`;
}

// Panel de CIERRES de tarjeta (mejora #6 del 2026-11-05; rediseño
// 2026-12-03 con dream team CPO/UX/UI/CTO por pedido de Juan: "está difícil
// ponerlo y tampoco tiene la opción de editarlo, está raro como quedó").
// Arriba va el resumen elegido (protagonista, con flechas ‹ ›); la gestión
// de cierres vive plegada en "Gestionar cierres": cada fila se edita en el
// lugar (cierre y fecha de pago, PATCH), se borra con confirmación inline,
// y "Cargar próximo cierre" llega con la fecha sugerida (+1 mes) y una
// vista previa del rango que va a juntar. El CIERRE agrupa; el vencimiento
// de pago es sólo un recordatorio y NUNCA agrupa. "mes" sigue siendo la
// clave interna derivada del cierre, nunca se le pide a Juan.
//
// Primera vez (cero cierres): hacen falta DOS fechas (cierre anterior +
// próximo) para que el resumen vigente quede definido de entrada.
function creditCloseRows() {
  return [...(DATA.tarjetaVencimientos || [])].filter((v) => v.cierre)
    .sort((a, b) => a.cierre.localeCompare(b.cierre));
}

// Vista previa: qué rango y cuántos cargos juntaría un cierre en `cierre`
// si reemplaza al de `excludeId` (edición) o se suma (alta).
function creditoPreviewText(cierre, excludeId = null) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cierre || '')) return '';
  const others = creditCloseRows().filter((v) => v.id !== excludeId).map((v) => v.cierre);
  const prev = others.filter((c) => c < cierre).pop();
  if (!prev) return 'Es el primer cierre: los gastos anteriores quedan sin resumen.';
  if (creditDaysBetween(prev, cierre) > CREDIT_MAX_GAP_DAYS) {
    return `Entre el ${fmtFechaCorta(prev)} y el ${fmtFechaCorta(cierre)} hay más de un mes: ¿te faltó cargar un cierre en el medio?`;
  }
  const from = creditNextDay(prev);
  const rows = applyPersonaFiltro((DATA.gastos || []).filter((r) => r.medio_pago === 'Crédito' && r.fecha
    && r.fecha.slice(0, 10) >= from && r.fecha.slice(0, 10) <= cierre));
  const total = rows.reduce((value, row) => value + expenseAmount(row), 0);
  return `Va a juntar los gastos del ${fmtFechaCorta(from)} al ${fmtFechaCorta(cierre)}`
    + ` (${rows.length} cargo${rows.length === 1 ? '' : 's'} ya cargado${rows.length === 1 ? '' : 's'}${rows.length ? `, ${fmtARS(total)}` : ''}).`;
}
function creditoUpdatePreview(inputId, previewId, excludeId = null) {
  const input = document.getElementById(inputId);
  const preview = document.getElementById(previewId);
  if (input && preview) preview.textContent = creditoPreviewText(input.value, excludeId);
}

// Fecha de pago sugerida: misma distancia cierre→pago que el último resumen
// con pago cargado (ej. 19/11 → 02/12 = 13 días).
function creditoPagoGapDays() {
  const withPay = creditCloseRows().filter((v) => v.vencimiento_pago && v.vencimiento_pago > v.cierre);
  if (!withPay.length) return null;
  const last = withPay[withPay.length - 1];
  return creditDaysBetween(last.cierre, last.vencimiento_pago);
}
function creditoSugerirPago(cierreInputId, pagoInputId) {
  const gap = creditoPagoGapDays();
  const cierre = document.getElementById(cierreInputId)?.value;
  if (gap === null || !/^\d{4}-\d{2}-\d{2}$/.test(cierre || '')) return;
  document.getElementById(pagoInputId).value = creditAddDays(cierre, gap);
}
function creditoPagoChip(cierreInputId, pagoInputId, disabledAttr) {
  const gap = creditoPagoGapDays();
  if (gap === null) return '';
  return `<button type="button" class="pill credito-chip" onclick="creditoSugerirPago('${cierreInputId}','${pagoInputId}')" ${disabledAttr}>
    Sugerir pago: ${gap} días después del cierre (como el último)</button>`;
}

function creditoToggleCierres(open) {
  creditoCierresOpen = open;
}
function creditoEditar(id) {
  if (creditoEditId !== id) creditoEditDraft = null;
  creditoEditId = id;
  creditoDeleteId = null;
  creditoReorderAck = '';
  creditoCierresOpen = true;
  renderCreditoDetail();
  document.getElementById('vencimiento-edit-cierre')?.focus?.();
}
function creditoCancelarEdicion() {
  creditoEditId = null;
  creditoEditDraft = null;
  creditoDeleteId = null;
  creditoReorderAck = '';
  renderCreditoDetail();
}
function creditoPedirBorrar(id) {
  creditoDeleteId = id;
  renderCreditoDetail();
}
function creditoAbrirAlta() {
  creditoEditId = null;
  creditoDeleteId = null;
  creditoCierresOpen = true;
  renderCreditoDetail();
  document.getElementById('vencimiento-fecha')?.focus?.();
}

function renderCierreRow(c, disabledAttr) {
  const titulo = c.from ? `${creditCycleName(c)} · ${creditCycleRange(c)}` : `Primer cierre cargado · ${fmtFechaCorta(c.to)}`;
  const pago = c.vencimientoPago ? `pago ${fmtFechaCorta(c.vencimientoPago)}` : 'pago sin cargar';
  const detalle = c.from ? `Cierre ${fmtFechaCorta(c.to)} · ${pago}` : `Los gastos anteriores no tienen resumen · ${pago}`;
  if (creditoEditId !== c.id) {
    return `<li><div class="credito-ciclo-rango"><strong>${escapeHtml(titulo)}</strong><span>${escapeHtml(detalle)}</span></div>
      <button type="button" class="fijos-secondary" onclick="creditoEditar(${Number(c.id)})" ${disabledAttr}>Editar</button></li>`;
  }
  const draft = creditoEditDraft && creditoEditDraft.id === c.id ? creditoEditDraft : null;
  const valCierre = draft ? draft.cierre : c.to;
  const valPago = draft ? (draft.pago || '') : (c.vencimientoPago || '');
  const borrar = creditoDeleteId === c.id
    ? `<div class="credito-borrar-confirm" role="group" aria-label="Confirmar borrado">
        <p>¿Borrar el cierre del ${fmtFechaCorta(c.to)}? Sus gastos se suman al resumen siguiente (o quedan sin resumen si es el último). Lo podés volver a cargar cuando quieras.</p>
        <button type="button" class="fijos-secondary btn-delete" onclick="handleVencimientoDelete(${Number(c.id)})" ${disabledAttr}>Sí, borrar el cierre del ${fmtFechaCorta(c.to)}</button>
        <button type="button" class="fijos-secondary" onclick="creditoEditar(${Number(c.id)})" ${disabledAttr}>No</button>
      </div>`
    : `<button type="button" class="credito-link-borrar" onclick="creditoPedirBorrar(${Number(c.id)})" ${disabledAttr}>Borrar cierre</button>`;
  return `<li class="credito-cierre-edit">
    <form id="vencimiento-edit-form" class="super-form" onsubmit="handleVencimientoEditSubmit(event, ${Number(c.id)}); return false;"
      onkeydown="if (event.key === 'Escape') creditoCancelarEdicion()">
      <label>Fecha de cierre
        <input type="date" id="vencimiento-edit-cierre" value="${escapeHtml(valCierre)}" required
          oninput="creditoUpdatePreview('vencimiento-edit-cierre','vencimiento-edit-preview',${Number(c.id)})" ${disabledAttr}></label>
      <label>Fecha de pago (opcional)
        <input type="date" id="vencimiento-edit-pago" value="${escapeHtml(valPago)}" ${disabledAttr}></label>
      <p class="form-help credito-preview" id="vencimiento-edit-preview" aria-live="polite">${escapeHtml(creditoPreviewText(valCierre, c.id))}</p>
      ${creditoPagoChip('vencimiento-edit-cierre', 'vencimiento-edit-pago', disabledAttr)}
      <div class="super-form-actions">
        <button type="submit" class="btn-print" ${disabledAttr}>Guardar cambios</button>
        <button type="button" class="fijos-secondary" onclick="creditoCancelarEdicion()" ${disabledAttr}>Cancelar</button>
      </div>
    </form>
    ${borrar}
  </li>`;
}

function renderVencimientosAdmin() {
  const cycles = creditCycles(); // ya viene ordenado por cierre ascendente
  // Un cierre borrado en otra pestaña/Lasso no puede dejar la edición colgada.
  if (creditoEditId !== null && !cycles.some((c) => c.id === creditoEditId)) { creditoEditId = null; creditoEditDraft = null; }
  if (creditoDeleteId !== null && !cycles.some((c) => c.id === creditoDeleteId)) creditoDeleteId = null;
  const primeraVez = cycles.length === 0;
  const disabledAttr = !liveMode || writePending ? 'disabled' : '';
  const last = cycles[cycles.length - 1];
  const sugerido = last ? creditAddMonth(last.to) : '';
  const legacy = (DATA.tarjetaVencimientos || []).filter((v) => !v.cierre);
  return `
    <details class="credito-vencimientos" id="credito-cierres" ${creditoCierresOpen || primeraVez ? 'open' : ''}
      ontoggle="creditoToggleCierres(this.open)">
      <summary>Gestionar cierres${cycles.length ? ` (${cycles.length})` : ''}</summary>
      <p class="form-help">Cada resumen junta lo que gastaste en crédito desde el día después del cierre anterior hasta su cierre. La fecha de pago es sólo un recordatorio.</p>
      ${cycles.length ? `<ul class="credito-vencimientos-list">
        ${[...cycles].reverse().map((c) => renderCierreRow(c, disabledAttr)).join('')}
      </ul>` : `<div class="credito-vencimientos-empty">
        <p>Todavía no cargaste ningún cierre — por ahora tus gastos en
          crédito se agrupan por mes calendario, no por resumen real.</p>
        <p class="credito-vencimientos-ejemplo">Ejemplo: si tu tarjeta cerró
          el <strong>22/10</strong> y el próximo cierre es el
          <strong>19/11</strong>, todo lo que compres en crédito entre el
          <strong>23/10 y el 19/11</strong> va al resumen que cierra el 19/11.
          Por eso para arrancar hacen falta las dos fechas.</p>
      </div>`}
      ${legacy.length ? `<p class="form-help">Hay fechas de pago antiguas sin confirmar su cierre. No definen resúmenes: cargá los cierres reales.</p>
        <ul>${legacy.map((v) => `<li>${escapeHtml(v.mes)} · pago ${fmtFechaCorta(v.vencimiento_pago)} · cierre pendiente de confirmar <button type="button" onclick="handleVencimientoDelete(${Number(v.id)})" ${disabledAttr}>Borrar</button></li>`).join('')}</ul>` : ''}
      ${primeraVez ? `
      <form id="vencimiento-form-inicial" class="super-form" onsubmit="handleVencimientoFormInicialSubmit(event); return false;">
        <label>Cierre ANTERIOR (el que ya pasó)
          <input type="date" id="vencimiento-cierre-anterior" required ${disabledAttr}></label>
        <label>PRÓXIMO cierre (el del resumen en curso)
          <input type="date" id="vencimiento-cierre-proximo" required ${disabledAttr}></label>
        <label>¿Cuándo se paga ese próximo resumen? (opcional)
          <input type="date" id="vencimiento-pago-inicial" ${disabledAttr}></label>
        <button type="submit" class="btn-print" ${disabledAttr}>Guardar los dos cierres</button>
      </form>` : creditoEditId !== null ? '' : `
      <form id="vencimiento-form" class="super-form credito-alta" onsubmit="handleVencimientoFormSubmit(event); return false;">
        <label>Próximo cierre
          <input type="date" id="vencimiento-fecha" value="${escapeHtml(sugerido)}" required
            oninput="creditoUpdatePreview('vencimiento-fecha','vencimiento-add-preview')" ${disabledAttr}></label>
        <label>¿Cuándo se paga? (opcional, se puede agregar después)
          <input type="date" id="vencimiento-pago-fecha" ${disabledAttr}></label>
        <p class="form-help credito-preview" id="vencimiento-add-preview" aria-live="polite">${escapeHtml(creditoPreviewText(sugerido))}</p>
        ${creditoPagoChip('vencimiento-fecha', 'vencimiento-pago-fecha', disabledAttr)}
        <div class="super-form-actions"><button type="submit" class="btn-print" ${disabledAttr}>Guardar cierre</button></div>
      </form>
      <p class="form-help">¿Te faltó un cierre viejo? Cargalo con su fecha real: los resúmenes se reordenan solos.</p>`}
      <p class="field-error" id="vencimiento-form-error" role="alert"></p>
    </details>`;
}

async function readTarjetaResponse(response, fallback) {
  let result = null;
  try { result = await response.json(); } catch { /* respuesta sin cuerpo JSON válido */ }
  if (!response.ok) throw new Error(result?.error || `HTTP ${response.status}: ${fallback}`);
  return result?.vencimiento;
}

async function saveTarjetaVencimiento(mes, cierre, vencimientoPago) {
  const payload = { mes, cierre };
  const legacy = (DATA.tarjetaVencimientos || []).find((v) => v.mes === mes && !v.cierre);
  const pago = vencimientoPago || legacy?.vencimiento_pago;
  if (pago) payload.vencimiento_pago = pago;
  const response = await fetch('/api/tarjeta-vencimientos', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readTarjetaResponse(response, 'no se pudo guardar.');
}

async function patchTarjetaVencimiento(id, changes) {
  const response = await fetch(`/api/tarjeta-vencimientos/${encodeURIComponent(id)}`, {
    method: 'PATCH', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  });
  return readTarjetaResponse(response, 'no se pudo editar el cierre.');
}

async function deleteTarjetaVencimientoRequest(id) {
  const response = await fetch(`/api/tarjeta-vencimientos/${encodeURIComponent(id)}`, {
    method: 'DELETE', credentials: 'same-origin',
  });
  if (!response.ok) {
    let result = null;
    try { result = await response.json(); } catch { /* sin cuerpo */ }
    throw new Error(result?.error || `HTTP ${response.status}: no se pudo borrar.`);
  }
}

// Un resumen por mes calendario (una sola tarjeta): si el cierre cae en un
// mes que ya tiene cierre, se ofrece editar ESE cierre en vez de pedir que
// se borre primero.
function validarCierreNoDuplicado(cierre, errorBox, excludeId = null) {
  const mes = cierre.slice(0, 7);
  const existente = (DATA.tarjetaVencimientos || []).find((v) => v.mes === mes && v.id !== excludeId);
  if (existente && existente.cierre) {
    const msg = `Ya hay un cierre en ${creditMonthName(existente.cierre, true)} (${fmtFechaCorta(existente.cierre)}).`;
    errorBox.textContent = msg;
    if (excludeId === null) {
      errorBox.innerHTML = `${escapeHtml(msg)} <button type="button" class="fijos-secondary" onclick="creditoEditar(${Number(existente.id)})">Editar ese cierre</button>`;
    }
    return null;
  }
  return mes;
}

function validarPagoPosterior(cierre, pago, errorBox) {
  if (pago && pago <= cierre) {
    errorBox.textContent = `La fecha de pago tiene que ser después del cierre (${fmtFechaCorta(cierre)}).`;
    return false;
  }
  return true;
}

async function runTarjetaWrite(work, recoveryHint = '') {
  writePending = true;
  updateAvailability();
  let message = '';
  let ok = false;
  // Disable the existing controls without replacing the form or its values.
  document.querySelectorAll('.credito-vencimientos input, .credito-vencimientos button, .credito-hero button, .credito-aviso button').forEach((el) => { el.disabled = true; });
  try {
    await work();
    ok = true;
    await loadLive();
  } catch (error) {
    message = `${error.message || 'No se pudo completar la operación.'} `;
    // A failed response may have committed. Read back before offering retry;
    // POST is an upsert by month and PATCH/DELETE target one id, so
    // repeating the same request never duplicates closes.
    try {
      DATA.tarjetaVencimientos = requireList(await fetchJSON('/api/tarjeta-vencimientos'), 'vencimientos');
      message += ok ? 'Se guardó, pero no se pudo actualizar el panel. Recargá.' : `Revisá los cierres guardados y completá el faltante. ${recoveryHint}`;
    } catch {
      message += 'No se pudo verificar qué quedó guardado. Recargá antes de reintentar; repetir las mismas fechas no duplica cierres.';
    }
  } finally {
    writePending = false;
    if (ok) { creditoEditId = null; creditoDeleteId = null; creditoReorderAck = ''; creditoEditDraft = null; }
    updateAvailability();
    renderCreditoDetail();
    const box = document.getElementById('vencimiento-form-error');
    if (box) box.textContent = message;
  }
  return ok;
}

async function handleVencimientoFormSubmit(event) {
  event.preventDefault();
  if (!liveMode || writePending) return;
  const cierre = document.getElementById('vencimiento-fecha').value;
  const vencimientoPago = document.getElementById('vencimiento-pago-fecha').value || null;
  const errorBox = document.getElementById('vencimiento-form-error');
  errorBox.textContent = '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cierre)) {
    errorBox.textContent = 'Elegí la fecha de cierre.';
    return;
  }
  if (!validarPagoPosterior(cierre, vencimientoPago, errorBox)) return;
  const mes = validarCierreNoDuplicado(cierre, errorBox);
  if (!mes) return;
  await runTarjetaWrite(() => saveTarjetaVencimiento(mes, cierre, vencimientoPago), `Cierre solicitado: ${fmtFechaCorta(cierre)}.`);
}

// Edición de un cierre existente (PATCH). Si la fecha nueva salta por
// encima de otro cierre (cambia el orden de los resúmenes), el primer toque
// sólo avisa; el segundo con la misma fecha confirma.
async function handleVencimientoEditSubmit(event, id) {
  event.preventDefault();
  if (!liveMode || writePending) return;
  const cierre = document.getElementById('vencimiento-edit-cierre').value;
  const pago = document.getElementById('vencimiento-edit-pago').value || null;
  const errorBox = document.getElementById('vencimiento-form-error');
  errorBox.textContent = '';
  const actual = (DATA.tarjetaVencimientos || []).find((v) => v.id === id);
  if (!actual) { errorBox.textContent = 'Ese cierre ya no existe. Recargá.'; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cierre)) { errorBox.textContent = 'Elegí la fecha de cierre.'; return; }
  if (!validarPagoPosterior(cierre, pago, errorBox)) return;
  if (!validarCierreNoDuplicado(cierre, errorBox, id)) return;
  creditoEditDraft = { id, cierre, pago };
  const changes = {};
  if (cierre !== actual.cierre) changes.cierre = cierre;
  if (pago !== (actual.vencimiento_pago || null)) changes.vencimiento_pago = pago;
  if (!Object.keys(changes).length) { creditoCancelarEdicion(); return; }
  if (changes.cierre) {
    const otros = creditCloseRows().filter((v) => v.id !== id).map((v) => v.cierre);
    const antesViejo = otros.filter((c) => c < actual.cierre).length;
    const antesNuevo = otros.filter((c) => c < cierre).length;
    const ack = `${id}:${cierre}`;
    if (antesViejo !== antesNuevo && creditoReorderAck !== ack) {
      creditoReorderAck = ack;
      const vecino = antesNuevo > antesViejo ? otros[antesNuevo - 1] : otros[antesNuevo];
      errorBox.textContent = `Con esta fecha el cierre pasa al otro lado del ${fmtFechaCorta(vecino)} y cambia el orden de los resúmenes. Si es correcta, tocá «Guardar cambios» de nuevo.`;
      return;
    }
  }
  await runTarjetaWrite(() => patchTarjetaVencimiento(id, changes), `Cambio solicitado: cierre ${fmtFechaCorta(cierre)}.`);
}

// Primera carga (sin ningún ciclo todavía): dos cierres de una sola vez
// (anterior + próximo) para que el ciclo vigente quede bien definido desde
// el arranque, en vez de depender de "Desde siempre" como único piso.
async function handleVencimientoFormInicialSubmit(event) {
  event.preventDefault();
  if (!liveMode || writePending) return;
  const anterior = document.getElementById('vencimiento-cierre-anterior').value;
  const proximo = document.getElementById('vencimiento-cierre-proximo').value;
  const vencimientoPago = document.getElementById('vencimiento-pago-inicial').value || null;
  const errorBox = document.getElementById('vencimiento-form-error');
  errorBox.textContent = '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anterior) || !/^\d{4}-\d{2}-\d{2}$/.test(proximo)) {
    errorBox.textContent = 'Completá las dos fechas de cierre.';
    return;
  }
  if (anterior >= proximo) {
    errorBox.textContent = 'El cierre anterior tiene que ser antes que el próximo cierre.';
    return;
  }
  if (anterior.slice(0, 7) === proximo.slice(0, 7)) {
    errorBox.textContent = 'Los dos cierres caen en el mismo mes calendario -- revisá las fechas.';
    return;
  }
  if (!validarPagoPosterior(proximo, vencimientoPago, errorBox)) return;
  await runTarjetaWrite(async () => {
    await saveTarjetaVencimiento(anterior.slice(0, 7), anterior, null);
    await saveTarjetaVencimiento(proximo.slice(0, 7), proximo, vencimientoPago);
  }, `Cierres solicitados: ${fmtFechaCorta(anterior)} y ${fmtFechaCorta(proximo)}.`);
}

// La confirmación es inline (creditoPedirBorrar → "Sí, borrar..."), no un
// confirm() nativo. Las fechas de pago legacy sin cierre se borran directo:
// no definen resúmenes.
async function handleVencimientoDelete(id) {
  if (!liveMode || writePending) return;
  await runTarjetaWrite(() => deleteTarjetaVencimientoRequest(id));
}

// Opciones navegables con ‹ ›, en orden cronológico. El primer cierre (sin
// inicio conocido) no es un resumen navegable: sus gastos van a "Sin
// resumen", que sólo aparece si tiene cargos.
function creditNavOptions(cycles, labelOf) {
  const today = todayLocalISO();
  const last = cycles[cycles.length - 1];
  const opts = [];
  if (labelOf.some((l) => l === 'sin-asignar')) opts.push({ value: 'sin-asignar', text: 'Gastos sin resumen' });
  cycles.filter((c) => c.from).forEach((c) => opts.push({ value: c.label, text: creditCycleName(c) }));
  if (labelOf.some((l) => l === 'abierto') || today > last.to) {
    opts.push({ value: 'abierto', text: `Después del ${fmtFechaCorta(last.to)}` });
  }
  if (!opts.length) opts.push({ value: last.label, text: creditCycleName(last) });
  return opts;
}

// Juan 2026-12-03: los fijos en crédito SUMAN al total del resumen (como
// estimación del mes del cierre); el desglose muestra cargos vs. fijos.
function creditTotalBreakdown(total, count, fixedTotal, fixedCount) {
  const cargos = `${count} cargo${count === 1 ? '' : 's'} ${fmtARS(total)}`;
  return fixedCount ? `${cargos} + ${fixedCount} fijo${fixedCount === 1 ? '' : 's'} estimado${fixedCount === 1 ? '' : 's'} ${fmtARS(fixedTotal)}` : cargos;
}
function creditFixedTotal(items) {
  return items.reduce((value, { row, month }) => value + (fixedAmount(row, month, personaFiltro) || 0), 0);
}
function renderCreditoHero(selected, cycles, total, count, fixedTotal = 0, fixedCount = 0) {
  const today = todayLocalISO();
  const last = cycles[cycles.length - 1];
  let title, range, status = '', pago = '';
  if (selected) {
    title = creditCycleName(selected);
    range = creditCycleRange(selected);
    if (!selected.from) {
      status = 'Primer cierre cargado: falta el cierre anterior para saber desde cuándo junta gastos.';
    } else if (!selected.known) {
      status = 'Falta cargar un cierre en el medio: sus gastos se ven en «Gastos sin resumen».';
    } else if (today > selected.to) {
      status = `Cerró el ${fmtFechaCorta(selected.to)}`;
    } else if (today > selected.from) {
      const dias = creditDaysBetween(today, selected.to);
      status = dias === 0 ? 'En curso · cierra hoy' : `En curso · cierra en ${dias} día${dias === 1 ? '' : 's'}`;
    } else {
      status = 'Todavía no empezó';
    }
    const disabledAttr = !liveMode || writePending ? 'disabled' : '';
    pago = selected.vencimientoPago
      ? `Vencimiento de pago: ${fmtFechaCorta(selected.vencimientoPago)}`
      : `Vencimiento de pago sin cargar <button type="button" class="credito-link" onclick="creditoEditar(${Number(selected.id)})" ${disabledAttr}>+ agregar</button>`;
  } else if (creditoCycleSelection === 'abierto') {
    title = `Después del ${fmtFechaCorta(last.to)}`;
    range = `Desde el ${fmtFechaCorta(creditNextDay(last.to))}`;
    status = `Todavía no cargaste el próximo cierre.${(DATA.gastos || []).some((r) => r.medio_pago === 'Crédito' && r.fecha && r.fecha.slice(0, 10) > today) ? ' Incluye cuotas futuras.' : ''}`;
  } else {
    title = 'Gastos sin resumen';
    range = cycles[0] ? `Hasta el ${fmtFechaCorta(cycles[0].to)} o en meses sin cierre` : '';
    status = 'No sabemos a qué resumen pertenecen: falta un cierre anterior.';
  }
  return `<div class="credito-hero">
      <div class="credito-hero-title">${escapeHtml(title)}</div>
      <div class="credito-hero-range">${escapeHtml(range)}</div>
      <div class="credito-hero-status" aria-live="polite">${escapeHtml(status)}</div>
      <div class="credito-hero-total">${DATA.loadErrors.gastos ? 'No disponible' : fmtARS(total + fixedTotal)}</div>
      <div class="form-help">${creditTotalBreakdown(total, count, fixedTotal, fixedCount)}</div>
      ${pago ? `<div class="credito-hero-pago">${pago}</div>` : ''}
    </div>`;
}

function renderCreditoDetail() {
  const inner = document.getElementById('credito-detail-inner');
  const cycles = creditCycles();
  const admin = renderVencimientosAdmin();
  const today = todayLocalISO();
  let rows, fixedItems, nav = '', aviso = '', hero, fixedMonth;
  if (!cycles.length) {
    rows = creditoDelPeriodo();
    fixedItems = creditFixedItems();
    fixedMonth = null;
    const total = rows.reduce((value, row) => value + expenseAmount(row), 0);
    const fixedTotal = creditFixedTotal(fixedItems);
    hero = `<div class="credito-hero"><div class="credito-hero-title">Crédito del período elegido</div>
      <div class="credito-hero-status">Sin cierres cargados: se agrupa por mes calendario, no por resumen.</div>
      <div class="credito-hero-total">${DATA.loadErrors.gastos ? 'No disponible' : fmtARS(total + fixedTotal)}</div>
      <div class="form-help">${creditTotalBreakdown(total, rows.length, fixedTotal, fixedItems.length)}</div></div>`;
  } else {
    const allCredit = applyPersonaFiltro(DATA.gastos.filter((r) => r.medio_pago === 'Crédito'));
    const last = cycles[cycles.length - 1];
    const labelOf = allCredit.map((r) => creditCycleForDate(r.fecha, cycles)
      || (r.fecha && r.fecha.slice(0, 10) > last.to ? 'abierto' : 'sin-asignar'));
    const options = creditNavOptions(cycles, labelOf);
    if (!options.some((o) => o.value === creditoCycleSelection)) {
      const current = cycles.find((c) => c.from && c.to >= today)?.label || 'abierto';
      creditoCycleSelection = options.some((o) => o.value === current) ? current : options[options.length - 1].value;
    }
    const idx = options.findIndex((o) => o.value === creditoCycleSelection);
    creditoNavValues = options.map((o) => o.value);
    const prev = options[idx - 1];
    const next = options[idx + 1];
    nav = `<div class="credito-ciclo-nav">
      <button type="button" class="fijos-secondary" aria-label="Resumen anterior" onclick="setCreditoCycleIndex(${idx - 1})" ${prev ? '' : 'disabled'}>‹</button>
      <select id="credito-cycle-select" aria-label="Elegir resumen" onchange="setCreditoCycle(this.value)">${options.map((o) => `<option value="${escapeHtml(o.value)}" ${o.value === creditoCycleSelection ? 'selected' : ''}>${escapeHtml(o.text)}</option>`).join('')}</select>
      <button type="button" class="fijos-secondary" aria-label="Resumen siguiente" onclick="setCreditoCycleIndex(${idx + 1})" ${next ? '' : 'disabled'}>›</button>
    </div>`;
    rows = allCredit.filter((r, i) => labelOf[i] === creditoCycleSelection);
    const selected = cycles.find((c) => c.label === creditoCycleSelection);
    // Fijos del mes del cierre; las vistas "Después del…" y "Sin resumen"
    // no llevan fijos para no contarlos dos veces.
    fixedMonth = selected && selected.known ? selected.to.slice(0, 7) : null;
    fixedItems = fixedMonth ? creditFixedItems([fixedMonth]) : [];
    const total = rows.reduce((value, row) => value + expenseAmount(row), 0);
    hero = renderCreditoHero(selected, cycles, total, rows.length, creditFixedTotal(fixedItems), fixedItems.length);
    if (today > last.to) {
      const disabledAttr = !liveMode || writePending ? 'disabled' : '';
      aviso = `<div class="credito-aviso" role="status">El ${escapeHtml(creditCycleName(last).replace('Resumen', 'resumen'))} ya cerró el ${fmtFechaCorta(last.to)}. ¿Cuándo cierra el próximo?
        <button type="button" class="btn-print" onclick="creditoAbrirAlta()" ${disabledAttr}>Cargar próximo cierre</button></div>`;
    }
  }
  inner.innerHTML = `${aviso}${nav}${hero}
    ${cycles.length ? '<p class="form-help">Este total es del resumen, no del mes calendario de la tarjeta de arriba.</p>' : ''}
    ${DATA.loadErrors.gastos ? '<p role="alert">Gastos no disponibles: total parcial, no conciliable.</p>' : ''}
    ${rows.length ? `<ul class="credito-cargos">
      ${rows.sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || ''))).map((r) => `<li>
        <span class="credito-cargo-fecha">${escapeHtml(r.fecha ? creditFechaCargo(r.fecha) : 'Sin fecha')}</span>
        <span class="credito-cargo-desc">${escapeHtml(r.descripcion_original)}<small>${escapeHtml(r.grupo || SIN_GRUPO)}</small></span>
        <span class="credito-cargo-monto td-amount td-accent">${expenseAmountLabel(r)}</span>
      </li>`).join('')}</ul>` : '<div class="empty-state">Sin cargos con fecha en este resumen.</div>'}
    ${DATA.loadErrors.fijos ? '<p role="alert">Fijos no disponibles.</p>' : ''}
    ${fixedItems.length ? `<details class="credito-fijos"><summary>Fijos estimados${fixedMonth ? ` de ${escapeHtml(creditMonthName(`${fixedMonth}-01`))}` : ''} (${fixedItems.length}) · incluidos en el total</summary>
      <p class="form-help">Montos mensuales estimados, sin fecha real de cargo; se suman al resumen que cierra en ese mes.</p>
      <ul class="credito-cargos">${fixedItems.map(({ row, month }) => `<li>
        <span class="credito-cargo-fecha">${escapeHtml(month)}</span>
        <span class="credito-cargo-desc">${escapeHtml(row.nombre)} · fijo estimado</span>
        <span class="credito-cargo-monto td-amount">${fixedAmountLabel(row, month, personaFiltro)}</span>
      </li>`).join('')}</ul></details>` : ''}
    ${admin}`;
}

// Detalle de deuda: composición gasto a gasto del saldo pendiente actual
// (mismo universo que la card — atemporal, ver getDebtRows), con de dónde
// viene cada ítem (mes, quién pagó, % de reparto) y, si hay conexión en
// vivo, la posibilidad de saldarlo ahí mismo. Si DATA.gastos no cargó, no
// hay gastos individuales para desglosar (data/deuda_pendiente.json y
// DATA.deudaPendiente son un agregado, sin eso).
function renderDeudaDetail() {
  const inner = document.getElementById('deuda-detail-inner');
  const canWrite = liveMode && !writePending && !reloadPending && !reloadFailed;
  const off = canWrite ? '' : 'disabled';
  if (DATA.loadErrors.gastos) {
    inner.innerHTML = '<div class="section-error" role="alert">No se pudo cargar data/gastos.json — no se puede mostrar el detalle de la deuda.</div>';
    return;
  }
  const boton = (kind, id, texto, label) => `<button type="button" class="fijos-secondary table-action" data-write-action data-id="${escapeHtml(canonicalId(id))}" onclick="openForm('${kind}', this.dataset.id)" aria-label="${escapeHtml(label)}" ${off}>${texto}</button>`;
  const item = (titulo, monto, detalle, botones = '') => `<li class="deuda-item">
      <div class="deuda-fila"><span>${titulo}</span><span>${monto}</span></div>
      ${detalle ? `<div class="deuda-nota">${detalle}</div>` : ''}${botones ? `<div class="deuda-botones">${botones}</div>` : ''}</li>`;
  const grupo = (titulo, items) => items.length ? `<h4 class="deuda-titulo">${titulo}</h4><ul class="deuda-lista">${items.join('')}</ul>` : '';

  const rows = getDebtRows().sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const arrastres = DATA.arrastres || [];
  const anotadas = arrastres.filter((a) => a.tipo !== 'pago');
  const aCuenta = arrastres.filter((a) => a.tipo === 'pago' && !anotadas.some((d) => d.id === a.aplica_a));
  const net = DATA.deudaPendiente?.monto || 0;

  const deudas = anotadas.map((a) => {
    const { pagos, pesos, usd } = deudaQueda(a);
    const original = usd === null ? fmtPesos(a.monto) : fmtUSD(a.usd);
    const nota = a.nota || 'Resto de una compensación parcial';
    const pagosHtml = pagos.map((pago) => `<div class="deuda-pago"><span>${escapeHtml(pago.fecha)} · ${escapeHtml(pago.nota)}${usd !== null ? ` = ${fmtUSD(pago.usd)}` : ''}</span>${boton('debt-pago-delete', pago.id, 'Deshacer', `Deshacer: ${pago.nota}`)}</div>`).join('');
    return item(`${escapeHtml(nota)} <small>· ${escapeHtml(a.deudor)} debe</small>`,
      usd === null ? fmtPesos(pesos) : `${fmtUSD(usd)} <small>≈ ${fmtPesos(pesos)}</small>`,
      `${escapeHtml(a.fecha)}${pagos.length ? ` · eran ${original}` : ''}${pagosHtml}`,
      boton('debt-pago', a.id, 'Pagó una parte', `Registrar un pago de ${nota}`) + boton('debt-saldar', a.id, 'Saldar', `Saldar deuda: ${nota}`)
        + (pagos.length ? '' : boton('debt-delete', a.id, 'Eliminar', `Eliminar deuda: ${nota}`)));
  });
  const cuenta = aCuenta.map((a) => item(`${escapeHtml(a.acreedor)}: ${escapeHtml(a.nota)}`, `−${fmtPesos(a.monto)}`, escapeHtml(a.fecha),
    boton('debt-pago-delete', a.id, 'Deshacer', `Deshacer: ${a.nota}`)));
  const gastoItem = (r) => {
    const { pct1, pct2 } = getRowPct(r);
    const otro = r.pagado_por === P1 ? P2 : P1;
    const pct = otro === P1 ? pct1 : pct2;
    const nombre = r.descripcion_original || r.subcategoria || r.categoria;
    return item(escapeHtml(nombre), `${otro} debe ${fmtPesos((Number(r.monto) || 0) * pct / 100)}`,
      `${escapeHtml(r.fecha || '—')} · pagó ${escapeHtml(r.pagado_por)} ${fmtPesos(Number(r.monto) || 0)} · ${Math.round(pct * 10) / 10}% ${otro}`,
      boton('expense-saldar', r.id, 'Saldar', `Saldar gasto ${nombre} del ${r.fecha}`));
  };
  const gastos = rows.filter((r) => !esCuotaFutura(r)).map(gastoItem);
  const futuras = rows.filter(esCuotaFutura).reverse().map(gastoItem);
  // Un pago que terminó de saldar una deuda ya no está pendiente: se lista aparte para poder deshacerlo.
  const cerrados = (DATA.pagosCerrados || []).filter((a) => !arrastres.some((x) => x.pago_id === a.pago_id))
    .map((a) => item(`${escapeHtml(a.acreedor)}: ${escapeHtml(a.nota)}`, '', escapeHtml(a.fecha), boton('debt-pago-delete', a.id, 'Deshacer', `Deshacer: ${a.nota}`)));
  const hay = rows.length + arrastres.length > 0;
  const dolar = DATA.dolar && anotadas.some((a) => a.usd !== null) ? `<p class="form-help">Las deudas en dólares siguen al oficial. ${dolarTexto(DATA.dolar)}</p>` : '';
  inner.innerHTML = `
    ${deudaDesgloseHtml()}
    <div class="fijos-actions">
      <button type="button" class="btn-print" data-write-action onclick="openForm('debt-pago')" ${off}>Registrar un pago</button>
      <button type="button" class="fijos-secondary" data-write-action onclick="openForm('debt')" ${off}>Anotar una deuda</button>
      ${net ? `<button type="button" class="fijos-secondary" data-write-action onclick="openForm('expense-saldar-todas')" ${off}>Saldar gastos y deudas (${fmtPesos(arranqueDebtPesos(net))})</button>` : ''}
    </div>
    ${canWrite ? '' : '<p class="form-help">Los cambios requieren conexión en vivo.</p>'}
    ${dolar}
    ${grupo('Deudas anotadas', deudas)}${grupo('Pagos a cuenta', cuenta)}${grupo('Pagos que terminaron de saldar una deuda', cerrados)}${grupo(`Gastos sin saldar (${gastos.length})`, gastos)}${grupo(`Cuotas de los próximos meses (${futuras.length})`, futuras)}
    ${hay ? '<p class="form-help">Los fijos no se saldan acá, sino al cerrar su mes.</p>' : '<div class="empty-state">Sin gastos ni deudas anotadas pendientes.</div>'}`;
}

// ── VISTA INGRESOS ───────────────────────────────────────────────────────

function renderIngresosView() {
  const rows = filterIngresosPeriod(period.from, period.to);
  const selectedRows = incomePersonaFiltro === 'all' ? rows
    : rows.filter((row) => row.persona === (incomePersonaFiltro === 'jd' ? P1 : P2));
  const total = sum(rows, 'monto');
  const totalP1 = sum(rows.filter((r) => r.persona === P1), 'monto');
  const totalP2 = sum(rows.filter((r) => r.persona === P2), 'monto');

  document.getElementById('inc-total').textContent = fmtARS(total);
  document.getElementById('inc-p1').textContent = fmtARS(totalP1);
  document.getElementById('inc-p2').textContent = fmtARS(totalP2);

  const entry = getMonthProportion(period.refMonth);
  if (entry && Number.isFinite(entry.proporcion_jd) && Number.isFinite(entry.proporcion_pinki)) {
    document.getElementById('inc-proporcion').textContent =
      `${P1} ${entry.proporcion_jd.toFixed(0)}% · ${P2} ${entry.proporcion_pinki.toFixed(0)}%`;
    document.getElementById('inc-proporcion-source').textContent = mesLabel(entry.mes);
  } else {
    document.getElementById('inc-proporcion').textContent = 'No disponible';
    document.getElementById('inc-proporcion-source').textContent = 'La API no informó porcentajes verificables.';
  }

  renderIncomeLines();

  const sorted = [...selectedRows].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  document.getElementById('tabla-ingresos-body').innerHTML = sorted.length ? sorted.map((r) => `
    <tr>
      <td data-label="Fecha" class="td-muted">${escapeHtml(r.fecha || '—')}</td>
      <td data-label="Categoría"><span class="pill">${escapeHtml(r.categoria)}</span></td>
      <td data-label="Descripción">${escapeHtml(r.descripcion_original)}</td>
      <td data-label="Persona"><span class="pill ${pillClassFor(r.persona)}">${escapeHtml(r.persona)}</span></td>
      <td data-label="Monto" class="td-amount td-accent">${fmtARS(r.monto)}</td>
      <td data-label="Acción">
        <button type="button" class="fijos-secondary table-action" data-write-action data-id="${escapeHtml(canonicalId(r.id))}" onclick="openForm('income-edit', this.dataset.id)" aria-label="Editar ingreso ${escapeHtml(canonicalId(r.id))} de ${escapeHtml(r.persona)}" ${!liveMode || writePending || reloadPending || reloadFailed ? 'disabled' : ''}>Editar</button>
        <button type="button" class="fijos-secondary table-action" data-write-action data-id="${escapeHtml(canonicalId(r.id))}" onclick="openForm('income-delete', this.dataset.id)" aria-label="Dar de baja ingreso ${escapeHtml(canonicalId(r.id))} de ${escapeHtml(r.persona)}" ${!liveMode || writePending || reloadPending || reloadFailed ? 'disabled' : ''}>Dar de baja</button>
      </td>
    </tr>`).join('') : '';
}

function renderIncomeLines() {
  destroyChart('inc-lines');
  if (document.getElementById('inc-lines-body').hidden) return;
  const months = getMonthsInPeriod(period.from, period.to);
  const rows = filterIngresosPeriod(period.from, period.to);
  const dataP1 = months.map((m) => sum(rows.filter((r) => (r.fecha || '').slice(0, 7) === m && r.persona === P1), 'monto'));
  const dataP2 = months.map((m) => sum(rows.filter((r) => (r.fecha || '').slice(0, 7) === m && r.persona === P2), 'monto'));
  document.getElementById('inc-lines-range-note').textContent = `${months.length} mes${months.length === 1 ? '' : 'es'} del período seleccionado`;

  const showP1 = incomePersonaFiltro === 'all' || incomePersonaFiltro === 'jd';
  const showP2 = incomePersonaFiltro === 'all' || incomePersonaFiltro === 'pinki';
  renderChartData(document.getElementById('chart-inc-lines'), 'Evolución mensual de ingresos',
    `Período: ${period.from} a ${period.to}. Persona: ${incomePersonaFiltro === 'all' ? 'Ambos' : incomePersonaFiltro === 'jd' ? P1 : P2}.`,
    ['Mes', ...(showP1 ? [P1] : []), ...(showP2 ? [P2] : [])],
    months.map((month, i) => [month, ...(showP1 ? [fmtARS(dataP1[i])] : []), ...(showP2 ? [fmtARS(dataP2[i])] : [])]));

  renderChart('inc-lines', document.getElementById('chart-inc-lines'), {
    type: 'line',
    data: {
      labels: months.map(shortMonth),
      datasets: [
        { label: P1, data: dataP1, borderColor: '#c97d55', backgroundColor: 'transparent', borderWidth: 2, tension: 0.3, pointRadius: 4, pointBackgroundColor: '#c97d55' },
        { label: P2, data: dataP2, borderColor: '#d1a13f', backgroundColor: 'transparent', borderWidth: 2, tension: 0.3, pointRadius: 4, pointBackgroundColor: '#d1a13f' },
      ].filter((dataset) => incomePersonaFiltro === 'all' || dataset.label === (incomePersonaFiltro === 'jd' ? P1 : P2)),
    },
    options: {
      scales: {
        x: { ticks: { color: INK, font: FONT }, grid: { display: false } },
        y: { ticks: { color: INK, font: FONT, callback: (v) => fmtARSCompact(v) }, grid: { color: LINE } },
      },
      plugins: { legend: { position: 'bottom', labels: { color: INK, font: FONT, boxWidth: 12 } } },
    },
  });
}

// ── VISTA SUPERMERCADO ───────────────────────────────────────────────────

let supermercadoData = null;
let supermercadoLoadPromise = null;
let supermercadoLoadRevision = 0;
let supermercadoLoadPromiseRevision = 0;
let supermercadoWriteAvailable = false;
let supermercadoMutationPending = false;
let supermercadoStockQueuePromise = null;
let supermercadoStockTransaction = false;
let supermercadoDeferredRefresh = false;
const supermercadoStockQueue = [];
const supermercadoStockQueued = new Set();
let superHistoryProductId = null;
let superHistoryCursor = null;
let superHistoryRows = [];
let superHistoryRevision = 0;
let superHistoryOrigin = null;
let superHistoryPagePending = false;
const superStockDrafts = new Map();
// Rediseño UX 2026-12 (lab/super-ux): tres modos sobre el mismo stock.
// Comprar = lista para tildar en el súper (los tildes viven en este celular
// hasta «Guardar compra», que manda un único lote idempotente); Revisar =
// recuento en casa con autosave por producto; Catálogo = altas y ediciones.
const SUPER_MODES = ['comprar', 'revisar', 'catalogo'];
const SUPER_COMPRA_KEY = 'life.supermercado.compra.v1';
let superMode = 'comprar';
let superModeChosen = false;
let superFilter = 'todos';
const superFilterKeep = new Set();
let superCompraMemory = { items: {}, pending: null };
let superSheetProductId = null;
let superSheetOrigin = null;
let superBulkRows = [];
const superNumber = (value) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 6 }).format(value);
const superQuantity = (value, unit) => `${superNumber(value)} ${unit}`;
const superOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

function superStatus(message, error = false) {
  const node = document.getElementById('supermercado-status');
  node.textContent = message;
  node.classList.toggle('super-error', error);
  // Con un diálogo modal abierto la línea de estado queda tapada: los errores
  // se repiten dentro del formulario de producto.
  const editor = document.getElementById('supermercado-product-editor');
  const hint = document.getElementById('super-product-duplicate');
  if (error && editor?.open && hint) hint.textContent = message;
}
function setSuperWriteAvailable(available) {
  supermercadoWriteAvailable = available;
  document.getElementById('supermercado-availability').textContent = available
    ? (supermercadoMutationPending ? 'Supermercado en vivo · guardando cambios.' : 'Supermercado en vivo · escrituras disponibles.')
    : 'Supermercado en solo lectura/no disponible · esperando una lectura verificada de la API.';
  document.querySelectorAll('[data-super-write]').forEach(control => { control.disabled = !available || supermercadoMutationPending; });
  refreshSuperStockStepButtons();
  updateSuperCompraBar();
}
function requireSuperWrite() {
  if (supermercadoMutationPending) { superStatus('Esperá a que termine el guardado.', true); return false; }
  if (supermercadoStockQueuePromise) { superStatus('Esperá a que termine el guardado de stock. El formulario conserva tus datos.', true); return false; }
  if (supermercadoWriteAvailable && supermercadoData && superOnline()) return true;
  superStatus('Supermercado en solo lectura/no disponible. Esperá la conexión y una lectura verificada.', true);
  return false;
}
function validSuperSnapshot(data) {
  const global = data?.resumen?.global;
  const counts = ['productos', 'a_reponer', 'vacios', 'reponer', 'ok', 'porcentaje_vacio', 'porcentaje_lleno'];
  const positiveId = value => Number.isSafeInteger(value) && value > 0;
  const validCategoryId = value => value === null || positiveId(value);
  const closeNumber = (actual, expected, scale = 1) =>
    Math.abs(actual - expected) <= Math.min(4e-7, Math.max(1e-10, 4 * Number.EPSILON * scale));
  const expectedCounts = rows => {
    const total = rows.length;
    const vacios = rows.filter(row => row.stock_actual <= 0).length;
    return { productos: total, a_reponer: rows.filter(row => row.stock_deseado > row.stock_actual).length,
      vacios, reponer: rows.filter(row => row.stock_actual > 0 && row.stock_actual < row.stock_deseado).length,
      ok: rows.filter(row => row.stock_actual > 0 && row.stock_actual >= row.stock_deseado).length,
      porcentaje_vacio: total ? 100 * vacios / total : 0,
      porcentaje_lleno: total ? 100 * (total - vacios) / total : 0 };
  };
  const matchesCounts = (row, expected) => counts.every(key =>
    key.startsWith('porcentaje_') ? closeNumber(row[key], expected[key]) : row[key] === expected[key]);
  const validCounts = row => row && counts.every(key => typeof row[key] === 'number' && Number.isFinite(row[key])) &&
    ['productos', 'a_reponer', 'vacios', 'reponer', 'ok'].every(key => Number.isSafeInteger(row[key]) && row[key] >= 0) &&
    ['porcentaje_vacio', 'porcentaje_lleno'].every(key => row[key] >= 0 && row[key] <= 100) &&
    row.a_reponer <= row.productos && row.vacios + row.reponer + row.ok === row.productos;
  if (!Array.isArray(data?.categorias) || !Array.isArray(data?.productos) ||
      !Array.isArray(data?.resumen?.categorias) || !validCounts(global)) return false;
  const categories = new Map();
  for (const row of data.categorias) {
    if (!positiveId(row?.id) || categories.has(row.id) || typeof row.nombre !== 'string' || !row.nombre.trim() ||
        !Number.isSafeInteger(row.orden) || row.orden < 0) return false;
    categories.set(row.id, row);
  }
  const summary = new Map();
  for (const row of data.resumen.categorias) {
    if (!row || !Object.prototype.hasOwnProperty.call(row, 'id') || !validCategoryId(row.id) || summary.has(row.id) ||
        typeof row.nombre !== 'string' || !validCounts(row)) return false;
    if (row.id === null) {
      if (row.nombre !== 'Sin categoría' || row.orden !== null) return false;
    } else if (!categories.has(row.id) || row.nombre !== categories.get(row.id).nombre || row.orden !== categories.get(row.id).orden) return false;
    summary.set(row.id, row);
  }
  if (summary.size !== categories.size + 1 || !summary.has(null) || global.productos !== data.productos.length) return false;
  const productIds = new Set();
  const groups = new Map([...summary.keys()].map(id => [id, []]));
  for (const row of data.productos) {
    if (!positiveId(row?.id) || productIds.has(row.id) || !Object.prototype.hasOwnProperty.call(row, 'categoria_id') ||
        !validCategoryId(row.categoria_id) || !summary.has(row.categoria_id) ||
        typeof row.producto !== 'string' || !row.producto.trim() || typeof row.unidad !== 'string' || !row.unidad.trim() ||
        !['Vacío', 'Reponer', 'OK'].includes(row.estado) || !positiveId(row.version) ||
        !['stock_actual', 'stock_deseado', 'a_comprar'].every(key => typeof row[key] === 'number' && Number.isFinite(row[key]) && row[key] >= 0 && row[key] <= 1000000000) ||
        typeof row.porcentaje_faltante !== 'number' || !Number.isFinite(row.porcentaje_faltante) ||
        row.porcentaje_faltante < 0 || row.porcentaje_faltante > 100) return false;
    const missing = Math.max(0, row.stock_deseado - row.stock_actual);
    const expectedState = row.stock_actual <= 0 ? 'Vacío' : row.stock_actual < row.stock_deseado ? 'Reponer' : 'OK';
    const expectedPercent = row.stock_deseado > 0 ? missing / row.stock_deseado * 100 : 0;
    if (!closeNumber(row.a_comprar, missing, Math.max(1, row.stock_actual, row.stock_deseado)) ||
        !closeNumber(row.porcentaje_faltante, expectedPercent) || row.estado !== expectedState) return false;
    productIds.add(row.id);
    groups.get(row.categoria_id).push(row);
  }
  return matchesCounts(global, expectedCounts(data.productos)) &&
    [...summary].every(([id, row]) => matchesCounts(row, expectedCounts(groups.get(id))));
}
async function superRequest(method, path, payload) {
  const response = await fetch(path, { method, credentials: 'same-origin',
    ...(payload === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }) });
  let body;
  try { body = await response.json(); } catch (error) { if (response.ok) throw error; }
  if (!response.ok) {
    const error = new Error(body?.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}
function reconcileSuperDrafts(data) {
  for (const [id, draft] of superStockDrafts) {
    const row = data.productos.find(item => item.id === id);
    if (!row) {
      clearTimeout(draft.timer);
      draft.timer = null;
      if (!draft.dirty && !draft.saving && !draft.conflict) superStockDrafts.delete(id);
      else { draft.conflict = true; draft.server = null; }
      continue;
    }
    if (draft.conflict) { draft.server = row; continue; }
    if (draft.dirty && !draft.saving && row.version !== draft.version) {
      draft.conflict = true;
      draft.server = row;
      clearTimeout(draft.timer);
      draft.timer = null;
    } else if (!draft.dirty && !draft.saving) {
      clearTimeout(draft.timer);
      draft.timer = null;
      if (draft.version !== row.version || Number(draft.value) !== row.stock_actual) draft.unchanged = false;
      draft.value = String(row.stock_actual);
      draft.version = row.version;
      draft.server = row;
    }
  }
}
function loadSupermercado() {
  const revision = ++supermercadoLoadRevision;
  if (!superOnline()) {
    setSuperWriteAvailable(false);
    superStatus('Sin conexión. Stock conservado en pantalla; no actualizado.', true);
    return Promise.resolve(false);
  }
  superStatus('Comprobando stock…');
  const promise = (async () => {
    try {
      const data = await fetchJSON('/api/supermercado');
      if (!validSuperSnapshot(data)) throw new Error('Respuesta de stock inválida');
      if (revision !== supermercadoLoadRevision) return false;
      reconcileSuperDrafts(data);
      supermercadoData = data;
      renderSupermercadoList();
      setSuperWriteAvailable(true);
      superStatus('Stock verificado con la API.');
      return true;
    } catch (error) {
      if (revision !== supermercadoLoadRevision) return false;
      setSuperWriteAvailable(false);
      if (!supermercadoData) document.getElementById('supermercado-content').textContent = 'No se pudo cargar el stock. Se reintentará al abrir la pestaña o recuperar la conexión.';
      superStatus(`No se pudo verificar el stock: ${error.message}`, true);
      return false;
    }
  })();
  supermercadoLoadPromise = promise;
  supermercadoLoadPromiseRevision = revision;
  promise.then(() => { if (supermercadoLoadPromise === promise) supermercadoLoadPromise = null; });
  return promise;
}
function ensureComprasLoaded(force = false) {
  if (supermercadoStockTransaction || supermercadoMutationPending) {
    if (supermercadoLoadPromise && supermercadoLoadPromiseRevision === supermercadoLoadRevision) return supermercadoLoadPromise;
    supermercadoDeferredRefresh = true;
    return Promise.resolve(false);
  }
  if (supermercadoLoadPromise) return supermercadoLoadPromiseRevision === supermercadoLoadRevision
    ? supermercadoLoadPromise : loadSupermercado();
  if (supermercadoData && supermercadoWriteAvailable && !force) return Promise.resolve(true);
  return loadSupermercado();
}
function superCoverage(row) {
  if (row.stock_deseado === 0) return { percent: null, text: row.stock_actual > 0 ? `Deseado 0 · hay ${superQuantity(row.stock_actual, row.unidad)}; excedente` : 'Deseado 0 · sin faltante' };
  const percent = Math.min(100, Math.max(0, row.stock_actual / row.stock_deseado * 100));
  const detail = row.a_comprar > 0 ? `Faltan ${superQuantity(row.a_comprar, row.unidad)}` : row.stock_actual > row.stock_deseado ? `Excedente ${superQuantity(row.stock_actual - row.stock_deseado, row.unidad)}` : 'Objetivo alcanzado';
  return { percent, text: `${superNumber(Math.round(percent))}% de cobertura · ${detail}` };
}
function superStockStatus(id) {
  const draft = superStockDrafts.get(id);
  if (!draft) return '';
  const row = supermercadoData?.productos.find(item => item.id === id);
  if (draft.conflict) return `<span class="super-save-error">${draft.conflictMessage ? escapeHtml(draft.conflictMessage) + ' ' : ''}Conflicto: servidor ${draft.server ? escapeHtml(superQuantity(draft.server.stock_actual, draft.server.unidad)) : 'sin lectura actual disponible'}. Tu borrador: ${escapeHtml(draft.value)}.</span> <button type="button" onclick="retrySuperStock(${id})">Reintentar con datos actualizados</button> <button type="button" onclick="discardSuperStock(${id})">Descartar borrador</button>`;
  if (draft.saving) return '<span class="super-save-pending">Guardando…</span>';
  if (draft.error) return `<span class="super-save-error">${escapeHtml(draft.error)}</span> <button type="button" onclick="retrySuperStock(${id})">Reintentar</button>`;
  if (draft.dirty) return '<span class="super-save-pending">● Sin guardar</span>';
  if (draft.unchanged) return '';
  return `<span class="super-save-ok">✓ Guardado: ${escapeHtml(superQuantity(row?.stock_actual ?? draft.value, row?.unidad || ''))}</span>`;
}
function updateSuperStockStatus(id) {
  const target = document.getElementById(`super-stock-status-${id}`);
  const status = superStockStatus(id);
  if (target && target.innerHTML !== status) target.innerHTML = status;
}
function reconcileSupermercadoContent(content, markup) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  for (const node of [...content.childNodes]) if (node.nodeType === 3) node.remove();
  const currentSections = new Map([...content.querySelectorAll('.super-group')].map(node => [node.dataset.superCategoryId, node]));
  const currentArticles = new Map([...content.querySelectorAll('.super-item')].map(node => [node.dataset.superProductId, node]));
  const currentOrphans = new Map([...content.querySelectorAll('.super-orphan')].map(node => [node.dataset.superOrphanId, node]));
  const desiredNodes = [...template.content.children];
  const desiredGroups = [];
  const active = document.activeElement;
  const caret = active?.selectionStart;

  for (const desiredSection of desiredNodes) {
    if (desiredSection.classList.contains('super-orphan')) {
      const orphan = currentOrphans.get(desiredSection.dataset.superOrphanId);
      if (orphan) {
        if (orphan.innerHTML !== desiredSection.innerHTML) orphan.innerHTML = desiredSection.innerHTML;
        desiredNodes[desiredNodes.indexOf(desiredSection)] = orphan;
      }
      continue;
    }
    if (!desiredSection.classList.contains('super-group')) continue;
    const section = currentSections.get(desiredSection.dataset.superCategoryId) || desiredSection;
    const header = section.querySelector('.super-group-head');
    const nextHeader = desiredSection.querySelector('.super-group-head');
    if (header !== nextHeader && header.innerHTML !== nextHeader.innerHTML) header.innerHTML = nextHeader.innerHTML;
    const items = section.querySelector('.super-group-items');
    const wanted = [...desiredSection.querySelectorAll('.super-item')];
    const ids = new Set();
    wanted.forEach((desiredArticle, index) => {
      const id = desiredArticle.dataset.superProductId;
      ids.add(id);
      const article = currentArticles.get(id) || desiredArticle;
      if (article !== desiredArticle) {
        if (desiredArticle.parentNode === items) desiredArticle.remove();
        const main = article.querySelector('.super-item-main');
        const nextMain = desiredArticle.querySelector('.super-item-main');
        if (main.innerHTML !== nextMain.innerHTML) main.innerHTML = nextMain.innerHTML;
        const label = article.querySelector('.super-stock-control label');
        const nextLabel = desiredArticle.querySelector('.super-stock-control label');
        if (label.innerHTML !== nextLabel.innerHTML) label.innerHTML = nextLabel.innerHTML;
        const stepButtons = article.querySelectorAll('[data-super-step]');
        const nextStepButtons = desiredArticle.querySelectorAll('[data-super-step]');
        stepButtons.forEach((button, stepIndex) => {
          const nextLabelText = nextStepButtons[stepIndex]?.getAttribute('aria-label');
          if (nextLabelText && button.getAttribute('aria-label') !== nextLabelText) button.setAttribute('aria-label', nextLabelText);
        });
        const input = article.querySelector('input');
        const draft = superStockDrafts.get(Number(id));
        if (!draft?.dirty && !draft?.saving && input.value !== desiredArticle.querySelector('input').value) {
          input.value = desiredArticle.querySelector('input').value;
        }
        updateSuperStockStatus(Number(id));
      }
      if (items.children[index] !== article) items.insertBefore(article, items.children[index] || null);
    });
    desiredGroups.push({ section, items, ids });
    const index = desiredNodes.indexOf(desiredSection);
    desiredNodes[index] = section;
  }

  for (const { items, ids } of desiredGroups) {
    for (const article of [...items.children]) {
      if (!ids.has(article.dataset.superProductId)) article.remove();
    }
  }
  desiredNodes.forEach((node, index) => {
    if (content.children[index] !== node) content.insertBefore(node, content.children[index] || null);
  });
  for (const node of [...content.children].slice(desiredNodes.length)) node.remove();
  if (active?.isConnected && document.activeElement !== active) {
    active.focus({ preventScroll: true });
    if (caret !== null && caret !== undefined && active.setSelectionRange) {
      try { active.setSelectionRange(caret, caret); } catch (_) { /* Number inputs do not expose a text selection. */ }
    }
  }
}
function superNormalizeName(value) {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-AR').replace(/\s+/g, ' ').trim();
}
function superCategoryName(id) {
  if (id === null || id === undefined) return 'Sin categoría';
  return supermercadoData?.categorias.find(cat => cat.id === id)?.nombre || 'Sin categoría';
}
function superMatchesQuery(row) {
  const query = superNormalizeName(document.getElementById('supermercado-search').value || '');
  return !query || superNormalizeName(row.producto).includes(query);
}
function superSortedGroups(rows, { emptyFirst = false } = {}) {
  const ids = [...new Set(rows.map(row => row.categoria_id ?? null))];
  const named = ids.filter(id => id !== null).map(id => ({ id, nombre: superCategoryName(id) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es-AR'));
  const none = ids.includes(null) ? [{ id: null, nombre: 'Sin categoría' }] : [];
  return emptyFirst ? [...none, ...named] : [...named, ...none];
}
function superIndexMarkup(groups, prefix) {
  if (groups.length < 2) return '';
  return `<p class="super-index-title">Categorías</p><ul>${groups.map(group => `<li><a href="#${prefix}-${group.id ?? 'none'}" onclick="return jumpSuperGroup('${prefix}-${group.id ?? 'none'}')">${escapeHtml(group.nombre)}<span>${escapeHtml(group.detail)}</span></a></li>`).join('')}</ul>`;
}
function jumpSuperGroup(id) {
  document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  return false;
}
function superFilterMarkup(global) {
  const chips = [['todos', `Todos ${global.productos}`], ['faltan', `Faltan ${global.a_reponer}`], ['vacios', `Vacíos ${global.vacios}`]];
  return chips.map(([key, label]) => `<button type="button" class="super-filter${superFilter === key ? ' active' : ''}" aria-pressed="${superFilter === key}" onclick="setSuperFilter('${key}')">${label}</button>`).join('');
}
function superFilterAccepts(row) {
  if (superFilter === 'todos' || superFilterKeep.has(row.id) || superStockDrafts.get(row.id)?.dirty || superStockDrafts.get(row.id)?.conflict) return true;
  if (superFilter === 'faltan') return row.a_comprar > 0;
  if (superFilter === 'vacios') return row.estado === 'Vacío';
  return true;
}
function setSuperFilter(key) {
  superFilter = ['todos', 'faltan', 'vacios'].includes(key) ? key : 'todos';
  superFilterKeep.clear();
  renderSupermercadoList();
}
function superItemMeta(row) {
  const state = row.estado === 'Vacío' ? '<b class="super-state super-state-empty">Vacío</b>' : row.estado === 'Reponer' ? '<b class="super-state super-state-low">Reponer</b>' : '<b class="super-state super-state-ok">OK</b>';
  const amount = row.stock_deseado > 0 ? `Hay ${escapeHtml(superNumber(row.stock_actual))} de ${escapeHtml(superQuantity(row.stock_deseado, row.unidad))}`
    : `Hay ${escapeHtml(superQuantity(row.stock_actual, row.unidad))} · sin deseado`;
  return `<span class="super-item-meta">${amount} · ${state}</span>`;
}
function renderSupermercadoList() {
  if (!supermercadoData) return;
  const { categorias, productos, resumen } = supermercadoData;
  const global = resumen.global;
  if (!superModeChosen) {
    superModeChosen = true;
    superMode = global.a_reponer > 0 || Object.keys(superCompraState().items).length ? 'comprar' : 'revisar';
  }
  document.getElementById('supermercado-summary').textContent = `${global.productos} productos · ${global.a_reponer} a comprar · ${global.vacios} vacíos · ${global.reponer} reponer · ${global.ok} OK`;
  const alpha = (a, b) => a.nombre.localeCompare(b.nombre, 'es-AR');
  const categoriasAlpha = [...categorias].sort(alpha);
  const categoriesMarkup = categoriasAlpha.length ? categoriasAlpha.map(cat => `
    <div class="super-category"><span>${escapeHtml(cat.nombre)}</span>
    <button type="button" data-super-write onclick="editSuperCategory(${cat.id})" aria-label="Editar categoría ${escapeHtml(cat.nombre)}">Renombrar</button>
    <button type="button" data-super-write onclick="deleteSuperCategory(${cat.id})" aria-label="Dar de baja categoría ${escapeHtml(cat.nombre)}">Dar de baja</button></div>`).join('') : '<p class="empty-state">Todavía no hay categorías.</p>';
  const categoryList = document.getElementById('supermercado-categories');
  if (categoryList.innerHTML !== categoriesMarkup) categoryList.innerHTML = categoriesMarkup;
  const select = document.getElementById('supermercado-category-select');
  const previous = select.value;
  const optionsMarkup = '<option value="">Sin categoría</option>' + categoriasAlpha.map(cat => `<option value="${cat.id}">${escapeHtml(cat.nombre)}</option>`).join('');
  if (select.innerHTML !== optionsMarkup) { select.innerHTML = optionsMarkup; select.value = previous; }
  const bulkSelect = document.getElementById('super-bulk-category');
  if (bulkSelect && bulkSelect.innerHTML !== optionsMarkup) { const keep = bulkSelect.value; bulkSelect.innerHTML = optionsMarkup; bulkSelect.value = keep || ''; }
  const units = document.getElementById('supermercado-unidades');
  if (units) {
    const counts = new Map();
    for (const row of productos) counts.set(row.unidad, (counts.get(row.unidad) || 0) + 1);
    const unitsMarkup = [...counts].sort((a, b) => b[1] - a[1]).map(([unit]) => `<option value="${escapeHtml(unit)}"></option>`).join('');
    if (units.innerHTML !== unitsMarkup) units.innerHTML = unitsMarkup;
  }
  const filters = document.getElementById('supermercado-filters');
  const filtersMarkup = superMode === 'revisar' ? superFilterMarkup(global) : '';
  if (filters.innerHTML !== filtersMarkup) filters.innerHTML = filtersMarkup;
  renderSuperModes();
  renderSuperCompras();
  renderSuperCatalogo();
  const shown = productos.filter(row => superMatchesQuery(row) && superFilterAccepts(row));
  const content = document.getElementById('supermercado-content');
  const index = document.getElementById('super-index-revisar');
  const orphanDrafts = [...superStockDrafts].filter(([id, draft]) => draft.dirty && !productos.some(row => row.id === id)).map(([id, draft]) => `<p class="super-orphan" data-super-orphan-id="${id}">El producto #${id} ya no está disponible. Borrador conservado: ${escapeHtml(draft.value)}. <button type="button" onclick="discardSuperStock(${id})">Descartar borrador</button></p>`).join('');
  if (!productos.length) { if (index) index.innerHTML = ''; content.innerHTML = orphanDrafts + '<p class="empty-state">No hay productos. Andá a «Catálogo» y tocá «+ Producto» o «+ Varios de una» para cargar los primeros.</p>'; return; }
  if (!shown.length) { if (index) index.innerHTML = ''; content.innerHTML = orphanDrafts + `<p class="empty-state">${superFilter === 'todos' ? 'No hay productos que coincidan.' : superFilter === 'faltan' ? 'No falta nada 🎉' : 'No hay productos vacíos.'}</p>`; return; }
  const groups = superSortedGroups(shown);
  if (index) {
    const indexMarkup = superIndexMarkup(groups.map(group => {
      const rows = productos.filter(row => (row.categoria_id ?? null) === group.id);
      return { ...group, detail: `${rows.filter(row => row.a_comprar > 0).length}/${rows.length}` };
    }), 'super-group');
    if (index.innerHTML !== indexMarkup) index.innerHTML = indexMarkup;
  }
  const markup = orphanDrafts + groups.map(cat => {
    const rows = shown.filter(row => (row.categoria_id ?? null) === cat.id);
    const all = productos.filter(row => (row.categoria_id ?? null) === cat.id);
    return `<section class="super-group" data-super-category-id="${cat.id ?? 'none'}" aria-labelledby="super-group-${cat.id ?? 'none'}"><header class="super-group-head"><h4 id="super-group-${cat.id ?? 'none'}">${escapeHtml(cat.nombre)}</h4><span>${all.filter(row => row.a_comprar > 0).length} de ${all.length} a comprar</span></header>
      <div class="super-group-items">${rows.map(row => {
        const draft = superStockDrafts.get(row.id);
        return `<article class="super-item" data-super-product-id="${row.id}"><div class="super-item-main"><button type="button" class="super-item-name" id="super-menu-button-${row.id}" onclick="openSuperProductSheet(${row.id}, this)" aria-label="Opciones de ${escapeHtml(row.producto)}">${escapeHtml(row.producto)}</button>${superItemMeta(row)}</div><div class="super-stock-control"><label class="sr-only" for="super-stock-${row.id}">Stock actual de ${escapeHtml(row.producto)} (${escapeHtml(row.unidad)})</label><div class="super-step-row"><button type="button" class="super-step" data-super-write data-super-step="-1" data-super-stock-target="super-stock-${row.id}" aria-label="Restar 1 al stock actual de ${escapeHtml(row.producto)}" onclick="handleSuperStockStep(${row.id}, -1)">−</button><input type="number" inputmode="decimal" data-super-write min="0" max="1000000000" step="any" value="${escapeHtml(draft?.value ?? row.stock_actual)}" id="super-stock-${row.id}" aria-describedby="super-stock-status-${row.id}" oninput="handleSuperStockInput(event, ${row.id})" onblur="handleSuperStockBlur(${row.id}, event)" onkeydown="handleSuperStockKeydown(event, ${row.id})" ${supermercadoWriteAvailable && !supermercadoMutationPending ? '' : 'disabled'}><button type="button" class="super-step" data-super-write data-super-step="1" data-super-stock-target="super-stock-${row.id}" aria-label="Sumar 1 al stock actual de ${escapeHtml(row.producto)}" onclick="handleSuperStockStep(${row.id}, 1)">+</button></div><div id="super-stock-status-${row.id}" class="super-stock-status" role="status" aria-live="polite">${superStockStatus(row.id)}</div></div></article>`;
      }).join('')}</div></section>`;
  }).join('');
  if (document.createElement && content.querySelectorAll) reconcileSupermercadoContent(content, markup);
  else content.innerHTML = markup;
  setSuperWriteAvailable(supermercadoWriteAvailable);
}
function renderSuperModes() {
  const global = supermercadoData?.resumen?.global;
  for (const mode of SUPER_MODES) {
    const panel = document.getElementById(`super-panel-${mode}`);
    if (panel) panel.hidden = superMode !== mode;
  }
  document.querySelectorAll('[data-super-mode]').forEach(button => {
    if (!button?.dataset?.superMode) return;
    const active = button.dataset.superMode === superMode;
    button.classList?.toggle('active', active);
    button.setAttribute?.('aria-pressed', String(active));
  });
  const count = document.getElementById('super-mode-count-comprar');
  if (count) count.textContent = global ? String(global.a_reponer) : '';
  const view = document.getElementById('view-supermercado');
  if (view?.dataset) view.dataset.superMode = superMode;
}
function setSuperMode(mode) {
  if (!SUPER_MODES.includes(mode)) return;
  superModeChosen = true;
  superMode = mode;
  superFilterKeep.clear();
  if (supermercadoData) renderSupermercadoList();
  else renderSuperModes();
}

// ── Comprar: tildes locales + lote ──
function superStorage() {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch (_) { return null; }
}
function superCompraState() {
  const storage = superStorage();
  if (!storage) return superCompraMemory;
  try {
    const parsed = JSON.parse(storage.getItem(SUPER_COMPRA_KEY) || 'null');
    if (parsed && typeof parsed.items === 'object' && parsed.items) return { items: parsed.items, pending: parsed.pending || null };
  } catch (_) { /* estado corrupto: se descarta */ }
  return { items: {}, pending: null };
}
function saveSuperCompraState(state) {
  superCompraMemory = state;
  const storage = superStorage();
  try { storage?.setItem(SUPER_COMPRA_KEY, JSON.stringify(state)); } catch (_) { /* sin almacenamiento: queda en memoria */ }
}
function superCompraRows() {
  if (!supermercadoData) return [];
  const ticks = superCompraState().items;
  return supermercadoData.productos.filter(row => row.a_comprar > 0 || Object.prototype.hasOwnProperty.call(ticks, row.id));
}
function updateSuperCompraBar() {
  const save = document.getElementById('super-compra-save');
  const count = document.getElementById('super-compra-count');
  if (!save || !count) return;
  const state = superCompraState();
  const ticked = Object.keys(state.items).length;
  const total = superCompraRows().length;
  const offline = !supermercadoWriteAvailable && (ticked || state.pending);
  count.textContent = offline ? 'Sin señal: los tildes quedan guardados en este celular.'
    : state.pending ? `Compra sin confirmar (${state.pending.items.length}).`
    : ticked ? `${ticked} de ${total} en el carrito` : 'Tildá lo que metés al carrito.';
  save.textContent = state.pending ? 'Reintentar guardado' : ticked ? `Guardar compra (${ticked})` : 'Guardar compra';
  save.disabled = !supermercadoWriteAvailable || supermercadoMutationPending || (!ticked && !state.pending);
  const clear = document.getElementById('super-compra-clear');
  if (clear) clear.disabled = !ticked || Boolean(state.pending);
}
function renderSuperCompras() {
  const target = document.getElementById('supermercado-compras');
  if (!target || !supermercadoData) return;
  const state = superCompraState();
  const ticks = state.items;
  const pendingIds = new Set((state.pending?.items || []).map(item => item.id));
  const rows = superCompraRows().filter(superMatchesQuery);
  const index = document.getElementById('super-index-comprar');
  if (!superCompraRows().length) {
    target.innerHTML = '<p class="empty-state super-empty-big">No falta nada 🎉<br><button type="button" class="super-chip-btn" onclick="setSuperMode(\'revisar\')">Revisar qué hay en casa</button></p>';
    if (index) index.innerHTML = '';
    updateSuperCompraBar();
    return;
  }
  if (!rows.length) { target.innerHTML = '<p class="empty-state">No hay productos que coincidan.</p>'; if (index) index.innerHTML = ''; updateSuperCompraBar(); return; }
  const groups = superSortedGroups(rows);
  if (index) index.innerHTML = superIndexMarkup(groups.map(group => {
    const items = rows.filter(row => (row.categoria_id ?? null) === group.id);
    return { ...group, detail: `${items.filter(row => !Object.prototype.hasOwnProperty.call(ticks, row.id)).length}` };
  }), 'super-buy-group');
  const active = document.activeElement?.dataset?.superBuy;
  target.innerHTML = groups.map(group => {
    const items = rows.filter(row => (row.categoria_id ?? null) === group.id);
    const isTicked = row => Object.prototype.hasOwnProperty.call(ticks, row.id) || pendingIds.has(row.id);
    const ordered = [...items.filter(row => !isTicked(row)), ...items.filter(isTicked)];
    const left = items.filter(row => !isTicked(row)).length;
    return `<section class="super-buy-group"><h4 id="super-buy-group-${group.id ?? 'none'}">${escapeHtml(group.nombre)} <span>${left ? `faltan ${left}` : 'listo ✓'}</span></h4><ul>${ordered.map(row => {
      const done = isTicked(row);
      const custom = ticks[row.id];
      const qty = custom != null ? `compré ${superQuantity(custom, row.unidad)}` : row.a_comprar > 0 ? `llevar ${superQuantity(row.a_comprar, row.unidad)}` : 'ya está completo';
      return `<li><label class="super-buy-row${done ? ' done' : ''}"><input type="checkbox" data-super-buy="${row.id}" ${done ? 'checked' : ''} ${pendingIds.has(row.id) ? 'disabled' : ''} onchange="toggleSuperCompra(${row.id})"><span class="super-buy-name">${escapeHtml(row.producto)}</span><span class="super-buy-qty">${escapeHtml(qty)}</span></label></li>`;
    }).join('')}</ul></section>`;
  }).join('');
  if (active) document.querySelector?.(`[data-super-buy="${active}"]`)?.focus?.({ preventScroll: true });
  updateSuperCompraBar();
}
function toggleSuperCompra(id) {
  const state = superCompraState();
  if (state.pending?.items.some(item => item.id === id)) return;
  if (Object.prototype.hasOwnProperty.call(state.items, id)) delete state.items[id];
  else state.items[id] = null;
  saveSuperCompraState(state);
  renderSuperCompras();
}
function clearSuperCompra() {
  const state = superCompraState();
  const count = Object.keys(state.items).length;
  if (!count || state.pending) return;
  if (typeof confirm === 'function' && !confirm(`¿Destildar los ${count} productos del carrito?`)) return;
  saveSuperCompraState({ items: {}, pending: null });
  renderSuperCompras();
}
function superListaTexto() {
  const ticks = superCompraState().items;
  const rows = (supermercadoData?.productos || []).filter(row => row.a_comprar > 0 && !Object.prototype.hasOwnProperty.call(ticks, row.id));
  if (!rows.length) return '';
  const groups = superSortedGroups(rows);
  return [`Lista del súper (${rows.length})`, ...groups.map(group => [`\n${group.nombre}`,
    ...rows.filter(row => (row.categoria_id ?? null) === group.id).map(row => `• ${row.producto}: ${superQuantity(row.a_comprar, row.unidad)}`)].join('\n'))].join('\n');
}
async function shareSuperLista() {
  const text = superListaTexto();
  if (!text) { superStatus('No falta nada para compartir.'); return; }
  try {
    if (typeof navigator !== 'undefined' && navigator.share) { await navigator.share({ title: 'Lista del súper', text }); superStatus('Lista compartida.'); return; }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); superStatus('Lista copiada. Pegala en WhatsApp.'); return; }
    throw new Error('Este navegador no permite compartir ni copiar.');
  } catch (error) {
    if (error?.name === 'AbortError') return;
    superStatus(`No se pudo compartir: ${error.message}`, true);
  }
}
function openSuperDialog(dialog) {
  if (!dialog) return;
  if (dialog.open) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.open = true;
}
function closeSuperDialog(dialog) {
  if (!dialog?.open) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.open = false;
}
function openSuperCompraDialog() {
  const state = superCompraState();
  if (state.pending) { saveSuperCompra(); return; }
  if (!requireSuperWrite()) return;
  const ids = Object.keys(state.items).map(Number);
  if (!ids.length) return;
  const rows = ids.map(id => supermercadoData.productos.find(row => row.id === id)).filter(Boolean);
  document.getElementById('super-compra-title').textContent = `Guardar compra (${rows.length})`;
  document.getElementById('super-compra-items').innerHTML = rows.length ? `<ul class="super-compra-list">${rows.map(row => {
    const custom = state.items[row.id];
    const suggested = row.a_comprar > 0 ? row.a_comprar : 0;
    return `<li><span><strong>${escapeHtml(row.producto)}</strong><small>Tenías ${escapeHtml(superQuantity(row.stock_actual, row.unidad))} · querés ${escapeHtml(superQuantity(row.stock_deseado, row.unidad))}</small></span><label>Compré <input type="number" inputmode="decimal" min="0" step="any" data-super-compra-id="${row.id}" data-super-compra-default="${suggested}" value="${custom != null ? custom : suggested}"> ${escapeHtml(row.unidad)}</label></li>`;
  }).join('')}</ul>` : '<p class="empty-state">Los productos tildados ya no existen. Destildalos.</p>';
  openSuperDialog(document.getElementById('supermercado-compra-dialog'));
}
function closeSuperCompraDialog() {
  closeSuperDialog(document.getElementById('supermercado-compra-dialog'));
}
function superCompraItemsFromDialog(state) {
  const items = [];
  const inputs = [...(document.querySelectorAll('[data-super-compra-id]') || [])];
  const seen = new Set();
  for (const input of inputs) {
    const id = Number(input.dataset.superCompraId);
    seen.add(id);
    const raw = String(input.value).trim().replace(',', '.');
    if (raw === input.dataset.superCompraDefault || raw === '') { items.push({ id }); state.items[id] = null; continue; }
    if (!validSuperStock(raw)) throw new Error('Revisá las cantidades compradas (números de 0 en adelante).');
    if (Number(raw) === 0) { delete state.items[id]; continue; }
    items.push({ id, cantidad: Number(raw) });
    state.items[id] = Number(raw);
  }
  for (const key of Object.keys(state.items)) {
    const id = Number(key);
    if (!seen.has(id)) items.push(state.items[key] == null ? { id } : { id, cantidad: state.items[key] });
  }
  return items;
}
function superLoteId() {
  try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID(); } catch (_) { /* fallback */ }
  return `lote-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
function superCompraSummary(result) {
  const rows = result.resultados || [];
  const updated = rows.filter(row => row.estado === 'actualizado');
  const already = rows.filter(row => row.estado === 'sin_cambios');
  const missing = rows.filter(row => row.estado === 'omitido');
  const parts = [`Compra guardada: ${updated.length} producto${updated.length === 1 ? '' : 's'} actualizado${updated.length === 1 ? '' : 's'}.`];
  if (already.length) parts.push(`${already.map(row => row.producto).join(', ')} ya estaba${already.length === 1 ? '' : 'n'} completo${already.length === 1 ? '' : 's'} (lo cargó otro celular).`);
  if (missing.length) parts.push(`${missing.length} ya no existe${missing.length === 1 ? '' : 'n'} en el catálogo.`);
  return parts.join(' ');
}
async function saveSuperCompra() {
  if (!requireSuperWrite()) return false;
  const state = superCompraState();
  if (!state.pending) {
    let items;
    try { items = superCompraItemsFromDialog(state); } catch (error) { superStatus(error.message, true); return false; }
    if (!items.length) { saveSuperCompraState(state); closeSuperCompraDialog(); renderSuperCompras(); return false; }
    state.pending = { lote_id: superLoteId(), items };
    saveSuperCompraState(state);
  }
  closeSuperCompraDialog();
  supermercadoMutationPending = true;
  setSuperWriteAvailable(supermercadoWriteAvailable);
  superStatus('Guardando compra…');
  try {
    while (supermercadoLoadPromise) await supermercadoLoadPromise;
    const result = await superRequest('POST', '/api/supermercado/compras', state.pending);
    if (!Array.isArray(result?.resultados) || result.lote_id !== state.pending.lote_id) throw new Error('Respuesta de compra inválida.');
    const next = superCompraState();
    for (const item of state.pending.items) delete next.items[item.id];
    next.pending = null;
    saveSuperCompraState(next);
    const message = superCompraSummary(result);
    const box = document.getElementById('super-compra-result');
    if (box) { box.textContent = message; box.hidden = false; }
    supermercadoDeferredRefresh = false;
    const loaded = await loadSupermercado();
    superStatus(loaded ? message : `${message} No se pudo releer el stock; revisá la conexión.`, !loaded);
    return true;
  } catch (error) {
    if (error.status === 401 || error.status === 403) { ++supermercadoLoadRevision; setSuperWriteAvailable(false); }
    if (error.status === 400) {
      const next = superCompraState();
      next.pending = null;
      saveSuperCompraState(next);
      superStatus(`La compra no se guardó (${error.message}). Tus tildes siguen acá; revisá las cantidades.`, true);
    } else {
      superStatus(`No se pudo confirmar la compra: ${error.message}. Tus tildes quedan guardados en este celular; tocá «Reintentar guardado» (no se suma dos veces).`, true);
    }
    return false;
  } finally {
    supermercadoMutationPending = false;
    setSuperWriteAvailable(supermercadoWriteAvailable);
    renderSuperCompras();
    if (supermercadoStockQueue.length) startSuperStockQueue();
  }
}

// ── Revisar: hoja de acciones por producto ──
function openSuperProductSheet(id, origin = null) {
  const row = supermercadoData?.productos.find(item => item.id === id);
  if (!row) return;
  superSheetProductId = id;
  superSheetOrigin = origin;
  document.getElementById('super-sheet-title').textContent = row.producto;
  document.getElementById('super-sheet-meta').textContent = `${superCategoryName(row.categoria_id)} · tenés ${superQuantity(row.stock_actual, row.unidad)} de ${superQuantity(row.stock_deseado, row.unidad)}`;
  const write = supermercadoWriteAvailable && !supermercadoMutationPending ? '' : 'disabled';
  document.getElementById('super-sheet-actions').innerHTML = [
    `<button type="button" data-super-write ${write} onclick="setSuperStockFromSheet(${id}, 0)">Se acabó (poner en 0)</button>`,
    `<button type="button" data-super-write ${write} onclick="setSuperStockFromSheet(${id}, ${row.stock_deseado})">Lo tengo completo (${escapeHtml(superQuantity(row.stock_deseado, row.unidad))})</button>`,
    `<button type="button" data-super-write ${write} onclick="closeSuperProductSheet(false); editSuperProduct(${id})">Editar producto</button>`,
    `<button type="button" id="super-history-button-${id}" onclick="closeSuperProductSheet(false); showSuperHistory(${id}, null, document.getElementById('super-menu-button-${id}'))">Historial</button>`,
    `<button type="button" class="super-danger" data-super-write ${write} onclick="closeSuperProductSheet(false); deleteSuperProduct(${id})">Dar de baja</button>`,
  ].join('');
  openSuperDialog(document.getElementById('supermercado-product-sheet'));
}
function closeSuperProductSheet(restoreFocus = true) {
  closeSuperDialog(document.getElementById('supermercado-product-sheet'));
  if (restoreFocus) (superSheetOrigin?.isConnected === false ? document.getElementById(`super-menu-button-${superSheetProductId}`) : superSheetOrigin)?.focus?.();
}
function setSuperStockFromSheet(id, value) {
  closeSuperProductSheet();
  const input = document.getElementById(`super-stock-${id}`);
  if (!input || input.disabled) return;
  input.value = String(value);
  handleSuperStockInput({ target: input }, id);
  saveSuperStock(id);
}

// ── Catálogo ──
function renderSuperCatalogo() {
  const target = document.getElementById('supermercado-catalogo');
  if (!target || !supermercadoData) return;
  const { categorias, productos } = supermercadoData;
  const rows = productos.filter(superMatchesQuery);
  const write = supermercadoWriteAvailable && !supermercadoMutationPending ? '' : 'disabled';
  const groups = superSortedGroups(rows, { emptyFirst: true });
  const searching = Boolean(document.getElementById('supermercado-search').value?.trim());
  if (!searching) for (const cat of categorias) if (!groups.some(group => group.id === cat.id)) groups.push({ id: cat.id, nombre: cat.nombre, empty: true });
  const markup = groups.map(group => {
    const items = rows.filter(row => (row.categoria_id ?? null) === group.id);
    return `<section class="super-cat-group${group.id === null ? ' super-cat-none' : ''}"><header class="super-group-head"><h4>${escapeHtml(group.nombre)} <span>(${items.length})</span></h4><button type="button" data-super-write ${write} class="super-group-add" onclick="addSuperProductToCategory(${group.id ?? 'null'})" aria-label="Agregar producto en ${escapeHtml(group.nombre)}">+</button></header>
      ${group.id === null && items.length ? '<p class="super-hint">Estos productos no tienen categoría: tocá «Editar» para asignarles una.</p>' : ''}
      ${items.length ? `<ul class="super-cat-list">${items.map(row => `<li><span class="super-cat-name">${escapeHtml(row.producto)}</span><span class="super-cat-meta">quiero ${escapeHtml(superQuantity(row.stock_deseado, row.unidad))}</span><button type="button" data-super-write ${write} onclick="editSuperProduct(${row.id})" aria-label="Editar ${escapeHtml(row.producto)}">Editar</button></li>`).join('')}</ul>` : '<p class="empty-state">Sin productos.</p>'}</section>`;
  }).join('') || '<p class="empty-state">No hay productos que coincidan.</p>';
  if (target.innerHTML !== markup) target.innerHTML = markup;
}
function openSuperCategoryEditor() {
  if (!requireSuperWrite()) return;
  const editor = document.getElementById('supermercado-category-editor');
  editor.open = true;
  const form = document.getElementById('supermercado-category-form');
  form.reset?.();
  form.elements?.nombre?.focus?.();
}
function setSuperUnit(unit) {
  const input = document.getElementById('supermercado-product-form')?.elements?.unidad;
  if (!input || input.disabled) return;
  input.value = unit;
  input.focus?.();
}
function superDuplicates(name, exceptId = null) {
  const key = superNormalizeName(name);
  if (!key || !supermercadoData) return [];
  return supermercadoData.productos.filter(row => row.id !== exceptId && superNormalizeName(row.producto) === key);
}
function updateSuperDuplicateHint() {
  const form = document.getElementById('supermercado-product-form');
  const hint = document.getElementById('super-product-duplicate');
  if (!form?.elements || !hint) return;
  const id = form.elements.id.value ? Number(form.elements.id.value) : null;
  const dups = superDuplicates(form.elements.producto.value, id);
  hint.textContent = dups.length ? `Ojo: ya existe «${dups[0].producto}» en ${superCategoryName(dups[0].categoria_id)}.` : '';
}

// ── Catálogo: alta de varios de una ──
const SUPER_UNIT_ALIASES = { u: 'u', un: 'u', uni: 'u', unidad: 'u', unidades: 'u', kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg',
  g: 'g', gr: 'g', grs: 'g', gramo: 'g', gramos: 'g', l: 'L', lt: 'L', lts: 'L', litro: 'L', litros: 'L', ml: 'ml', cc: 'ml',
  pack: 'pack', packs: 'pack', paquete: 'paquete', paquetes: 'paquete', caja: 'caja', cajas: 'caja', frasco: 'frasco', lata: 'lata', latas: 'lata', rollo: 'rollo', rollos: 'rollo' };
function parseSuperBulk(text, productos = []) {
  const existing = new Map(productos.map(row => [superNormalizeName(row.producto), row]));
  const seen = new Set();
  const rows = [];
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.replace(/^\s*(?:[-•*·]|\d+[.)])\s+/, '').trim();
    if (!line) continue;
    let name = line, qty = '1', unit = 'u';
    // «;», tab o coma separan campos; la coma entre dígitos es decimal (1,5 kg).
    const parts = line.split(/\s*(?:;|\t|(?<!\d),|,(?!\d))\s*/).filter(Boolean);
    const tail = parts.length > 1 ? parts.slice(1).join(' ') : null;
    if (tail !== null) name = parts[0];
    const source = tail !== null ? tail : line;
    const match = tail !== null ? source.match(/^(\d+(?:[.,]\d+)?)?\s*(.*)$/) : source.match(/^(.*?)\s+(\d+(?:[.,]\d+)?)\s*([^\d\s][^\s]{0,23})?$/);
    if (tail !== null && match) {
      if (match[1]) qty = match[1].replace(',', '.');
      if (match[2]) unit = match[2].trim();
    } else if (tail === null && match) {
      name = match[1];
      qty = match[2].replace(',', '.');
      if (match[3]) unit = match[3];
    }
    unit = SUPER_UNIT_ALIASES[superNormalizeName(unit)] || unit.slice(0, 24);
    name = name.trim().slice(0, 120);
    if (name) name = name.charAt(0).toLocaleUpperCase('es-AR') + name.slice(1);
    const key = superNormalizeName(name);
    const dup = existing.get(key);
    const repeated = seen.has(key);
    seen.add(key);
    const valid = Boolean(name) && validSuperStock(qty);
    rows.push({ producto: name, stock_deseado: valid ? Number(qty) : null, unidad: unit,
      include: valid && !dup && !repeated,
      warning: !valid ? 'Cantidad inválida' : dup ? `Ya existe en ${dup.categoria || 'Sin categoría'}` : repeated ? 'Repetido en la lista' : '' });
  }
  return rows;
}
function openSuperBulk() {
  if (!requireSuperWrite()) return;
  superBulkRows = [];
  document.getElementById('super-bulk-text').value = '';
  document.getElementById('super-bulk-status').textContent = '';
  renderSuperBulkPreview();
  openSuperDialog(document.getElementById('supermercado-bulk-dialog'));
  document.getElementById('super-bulk-text').focus?.();
}
function closeSuperBulk() {
  closeSuperDialog(document.getElementById('supermercado-bulk-dialog'));
}
function renderSuperBulkPreview() {
  const previous = new Map(superBulkRows.map(row => [superNormalizeName(row.producto), row.include]));
  superBulkRows = parseSuperBulk(document.getElementById('super-bulk-text').value, supermercadoData?.productos || []);
  for (const row of superBulkRows) {
    const key = superNormalizeName(row.producto);
    if (previous.has(key) && row.stock_deseado !== null) row.include = previous.get(key);
  }
  const preview = document.getElementById('super-bulk-preview');
  preview.innerHTML = superBulkRows.length ? `<ul class="super-bulk-list">${superBulkRows.map((row, index) => `<li class="${row.include ? '' : 'excluded'}"><label><input type="checkbox" ${row.include ? 'checked' : ''} ${row.stock_deseado === null ? 'disabled' : ''} onchange="toggleSuperBulkRow(${index})"> <strong>${escapeHtml(row.producto)}</strong> · quiero ${row.stock_deseado === null ? '—' : escapeHtml(superQuantity(row.stock_deseado, row.unidad))}</label>${row.warning ? ` <span class="super-hint">${escapeHtml(row.warning)}</span>` : ''}</li>`).join('')}</ul>` : '';
  updateSuperBulkButton();
}
function toggleSuperBulkRow(index) {
  if (!superBulkRows[index] || superBulkRows[index].stock_deseado === null) return;
  superBulkRows[index].include = !superBulkRows[index].include;
  const item = document.getElementById('super-bulk-preview').querySelectorAll?.('li')?.[index];
  item?.classList?.toggle('excluded', !superBulkRows[index].include);
  updateSuperBulkButton();
}
function updateSuperBulkButton() {
  const count = superBulkRows.filter(row => row.include).length;
  const button = document.getElementById('super-bulk-save');
  button.textContent = count ? `Agregar ${count}` : 'Agregar';
  button.disabled = !count || !supermercadoWriteAvailable || supermercadoMutationPending;
}
async function saveSuperBulk() {
  if (!requireSuperWrite()) return false;
  const rows = superBulkRows.filter(row => row.include);
  if (!rows.length) return false;
  const categoryValue = document.getElementById('super-bulk-category').value;
  const categoria_id = categoryValue ? Number(categoryValue) : null;
  const status = document.getElementById('super-bulk-status');
  const failed = [];
  let saved = 0;
  supermercadoMutationPending = true;
  setSuperWriteAvailable(supermercadoWriteAvailable);
  try {
    while (supermercadoLoadPromise) await supermercadoLoadPromise;
    for (const row of rows) {
      status.textContent = `Agregando ${saved + failed.length + 1} de ${rows.length}…`;
      try {
        await superRequest('POST', '/api/supermercado/productos', { producto: row.producto, unidad: row.unidad, categoria_id,
          stock_deseado: row.stock_deseado, stock_actual: 0 });
        saved++;
      } catch (error) {
        if (error.status === 401 || error.status === 403) throw error;
        failed.push({ row, message: error.message });
      }
    }
  } catch (error) {
    ++supermercadoLoadRevision;
    setSuperWriteAvailable(false);
    status.textContent = `${error.message} Se agregaron ${saved}.`;
  } finally {
    supermercadoMutationPending = false;
    supermercadoDeferredRefresh = false;
    await loadSupermercado();
    setSuperWriteAvailable(supermercadoWriteAvailable);
  }
  const message = `Se agregaron ${saved} producto${saved === 1 ? '' : 's'}${categoria_id ? ` en ${superCategoryName(categoria_id)}` : ''}.`;
  if (failed.length) {
    document.getElementById('super-bulk-text').value = failed.map(item => `${item.row.producto} ${item.row.stock_deseado} ${item.row.unidad}`).join('\n');
    renderSuperBulkPreview();
    status.textContent = `${message} No se pudieron agregar ${failed.length}: ${failed.map(item => `${item.row.producto} (${item.message})`).join(', ')}.`;
    superStatus(status.textContent, true);
    return false;
  }
  closeSuperBulk();
  superStatus(message);
  return true;
}
async function superMutate(method, path, payload, success) {
  if (!requireSuperWrite()) return false;
  supermercadoMutationPending = true;
  setSuperWriteAvailable(supermercadoWriteAvailable);
  try {
    while (supermercadoLoadPromise) await supermercadoLoadPromise;
    if (!supermercadoWriteAvailable) { superStatus('No se pudo verificar el stock. El formulario conserva tus datos.', true); return false; }
    superStatus('Guardando…');
    await superRequest(method, path, payload);
    supermercadoDeferredRefresh = false;
    const loaded = await loadSupermercado();
    if (!loaded) { superStatus('Se guardó, pero no se pudo verificar la lectura. Revisá la conexión.', true); return true; }
    superStatus(success);
    return true;
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      ++supermercadoLoadRevision;
      setSuperWriteAvailable(false);
      superStatus(`${error.message} Supermercado en solo lectura/no disponible.`, true);
      return false;
    }
    if (error.status === 409) {
      supermercadoDeferredRefresh = false;
      await loadSupermercado();
      superStatus(`${error.message} Revisá los datos recargados antes de volver a guardar.`, true);
    } else superStatus(error.message, true);
    return false;
  } finally {
    supermercadoMutationPending = false;
    setSuperWriteAvailable(supermercadoWriteAvailable);
    if (supermercadoStockQueue.length) startSuperStockQueue();
    else if (supermercadoDeferredRefresh) { supermercadoDeferredRefresh = false; ensureComprasLoaded(true); }
  }
}
function editSuperCategory(id) {
  if (!requireSuperWrite()) return;
  const row = supermercadoData?.categorias.find(item => item.id === id);
  if (!row) return;
  document.getElementById('supermercado-category-editor').open = true;
  const form = document.getElementById('supermercado-category-form');
  form.elements.id.value = row.id;
  form.elements.nombre.value = row.nombre;
  form.elements.nombre.focus();
}
function addSuperProductToCategory(categoriaId) {
  if (!requireSuperWrite()) return;
  const form = document.getElementById('supermercado-product-form');
  form.reset();
  form.elements.categoria_id.value = categoriaId === null ? '' : String(categoriaId);
  if (form.elements.stock_deseado) form.elements.stock_deseado.value = '1';
  if (form.elements.stock_actual) form.elements.stock_actual.value = '0';
  setSuperProductDialogMode(false);
  openSuperDialog(document.getElementById('supermercado-product-editor'));
  refreshSuperStockStepButtons();
  form.elements.producto.focus();
}
function editSuperProduct(id) {
  if (!requireSuperWrite()) return;
  const row = supermercadoData?.productos.find(item => item.id === id);
  if (!row) return;
  const form = document.getElementById('supermercado-product-form');
  for (const key of ['id', 'producto', 'unidad', 'stock_deseado', 'stock_actual']) form.elements[key].value = row[key];
  form.elements.categoria_id.value = row.categoria_id ?? '';
  form.dataset.version = String(row.version);
  setSuperProductDialogMode(true);
  openSuperDialog(document.getElementById('supermercado-product-editor'));
  refreshSuperStockStepButtons();
  form.elements.producto.focus();
}
function setSuperProductDialogMode(editing) {
  const title = document.getElementById('super-product-title');
  if (title) title.textContent = editing ? 'Editar producto' : 'Nuevo producto';
  const another = document.getElementById('super-product-another');
  if (another) another.hidden = editing;
  const hint = document.getElementById('super-product-duplicate');
  if (hint) hint.textContent = '';
}
async function deleteSuperCategory(id) {
  if (!requireSuperWrite()) return;
  const row = supermercadoData?.categorias.find(item => item.id === id);
  if (!row || !confirm(`¿Dar de baja la categoría ${row.nombre}? Sus productos quedarán sin categoría.`)) return;
  await superMutate('DELETE', `/api/supermercado/categorias/${id}`, undefined, 'Categoría dada de baja.');
}
async function deleteSuperProduct(id) {
  if (!requireSuperWrite()) return;
  const row = supermercadoData?.productos.find(item => item.id === id);
  if (!row || !confirm(`¿Dar de baja el producto ${row.producto}? Quedará en el historial.`)) return;
  await superMutate('DELETE', `/api/supermercado/productos/${id}`, { expected_version: row.version }, 'Producto dado de baja.');
}
function validSuperStock(raw) {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(raw)) return false;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1000000000;
}
function stepSuperStock(raw, direction) {
  if (!validSuperStock(raw) || ![-1, 1].includes(direction)) return null;
  const [whole, fraction = ''] = raw.split('.');
  const scale = 1000000n;
  const scaled = BigInt(whole) * scale + BigInt(fraction.padEnd(6, '0') || '0');
  const next = scaled + BigInt(direction) * scale;
  if (next < 0n || next > 1000000000n * scale) return null;
  const nextWhole = String(next / scale);
  return fraction ? `${nextWhole}.${String(next % scale).padStart(6, '0').slice(0, fraction.length)}` : nextWhole;
}
function refreshSuperStockStepButtons() {
  document.querySelectorAll('[data-super-step]').forEach(button => {
    if (!button.dataset || button.dataset.superStep === undefined) return;
    const input = document.getElementById(button.dataset.superStockTarget);
    button.disabled = !supermercadoWriteAvailable || supermercadoMutationPending || !input || input.disabled ||
      stepSuperStock(input.value, Number(button.dataset.superStep)) === null;
  });
}
function handleSuperStockStep(id, direction) {
  const input = document.getElementById(`super-stock-${id}`);
  if (!input || input.disabled || !supermercadoWriteAvailable || supermercadoMutationPending) return;
  const next = stepSuperStock(input.value, direction);
  if (next === null) return;
  input.value = next;
  handleSuperStockInput({ target: input }, id);
}
function handleSuperStockInput(event, id) {
  const row = supermercadoData?.productos.find(item => item.id === id);
  if (!row) return;
  const value = event.target.value;
  superFilterKeep.add(id);
  let draft = superStockDrafts.get(id);
  if (!draft) { draft = { value, version: row.version, dirty: true, saving: false, conflict: false, error: '', timer: null }; superStockDrafts.set(id, draft); }
  draft.value = value;
  draft.dirty = true;
  draft.unchanged = false;
  clearTimeout(draft.timer);
  if (!validSuperStock(value)) draft.error = 'Ingresá una cantidad válida (0 a 1.000.000.000, hasta 6 decimales).';
  else if (draft.retryRequired) {
    if (!draft.error || draft.error.startsWith('Ingresá una cantidad válida')) draft.error = 'Guardado pausado. Reintentá explícitamente.';
  } else if (!draft.conflict) {
    draft.error = '';
    draft.timer = setTimeout(() => saveSuperStock(id), 900);
  }
  updateSuperStockStatus(id);
  refreshSuperStockStepButtons();
}
function handleSuperStockBlur(id, event) {
  if (event?.relatedTarget?.dataset?.superStockTarget === `super-stock-${id}`) return;
  const draft = superStockDrafts.get(id);
  if (draft && validSuperStock(draft.value) && !draft.conflict) saveSuperStock(id);
  if (!draft || !draft.dirty) renderSupermercadoList();
}
function handleSuperStockKeydown(event, id) {
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    handleSuperStockStep(id, event.key === 'ArrowUp' ? 1 : -1);
    return;
  }
  if (event.key !== 'Enter') return;
  event.preventDefault();
  event.target.blur();
  handleSuperStockBlur(id);
}
function handleSuperFormStockStep(input, direction) {
  if (input.disabled || !supermercadoWriteAvailable || supermercadoMutationPending) return;
  const next = stepSuperStock(input.value, direction);
  if (next === null) return;
  input.value = next;
  refreshSuperStockStepButtons();
}
function configureSuperProductStockControls() {
  const form = document.getElementById('supermercado-product-form');
  if (!form?.elements) return;
  for (const [name, labelText] of [['stock_deseado', 'deseado'], ['stock_actual', 'actual']]) {
    const input = form.elements[name];
    if (!input) continue;
    input.step = 'any';
    input.id = `super-form-${name}`;
    input.addEventListener?.('keydown', event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      handleSuperFormStockStep(input, event.key === 'ArrowUp' ? 1 : -1);
    });
    input.addEventListener?.('input', refreshSuperStockStepButtons);
    const label = input.closest?.('label');
    if (!label || !document.createElement) continue;
    const group = document.createElement('div');
    group.className = 'super-form-stock-control';
    label.before(group);
    group.appendChild(label);
    const actions = document.createElement('div');
    actions.className = 'super-step-actions';
    for (const [direction, text, action] of [[-1, '−', 'Restar'], [1, '+', 'Sumar']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.setAttribute('data-super-write', '');
      button.dataset.superStep = String(direction);
      button.dataset.superStockTarget = input.id;
      button.setAttribute('aria-label', `${action} 1 al stock ${labelText}`);
      button.addEventListener('click', () => handleSuperFormStockStep(input, direction));
      actions.appendChild(button);
    }
    group.appendChild(actions);
  }
  refreshSuperStockStepButtons();
}
function enqueueSuperStock(id) {
  if (!supermercadoStockQueued.has(id)) {
    supermercadoStockQueued.add(id);
    supermercadoStockQueue.push(id);
  }
}
function startSuperStockQueue() {
  if (supermercadoStockQueuePromise || supermercadoMutationPending || !supermercadoStockQueue.length) return supermercadoStockQueuePromise;
  const pending = drainSuperStockQueue();
  supermercadoStockQueuePromise = pending;
  pending.then(() => {
    if (supermercadoStockQueuePromise === pending) supermercadoStockQueuePromise = null;
    if (supermercadoStockQueue.length) startSuperStockQueue();
  }, error => {
    if (supermercadoStockQueuePromise === pending) supermercadoStockQueuePromise = null;
    supermercadoStockQueue.length = 0;
    supermercadoStockQueued.clear();
    supermercadoStockTransaction = false;
    for (const [id, draft] of superStockDrafts) {
      if (!draft.dirty || draft.conflict) continue;
      clearTimeout(draft.timer);
      draft.saving = false;
      draft.retryRequired = true;
      draft.error = 'Guardado interrumpido. Reintentá explícitamente.';
      updateSuperStockStatus(id);
    }
    superStatus(`No se pudo completar la cola de stock: ${error.message}`, true);
  });
  return pending;
}
function saveSuperStock(id) {
  const draft = superStockDrafts.get(id);
  if (!draft || !draft.dirty || draft.conflict || draft.error || !validSuperStock(draft.value)) return Promise.resolve(false);
  clearTimeout(draft.timer);
  if (!supermercadoWriteAvailable || !superOnline()) {
    draft.retryRequired = true;
    draft.error = 'Sin conexión verificada. Reintentá cuando vuelva.';
    updateSuperStockStatus(id);
    return Promise.resolve(false);
  }
  if (draft.saving) return supermercadoStockQueuePromise || Promise.resolve(false);
  enqueueSuperStock(id);
  return startSuperStockQueue() || Promise.resolve(false);
}
async function drainSuperStockQueue() {
  let completed = true;
  while (supermercadoStockQueue.length) {
    const id = supermercadoStockQueue.shift();
    supermercadoStockQueued.delete(id);
    if (await writeSuperStock(id) === false) {
      completed = false;
      supermercadoStockQueue.length = 0;
      supermercadoStockQueued.clear();
      for (const [pendingId, draft] of superStockDrafts) {
        if (!draft.dirty || draft.saving || draft.conflict || draft.error) continue;
        clearTimeout(draft.timer);
        draft.retryRequired = true;
        draft.error = 'Guardado pausado por un error anterior. Reintentá explícitamente.';
        updateSuperStockStatus(pendingId);
      }
      break;
    }
  }
  if (supermercadoDeferredRefresh) {
    supermercadoDeferredRefresh = false;
    await loadSupermercado();
  }
  return completed;
}
async function writeSuperStock(id) {
  const draft = superStockDrafts.get(id);
  if (!draft || !draft.dirty || draft.conflict || draft.error || !validSuperStock(draft.value)) return true;
  while (supermercadoLoadPromise) await supermercadoLoadPromise;
  if (!supermercadoWriteAvailable || !superOnline()) {
    draft.retryRequired = true;
    draft.error = 'Sin conexión verificada. Reintentá cuando vuelva.';
    updateSuperStockStatus(id);
    return false;
  }
  const row = supermercadoData.productos.find(item => item.id === id);
  if (!row) { draft.conflict = true; draft.server = null; updateSuperStockStatus(id); return false; }
  if (row.version !== draft.version) { draft.conflict = true; draft.server = row; updateSuperStockStatus(id); return false; }
  if (Number(draft.value) === row.stock_actual) { draft.dirty = false; draft.unchanged = true; draft.error = ''; updateSuperStockStatus(id); return true; }
  const sentValue = draft.value;
  draft.saving = true;
  supermercadoStockTransaction = true;
  clearTimeout(draft.timer);
  updateSuperStockStatus(id);
  try {
    const response = await superRequest('PATCH', `/api/supermercado/productos/${id}/stock`, { stock_actual: Number(sentValue), expected_version: draft.version });
    if (response?.registro?.version !== draft.version + 1) throw new Error('Respuesta de guardado inválida.');
    supermercadoDeferredRefresh = false;
    const loaded = await loadSupermercado();
    const verified = loaded && supermercadoData?.productos.find(item => item.id === id);
    if (!verified) throw new Error('El guardado no se pudo verificar. Recargá el stock antes de decidir.');
    if (verified.version !== response.registro.version || verified.stock_actual !== Number(sentValue)) {
      draft.conflict = true;
      draft.server = verified;
      draft.conflictMessage = 'El servidor aceptó tu guardado, pero el stock cambió después. Revisá el valor actual antes de decidir.';
      return false;
    }
    draft.version = verified.version;
    if (draft.value === sentValue) draft.error = '';
    draft.unchanged = false;
    draft.dirty = draft.value !== sentValue;
    if (draft.dirty && !draft.error && validSuperStock(draft.value)) {
      clearTimeout(draft.timer);
      enqueueSuperStock(id);
    }
  } catch (error) {
    draft.dirty = true;
    if (error.status === 401 || error.status === 403) { ++supermercadoLoadRevision; setSuperWriteAvailable(false); }
    if (error.status === 409) {
      draft.conflict = true;
      supermercadoDeferredRefresh = false;
      const refreshed = await loadSupermercado();
      draft.server = refreshed ? (supermercadoData?.productos.find(item => item.id === id) || null) : null;
      draft.error = '';
    } else if (error.message.startsWith('El guardado no se pudo verificar')) {
      draft.conflict = true;
      draft.server = null;
      draft.conflictMessage = error.message;
    } else {
      draft.retryRequired = true;
      draft.error = error.message;
    }
    return false;
  } finally {
    draft.saving = false;
    supermercadoStockTransaction = false;
    updateSuperStockStatus(id);
    renderSupermercadoList();
  }
  return true;
}
function retrySuperStock(id) {
  const draft = superStockDrafts.get(id);
  const row = supermercadoData?.productos.find(item => item.id === id);
  if (!draft || !row || !validSuperStock(draft.value) || !requireSuperWrite()) return;
  draft.version = row.version;
  draft.conflict = false;
  draft.conflictMessage = '';
  draft.retryRequired = false;
  draft.error = '';
  saveSuperStock(id);
}
function discardSuperStock(id) {
  const draft = superStockDrafts.get(id);
  if (!draft || draft.saving) return;
  clearTimeout(draft.timer);
  superStockDrafts.delete(id);
  const row = supermercadoData?.productos.find(item => item.id === id);
  const input = document.getElementById(`super-stock-${id}`);
  if (input && row) input.value = row.stock_actual;
  updateSuperStockStatus(id);
  renderSupermercadoList();
  document.getElementById(`super-stock-${id}`)?.focus?.();
}
function superHistoryLabel(value) {
  return value === null || value === undefined ? '—' : String(value);
}
function superHistoryDate(raw) {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return `${new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(date)} UTC`;
}
function superHistoryCategoryLabel(snapshot) {
  const id = snapshot?.categoria_id;
  if (id === null) return 'Sin categoría';
  if (!Number.isSafeInteger(id) || id <= 0) return 'Categoría no registrada';
  if (typeof snapshot.categoria_nombre === 'string' && snapshot.categoria_nombre.trim()) {
    return `Categoría #${id} (${snapshot.categoria_nombre}; nombre registrado en auditoría)`;
  }
  const current = supermercadoData?.categorias.find(cat => cat.id === id);
  return current ? `Categoría #${id} (nombre actual: ${current.nombre}; nombre histórico no registrado)`
    : `Categoría #${id} (no disponible hoy; nombre histórico no registrado)`;
}
function superHistoryChart(events, unit) {
  const points = [...events].sort((a, b) => a.fecha_utc.localeCompare(b.fecha_utc) || a.id - b.id)
    .filter(event => event.despues && event.despues.stock_actual != null && event.despues.stock_deseado != null && (!unit || event.despues.unidad === unit))
    .map(event => ({ id: event.id, date: event.fecha_utc, actual: Number(event.despues.stock_actual), desired: Number(event.despues.stock_deseado) }))
    .filter(point => Number.isFinite(point.actual) && Number.isFinite(point.desired));
  if (!points.length) return `<p class="empty-state">No hay puntos de stock auditados con unidad ${escapeHtml(unit || 'conocida')} para graficar. Los cambios de unidad figuran en la lista.</p>`;
  const max = Math.max(1, ...points.flatMap(point => [point.actual, point.desired]));
  const x = i => points.length === 1 ? 50 : 5 + i * 90 / (points.length - 1);
  const y = value => 90 - value / max * 80;
  const line = field => points.map((point, i) => `${x(i)},${y(point[field])}`).join(' ');
  const first = points[0], last = points.at(-1);
  const summary = `${points.length} ${points.length === 1 ? 'punto auditado' : 'puntos auditados'} con unidad ${unit || 'sin especificar'}, de ${superHistoryDate(first.date)} a ${superHistoryDate(last.date)}. Stock actual ${superQuantity(last.actual, unit)} y deseado ${superQuantity(last.desired, unit)} en el último evento.`;
  return `<figure class="super-timeline"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(summary)}"><polyline points="${line('desired')}" class="super-line-desired"/><polyline points="${line('actual')}" class="super-line-actual"/>${points.map((point, i) => `<circle cx="${x(i)}" cy="${y(point.actual)}" r="1.5"/>`).join('')}</svg><figcaption><strong>Stock actual</strong> · <span>Deseado (línea punteada)</span>. ${escapeHtml(summary)} Los cambios de unidad figuran en la lista y no se mezclan en esta línea.</figcaption></figure>`;
}
function renderSuperHistory() {
  const row = supermercadoData?.productos.find(item => item.id === superHistoryProductId);
  const latest = superHistoryRows[0]?.despues || superHistoryRows[0]?.antes;
  const name = row?.producto || latest?.producto || 'Producto';
  const unit = row?.unidad || latest?.unidad || '';
  document.getElementById('super-history-title').textContent = `Historial de ${name} (${unit})`;
  document.getElementById('super-history-chart').innerHTML = superHistoryChart(superHistoryRows, unit);
  document.getElementById('super-history-events').innerHTML = superHistoryRows.length ? `<ol class="super-events">${[...superHistoryRows].sort((a,b) => b.fecha_utc.localeCompare(a.fecha_utc) || b.id - a.id).map(event => {
    const before = event.antes, after = event.despues;
    const operation = { alta: 'Alta', stock: 'Cambio de stock', compra: 'Compra en el súper', edicion: 'Edición de producto', categoria_baja: 'Categoría dada de baja', baja: 'Baja de producto' }[event.operacion] || event.operacion;
    const qty = (value, snapshot) => value == null ? '—' : escapeHtml(superQuantity(value, snapshot?.unidad || unit));
    const detail = event.operacion === 'stock' || event.operacion === 'compra' ? `Stock actual: ${qty(before?.stock_actual, before)} → ${qty(after?.stock_actual, after)}` :
      `Antes: ${escapeHtml(superHistoryLabel(before?.producto))} · actual ${qty(before?.stock_actual, before)} · deseado ${qty(before?.stock_deseado, before)}. Después: ${escapeHtml(superHistoryLabel(after?.producto))} · actual ${qty(after?.stock_actual, after)} · deseado ${qty(after?.stock_deseado, after)}.`;
    return `<li><time datetime="${escapeHtml(event.fecha_utc)}">${escapeHtml(superHistoryDate(event.fecha_utc))}</time><strong>${escapeHtml(operation)}</strong><p>${detail}</p>${before && after && before.unidad !== after.unidad ? `<p>Unidad: ${escapeHtml(before.unidad)} → ${escapeHtml(after.unidad)}</p>` : ''}${before && after && before.categoria_id !== after.categoria_id ? `<p>Categoría: ${escapeHtml(superHistoryCategoryLabel(before))} → ${escapeHtml(superHistoryCategoryLabel(after))}</p>` : ''}</li>`;
  }).join('')}</ol>` : '<p class="empty-state">Sin cambios registrados.</p>';
  document.getElementById('supermercado-history-next').hidden = superHistoryCursor === null;
}
function closeSuperHistory() {
  const id = superHistoryProductId;
  ++superHistoryRevision;
  const panel = document.getElementById('supermercado-history');
  if (panel.open) panel.close();
  superHistoryProductId = null;
  superHistoryCursor = null;
  superHistoryRows = [];
  superHistoryPagePending = false;
  const returnTarget = superHistoryOrigin?.isConnected === false ? document.getElementById(`super-menu-button-${id}`) : superHistoryOrigin;
  returnTarget?.focus?.();
  superHistoryOrigin = null;
}
async function showSuperHistory(id, cursor = null, origin = null) {
  const panel = document.getElementById('supermercado-history');
  if (cursor !== null && superHistoryPagePending) return;
  if (cursor === null) {
    ++superHistoryRevision;
    superHistoryPagePending = false;
    document.getElementById('supermercado-history-next').disabled = false;
    superHistoryProductId = id;
    superHistoryRows = [];
    superHistoryCursor = null;
    superHistoryOrigin = origin || document.activeElement;
    if (!panel.open) panel.showModal();
    document.getElementById('super-history-x').focus();
  }
  const revision = superHistoryRevision;
  if (cursor !== null) { superHistoryPagePending = true; document.getElementById('supermercado-history-next').disabled = true; }
  document.getElementById('super-history-status').textContent = 'Cargando historial…';
  try {
    const query = cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`;
    const page = await superRequest('GET', `/api/supermercado/productos/${id}/historial${query}`);
    if (revision !== superHistoryRevision || !panel.open || superHistoryProductId !== id) return;
    if (!Array.isArray(page.historial)) throw new Error('Historial inválido');
    const known = new Set(superHistoryRows.map(event => event.id));
    superHistoryRows.push(...page.historial.filter(event => !known.has(event.id)));
    superHistoryCursor = page.has_more ? page.next_cursor : null;
    renderSuperHistory();
    document.getElementById('super-history-status').textContent = `${superHistoryRows.length} eventos cargados.`;
  } catch (error) {
    if (revision === superHistoryRevision && panel.open) document.getElementById('super-history-status').textContent = `No se pudo cargar el historial: ${error.message}`;
  } finally {
    if (revision === superHistoryRevision) { superHistoryPagePending = false; document.getElementById('supermercado-history-next').disabled = false; }
  }
}
async function downloadSupermercadoPdf() {
  if (!supermercadoData) { superStatus('Cargá el stock antes de generar la lista.', true); return; }
  try {
    superStatus('Generando PDF…');
    const response = await fetch('/api/supermercado/lista.pdf', { credentials: 'same-origin' });
    if (!response.ok) { const body = await response.json(); throw new Error(body.error || `HTTP ${response.status}`); }
    if (!response.headers.get('content-type')?.startsWith('application/pdf')) throw new Error('Respuesta PDF inválida.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = url; link.download = 'lista-supermercado.pdf'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    superStatus('PDF descargado.');
  } catch (error) { superStatus(error.message, error.message !== 'No falta nada'); }
}
function handleSuperFormReset(event) {
  delete event.currentTarget.dataset.version;
  // Ojo: form.id devolvería el <input name="id">, por eso se compara el nodo.
  if (event.currentTarget === document.getElementById('supermercado-product-form')) {
    closeSuperDialog(document.getElementById('supermercado-product-editor'));
    const hint = document.getElementById('super-product-duplicate');
    if (hint) hint.textContent = '';
  }
  if (typeof setTimeout === 'function') setTimeout(refreshSuperStockStepButtons, 0);
}
document.getElementById('supermercado-category-form')?.addEventListener('reset', handleSuperFormReset);
document.getElementById('supermercado-product-form')?.addEventListener('reset', handleSuperFormReset);
configureSuperProductStockControls();
document.getElementById('supermercado-category-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!requireSuperWrite()) return;
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const id = form.elements.id.value;
  const nombre = form.elements.nombre.value.trim();
  if (!nombre) { superStatus('Ingresá un nombre de categoría.', true); return; }
  // Mejora Juan 2026-11-05 (#3 lista de mejoras): "orden" dejó de ser un
  // campo que el usuario completa -- el orden de VISUALIZACIÓN siempre es
  // alfabético (ver groups/categoriesMarkup en renderSupermercadoList).
  // El backend todavía exige la columna NOT NULL (supermercado.py), así
  // que se autocompleta sin mostrarla: en alta, siguiente entero disponible;
  // en edición, se conserva el valor existente sin pedirlo de nuevo.
  const existentes = (supermercadoData?.categorias || []).map(cat => cat.orden);
  const orden = id
    ? supermercadoData?.categorias.find(cat => cat.id === Number(id))?.orden ?? 0
    : (existentes.length ? Math.max(...existentes) + 1 : 0);
  if (await superMutate(id ? 'PATCH' : 'POST', `/api/supermercado/categorias${id ? '/' + id : ''}`,
    { nombre, orden }, 'Categoría guardada.')) form.reset();
});
document.getElementById('supermercado-product-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!requireSuperWrite()) return;
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const id = form.elements.id.value;
  const desired = form.elements.stock_deseado.value;
  const actual = form.elements.stock_actual.value;
  if (!validSuperStock(desired) || !validSuperStock(actual)) { superStatus('Revisá las cantidades del producto.', true); return; }
  const payload = { producto: form.elements.producto.value.trim(), unidad: form.elements.unidad.value.trim(),
    categoria_id: form.elements.categoria_id.value ? Number(form.elements.categoria_id.value) : null,
    stock_deseado: Number(desired), stock_actual: Number(actual) };
  if (!payload.producto || !payload.unidad) { superStatus('Ingresá producto y unidad.', true); return; }
  if (id) {
    if (!/^\d+$/.test(form.dataset.version || '')) { superStatus('Recargá el producto antes de guardar.', true); return; }
    payload.expected_version = Number(form.dataset.version);
  }
  const another = !id && event.submitter?.value === 'otro';
  if (await superMutate(id ? 'PATCH' : 'POST', `/api/supermercado/productos${id ? '/' + id : ''}`, payload,
    another ? `«${payload.producto}» agregado. Cargá el siguiente.` : 'Producto guardado.')) {
    if (!another) { form.reset(); return; }
    // «Guardar y agregar otro»: el diálogo queda abierto con la misma
    // categoría y unidad, listo para tipear el próximo nombre.
    form.elements.producto.value = '';
    form.elements.stock_deseado.value = '1';
    form.elements.stock_actual.value = '0';
    const hint = document.getElementById('super-product-duplicate');
    if (hint) hint.textContent = `«${payload.producto}» agregado.`;
    refreshSuperStockStepButtons();
    form.elements.producto.focus();
  }
});
document.getElementById('super-history-x')?.addEventListener('click', closeSuperHistory);
document.getElementById('supermercado-product-editor')?.addEventListener('cancel', event => { event.preventDefault(); document.getElementById('supermercado-product-form').reset(); });
document.getElementById('supermercado-product-sheet')?.addEventListener('cancel', event => { event.preventDefault(); closeSuperProductSheet(); });
document.getElementById('super-history-close')?.addEventListener('click', closeSuperHistory);
document.getElementById('supermercado-history')?.addEventListener('cancel', event => { event.preventDefault(); closeSuperHistory(); });
document.getElementById('supermercado-history-next')?.addEventListener('click', () => {
  if (superHistoryProductId !== null && superHistoryCursor !== null) showSuperHistory(superHistoryProductId, superHistoryCursor);
});
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (currentView === 'supermercado') ensureComprasLoaded(true); });
  window.addEventListener('offline', () => { ++supermercadoLoadRevision; setSuperWriteAvailable(false); superStatus('Sin conexión. Stock conservado en pantalla; no actualizado.', true); });
  window.addEventListener('focus', () => { if (currentView === 'supermercado' && document.visibilityState === 'visible') ensureComprasLoaded(true); });
  document.addEventListener('visibilitychange', () => { if (currentView === 'supermercado' && document.visibilityState === 'visible') ensureComprasLoaded(true); });
  window.setInterval(() => { if (currentView === 'supermercado' && document.visibilityState === 'visible' && superOnline()) ensureComprasLoaded(true); }, 60000);
}

// ── VISTA RECETAS ────────────────────────────────────────────────────────

const RECETAS_PATH = '/api/recetas';
let recetasMode = 'idle';
let recetaDraft = null;
let recetaBusy = false;
let recetaActionBusy = false;
let recetaAction = null;
let recetaUndo = null;
let recetasArchiveOpen = false;
let recetasArchiveRows = null;
let recetasArchiveError = '';
let recetasArchiveRequest = 0;
const expandedRecetas = new Set();
const archivedRecetas = new Map();

function setRecetaExpanded(card) {
  if (card.isConnected === false) return;
  if (card.open) expandedRecetas.add(card.dataset.key);
  else expandedRecetas.delete(card.dataset.key);
}

async function fetchRecetasList() {
  const rows = requireList(await fetchJSON(RECETAS_PATH), 'recetas').map((row) => ({ ...row, id: canonicalId(row.id) }));
  for (const row of rows) {
    if (row.version > archivedRecetas.get(row.id)) archivedRecetas.delete(row.id);
  }
  return rows;
}

async function ensureRecetasLoaded(force = false) {
  if (recetasMode === 'loading' || recetaActionBusy) return;
  if (!force && recetasMode === 'live') { renderRecetasList(); return; }
  recetasMode = 'loading';
  DATA.recetas = null;
  DATA.recetasError = null;
  document.getElementById('recetas-content').textContent = 'Cargando…';
  renderRecetasList();
  try {
    DATA.recetas = await fetchRecetasList();
    recetasMode = 'live';
    document.getElementById('receta-feedback').textContent = '';
  } catch (error) {
    // An expired session is not an offline mode. Don't mask it with a snapshot.
    if (error.status !== 401 && error.status !== 403) {
      try {
        const snapshot = await fetchJSON('data/recetas.json');
        DATA.recetas = requireList({ recetas: snapshot }, 'recetas')
          .map((row, index) => ({
            ...row, snapshotKey: `snapshot:${row.id ?? index}:${row.nombre}`, titulo: row.nombre,
            ingredientes: (row.ingredientes || []).map((ing) => ({ ...ing, nombre: ing.ingrediente_nombre })),
          }))
          .filter((row) => !archivedRecetas.has(String(row.id)) &&
            !(recetaAction?.activa === false && recetaAction.id === String(row.id)));
        recetasMode = 'snapshot';
      } catch { /* No readable snapshot. */ }
    }
    if (recetasMode !== 'snapshot') {
      recetasMode = 'unavailable';
      DATA.recetasError = error.status === 401 ? 'Volvé a iniciar sesión para ver las recetas.' : 'No se pudo cargar el recetario.';
    }
  }
  renderRecetasList();
  await loadRecetasArchive();
}

function renderRecetasList() {
  const content = document.getElementById('recetas-content');
  if (!content) return;
  const editable = recetasMode === 'live';
  document.getElementById('recetas-new').hidden = !editable;
  const refresh = document.getElementById('recetas-retry');
  refresh.hidden = !editable && !['snapshot', 'unavailable'].includes(recetasMode);
  refresh.disabled = recetaActionBusy;
  refresh.textContent = editable ? 'Actualizar' : 'Reintentar conexión';
  document.getElementById('recetas-notice').textContent = recetasMode === 'snapshot'
    ? 'Copia de solo lectura. No se pudo conectar con el recetario en vivo.' : '';
  const action = recetaElement('action');
  action.hidden = !editable || !(recetaAction || recetaUndo);
  action.disabled = recetaActionBusy;
  action.textContent = recetaAction ? (recetaAction.accepted ? 'Verificar' : 'Reintentar') : 'Deshacer';
  const actionTarget = recetaAction || recetaUndo;
  action.setAttribute('aria-label', actionTarget ? `${action.textContent}: ${actionTarget.titulo}` : action.textContent);
  renderRecetasArchive();
  if (DATA.recetasError) {
    content.innerHTML = `<div class="empty-state">${escapeHtml(DATA.recetasError)}</div>`;
    return;
  }
  if (DATA.recetas === null) return; // todavía cargando

  const query = (document.getElementById('recetas-search')?.value || '').trim().toLowerCase();
  const recetas = DATA.recetas.filter((r) => !query || String(r.titulo || '').toLowerCase().includes(query));

  if (!DATA.recetas.length) {
    content.innerHTML = '<div class="empty-state">Todavía no hay recetas cargadas.</div>';
    return;
  }
  if (!recetas.length) {
    content.innerHTML = '<div class="empty-state">Sin recetas que coincidan con la búsqueda.</div>';
    return;
  }

  content.innerHTML = `<div class="recetas-grid">${recetas.map((r) => {
    const key = editable ? r.id : r.snapshotKey;
    return `
    <details class="receta-card" data-key="${escapeHtml(key)}" ontoggle="setRecetaExpanded(this)"${expandedRecetas.has(key) ? ' open' : ''}>
      <summary><span class="receta-title">${escapeHtml(r.titulo)}</span>
        <span class="receta-meta">${[r.porciones ? `${escapeHtml(r.porciones)} ${r.porciones === 1 ? 'porción' : 'porciones'}` : 'Sin porciones indicadas', r.tiempo_preparacion_min && `${escapeHtml(r.tiempo_preparacion_min)} min`].filter(Boolean).join(' · ')}</span></summary>
      <h4>Ingredientes</h4>
      <ol class="receta-ingredientes">
        ${(r.ingredientes || []).map((ing) => `<li>${[ing.cantidad, ing.unidad, ing.nombre].filter((value) => value != null && value !== '').map(escapeHtml).join(' ')}</li>`).join('') || '<li class="td-muted">Sin ingredientes cargados.</li>'}
      </ol>
      <h4>Preparación</h4>
      ${r.pasos?.length ? `<ol class="receta-pasos">${r.pasos.map((paso) => `<li>${escapeHtml(paso)}</li>`).join('')}</ol>` : '<p class="td-muted">Sin pasos cargados.</p>'}
      ${r.notas ? `<h4>Notas</h4><div class="receta-notas">${escapeHtml(r.notas)}</div>` : ''}
      ${editable ? `<button type="button" class="fijos-secondary" data-id="${escapeHtml(r.id)}" onclick="openRecetaEditor(this.dataset.id)">Editar</button>` : ''}
      ${editable ? `<button type="button" class="fijos-secondary receta-delete" data-id="${escapeHtml(r.id)}" onclick="deleteReceta(this.dataset.id)"${recetaAction ? ' disabled' : ''}>Borrar</button>` : ''}
    </details>`;
  }).join('')}</div>`;
}

const recetaElement = (name) => document.getElementById(`receta-${name}`);
const recetaField = (row, name) => row.querySelector(`[name="${name}"]`);

function renderRecetasArchive() {
  const live = recetasMode === 'live';
  const open = live && recetasArchiveOpen;
  const toggle = document.getElementById('recetas-archived-toggle');
  toggle.hidden = !live;
  toggle.disabled = recetaActionBusy;
  toggle.setAttribute('aria-expanded', String(open));
  document.getElementById('recetas-archived-panel').hidden = !open;
  if (!open) return;
  document.getElementById('recetas-archived-retry').hidden = !recetasArchiveError;
  document.getElementById('recetas-archived-status').textContent = recetasArchiveError ||
    (recetasArchiveRows === null ? 'Cargando archivadas…' : recetasArchiveRows.length ? '' : 'No hay recetas archivadas.');
  document.getElementById('recetas-archived-content').innerHTML = (recetasArchiveRows || []).map(({ id, titulo }) => `
    <li><span>${escapeHtml(titulo)}</span>
      <button type="button" class="fijos-secondary" data-id="${escapeHtml(id)}" aria-label="Restaurar: ${escapeHtml(titulo)}"
        onclick="restoreArchivedReceta(this.dataset.id)"${recetaAction ? ' disabled' : ''}>Restaurar</button>
    </li>`).join('');
}

async function toggleRecetasArchive() {
  if (recetasMode !== 'live' || recetaActionBusy) return;
  recetasArchiveOpen = !recetasArchiveOpen;
  if (recetasArchiveOpen) await loadRecetasArchive();
  else {
    recetasArchiveRequest++;
    renderRecetasArchive();
  }
}

async function loadRecetasArchive() {
  if (!recetasArchiveOpen || recetasMode !== 'live' || recetaActionBusy) return;
  const request = ++recetasArchiveRequest;
  recetasArchiveRows = null;
  recetasArchiveError = '';
  renderRecetasArchive();
  try {
    const rows = requireList(await fetchJSON(`${RECETAS_PATH}/archivadas`), 'recetas')
      .map((row) => ({ ...row, id: canonicalId(row.id) }));
    if (request !== recetasArchiveRequest) return;
    recetasArchiveRows = rows;
  } catch (error) {
    if (request !== recetasArchiveRequest) return;
    recetasArchiveError = error.status === 401 ? 'Volvé a iniciar sesión para ver las archivadas.'
      : error.status === 403 ? 'La sesión no tiene permiso para ver las archivadas.'
      : 'No se pudieron cargar las recetas archivadas.';
  }
  renderRecetasArchive();
}

async function restoreArchivedReceta(id) {
  if (recetasMode !== 'live' || !recetasArchiveOpen || recetaAction || recetaActionBusy || recetaBusy || recetaElement('dialog').open) return;
  const recipe = recetasArchiveRows?.find((row) => row.id === id);
  if (!recipe || !Number.isSafeInteger(recipe.version) || recipe.version < 1) return;
  recetaAction = { id, version: recipe.version, titulo: recipe.titulo, activa: true };
  await applyRecetaAction();
}

async function deleteReceta(id) {
  if (recetasMode !== 'live' || recetaAction || recetaActionBusy || recetaBusy || recetaElement('dialog').open) return;
  const recipe = DATA.recetas.find((row) => row.id === id);
  if (!recipe || !Number.isSafeInteger(recipe.version) || recipe.version < 1) return;
  if (!window.confirm(`¿Borrar «${recipe.titulo}» del recetario? Podés restaurarla desde Archivadas.`)) return;
  recetaAction = { id, version: recipe.version, titulo: recipe.titulo, activa: false };
  await applyRecetaAction();
}

async function retryRecetaAction() {
  if (recetasMode !== 'live' || recetaActionBusy || recetaBusy || recetaElement('dialog').open) return;
  if (!recetaAction && recetaUndo) {
    recetaAction = { ...recetaUndo, activa: true };
    recetaUndo = null;
  }
  if (recetaAction) await applyRecetaAction();
}

async function applyRecetaAction() {
  const action = recetaAction;
  const { id, version, titulo, activa } = action;
  const status = recetaElement('action-status');
  let refreshList = false;
  recetaActionBusy = true;
  status.textContent = action.accepted ? 'Verificando…' : activa ? 'Restaurando…' : 'Borrando…';
  renderRecetasList();
  try {
    if (!action.accepted) {
      const response = await fetch(`${RECETAS_PATH}/${id}`, {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version, activa }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        if ((response.status === 409 && error?.code === 'version_desactualizada') || response.status === 404) {
          recetaAction = null;
          refreshList = true;
          status.textContent = 'La receta cambió o ya no está disponible. Revisá la lista actualizada.';
          return;
        }
        if ([400, 401, 403, 405, 413, 415, 422].includes(response.status)) {
          recetaAction = null;
          status.textContent = response.status === 401 ? 'La sesión venció. Volvé a iniciar sesión.'
            : response.status === 403 ? 'La sesión no tiene permiso para realizar esta acción.'
            : 'El recetario rechazó la acción. Actualizá la lista antes de volver a intentarla.';
          return;
        }
        throw new Error('No se confirmó la escritura');
      }
      const returned = await response.json();
      if (canonicalId(returned?.id) !== id || returned.activa !== activa || returned.version !== version + 1 ||
          !Number.isSafeInteger(returned.version)) throw new Error('Respuesta inválida');
      action.accepted = returned.version;
      if (!activa) archivedRecetas.set(id, returned.version);
    }

    const rows = await fetchRecetasList();
    const row = rows.find((item) => item.id === id);
    const matches = activa ? Number.isSafeInteger(row?.version) && row.version >= action.accepted : !row;
    if (!matches) {
      let laterVersion = row?.version;
      if (activa && !row) {
        const archived = requireList(await fetchJSON(`${RECETAS_PATH}/archivadas`), 'recetas');
        laterVersion = archived.find((item) => canonicalId(item.id) === id)?.version;
      }
      if (!Number.isSafeInteger(laterVersion) || laterVersion <= action.accepted) {
        throw new Error('La lista todavía no refleja el cambio');
      }
      if (recetaUndo?.id === id) recetaUndo = null;
      status.textContent = 'La receta volvió a cambiar. Revisá la lista actualizada.';
    } else {
      if (!activa) recetaUndo = { id, titulo, version: action.accepted };
      else if (recetaUndo?.id === id) recetaUndo = null;
      status.textContent = activa ? `Receta restaurada: ${titulo}.` : `Receta borrada: ${titulo}. Podés restaurarla desde Archivadas.`;
    }
    DATA.recetas = rows;
    recetaAction = null;
  } catch {
    status.textContent = action.accepted
      ? 'No se pudo verificar el cambio en la lista. Volvé a verificar sin reenviar la acción.'
      : 'No se pudo confirmar la acción. Podés reintentar sin cambiar la versión.';
  } finally {
    recetaActionBusy = false;
    if (refreshList) await ensureRecetasLoaded(true);
    else {
      renderRecetasList();
      if (!recetaAction) await loadRecetasArchive();
    }
    const button = recetaElement('action');
    if (currentView === 'recetas' && [document.body, button].includes(document.activeElement)) {
      (button.hidden ? document.getElementById('recetas-search') : button).focus();
    }
  }
}

function addRecetaRow(section, value, focus = false) {
  const list = recetaElement(section);
  if (list.children.length >= 200) {
    recetaElement('error').textContent = 'Podés agregar hasta 200 filas por sección.';
    return;
  }
  const row = recetaElement(`${section}-template`).content.firstElementChild.cloneNode(true);
  const fields = section === 'ingredientes' ? ['nombre', 'cantidad', 'unidad'] : ['paso'];
  for (const name of fields) recetaField(row, name).value = (name === 'paso' ? value : value?.[name]) ?? '';
  list.append(row);
  if (focus) recetaField(row, fields[0]).focus();
}

async function openRecetaEditor(id = null) {
  const dialog = recetaElement('dialog');
  if (recetasMode !== 'live' || recetaBusy || recetaActionBusy || dialog.open) return;
  recetaDraft = null;
  recetaElement('feedback').textContent = '';
  recetaElement('editor-title').textContent = id == null ? 'Nueva receta' : 'Editar receta';
  recetaElement('error').textContent = '';
  recetaElement('titulo').value = '';
  recetaElement('porciones').value = '1';
  for (const section of ['ingredientes', 'pasos']) recetaElement(section).replaceChildren();
  recetaElement('save').disabled = true;
  recetaElement('save').textContent = 'Guardar receta';
  recetaElement('fields').disabled = true;
  recetaBusy = true;
  dialog.showModal();
  try {
    let recipe;
    if (id != null) {
      id = canonicalId(id);
      recetaElement('error').textContent = 'Cargando receta…';
      recipe = await fetchJSON(`${RECETAS_PATH}/${id}`);
      if (canonicalId(recipe?.id) !== id || !Number.isSafeInteger(recipe.version) || recipe.version < 1) {
        throw new Error('Respuesta inválida');
      }
    }
    recetaElement('titulo').value = recipe?.titulo ?? '';
    recetaElement('porciones').value = String(recipe?.porciones ?? 1);
    for (const section of ['ingredientes', 'pasos']) {
      const values = recipe?.[section] ?? [undefined];
      for (const value of values) addRecetaRow(section, value);
    }
    recetaDraft = { id, version: recipe?.version, key: id == null ? `web:${crypto.randomUUID()}` : null };
    recetaElement('error').textContent = '';
    recetaElement('save').disabled = false;
  } catch (error) {
    recetaElement('error').textContent = error.status === 401 ? 'La sesión venció. Volvé a iniciar sesión.'
      : 'No se pudo abrir la receta. Cerrá el editor y volvé a intentar.';
  } finally {
    recetaBusy = false;
    recetaElement('fields').disabled = !recetaDraft;
    if (recetaDraft) recetaElement('titulo').focus();
  }
}

function collectReceta() {
  const titulo = recetaElement('titulo').value.trim();
  if (!titulo || titulo.length > 200) throw new Error('Escribí un título de hasta 200 caracteres.');
  const porciones = Number(recetaElement('porciones').value);
  if (!Number.isInteger(porciones) || porciones < 1 || porciones > 9999) {
    throw new Error('Ingresá un número entero de porciones entre 1 y 9999.');
  }
  const ingredientes = [...recetaElement('ingredientes').children].map((row, i) => {
    const nombre = recetaField(row, 'nombre').value.trim();
    const unidad = recetaField(row, 'unidad').value.trim();
    const raw = recetaField(row, 'cantidad').value.trim();
    const cantidad = raw === '' ? null : Number(raw);
    if (!nombre || nombre.length > 300) throw new Error(`Revisá el nombre del ingrediente ${i + 1}.`);
    if (unidad.length > 400) throw new Error(`Revisá la unidad del ingrediente ${i + 1}.`);
    if (cantidad !== null && (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 1e12)) {
      throw new Error(`La cantidad del ingrediente ${i + 1} debe ser positiva y no superar 1 billón.`);
    }
    return { nombre, cantidad, unidad: unidad || null };
  });
  const pasos = [...recetaElement('pasos').children].map((row, i) => {
    const text = recetaField(row, 'paso').value.trim();
    if (!text || text.length > 4000) throw new Error(`Completá o quitá el paso ${i + 1}.`);
    return text;
  });
  if (recetaDraft.id == null && (!ingredientes.length || !pasos.length)) {
    throw new Error('Agregá al menos un ingrediente y un paso de preparación.');
  }
  return { titulo, porciones, ingredientes, pasos };
}

function closeRecetaEditor(event) {
  if (recetaBusy) { event?.preventDefault(); return; }
  if (!event) recetaElement('dialog').close();
}

function verifyReceta(recipe, sent, expectedId) {
  const id = canonicalId(recipe?.id);
  if ((expectedId != null && id !== expectedId) ||
      !Number.isSafeInteger(recipe.version) || recipe.version < 1 || recipe.titulo !== sent.titulo ||
      recipe.porciones !== sent.porciones ||
      !Array.isArray(recipe.ingredientes) || recipe.ingredientes.length !== sent.ingredientes.length ||
      !sent.ingredientes.every((ing, i) => {
        const stored = recipe.ingredientes[i];
        return stored && stored.nombre === ing.nombre && stored.cantidad === ing.cantidad && stored.unidad === ing.unidad;
      }) || !Array.isArray(recipe.pasos) || recipe.pasos.length !== sent.pasos.length ||
      !sent.pasos.every((paso, i) => recipe.pasos[i] === paso)) {
    throw new Error('La receta devuelta no coincide con el envío');
  }
  return id;
}

async function saveReceta(event) {
  event.preventDefault();
  if (!recetaElement('dialog').open || !recetaDraft || recetaBusy || recetaDraft.conflict || recetasMode !== 'live') return;
  const errorBox = recetaElement('error');
  const { id, version, key } = recetaDraft;
  const creating = id == null;
  let body = recetaDraft.pendingBody;
  if (!body) {
    let payload;
    try { payload = collectReceta(); } catch (error) { errorBox.textContent = error.message; return; }
    Object.assign(payload, creating ? { clave_ingesta: key, allow_duplicado: false } : { version });
    body = JSON.stringify(payload);
  }
  recetaBusy = true;
  recetaElement('fields').disabled = true;
  recetaElement('save').disabled = true;
  recetaElement('cancel').disabled = true;
  errorBox.textContent = recetaDraft.savedId ? 'Verificando…' : 'Guardando…';
  try {
    const sent = JSON.parse(body);
    if (!recetaDraft.savedId) {
      const response = await fetch(creating ? RECETAS_PATH : `${RECETAS_PATH}/${id}`, {
        method: creating ? 'POST' : 'PATCH', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body,
      });
      if (!response.ok) {
        if (response.status === 409) {
          const conflict = await response.json().catch(() => null);
          if (!creating && conflict?.code === 'version_desactualizada') {
            recetaDraft.conflict = true;
            errorBox.textContent = 'Hay otra versión de esta receta. Copiá tus cambios antes de cerrar y volvé a abrirla para revisar la versión actual.';
          } else if (creating && conflict?.code === 'receta_duplicada') {
            recetaDraft.pendingBody = null;
            errorBox.textContent = 'Ya existe una receta con ese título. Revisá el título y volvé a intentar.';
          } else {
            errorBox.textContent = conflict?.error === 'base de datos ocupada; reintentar.'
              ? 'La base de datos está ocupada. Reintentá en unos segundos.'
              : 'No se pudo guardar por un conflicto temporal. Reintentá en unos segundos.';
          }
        } else if (response.status === 401) {
          errorBox.textContent = 'La sesión venció. Copiá tus cambios antes de volver a iniciar sesión.';
        } else if (response.status === 413 || response.status === 400 || response.status === 422) {
          // This attempt was rejected. Permit corrections, but retain the original
          // intake key: an earlier timed-out attempt might have committed.
          recetaDraft.pendingBody = null;
          errorBox.textContent = response.status === 413
            ? 'La receta supera el tamaño permitido. Acortá el contenido y volvé a intentar.'
            : 'El recetario no aceptó los datos. Revisá los campos antes de volver a guardar.';
        } else {
          throw new Error('No se confirmó la escritura');
        }
        return;
      }
      const returned = await response.json();
      try {
        recetaDraft.savedId = verifyReceta(returned, sent, id);
      } catch (error) {
        if (!creating || response.status !== 200 || !Number.isSafeInteger(returned?.version) || returned.version < 1) throw error;
        const existingId = canonicalId(returned.id);
        recetaDraft.pendingBody = null;
        recetaDraft.conflict = true;
        errorBox.textContent = `El envío anterior ya creó la ficha #${existingId}. Estos cambios no se guardaron. Copialos antes de cerrar y editá la ficha existente.`;
        return;
      }
      recetaDraft.pendingBody = body;
    }
    // If this read fails, retry verification only, not the accepted write.
    const savedId = recetaDraft.savedId;
    verifyReceta(await fetchJSON(`${RECETAS_PATH}/${savedId}`), sent, savedId);
    recetaElement('dialog').close();
    recetaDraft = null;
    await ensureRecetasLoaded(true);
    recetaElement('feedback').textContent = recetasMode === 'live' ? 'Receta guardada.'
      : 'Receta guardada, pero no se pudo actualizar la lista. Reintentá la conexión para verla.';
  } catch {
    if (!recetaDraft) return;
    if (creating) recetaDraft.pendingBody = body;
    errorBox.textContent = recetaDraft.savedId
      ? 'No se pudo verificar la receta guardada. Volvé a verificar sin reenviar los cambios.'
      : creating ? 'No se pudo confirmar el alta. Reintentá el envío original antes de editar los campos.'
        : 'No se pudo confirmar el guardado. Conservamos el borrador; podés reintentar.';
  } finally {
    recetaBusy = false;
    recetaElement('fields').disabled = Boolean(recetaDraft?.pendingBody);
    recetaElement('save').disabled = Boolean(recetaDraft?.conflict);
    recetaElement('save').textContent = recetaDraft?.savedId ? 'Verificar guardado'
      : recetaDraft?.pendingBody ? 'Reintentar envío' : 'Guardar receta';
    recetaElement('cancel').disabled = false;
  }
}

// ── VISTA INVENTARIO ─────────────────────────────────────────────────────

// Cotización USD→ARS "de hoy": persiste en localStorage (brief t_0e38e74e
// punto 3), nunca en DATA.inventario — es un dato de UI, no del dominio.
function getInventarioCotizacion() {
  try {
    const stored = parseFloat(localStorage.getItem(INVENTARIO_COTIZACION_STORAGE_KEY));
    if (Number.isFinite(stored) && stored > 0) return stored;
  } catch { /* localStorage puede no estar disponible (modo privado, etc.) */ }
  return INVENTARIO_COTIZACION_DEFAULT;
}

// Único "Cot. hoy" para toda la tabla (como el legacy): este handler sirve
// tanto para el input de la barra superior como para el input inline de CADA
// fila (mismo patrón que onCotizacionChange en reference-legacy/inventario-
// index.html). En vez de volver a renderizar toda la vista (lo que reconstruye
// los <input> y le hace perder el foco/cursor al que el usuario está
// tipeando), actualiza en el lugar: sincroniza el resto de los inputs "Cot.
// hoy" sin tocar el que tiene el foco (document.activeElement), vuelve a
// pintar las 4 cards (no tienen inputs, así que no hay foco que perder) y
// recalcula sólo las celdas Reventa/Venta JD/Venta Pinki de cada fila por id —
// el resto de las columnas (ARS pagado, USD compra, % JD/Pinki, ARS JD/Pinki)
// no depende de la cotización de hoy.
function setInventarioCotizacion(raw) {
  const value = parseFloat(raw);
  if (!Number.isFinite(value) || value <= 0) return;
  try { localStorage.setItem(INVENTARIO_COTIZACION_STORAGE_KEY, String(value)); } catch { /* ver getInventarioCotizacion */ }
  if (currentView !== 'inventario') return;

  const globalInput = document.getElementById('inventario-cotizacion-input');
  if (globalInput && document.activeElement !== globalInput) globalInput.value = value;
  inventarioRowsRendered.forEach((row) => {
    const input = document.getElementById(`inv-cot-${row.id}`);
    if (input && document.activeElement !== input) input.value = value;
  });

  const estadoRows = inventarioFiltroEstado
    ? DATA.inventario.filter((item) => (item.estado || 'Activo') === inventarioFiltroEstado)
    : DATA.inventario;
  renderInventarioCards(estadoRows, value);

  inventarioRowsRendered.forEach((row) => {
    if (row.usd === null) return;
    const pctPinki = 100 - row.pctJD;
    const reventa = row.usd * value;
    const ventaJD = row.usd * value * row.pctJD / 100;
    const ventaPinki = row.usd * value * pctPinki / 100;
    const reventaEl = document.getElementById(`inv-reventa-${row.id}`);
    const jdEl = document.getElementById(`inv-venta-jd-${row.id}`);
    const pinkiEl = document.getElementById(`inv-venta-pinki-${row.id}`);
    if (reventaEl) reventaEl.textContent = fmtARS(Math.round(reventa));
    if (jdEl) jdEl.textContent = fmtARS(Math.round(ventaJD));
    if (pinkiEl) pinkiEl.textContent = fmtARS(Math.round(ventaPinki));
  });
}

function setInventarioFiltroEstado(estado) {
  inventarioFiltroEstado = estado;
  if (currentView === 'inventario') renderInventarioView();
}

// USD "de compra" de un bien, misma cuenta que el legacy (usdCompra en
// reference-legacy/inventario-index.html): precio_usd_compra si viene
// explícito (incluido 0: se chequea con Number.isFinite, nunca `> 0`, para
// no tratar un 0 real como "sin dato" — hallazgo 2 del revisor 46d4f3d5); si
// falta, se deriva de precio_ars/cotizacion_usd_compra (la cotización de LA
// COMPRA, no la de hoy). Si tampoco hay esos dos datos, devuelve `null`: no
// hay forma de saber el USD sin inventar un valor mezclando el valor en ARS
// con la cotización de HOY (eso haría parecer un recálculo real donde no lo
// hay). El caller lo muestra como "—" (brief t_0e38e74e v2, punto 1).
function inventarioUsdCompra(item) {
  const explicito = parseFloat(item.precio_usd_compra);
  if (item.precio_usd_compra !== null && item.precio_usd_compra !== undefined && Number.isFinite(explicito)) {
    return explicito;
  }
  const ars = parseFloat(item.precio_ars);
  const cotCompra = parseFloat(item.cotizacion_usd_compra);
  if (item.precio_ars !== null && item.precio_ars !== undefined && Number.isFinite(ars) && Number.isFinite(cotCompra) && cotCompra > 0) {
    return ars / cotCompra;
  }
  return null;
}

// proporcion_jd es nullable (bienes migrados antes de esta extensión o sin
// backfill legacy aplicado): sin valor numérico válido entre 0 y 100, se
// asume 50/50 — mismo default que insert_inventario_bien aplica al crear un
// bien nuevo sin especificarlo, y que la fórmula del legacy (proporcion_jd ??
// 50).
function inventarioPctJD(item) {
  const pct = parseFloat(item.proporcion_jd);
  return Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : 50;
}

// Repuebla los <select> de categoría/ubicación con los valores presentes en
// DATA.inventario, preservando la selección actual si sigue siendo válida.
function renderInventarioOptions() {
  const catSelect = document.getElementById('inventario-filtro-categoria');
  const locSelect = document.getElementById('inventario-filtro-ubicacion');
  if (!catSelect || !locSelect) return;
  const categorias = [...new Set(DATA.inventario.map((item) => item.categoria).filter(Boolean))].sort();
  const ubicaciones = [...new Set(DATA.inventario.map((item) => item.ubicacion).filter(Boolean))].sort();
  const catValue = catSelect.value;
  const locValue = locSelect.value;
  catSelect.innerHTML = '<option value="">Todas las categorías</option>' +
    categorias.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  locSelect.innerHTML = '<option value="">Todas las ubicaciones</option>' +
    ubicaciones.map((u) => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('');
  if (categorias.includes(catValue)) catSelect.value = catValue;
  if (ubicaciones.includes(locValue)) locSelect.value = locValue;
}

// Las 4 cards reflejan el filtro de ESTADO actual (igual que el legacy, cuyo
// render() recalcula sobre `filtered` = items del estado elegido), pero no los
// filtros de búsqueda/categoría/ubicación de la tabla — mismo criterio que el
// resto de los cards de totales del dashboard. La 4ta card ("Ítems activos")
// es la excepción: cuenta TODO DATA.inventario en estado Activo, sin importar
// qué pestaña de estado esté seleccionada (igual que el legacy).
// `inventarioUsdCompra(item) || 0`: un bien sin USD conocido no aporta nada a
// la suma (sumar 0 u omitirlo da el mismo total) — no hace falta filtrar la
// lista aparte, igual que usdCompra() en el legacy (siempre devuelve un
// número, nunca null).
function renderInventarioCards(items, cotizacionHoy) {
  const totalUsd = items.reduce((acc, item) => acc + (inventarioUsdCompra(item) || 0), 0);
  const jdUsd = items.reduce((acc, item) => acc + (inventarioUsdCompra(item) || 0) * inventarioPctJD(item) / 100, 0);
  const pinkiUsd = totalUsd - jdUsd;
  const activos = DATA.inventario.filter((item) => (item.estado || 'Activo') === 'Activo').length;

  // Math.round antes de formatear: igual que el legacy (fmtARS/fmtUSD ahí
  // redondean siempre a entero), para que coincida con la captura de Juan.
  document.getElementById('inv-total-usd').textContent = fmtUSD(Math.round(totalUsd));
  document.getElementById('inv-total-ars').textContent = `≈ ${fmtARS(Math.round(totalUsd * cotizacionHoy))} ARS hoy`;
  document.getElementById('inv-jd-usd').textContent = fmtUSD(Math.round(jdUsd));
  document.getElementById('inv-jd-ars').textContent = `≈ ${fmtARS(Math.round(jdUsd * cotizacionHoy))} ARS hoy`;
  document.getElementById('inv-pinki-usd').textContent = fmtUSD(Math.round(pinkiUsd));
  document.getElementById('inv-pinki-ars').textContent = `≈ ${fmtARS(Math.round(pinkiUsd * cotizacionHoy))} ARS hoy`;
  document.getElementById('inv-count-activos').textContent = String(activos);
  document.getElementById('inv-count-sub').textContent = `${activos} bien${activos === 1 ? '' : 'es'} activo${activos === 1 ? '' : 's'}`;
}

// Tabla idéntica al legacy (columnas y orden — brief t_0e38e74e v2, punto 1),
// más la columna Reventa (ARS hoy) que agregó Juan en el ajuste final (QA de
// Juan 2026-10-23): Descripción | Categoría | Fecha | ARS pagado | Cot. compra |
// USD compra | % JD | % Pinki | ARS JD | ARS Pinki | Cot. hoy |
// Reventa (ARS hoy) | Venta JD | Venta Pinki | Estado | acciones. La
// ubicación y las notas van como subtexto bajo la descripción (no son columna
// propia del legacy). Reventa = USD de compra (el mismo que usan Venta
// JD/Pinki, incluido el derivado) × la cotización de hoy, sin repartir por
// persona.
function renderInventarioView() {
  renderInventarioOptions();
  const content = document.getElementById('inventario-content');
  if (!content) return;

  const cotizacionHoy = getInventarioCotizacion();
  const cotizacionInput = document.getElementById('inventario-cotizacion-input');
  // No pisar el input mientras el usuario está escribiendo en él.
  if (cotizacionInput && document.activeElement !== cotizacionInput) cotizacionInput.value = cotizacionHoy;

  document.querySelectorAll('#inventario-estado-filter .persona-btn').forEach((b) => {
    const active = b.dataset.estado === inventarioFiltroEstado;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });

  const estadoRows = inventarioFiltroEstado
    ? DATA.inventario.filter((item) => (item.estado || 'Activo') === inventarioFiltroEstado)
    : DATA.inventario;
  renderInventarioCards(estadoRows, cotizacionHoy);

  const query = (document.getElementById('inventario-search')?.value || '').trim().toLowerCase();
  const catFiltro = document.getElementById('inventario-filtro-categoria')?.value || '';
  const locFiltro = document.getElementById('inventario-filtro-ubicacion')?.value || '';

  const rows = estadoRows.filter((item) => {
    if (catFiltro && item.categoria !== catFiltro) return false;
    if (locFiltro && item.ubicacion !== locFiltro) return false;
    if (query) {
      const haystack = `${item.nombre || ''} ${item.notas || ''}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  }).sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));

  const countEl = document.getElementById('inventario-count');
  if (countEl) countEl.textContent = `${rows.length} de ${estadoRows.length}`;

  const disabled = !liveMode || !inventoryAvailable || writePending || reloadPending || reloadFailed;

  if (!DATA.inventario.length) {
    inventarioRowsRendered = [];
    content.innerHTML = liveMode
      ? '<div class="empty-state">Todavía no hay bienes cargados.</div>'
      : '<div class="empty-state">Snapshot de solo lectura: sin datos de inventario disponibles sin conexión autenticada.</div>';
    return;
  }
  if (!rows.length) {
    inventarioRowsRendered = [];
    content.innerHTML = '<div class="empty-state">Sin bienes que coincidan con la búsqueda o los filtros.</div>';
    return;
  }

  const rowsForLiveUpdate = [];
  const bodyHtml = rows.map((item) => {
    const rowId = canonicalId(item.id);
    const ars = parseFloat(item.precio_ars) || 0;
    const cotCompra = parseFloat(item.cotizacion_usd_compra) || 0;
    const usd = inventarioUsdCompra(item);
    const pctJD = inventarioPctJD(item);
    const pctPinki = 100 - pctJD;
    const arsJD = ars * pctJD / 100;
    const arsPinki = ars * pctPinki / 100;
    const reventa = usd === null ? null : usd * cotizacionHoy;
    const ventaJD = usd === null ? null : usd * cotizacionHoy * pctJD / 100;
    const ventaPinki = usd === null ? null : usd * cotizacionHoy * pctPinki / 100;
    const estado = item.estado || 'Activo';
    rowsForLiveUpdate.push({ id: rowId, usd, pctJD });

    return `<tr>
      <td data-label="Descripción" class="td-desc"><strong>${escapeHtml(item.nombre)}</strong>${item.ubicacion ? `<div class="td-muted td-ubicacion">${escapeHtml(item.ubicacion)}</div>` : ''}${item.notas ? `<div class="td-muted">${escapeHtml(item.notas)}</div>` : ''}</td>
      <td data-label="Categoría" class="td-muted">${escapeHtml(item.categoria)}</td>
      <td data-label="Fecha" class="td-muted">${escapeHtml(item.fecha_adquisicion ? item.fecha_adquisicion.slice(0, 7) : null)}</td>
      <td data-label="ARS pagado" class="td-amount">${ars ? fmtARS(Math.round(ars)) : '—'}</td>
      <td data-label="Cot. compra" class="td-amount td-muted">${cotCompra ? fmtARS(Math.round(cotCompra)) : '—'}</td>
      <td data-label="USD compra" class="td-amount">${usd === null ? '—' : fmtUSD(Math.round(usd))}</td>
      <td data-label="% JD" class="td-amount td-muted">${pctJD}%</td>
      <td data-label="% Pinki" class="td-amount td-muted">${pctPinki}%</td>
      <td data-label="ARS JD" class="td-amount inv-color-jd">${ars ? fmtARS(Math.round(arsJD)) : '—'}</td>
      <td data-label="ARS Pinki" class="td-amount inv-color-pinki">${ars ? fmtARS(Math.round(arsPinki)) : '—'}</td>
      <td data-label="Cot. hoy" class="td-amount">
        <input type="number" class="cot-inline" id="inv-cot-${rowId}" value="${cotizacionHoy}" min="1" step="1"
          oninput="setInventarioCotizacion(this.value)" aria-label="Cotización de hoy para ${escapeHtml(item.nombre)}">
      </td>
      <td data-label="Reventa (ARS hoy)" class="td-amount" id="inv-reventa-${rowId}">${reventa === null ? '—' : fmtARS(Math.round(reventa))}</td>
      <td data-label="Venta JD" class="td-amount inv-color-jd" id="inv-venta-jd-${rowId}">${ventaJD === null ? '—' : fmtARS(Math.round(ventaJD))}</td>
      <td data-label="Venta Pinki" class="td-amount inv-color-pinki" id="inv-venta-pinki-${rowId}">${ventaPinki === null ? '—' : fmtARS(Math.round(ventaPinki))}</td>
      <td data-label="Estado"><span class="badge badge-${estado.toLowerCase()}">${escapeHtml(estado.toUpperCase())}</span></td>
      <td data-label="Acciones">
        <button type="button" class="fijos-secondary table-action" data-write-action data-requires="inventory" data-id="${escapeHtml(rowId)}" onclick="openForm('inventory-edit', this.dataset.id)" aria-label="Editar bien ${escapeHtml(item.nombre)}" ${disabled ? 'disabled' : ''}>Editar</button>
        <button type="button" class="fijos-secondary table-action btn-delete" data-write-action data-requires="inventory" data-id="${escapeHtml(rowId)}" onclick="openForm('inventory-delete', this.dataset.id)" aria-label="Borrar bien ${escapeHtml(item.nombre)}" ${disabled ? 'disabled' : ''}>borrar</button>
      </td>
    </tr>`;
  }).join('');
  inventarioRowsRendered = rowsForLiveUpdate;

  content.innerHTML = `<div class="table-scroll"><table id="tabla-inventario">
    <thead><tr>
      <th>Descripción</th><th>Categoría</th><th>Fecha</th>
      <th class="td-amount">ARS pagado</th><th class="td-amount">Cot. compra</th><th class="td-amount">USD compra</th>
      <th class="td-amount">% JD</th><th class="td-amount">% Pinki</th>
      <th class="td-amount">ARS JD</th><th class="td-amount">ARS Pinki</th>
      <th class="td-amount">Cot. hoy</th><th class="td-amount">Reventa (ARS hoy)</th>
      <th class="td-amount">Venta JD</th><th class="td-amount">Venta Pinki</th>
      <th>Estado</th><th>Acciones</th>
    </tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table></div>`;
}

// ── IMPRIMIR / PDF (GASTOS) ──────────────────────────────────────────────

// Arma un resumen imprimible aparte del dashboard (ver .print-summary en
// style.css + @media print): reutiliza exactamente los mismos filtros y
// helpers que renderGastosView para no introducir una segunda fuente de
// verdad contable. Donde falta una fuente de datos, se deja constancia en
// vez de mostrar $0 (que se leería como "no hay gasto/deuda").
function printGastosResumen() {
  clearArranquePrintMode();
  renderPrintSummary();
  window.print();
}

function renderPrintSummary() {
  const el = document.getElementById('print-summary');
  if (!el) return;

  const periodLabel = period.type === 'month'
    ? mesLabel(period.refMonth)
    : period.type === 'all' ? `Todo el historial disponible (${period.from} a ${period.to})`
      : (period.from && period.to) ? `${period.from} a ${period.to}` : 'Período sin fechas disponibles';
  const generatedAt = new Date().toLocaleString('es-AR');

  let html = `
    <h1>LIFE — Resumen de gastos</h1>
    <p>Período: <strong>${escapeHtml(periodLabel)}</strong> · filtro: ${escapeHtml(PERSONA_FILTRO_LABELS[personaFiltro])} · generado el ${escapeHtml(generatedAt)}</p>`;

  if (DATA.loadErrors.gastos) {
    html += '<p class="print-missing">⚠ No se pudo cargar data/gastos.json: sin datos de gastos, cuotas ni desglose JD/Pinki para este resumen.</p>';
  } else {
    const rows = applyPersonaFiltro(filterGastosPeriod(period.from, period.to));
    const varRows = rows.filter((r) => (parseInt(r.cuota_nro, 10) || 1) === 1);
    const varTotal = varRows.reduce((total, row) => total + expenseAmount(row), 0);
    let sub1 = 0, sub2 = 0;
    varRows.forEach((r) => {
      const monto = parseFloat(r.monto) || 0;
      const { pct1, pct2 } = getRowPct(r);
      sub1 += monto * pct1 / 100;
      sub2 += monto * pct2 / 100;
    });
    const cuotasRows = applyPersonaFiltro(filterCuotasComprometidas(period.from, period.to))
      .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    const cuotasTotal = cuotasRows.reduce((total, row) => total + expenseAmount(row), 0);

    const months = fixedMonths().length;
    const fijos = DATA.loadErrors.fijos ? [] : activeFijos()
      .filter((row) => fixedAmount(row, fixedCutoffDate().slice(0, 7), personaFiltro) !== null);
    const fijosTotal = DATA.loadErrors.fijos ? null : computeFixedForPersona(personaFiltro);
    const { total, partial } = gastosTotalState(varTotal, fijosTotal, cuotasTotal, fijosTotal !== null);

    html += `
      <h2>Total del período</h2>
      <table>
        <tr><th>Concepto</th><th>Monto</th></tr>
        <tr><td>Gastos variables</td><td>${fmtARS(varTotal)}</td></tr>
        <tr><td>Fijos${months > 1 ? ` (${months} meses, según vigencia)` : ''}</td><td>${DATA.loadErrors.fijos ? 'no disponible' : fmtARS(fijosTotal)}</td></tr>
        <tr><td>Cuotas comprometidas</td><td>${fmtARS(cuotasTotal)}</td></tr>
        <tr><td><strong>Total del período</strong></td><td><strong>${total === null ? 'no disponible' : fmtARS(total)}</strong></td></tr>
      </table>
      ${partial !== null ? `<p class="print-missing">⚠ Total parcial sin fijos: ${fmtARS(partial)}. Falta el archivo de fijos.</p>` : ''}
      ${DATA.loadErrors.resumen ? '<p class="print-missing">⚠ No se pudo cargar data/resumen_meses.json — las filas sin proporción explícita usan 50/50 por defecto, no la proporción real de ese mes.</p>' : ''}

      <h2>Desglose por persona (gastos variables)</h2>
      <table>
        <tr><th>Persona</th><th>Corresponde</th></tr>
        <tr><td>${escapeHtml(P1)}</td><td>${fmtARS(sub1)}</td></tr>
        <tr><td>${escapeHtml(P2)}</td><td>${fmtARS(sub2)}</td></tr>
      </table>
      <p class="print-note">Este desglose muestra gastos variables. Los fijos se informan arriba por separado.</p>

      <h2>Gastos fijos</h2>
      ${DATA.loadErrors.fijos
        ? '<p class="print-missing">⚠ No se pudo cargar data/gastos_fijos.json — sin listado de fijos para este resumen.</p>'
        : fijos.length
          ? `<table>
              <tr><th>Nombre</th><th>Responsable</th><th>Periodicidad</th><th>Mensual</th></tr>
              ${fijos.map((f) => `<tr>
                <td>${escapeHtml(f.nombre)}</td>
                <td>${f.responsable ? escapeHtml(f.responsable) : 'no especificado en los datos'}</td>
                <td>${escapeHtml(f.periodicidad)}${f.periodicidad === 'bimestral' ? ' (prorrateado ÷2, evita duplicar el bimestre)' : ''}</td>
                <td>${fixedAmountLabel(f, fixedCutoffDate().slice(0, 7), personaFiltro)}</td>
              </tr>`).join('')}
            </table>
            <p class="print-note">Listado al corte del ${fijosDateLabel(fixedCutoffDate())}. El total del período usa la versión vigente de cada mes.</p>`
          : '<p class="print-note">Sin fijos activos.</p>'}

      <h2>Cuotas comprometidas</h2>
      ${cuotasRows.length
        ? `<table>
            <tr><th>Fecha</th><th>Descripción</th><th>Cuota</th><th>Monto</th></tr>
            ${cuotasRows.map((r) => `<tr>
              <td>${r.fecha || '—'}</td>
              <td>${escapeHtml(r.descripcion_original)}</td>
              <td>${cuotaLabel(r)}</td>
              <td>${expenseAmountLabel(r)}</td>
            </tr>`).join('')}
          </table>`
        : '<p class="print-note">Sin cuotas comprometidas en este período.</p>'}`;
  }

  html += '<h2>Deuda pendiente</h2>';
  if (DATA.loadErrors.deudaPendiente || !DATA.deudaPendiente) {
    html += '<p class="print-missing">⚠ No hay un saldo de deuda pendiente confirmado para este resumen.</p>';
  } else {
    const { total, gastos, meses, fijosOk } = deudaTotal();
    const filas = [['Gastos y deudas anotadas', gastos], ...meses.map((m) => [`Fijos de ${mesNombre(m.mes)}, sin cerrar`, m.saldo])];
    if (!fijosOk) html += '<p class="print-missing">⚠ Faltan los fijos: no se pudieron leer, la deuda está incompleta.</p>';
    if (gastos || meses.length) {
      html += `
        <p class="print-missing">⚠ Deuda ACTUAL, todavía NO saldada al momento de generar este resumen (no varía según el período elegido arriba).</p>
        <table>
          <tr><th>Concepto</th><th>Quién debe</th><th>Monto</th></tr>
          ${filas.map(([texto, saldo]) => `<tr><td>${texto}</td><td>${quienDebe(saldo)}</td><td>${fmtPesos(Math.abs(saldo))}</td></tr>`).join('')}
          ${fijosOk ? `<tr><td><strong>Total</strong></td><td>${quienDebe(total)}</td><td><strong>${fmtPesos(Math.abs(total))}</strong></td></tr>` : ''}
        </table>`;
    } else if (fijosOk) {
      html += '<p class="print-note">Sin deuda pendiente registrada — todo saldado.</p>';
    }
  }

  el.innerHTML = html;
}

// ── ARRANQUE DE MES (vista + PDF) ──────────────────────────────────────────
// Independiente del período y del filtro de persona de la pantalla: siempre
// es un mes calendario (anterior, actual o próximo) con su deuda pendiente
// hasta fin de ese mes (misma cifra que la card de deuda). El PDF sale de
// window.print sobre #arranque-print (1 hoja A4, a color).
// Quién pagó cada fijo se guarda en el servidor (/api/arranque/pagos), así
// JD y Pinki ven lo mismo desde sus celulares. "Cerrar el mes" va DESPUÉS de
// hacer la transferencia: salda la deuda incluida y guarda una foto del
// reporte; un mes cerrado se muestra siempre desde esa foto.
const arranqueState = {
  month: null, report: null, loading: false, error: null, generatedAt: null,
  pagos: {}, pagosPrev: {}, cierre: null, yaTransferido: null, reaperturas: [],
  confirming: false, reopening: false, actionError: null,
};

function arranqueMonthOptions() {
  const current = thisMonth();
  const shift = (ym, delta) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  return [shift(current, -1), current, shift(current, 1)];
}

function buildArranqueReport(month, debt, carryovers = []) {
  const rows = fijosVigentes(DATA.fijos, fijosLastDay(month));
  const items = rows.filter(isArranqueFijo).map((row) => {
    const { pct1, pct2 } = fixedAllocation(row, month);
    return {
      id: fixedGroupId(row), nombre: row.nombre, monto: Number(row.monto_mensual) || 0,
      medio_pago: row.medio_pago, subcategoria: row.subcategoria, periodicidad: row.periodicidad,
      tipo_proporcion: String(row.tipo_proporcion || '').toLowerCase(), pct1, pct2,
    };
  });
  const result = computeArranqueMes(items, debt);
  // Sólo lo que muestra la hoja: así la foto del cierre queda chica.
  const excluidosCredito = rows.filter((row) => row.responsable === 'Común' && !isArranqueFijo(row))
    .map((row) => ({ nombre: row.nombre, monto_mensual: Number(row.monto_mensual) || 0 }));
  const personales = rows.filter((row) => row.responsable !== 'Común')
    .map((row) => ({ nombre: row.nombre, responsable: row.responsable }));
  const proportion = arranqueProportionInfo(month);
  const usesDynamic = items.some((item) => item.tipo_proporcion !== '50/50' && item.tipo_proporcion !== 'custom');
  return {
    month, ...result, excluidosCredito, personales, proportion, usesDynamic,
    carryovers: (carryovers || []).map((a) => ({ fecha: a.fecha, deudor: a.deudor, acreedor: a.acreedor, monto: a.monto, ...(a.tipo === 'pago' ? { tipo: 'pago' } : {}) })),
  };
}

async function fetchArranqueDebt(month) {
  const summary = adaptSummary(await fetchJSON(`/api/summary?month=${encodeURIComponent(month)}`));
  if (summary.mes !== month) throw new Error('El resumen no coincide con el mes pedido.');
  return { debt: summary.debt_pending_through_month, carryovers: summary.debt_carryovers };
}

async function fetchArranquePagos(month) {
  const data = await fetchJSON(`/api/arranque?mes=${encodeURIComponent(month)}`);
  if (!data || data.mes !== month || typeof data.pagos !== 'object') throw new Error('Respuesta inválida: arranque');
  return data;
}

// Un mes cerrado se dibuja desde la foto guardada al cerrar.
function arranqueReportFromCierre(cierre) {
  const report = cierre.snapshot;
  const pagos = Object.fromEntries(report.lines.map((line) => [String(line.id),
    line.pagador === 'Ambos' ? { monto_jd: line.pagado_jd } : line.pagador]));
  return { report, pagos, generatedAt: new Date(cierre.cerrado_en) };
}

// Foto de una línea para el cierre: pagador 'JD' | 'Pinki' | 'Ambos' (+ pagado_jd).
function arranqueSnapshotLine(line, pago) {
  const base = { ...line, id: Number(line.id) };
  if (pago && typeof pago === 'object') return { ...base, pagador: 'Ambos', pagado_jd: pago.monto_jd };
  return { ...base, pagador: pago };
}

let arranqueReturnFocus = null;

function openArranque(month = thisMonth()) {
  arranqueReturnFocus = document.activeElement;
  document.getElementById('arranque-modal').hidden = false;
  document.body.classList.add('arranque-open');
  document.getElementById('arranque-title').focus();
  generateArranque(month);
}

function closeArranque() {
  if (writePending) return;
  if (document.getElementById('arranque-modal').hidden) return;
  document.getElementById('arranque-modal').hidden = true;
  document.body.classList.remove('arranque-open');
  arranqueState.confirming = false;
  clearArranquePrintMode();
  if (arranqueReturnFocus && typeof arranqueReturnFocus.focus === 'function') arranqueReturnFocus.focus();
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !document.getElementById('arranque-modal')?.hidden) closeArranque();
});

async function generateArranque(month) {
  if (writePending || reloadPending) return;
  Object.assign(arranqueState, {
    month, report: null, loading: true, error: null, confirming: false, reopening: false, actionError: null,
    pagos: {}, pagosPrev: {}, cierre: null, yaTransferido: null, reaperturas: [],
  });
  renderArranque();
  try {
    if (!liveMode) throw new Error('snapshot');
    // Fijos y proporciones frescos (otro dispositivo pudo cambiarlos).
    reloadPending = true;
    try { await loadLive(); } finally { reloadPending = false; }
    if (DATA.loadErrors.fijos) throw new Error('fijos');
    const [{ debt, carryovers }, arranque] = await Promise.all([fetchArranqueDebt(month), fetchArranquePagos(month)]);
    if (arranqueState.month !== month) return;
    if (arranque.cierre) {
      const closed = arranqueReportFromCierre(arranque.cierre);
      Object.assign(arranqueState, { report: closed.report, pagos: closed.pagos, generatedAt: closed.generatedAt, cierre: arranque.cierre });
    } else {
      arranqueState.report = buildArranqueReport(month, debt, carryovers);
      arranqueState.pagos = arranque.pagos;
      arranqueState.pagosPrev = arranque.pagos_mes_anterior || {};
      arranqueState.yaTransferido = arranque.ya_transferido || null;
      arranqueState.reaperturas = arranque.reaperturas || [];
      arranqueState.generatedAt = new Date();
    }
  } catch (error) {
    if (error.status === 401) { authState = 'unavailable'; liveMode = false; updateAvailability(); }
    if (arranqueState.month !== month) return;
    arranqueState.error = error.message === 'snapshot'
      ? 'Estás en modo snapshot (sin conexión en vivo). No generamos el arranque para no darte números viejos: iniciá sesión y volvé a intentar.'
      : 'No pudimos traer los datos en vivo, así que no generamos el arranque para no darte números viejos. Probá de nuevo en un rato.';
  } finally {
    if (arranqueState.month === month) {
      arranqueState.loading = false;
      renderArranque();
    }
  }
}

const fmtPesos = (n) => '$ ' + new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0));
const fmtPct = (n) => new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Number(n) || 0) + '%';
const arranqueMesCorto = (ym) => `${MESES_LARGO[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const arranqueCls = (name) => (name === P1 ? 'jd' : 'pinki');

// "$ 414.182 por los fijos + $ 381.882 de deuda" respecto de la dirección
// del resultado: lo que va en contra se resta.
function arranqueCalcText(neto, deuda) {
  const s = Math.sign(neto.neto.deudor === P2 ? 1 : neto.neto.deudor === P1 ? -1 : 0);
  const labels = {
    fijos: (v) => `${fmtPesos(v)} por los fijos`,
    deuda: (v) => `${fmtPesos(v)} de deuda que ${deuda.deudor} tenía con ${deuda.acreedor}`,
    previo: (v) => `${fmtPesos(v)} que ya se transfirieron en el cierre anterior`,
  };
  const terms = Object.entries(neto.terms).filter(([, v]) => v !== 0)
    .map(([key, v]) => ({ sign: s === 0 ? 1 : Math.sign(v) === s ? 1 : -1, text: labels[key](Math.abs(v)) }))
    .sort((a, b) => b.sign - a.sign); // primero lo que suma: "X − Y", nunca "− Y + X"
  if (s === 0 && terms.length > 1) return `${terms.map((t) => t.text).join(' y ')}: se cancelan`;
  return terms.map((term, i) => `${i === 0 ? (term.sign < 0 ? '− ' : '') : (term.sign < 0 ? ' − ' : ' + ')}${term.text}`).join('');
}

function arranqueResultHtml(report, neto, closed) {
  const { deuda } = report;
  const pend = neto.pendientes;
  const provisional = pend.length > 0;
  const stamp = closed ? `<div class="am-stamp am-stamp-ok">✅ Mes cerrado el ${escapeHtml(new Date(closed.cerrado_en).toLocaleDateString('es-AR'))}: transferencia hecha</div>` : '';
  if (neto.asignados === 0) {
    return `<section class="am-result am-result-empty">
      <p class="am-result-title">👆 Tocá quién pagó cada fijo y acá aparece cuánto le transfiere uno al otro.</p>
      ${deuda.monto > 0 ? `<p class="am-calc">Ya entra en la cuenta la deuda pendiente: ${escapeHtml(deuda.deudor)} le debe ${fmtPesos(deuda.monto)} a ${escapeHtml(deuda.acreedor)}.</p>` : ''}
    </section>`;
  }
  const badge = provisional
    ? `<div class="am-badge am-badge-prov">⏳ Provisorio · falta elegir quién pagó ${pend.map((line) => escapeHtml(line.nombre)).join(', ')} (${fmtPesos(pend.reduce((acc, line) => acc + line.total, 0))})</div>` : '';
  if (neto.neto.monto === 0) {
    return `<section class="am-result am-result-even${provisional ? ' provisional' : ''}">
      <p class="am-result-title">🤝 Están a mano</p>
      <p class="am-calc">${escapeHtml(arranqueCalcText(neto, deuda) || 'cada uno pagó justo lo que le tocaba')}</p>
      ${badge}${stamp}
    </section>`;
  }
  const from = arranqueCls(neto.neto.deudor);
  const to = arranqueCls(neto.neto.acreedor);
  return `<section class="am-result ${from}${provisional ? ' provisional' : ''}">
    <div class="am-flow">
      <span class="am-node ${from}">${escapeHtml(neto.neto.deudor)}</span>
      <span class="am-arrow ${from}-to-${to}"></span>
      <span class="am-node ${to}">${escapeHtml(neto.neto.acreedor)}</span>
    </div>
    <p class="am-result-line"><span class="am-verb">${escapeHtml(neto.neto.deudor)} le transfiere a ${escapeHtml(neto.neto.acreedor)}</span>
      <strong class="am-result-amount">${fmtPesos(neto.neto.monto)}</strong></p>
    <p class="am-calc">= ${escapeHtml(arranqueCalcText(neto, deuda))}</p>
    ${badge}${stamp}
  </section>`;
}

function arranqueMiniCard(name, report, neto) {
  const diff = neto.pagado[name] - neto.parteAsignada[name];
  return `<div class="am-card am-mini ${arranqueCls(name)}">
    <div class="am-who"><span class="am-avatar">${escapeHtml(name === P1 ? 'JD' : 'P')}</span>${escapeHtml(name)}</div>
    <dl>
      <div><dt>Le toca</dt><dd>${fmtPesos(report.parte[name])}</dd></div>
      <div><dt>Pagó</dt><dd>${fmtPesos(neto.pagado[name])}</dd></div>
    </dl>
    ${neto.asignados > 0 ? `<div class="am-calc">${diff > 0 ? `puso ${fmtPesos(diff)} de más` : diff < 0 ? `puso ${fmtPesos(-diff)} de menos` : 'pagó justo lo suyo'}${neto.pendientes.length ? ' (de lo elegido)' : ''}</div>` : ''}
  </div>`;
}

function arranqueLedgerHtml(report, neto, closed) {
  const { deuda } = report;
  const arrow = (who) => (who.monto > 0 ? `${escapeHtml(who.deudor)} → ${escapeHtml(who.acreedor)} <strong>${fmtPesos(who.monto)}</strong>` : '<strong>a mano</strong>');
  return `<section class="am-block am-ledger">
    <div class="am-block-title">🧮 La cuenta</div>
    <div class="am-ledger-row"><span>🧾 Por los fijos (pagó − le tocaba)</span><span>${neto.asignados ? arrow(neto.fijos) : '—'}</span></div>
    <div class="am-ledger-row am-ledger-debt"><span>⚖️ Deuda pendiente hasta fin de ${escapeHtml(arranqueMesCorto(report.month))}</span><span>${deuda.monto > 0 ? arrow(deuda) : '<strong>no hay</strong>'}</span></div>
    ${neto.previo.monto > 0 ? `<div class="am-ledger-row am-ledger-prev"><span>↩️ Ya transferido en el cierre anterior (se descuenta)</span><span>${arrow(neto.previo)}</span></div>` : ''}
    <div class="am-ledger-row am-ledger-total"><span>${neto.previo.monto > 0 ? 'Falta transferir' : 'Transferencia'}${neto.pendientes.length ? ' (provisoria)' : ''}</span><span>${neto.asignados ? arrow(neto.neto) : '—'}</span></div>
    ${deuda.monto > 0 ? `<p class="am-hint">${closed ? 'La deuda quedó saldada al cerrar el mes: ya está incluida en la transferencia.' : 'La deuda ya está incluida en la transferencia: al cerrar el mes queda saldada.'}</p>` : ''}
  </section>`;
}

function arranquePayerCell(line, pagos, interactive) {
  const current = pagos[String(line.id)];
  const split = current && typeof current === 'object';
  const reparto = arranquePagoReparto(current, line);
  if (!interactive) {
    if (split && reparto) {
      return `<span class="am-payer-chip ambos">◐ ${escapeHtml(P1)} ${fmtPesos(reparto[P1])} + ${escapeHtml(P2)} ${fmtPesos(reparto[P2])}</span>`;
    }
    return current === P1 || current === P2
      ? `<span class="am-payer-chip ${arranqueCls(current)}">● ${escapeHtml(current)}</span>`
      : '<span class="am-payer-chip none">sin elegir</span>';
  }
  const busy = writePending || reloadPending;
  const gid = JSON.stringify(String(line.id)).replace(/"/g, '&quot;');
  // "Ambos" = lo pagaron entre los dos (se elige cuánto puso JD).
  const buttons = [[P1, P1, arranqueCls(P1)], [P2, P2, arranqueCls(P2)], ['Ambos', 'Ambos', 'ambos']].map(([value, label, cls]) => {
    const on = value === 'Ambos' ? !!split : current === value;
    return `<button type="button" class="${cls}" aria-pressed="${on}" onclick="setArranquePagador(${gid}, '${value}')" ${busy ? 'disabled' : ''}>${escapeHtml(label)}</button>`;
  }).join('');
  const splitBox = split ? `<span class="am-split">
      <label>${escapeHtml(P1)} puso $ <input type="text" inputmode="numeric" class="am-split-input" value="${escapeHtml(String(current.monto_jd))}"
        aria-label="Cuánto puso ${escapeHtml(P1)} en ${escapeHtml(line.nombre)}" onchange="setArranqueSplit(${gid}, this.value)" onkeydown="if(event.key==='Enter'){this.blur()}" ${busy ? 'disabled' : ''}></label>
      <span class="am-muted">${escapeHtml(P2)} ${reparto ? fmtPesos(reparto[P2]) : '—'}</span>
    </span>` : '';
  return `<span class="am-payer" role="group" aria-label="Quién pagó ${escapeHtml(line.nombre)}">${buttons}</span>${splitBox}`;
}

function arranqueSheetHtml(report, generatedAt, { pagos = {}, interactive = false, closed = null, ya = null, reaperturas = [] } = {}) {
  const { proportion } = report;
  const yaTransferido = closed ? report.ya_transferido : ya;
  const neto = computeArranqueNeto(report.lines, pagos, report.deuda, yaTransferido);
  const mesTitulo = mesLabel(report.month);
  const generado = generatedAt ? generatedAt.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  const notes = [];
  if (proportion.missing && report.usesDynamic) {
    notes.push('⚠️ No hay ningún mes con los dos sueldos cargados: los fijos con reparto dinámico se repartieron 50/50. Cargá los sueldos en Ingresos y volvé a generar.');
  } else if (proportion.fallback && report.usesDynamic) {
    notes.push(`⏳ Usamos la proporción de ${arranqueMesCorto(proportion.mes)} porque ${arranqueMesCorto(report.month)} todavía no tiene los dos sueldos cargados. Cuando estén, volvé a generar.`);
  }
  if (report.carryovers?.length && report.deuda.monto > 0) {
    notes.push(`⏩ La deuda incluye ${report.carryovers.map((a) => `${a.tipo === 'pago' ? 'un pago de ' : ''}${fmtPesos(a.monto)} ${a.tipo === 'pago' ? '' : 'arrastrados '}del ${escapeHtml(a.fecha.split('-').reverse().join('/'))} (${escapeHtml(a.tipo === 'pago' ? a.acreedor : a.deudor)} → ${escapeHtml(a.tipo === 'pago' ? a.deudor : a.acreedor)})`).join(' y ')}.`);
  }
  if (!closed && reaperturas.length) {
    const last = reaperturas[reaperturas.length - 1];
    notes.push(`↩️ Este mes se reabrió el ${escapeHtml(new Date(last.reabierto_en).toLocaleDateString('es-AR'))}${neto.previo.monto > 0 ? `: lo ya transferido (${escapeHtml(neto.previo.deudor)} → ${escapeHtml(neto.previo.acreedor)} ${fmtPesos(neto.previo.monto)}) se descuenta y abajo ves sólo lo que falta` : ''}.`);
  }
  if (report.invalid.length) {
    notes.push(`⚠️ Sin reparto válido, no se sumaron: ${report.invalid.map((item) => `${escapeHtml(item.nombre)} (${fmtPesos(item.total)})`).join(', ')}. Revisalos en Fijos.`);
  }
  const bar = proportion.missing ? '' : `
    <section class="am-block am-prop">
      <div class="am-block-title">Proporción por sueldos · ${escapeHtml(arranqueMesCorto(proportion.mes))}</div>
      <div class="am-bar${proportion.fallback ? ' provisional' : ''}">
        <span class="jd" style="width:${proportion.pct1}%">${escapeHtml(P1)} ${fmtPct(proportion.pct1)}</span>
        <span class="pinki" style="width:${proportion.pct2}%">${escapeHtml(P2)} ${fmtPct(proportion.pct2)}</span>
      </div>
    </section>`;
  const repartoLabel = (line) => line.tipo_proporcion === '50/50' ? ' · 50/50'
    : line.tipo_proporcion === 'custom' ? ` · ${fmtPct(line.pct1)} / ${fmtPct(line.pct2)}` : '';
  const tocaCell = (jd, pinki) => `<td class="num toca"><span class="jd">${escapeHtml(P1)} ${fmtPesos(jd)}</span><span class="pinki">${escapeHtml(P2)} ${fmtPesos(pinki)}</span></td>`;
  const table = report.lines.length ? `
    <section class="am-block">
      <div class="am-block-title">🧾 Qué se paga y quién lo pagó</div>
      <table class="am-table">
        <thead><tr><th>Fijo</th><th class="medio">Medio</th><th class="pago">Pagó</th><th class="num total">Total</th><th class="num jd">Le toca ${escapeHtml(P1)}</th><th class="num pinki">Le toca ${escapeHtml(P2)}</th><th class="num toca">Le toca</th></tr></thead>
        <tbody>${report.lines.map((line) => {
          const pagador = pagos[String(line.id)];
          const pending = !arranquePagoReparto(pagador, line);
          const rowCls = pending ? 'am-pending' : typeof pagador === 'object' ? 'am-paid-ambos' : `am-paid-${arranqueCls(pagador)}`;
          return `<tr class="${rowCls}">
          <td><span class="am-ico">${arranqueIcon(line)}</span>${escapeHtml(line.nombre)}<span class="am-muted">${escapeHtml(repartoLabel(line))}${line.periodicidad === 'bimestral' ? ' · bimestral, mitad por mes' : ''}</span><span class="am-medio-inline">${ARRANQUE_MEDIO_ICON[line.medio_pago] || ''} ${escapeHtml(line.medio_pago)} · <span class="am-nowrap">${fmtPesos(line.total)}</span></span></td>
          <td class="medio"><span class="am-chip-medio">${ARRANQUE_MEDIO_ICON[line.medio_pago] || ''} ${escapeHtml(line.medio_pago)}</span></td>
          <td class="pago">${arranquePayerCell(line, pagos, interactive)}</td>
          <td class="num total">${fmtPesos(line.total)}</td>
          <td class="num jd">${fmtPesos(line.jd)}</td>
          <td class="num pinki">${fmtPesos(line.pinki)}</td>
          ${tocaCell(line.jd, line.pinki)}
        </tr>`;
        }).join('')}</tbody>
        <tfoot>
          <tr><td>Total fijos</td><td class="medio"></td><td class="pago"></td><td class="num total">${fmtPesos(report.total)}</td><td class="num jd">${fmtPesos(report.parte[P1])}</td><td class="num pinki">${fmtPesos(report.parte[P2])}</td>${tocaCell(report.parte[P1], report.parte[P2])}</tr>
          <tr class="am-paid-row"><td>Pagó cada uno</td><td class="medio"></td><td class="pago"></td><td class="num total"></td><td class="num jd">${fmtPesos(neto.pagado[P1])}</td><td class="num pinki">${fmtPesos(neto.pagado[P2])}</td>${tocaCell(neto.pagado[P1], neto.pagado[P2])}</tr>
        </tfoot>
      </table>
    </section>` : '';
  const out = [];
  if (report.excluidosCredito.length) {
    out.push(`<p><strong>💳 Comunes que no se pagan a principio de mes</strong> (crédito u otro medio; se reparten con el resumen de la tarjeta): ${report.excluidosCredito.map((row) => `${escapeHtml(row.nombre)} ${fmtPesos(row.monto_mensual)}`).join(' · ')}</p>`);
  }
  if (report.personales.length) {
    out.push(`<p><strong>👤 Personales</strong> (cada uno los paga por su cuenta): ${report.personales.map((row) => `${escapeHtml(row.nombre)} (${escapeHtml(row.responsable || '—')})`).join(' · ')}</p>`);
  }
  const hero = report.lines.length ? `
    ${arranqueResultHtml(report, neto, closed)}
    <section class="am-minis">${arranqueMiniCard(P1, report, neto)}${arranqueMiniCard(P2, report, neto)}</section>` : `
    <section class="am-empty">🌾 Este mes no hay fijos comunes para pagar a principio de mes.${report.deuda.monto > 0 ? `<br><small>Deuda pendiente: ${escapeHtml(report.deuda.deudor)} le debe ${fmtPesos(report.deuda.monto)} a ${escapeHtml(report.deuda.acreedor)} (se salda desde la card de deuda).</small>` : ''}</section>`;
  const draft = !interactive && report.lines.length && neto.pendientes.length
    ? '<div class="am-stamp am-draft">BORRADOR · falta elegir quién pagó algún fijo</div>' : '';
  return `<article class="am">
    <header class="am-head">
      <div>
        <p class="am-eyebrow">LIFE · Arranque de mes</p>
        <h1>${escapeHtml(mesTitulo)} <span aria-hidden="true">🌅</span></h1>
        <p class="am-sub">Quién pagó cada fijo común y cuánto se transfieren al final</p>
      </div>
      ${generado ? `<span class="am-gen">${closed ? 'cerrado' : 'generado'} ${escapeHtml(generado)}</span>` : ''}
    </header>
    ${draft}
    ${notes.map((note) => `<p class="am-note">${note}</p>`).join('')}
    ${hero}
    ${table}
    ${report.lines.length ? arranqueLedgerHtml(report, neto, closed) : ''}
    ${report.lines.length ? bar : ''}
    ${out.length ? `<section class="am-out"><div class="am-block-title">No entran acá</div>${out.join('')}</section>` : ''}
    <footer class="am-foot">Fijos comunes pagados por transferencia, débito o efectivo · deuda pendiente hasta fin de ${escapeHtml(arranqueMesCorto(report.month))} · pesos redondeados.</footer>
  </article>`;
}

function renderArranque() {
  const months = arranqueMonthOptions();
  const { report } = arranqueState;
  document.getElementById('arranque-months').innerHTML = months.map((month) => {
    const active = month === arranqueState.month;
    const label = month === thisMonth() ? `${capitalize(arranqueMesCorto(month))} (este mes)` : capitalize(arranqueMesCorto(month));
    const busy = writePending || reloadPending || arranqueState.loading;
    return `<button type="button" class="fijos-mode${active ? ' active' : ''}" aria-pressed="${active}" onclick="generateArranque('${month}')" ${busy ? 'disabled' : ''}>${escapeHtml(label)}</button>`;
  }).join('');
  const preview = document.getElementById('arranque-preview');
  const printEl = document.getElementById('arranque-print');
  if (arranqueState.loading) {
    preview.innerHTML = '<p class="am-loading">Calculando el arranque…</p>';
    printEl.innerHTML = '';
  } else if (arranqueState.error) {
    preview.innerHTML = `<p class="am-error">${escapeHtml(arranqueState.error)}</p>`;
    printEl.innerHTML = '';
  } else if (report) {
    const opts = {
      pagos: arranqueState.pagos, closed: arranqueState.cierre,
      ya: arranqueState.yaTransferido, reaperturas: arranqueState.reaperturas,
    };
    preview.innerHTML = arranqueSheetHtml(report, arranqueState.generatedAt, { ...opts, interactive: liveMode && !arranqueState.cierre });
    printEl.innerHTML = arranqueSheetHtml(report, arranqueState.generatedAt, { ...opts, interactive: false });
  }
  document.getElementById('arranque-pdf').disabled = !report || arranqueState.loading;
  document.getElementById('arranque-saldar').innerHTML = arranqueActionsHtml(report);
}

function arranqueCanClose(report, neto) {
  return liveMode && !writePending && !reloadPending && !reloadFailed && !!report
    && !arranqueState.cierre && neto.completo;
}

function arranqueCopyablePrev(report) {
  if (!report || arranqueState.cierre) return {};
  const prev = arranqueState.pagosPrev || {};
  return Object.fromEntries(report.lines
    .filter((line) => !arranqueState.pagos[String(line.id)] && arranquePagoReparto(prev[String(line.id)], line))
    .map((line) => [String(line.id), prev[String(line.id)]]));
}

function arranqueReopenHtml() {
  const { cierre } = arranqueState;
  const mes = arranqueMesCorto(cierre.mes);
  const busy = writePending || reloadPending || !liveMode;
  const error = arranqueState.actionError ? `<p class="am-error" role="alert">${escapeHtml(arranqueState.actionError)}</p>` : '';
  if (!arranqueState.reopening) {
    return `<button type="button" class="fijos-secondary am-saldar-btn" onclick="arranqueState.reopening=true; arranqueState.actionError=null; renderArranque()" ${busy ? 'disabled' : ''}>↩️ Reabrir ${escapeHtml(mes)} para corregir</button>${error}`;
  }
  const deuda = cierre.deuda_monto > 0
    ? ` La deuda de ${fmtPesos(cierre.deuda_monto)} (${escapeHtml(cierre.deuda_deudor)} → ${escapeHtml(cierre.deuda_deudor === P1 ? P2 : P1)}) que se saldó al cerrar vuelve a quedar pendiente.` : '';
  const choices = cierre.monto > 0
    ? `<button type="button" class="btn-print" onclick="confirmArranqueReabrir(true)" ${busy ? 'disabled' : ''}>Reabrir · los ${fmtPesos(cierre.monto)} ya se transfirieron</button>
      <button type="button" class="fijos-secondary" onclick="confirmArranqueReabrir(false)" ${busy ? 'disabled' : ''}>Reabrir · la transferencia NO se hizo</button>`
    : `<button type="button" class="btn-print" onclick="confirmArranqueReabrir(false)" ${busy ? 'disabled' : ''}>Sí, reabrir</button>`;
  return `<div class="am-confirm" role="group" aria-label="Reabrir el mes">
    <p>Al reabrir ${escapeHtml(mes)} podés volver a cambiar quién pagó cada fijo.${deuda}${cierre.monto > 0
      ? ` Si la transferencia de ${fmtPesos(cierre.monto)} (${escapeHtml(cierre.deudor)} → ${escapeHtml(cierre.deudor === P1 ? P2 : P1)}) ya se hizo, LIFE la descuenta y al volver a cerrar te muestra sólo la diferencia.` : ''}</p>
    ${choices}
    <button type="button" class="fijos-secondary" onclick="arranqueState.reopening=false; renderArranque()">Cancelar</button>
    ${error}
  </div>`;
}

function arranqueActionsHtml(report) {
  if (report && !arranqueState.loading && arranqueState.cierre) return arranqueReopenHtml();
  if (!report || arranqueState.loading || !report.lines.length) return '';
  const error = arranqueState.actionError ? `<p class="am-error" role="alert">${escapeHtml(arranqueState.actionError)}</p>` : '';
  if (!liveMode) return '<p class="am-hint">Para elegir quién pagó y cerrar el mes hace falta la conexión en vivo.</p>';
  const neto = computeArranqueNeto(report.lines, arranqueState.pagos, report.deuda, arranqueState.yaTransferido);
  const busy = writePending || reloadPending;
  const copy = arranqueCopyablePrev(report);
  const copyBtn = Object.keys(copy).length
    ? `<button type="button" class="fijos-secondary" onclick="copyArranquePagosPrev()" ${busy ? 'disabled' : ''}>↺ Igual que el mes pasado (${Object.keys(copy).length} fijo${Object.keys(copy).length === 1 ? '' : 's'})</button>` : '';
  if (!neto.completo) {
    return `<div class="am-actions-row">${copyBtn}<p class="am-hint">Elegí quién pagó cada fijo para poder cerrar el mes.</p></div>${error}`;
  }
  const mes = arranqueMesCorto(report.month);
  const { deuda } = report;
  const label = neto.neto.monto > 0
    ? `✅ ${neto.neto.deudor} ya le transfirió ${fmtPesos(neto.neto.monto)} a ${neto.neto.acreedor} → cerrar ${mes}`
    : `✅ Estamos a mano → cerrar ${mes}`;
  if (arranqueState.confirming) {
    return `<div class="am-confirm" role="group" aria-label="Confirmar cierre del mes">
      <p>${neto.neto.monto > 0
        ? `¿Confirmás que <strong>${escapeHtml(neto.neto.deudor)} ya le transfirió ${fmtPesos(neto.neto.monto)} a ${escapeHtml(neto.neto.acreedor)}</strong>${neto.previo.monto > 0 ? ' (además de lo transferido en el cierre anterior)' : ''}?`
        : '¿Confirmás que están a mano?'}
      Al cerrar ${escapeHtml(mes)}${deuda.monto > 0 ? `, la deuda de ${fmtPesos(deuda.monto)} (${escapeHtml(deuda.deudor)} → ${escapeHtml(deuda.acreedor)}) queda saldada porque ya está incluida en la transferencia, y` : ','} quién pagó cada fijo queda guardado: el PDF de este mes se puede volver a bajar igual. No se puede deshacer desde el dashboard.</p>
      <button type="button" class="btn-print" onclick="confirmArranqueCierre()" ${arranqueCanClose(report, neto) ? '' : 'disabled'}>Sí, cerrar ${escapeHtml(mes)}</button>
      <button type="button" class="fijos-secondary" onclick="arranqueState.confirming=false; renderArranque()">Todavía no</button>
      ${error}
    </div>`;
  }
  return `<button type="button" class="fijos-secondary am-saldar-btn" onclick="arranqueState.confirming=true; arranqueState.actionError=null; renderArranque()" ${arranqueCanClose(report, neto) ? '' : 'disabled'}>${escapeHtml(label)}</button>${error}`;
}

async function arranqueSend(method, path, body) {
  const response = await fetch(path, {
    method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  let result = null;
  try { result = await response.json(); } catch { result = null; }
  if (response.status === 401) { authState = 'unavailable'; liveMode = false; }
  return { response, result };
}

// Guarda pagadores (un toque = un fijo; tocar el elegido lo deja sin elegir).
async function saveArranquePagos(changes) {
  const month = arranqueState.month;
  if (!month || arranqueState.cierre || writePending || reloadPending || !liveMode) return;
  writePending = true;
  arranqueState.actionError = null;
  arranqueState.confirming = false;
  updateAvailability();
  renderArranque();
  let conflict = false;
  try {
    const { response, result } = await arranqueSend('PUT', '/api/arranque/pagos', { mes: month, pagos: changes });
    if (arranqueState.month !== month) return;
    if (response.ok && result && result.mes === month && typeof result.pagos === 'object') {
      arranqueState.pagos = result.pagos;
      const abierto = DATA.fijosAbiertos?.find((m) => m.mes === month);
      if (abierto) abierto.pagos = result.pagos;
      renderDeudaCard();
      if (!document.getElementById('deuda-detail').hidden) renderDeudaDetail();
    } else if (response.status === 409) {
      conflict = true;
    } else {
      arranqueState.actionError = `No se guardó quién pagó: HTTP ${response.status}${result?.error ? ` · ${result.error}` : ''}`;
    }
  } catch (error) {
    arranqueState.actionError = `No se pudo guardar quién pagó (${error.message}). Probá de nuevo.`;
  } finally {
    writePending = false;
    updateAvailability();
    renderArranque();
  }
  // El otro celular cerró el mes mientras tanto: mostrar lo cerrado.
  if (conflict) await generateArranque(month);
}

// Un toque = un fijo; tocar el elegido lo deja sin elegir. "Los dos" arranca
// con lo que le toca a cada uno (no cambia la cuenta hasta que se corrija).
function setArranquePagador(groupId, name) {
  const key = String(groupId);
  const current = arranqueState.pagos[key];
  if (name === 'Ambos') {
    if (current && typeof current === 'object') return saveArranquePagos({ [key]: null });
    const line = arranqueState.report?.lines.find((l) => String(l.id) === key);
    if (!line) return undefined;
    return saveArranquePagos({ [key]: { monto_jd: line.jd } });
  }
  return saveArranquePagos({ [key]: current === name ? null : name });
}

// Lo que puso JD en un fijo pagado entre los dos (pesos enteros; Pinki el resto).
function setArranqueSplit(groupId, raw) {
  const key = String(groupId);
  const line = arranqueState.report?.lines.find((l) => String(l.id) === key);
  if (!line) return undefined;
  const digits = String(raw).replace(/[^0-9]/g, '');
  const n = digits === '' ? NaN : Number(digits);
  if (!Number.isSafeInteger(n) || n > line.total) {
    arranqueState.actionError = `En ${line.nombre}, lo que puso ${P1} tiene que ser un monto entre $ 0 y ${fmtPesos(line.total)}.`;
    renderArranque();
    return undefined;
  }
  return saveArranquePagos({ [key]: { monto_jd: n } });
}

function copyArranquePagosPrev() {
  const copy = arranqueCopyablePrev(arranqueState.report);
  if (Object.keys(copy).length) return saveArranquePagos(copy);
  return undefined;
}

async function confirmArranqueCierre() {
  const report = arranqueState.report;
  const neto = report && computeArranqueNeto(report.lines, arranqueState.pagos, report.deuda, arranqueState.yaTransferido);
  if (!neto || !arranqueCanClose(report, neto)) return;
  const month = report.month;
  writePending = true;
  arranqueState.actionError = null;
  updateAvailability();
  renderArranque();
  let committed = false;
  try {
    // Foto de lo que se ve, con el pagador de cada fijo. El backend vuelve a
    // verificar pagadores, deuda y cuenta dentro de la transacción: si algo
    // cambió devuelve 409 y no salda nada.
    const snapshot = {
      ...report,
      lines: report.lines.map((line) => arranqueSnapshotLine(line, arranqueState.pagos[String(line.id)])),
      neto: neto.neto, fijos: neto.fijos, pagado: neto.pagado,
      ya_transferido: arranqueState.yaTransferido,
    };
    const { response, result } = await arranqueSend('POST', '/api/arranque/cierre', {
      mes: month,
      deuda: { deudor: report.deuda.monto > 0 ? report.deuda.deudor : null, monto: report.deuda.monto },
      transferencia: { deudor: neto.neto.deudor, monto: neto.neto.monto },
      snapshot,
    });
    if (!response.ok || !result?.cierre || result.cierre.mes !== month) {
      arranqueState.actionError = response.status === 409
        ? `No se cerró: ${result?.error || 'algo cambió.'} Tocá el mes de nuevo para regenerarlo.`
        : `No se cerró: HTTP ${response.status}${result?.error ? ` · ${result.error}` : ''}`;
      return;
    }
    committed = true;
    if (arranqueState.month === month) {
      const closed = arranqueReportFromCierre(result.cierre);
      Object.assign(arranqueState, {
        report: closed.report, pagos: closed.pagos, generatedAt: closed.generatedAt,
        cierre: result.cierre, confirming: false,
      });
    }
  } catch (error) {
    arranqueState.actionError = `No se pudo confirmar el cierre (${error.message}). Volvé a abrir el mes antes de reintentar: puede haberse cerrado igual.`;
  } finally {
    writePending = false;
    if (committed) {
      // La deuda cambió: refrescar la card de deuda y el resto del panel.
      reloadPending = true;
      updateAvailability();
      try { await loadLive(); } catch (error) {
        if (error.status === 401) { authState = 'unavailable'; liveMode = false; }
        reloadFailed = true;
        showWriteNotice('Mes cerrado, pero no se pudo actualizar el panel. Reintentá sólo la lectura.', true);
      } finally { reloadPending = false; }
    }
    updateAvailability();
    renderArranque();
  }
}

async function confirmArranqueReabrir(transferenciaHecha) {
  const { cierre } = arranqueState;
  if (!cierre || writePending || reloadPending || !liveMode) return;
  const month = cierre.mes;
  writePending = true;
  arranqueState.actionError = null;
  updateAvailability();
  renderArranque();
  let committed = false;
  try {
    const { response, result } = await arranqueSend('POST', '/api/arranque/reapertura', {
      mes: month, transferencia_hecha: !!transferenciaHecha,
      esperado: { deudor: cierre.deudor, monto: cierre.monto },
    });
    if (!response.ok || !result || result.mes !== month || result.cierre) {
      arranqueState.actionError = response.status === 409
        ? `No se reabrió: ${result?.error || 'algo cambió.'}`
        : `No se reabrió: HTTP ${response.status}${result?.error ? ` · ${result.error}` : ''}`;
      return;
    }
    committed = true;
  } catch (error) {
    arranqueState.actionError = `No se pudo confirmar la reapertura (${error.message}). Volvé a abrir el mes antes de reintentar.`;
  } finally {
    writePending = false;
    updateAvailability();
    renderArranque();
  }
  // La deuda pudo volver: regenerar con datos frescos (también refresca la card).
  if (committed && arranqueState.month === month) await generateArranque(month);
}

// @page sin márgenes sólo mientras se imprime el arranque: el resumen viejo
// conserva los márgenes por defecto del navegador.
function printArranque() {
  if (!arranqueState.report) return;
  clearArranquePrintMode();
  renderArranque();
  const style = document.createElement('style');
  style.id = 'arranque-page-style';
  style.textContent = '@page { size: A4; margin: 0; }';
  document.head.appendChild(style);
  document.body.classList.add('printing-arranque');
  const previousTitle = document.title;
  document.title = `Arranque ${arranqueState.report.month}`;
  const cleanup = () => {
    clearArranquePrintMode();
    document.title = previousTitle;
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  // Sin timeout de limpieza: en Safari iOS print() no bloquea y sacar la
  // clase antes de tiempo arruinaría el PDF. La clase sólo actúa en @media
  // print; si afterprint no llega, closeArranque/printGastosResumen limpian.
  window.print();
}

function clearArranquePrintMode() {
  document.body.classList.remove('printing-arranque');
  document.getElementById('arranque-page-style')?.remove();
}

document.querySelector('.view-tabs').addEventListener('keydown', (event) => {
  const tab = event.target.closest('[role="tab"]');
  if (!tab || !event.currentTarget.contains(tab)) return;
  const index = VISIBLE_VIEWS.indexOf(tab.id.slice(4));
  if (index < 0) return;
  let next = index;
  if (event.key === 'ArrowRight') next = (index + 1) % VISIBLE_VIEWS.length;
  else if (event.key === 'ArrowLeft') next = (index - 1 + VISIBLE_VIEWS.length) % VISIBLE_VIEWS.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = VISIBLE_VIEWS.length - 1;
  else return;
  event.preventDefault();
  switchView(VISIBLE_VIEWS[next]);
  document.getElementById('tab-' + VISIBLE_VIEWS[next]).focus();
});

// ── ATAJOS DE iPHONE (deep links ?accion=) ─────────────────────────────────
// Los accesos directos de Juan llegan como ?accion=gasto|ingreso|fijo|fijos.
// En vivo abren el alta correspondiente (o la pestaña Fijos); en snapshot o
// sin esa capability (liveMode en falso cubre ambos casos, ver loadAll), avisan
// y no abren ni cambian nada. Un valor desconocido se ignora sin tocar la URL.
// Para los valores conocidos, el parámetro se limpia con history.replaceState
// en los dos casos (vivo o aviso), para no dejarlo colgado al refrescar.
const DEEP_LINK_FORM_KIND = Object.assign(Object.create(null), { gasto: 'expense', ingreso: 'income', fijo: 'fixed' });

function consumeAccionDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const accion = params.get('accion');
  if (accion !== 'fijos' && !(accion !== null && Object.hasOwn(DEEP_LINK_FORM_KIND, accion))) return;
  if (!liveMode) {
    window.alert('Para usar este atajo iniciá sesión en la app · estás en modo snapshot de solo lectura.');
  } else if (accion === 'fijos') {
    switchView('fijos');
  } else {
    openForm(DEEP_LINK_FORM_KIND[accion]);
  }
  params.delete('accion');
  const query = params.toString();
  window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);
}

// ── ALQUILER: AVISO DE AJUSTE POR ICL ─────────────────────────────────────
// Contrato: $1.200.000 desde el 01/02/2026, ajuste cada 4 meses por ICL (BCRA, variable 40).
const ALQUILER = {
  base: 1200000,
  inicio: '2026-02-01',
  meses: 4,
  link: 'https://arquiler.com/?amount=1200000&date=2026-02-01&months=4&rate=icl',
  api: 'https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/40?limit=1000&desde=',
};
let iclCache = null;
let iclEstado = 'sin-pedir';

function alquilerFechas(hoy) {
  const [year, month] = ALQUILER.inicio.split('-').map(Number);
  let anterior = ALQUILER.inicio;
  for (let n = 1; ; n += 1) {
    const total = month - 1 + n * ALQUILER.meses;
    const fecha = `${year + Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
    if (fecha > hoy) return { anterior, proximo: fecha };
    anterior = fecha;
  }
}

// Con el ICL del día de ajuste el monto es oficial; antes, es parcial con el último publicado.
function alquilerMonto(serie, fecha) {
  const base = serie.find((row) => row.fecha === ALQUILER.inicio)?.valor;
  const ultimo = serie.filter((row) => row.fecha <= fecha)
    .reduce((a, b) => (!a || b.fecha > a.fecha ? b : a), null);
  if (!base || !ultimo) return null;
  return { monto: Math.round(ALQUILER.base * ultimo.valor / base), oficial: ultimo.fecha === fecha, al: ultimo.fecha };
}

// Tolera el redondeo con que se cargue el monto (hasta 0,5 %).
const alquilerCoincide = (cargado, monto) => Math.abs(cargado - monto) <= monto * 0.005;

// Filas de la API externa: sólo fecha ISO y valor positivo; el resto se descarta.
function iclFilasValidas(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => typeof row?.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.fecha) && Number(row.valor) > 0 && Number.isFinite(Number(row.valor)))
    .map((row) => ({ fecha: row.fecha, valor: Number(row.valor) }));
}

// Un ajuste vencido se carga desde el mes en curso: no reescribe meses pasados.
const alquilerDesde = (objetivo, hoy) => (objetivo > `${hoy.slice(0, 7)}-01` ? objetivo : `${hoy.slice(0, 7)}-01`);

// `fijoEn(fecha)` devuelve el alquiler cargado para el MES de esa fecha (o null).
// `serie` null = sin datos; `vivo` false = no se puede afirmar qué está cargado.
function alquilerEstado(hoy, serie, fijoEn, vivo) {
  const { anterior, proximo } = alquilerFechas(hoy);
  let objetivo = proximo;
  let vencido = false;
  if (anterior !== ALQUILER.inicio && serie && vivo) {
    const previo = alquilerMonto(serie, anterior);
    const cargado = fijoEn(hoy);
    if (previo?.oficial && cargado !== null && !alquilerCoincide(cargado, previo.monto)) {
      objetivo = anterior;
      vencido = true;
    }
  }
  let calculo = serie ? alquilerMonto(serie, objetivo) : null;
  const paraObjetivo = vivo ? fijoEn(objetivo) : null;
  const aplicado = !vencido && !!calculo?.oficial && paraObjetivo !== null
    && alquilerCoincide(paraObjetivo, calculo.monto);
  if (aplicado) {
    objetivo = alquilerFechas(objetivo).proximo;
    calculo = null;
  }
  const dias = Math.round((Date.parse(objetivo) - Date.parse(hoy)) / 86400000);
  return {
    objetivo, vencido, dias, calculo,
    actual: vivo ? fijoEn(hoy) : null,
    destacado: !aplicado && (vencido || dias <= 45),
  };
}

function alquilerFijo(fecha) {
  return fijosVigentes(DATA.fijos, fecha)
    .find((row) => row.subcategoria === 'Alquiler' || /alquiler/i.test(row.nombre)) || null;
}

async function cargarIcl() {
  iclEstado = 'cargando';
  try {
    const response = await fetch(ALQUILER.api + ALQUILER.inicio, { signal: AbortSignal.timeout(6000) });
    const rows = iclFilasValidas((await response.json())?.results?.[0]?.detalle);
    if (!response.ok || !rows.some((row) => row.fecha === ALQUILER.inicio)) throw new Error('ICL sin datos');
    iclCache = rows;
    iclEstado = 'ok';
  } catch {
    iclEstado = 'error';
  }
  renderAlquilerAviso();
}

function reintentarIcl() {
  iclEstado = 'sin-pedir';
  renderAlquilerAviso();
}

function renderAlquilerAviso() {
  const box = document.getElementById('alquiler-aviso');
  if (!box) return;
  box.hidden = !(currentView === 'gastos' || currentView === 'fijos');
  if (box.hidden) return;
  if (iclEstado === 'sin-pedir') cargarIcl();
  const hoy = todayLocalISO();
  const estado = alquilerEstado(hoy, iclCache, (fecha) => {
    const row = alquilerFijo(fijosLastDay(fecha.slice(0, 7)));
    return row ? Number(row.monto_estimado) : null;
  }, liveMode);
  const fecha = estado.objetivo.split('-').reverse().join('/');
  const corto = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
  const { calculo } = estado;
  let titulo = `Alquiler: próximo ajuste el ${fecha}`;
  if (estado.destacado) titulo = estado.vencido ? `Falta actualizar el alquiler (rige desde el ${fecha})` : `El alquiler cambia el ${fecha} (en ${estado.dias} días)`;
  let detalle = '';
  if (calculo) {
    const antes = estado.actual !== null ? `${fmtARS(estado.actual)} → ` : '';
    detalle = calculo.oficial
      ? `${antes}<strong>${fmtARS(calculo.monto)}</strong> · oficial (ICL del BCRA)`
      : `${antes}<strong>${fmtARS(calculo.monto)}</strong> · parcial con ICL al ${corto(calculo.al)}, todavía va a subir`;
  } else if (iclEstado === 'error') {
    detalle = 'No pudimos consultar el ICL del Banco Central.';
  } else if (iclEstado === 'cargando') {
    detalle = 'Consultando el ICL…';
  }
  const actualizar = liveMode && calculo?.oficial && estado.destacado
    ? `<button type="button" class="fijos-secondary" data-write-action onclick="actualizarAlquiler('${alquilerDesde(estado.objetivo, hoy)}', ${calculo.monto})" ${writePending || reloadPending || reloadFailed ? 'disabled' : ''}>Actualizar alquiler</button>` : '';
  const reintentar = iclEstado === 'error' ? '<button type="button" class="fijos-secondary" onclick="reintentarIcl()">Reintentar</button>' : '';
  box.classList.toggle('destacado', estado.destacado);
  box.innerHTML = `<div><p class="alquiler-titulo">🔑 ${titulo}</p>${detalle ? `<p class="alquiler-detalle">${detalle}</p>` : ''}</div>
    <div class="alquiler-acciones">${actualizar}${reintentar}<a class="fijos-secondary" href="${ALQUILER.link}" target="_blank" rel="noopener noreferrer">Ver en arquiler ↗</a></div>`;
}

// Abre el formulario de siempre precargado: nada se guarda sin revisar y confirmar.
async function actualizarAlquiler(desde, monto) {
  const row = alquilerFijo(desde);
  if (!row) return;
  await openForm('fixed-edit', row.id);
  const montoInput = document.getElementById('field-monto_estimado');
  const fechaInput = document.getElementById('field-vigente_desde');
  if (!montoInput || !fechaInput || activeForm?.kind !== 'fixed-edit' || activeForm.row?.id !== row.id) return;
  montoInput.value = String(monto);
  fechaInput.value = desde;
}

loadAll().then(consumeAccionDeepLink);

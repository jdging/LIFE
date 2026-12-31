# Contrato API — `/api/*` consumido por el dashboard

> **Estado: NO desplegado.** Este documento describe el contrato ya
> implementado en `api.py` (ver `README-api.md`) y expuesto al navegador a
> través de `middleware.js` (ver `README-proxy.md`). Hoy no hay ningún VPS
> real detrás de `VPS_API_BASE_URL`, ni despliegue de Vercel, ni base
> `data/lasso.sqlite` productiva: `api.py` corre localmente contra una base
> SQLite efímera (archivo temporal o `:memory:`) para tests, y el proxy no
> tiene `VPS_API_BASE_URL`/`VPS_INTERNAL_SECRET` configurados en ningún
> entorno real. Este archivo NO inventa una URL de VPS ni un secreto: esos
> valores los define el operador en el entorno de Vercel al integrar.

## Dos capas de autenticación

1. **Navegador → proxy (`middleware.js`)**: cookie de sesión firmada
   `dashboard_session` (gate existente, `DASHBOARD_PASSWORD`). Sin cookie
   válida, `/api/*` responde `401` JSON antes de llegar al proxy. Para
   `POST`/`PATCH`/`DELETE` el header `Origin` es obligatorio y debe
   coincidir exactamente con el origen de la request.
2. **Proxy → API (`api.py`)**: el proxy agrega `X-Internal-Proxy-Secret`
   (desde `VPS_INTERNAL_SECRET`, solo variable de servidor) a cada request
   reenviada a `VPS_API_BASE_URL`. El navegador nunca ve ni envía este
   secreto. `api.py` compara ese header en tiempo constante; sin él, o
   incorrecto, responde `401` (incluso en `/api/health`).

El dashboard (`app.js`) solo conoce la primera capa: llama a rutas relativas
(`/api/expenses`, `/api/income`, `/api/fixed`, `/api/fixed/versions`,
`/api/summary`, `/api/health`) con `credentials: 'same-origin'`. No conoce
`VPS_API_BASE_URL` ni el secreto interno.

## Convenciones generales

- Todos los request/response bodies son JSON
  (`application/json; charset=utf-8`), con `Cache-Control: no-store`.
- Nombres de campo idénticos a las columnas expuestas por `db.py` (no se
  traducen ni se camelCasean).
- Claves JSON repetidas, campos/parámetros desconocidos, parámetros
  repetidos, `NaN`, infinito y booleanos en campos numéricos se rechazan
  con `400`.
- `actor`, `confirmado`, `origen` y otros campos de control no se aceptan
  del cliente: la API los fija internamente (`confirmado=True` en altas).
  Las escrituras auditadas quedan con actor `sesion_compartida:no_verificado`
  — la sesión del dashboard no identifica a JD ni a Pinki ante la API.
- Códigos: `400` entrada inválida, `401` autenticación (cookie o secreto
  interno ausente/incorrecto), `404` recurso inexistente, `405` método no
  admitido (con header `Allow`), `409` conflicto de estado/SQLite ocupado,
  `413` cuerpo de más de 64 KiB, `422` si datos legacy o acumulados impiden
  calcular una respuesta fiable (con la excepción documentada de
  `GET /api/categories`, que también responde `422` si `tipo` está
  ausente o es inválido), `500`/`502`/`504` errores de servidor o
  del proxy upstream (ver `README-proxy.md`).

## Rutas (contrato completo en `README-api.md`)

| Método y ruta | Entrada | Respuesta exitosa |
| --- | --- | --- |
| `GET /api/health` | Sin parámetros | `{"ok":true,"capabilities":["expenses","income","fixed","inventory","supermercado"],"mode":"live"}` |
| `GET /api/expenses?month=YYYY-MM` | `month` opcional | `{"expenses":[...]}`; excluye bajas lógicas |
| `POST /api/expenses` | `fecha`, `monto`, `moneda`, `categoria`, `subcategoria`, `medio_pago`, `pagado_por`, `descripcion_original`, `tipo_proporcion`, `proporcion_jd`, `proporcion_pinki`, `cuotas_total` | `201 {"expenses":[...]}`; una fila por cuota |
| `PATCH /api/expenses/:id` | Subconjunto no vacío de los campos del alta, **excepto `cuotas_total`** | `{"expense":{...}}`; `404` si no existe o está borrado |
| `grupo` en gastos | Alta y PATCH aceptan `grupo` (manual; `null` en PATCH = automático). `categoria` es opcional en el alta | Toda lectura de gasto trae `grupo` y `grupo_origen` |
| `POST /api/expenses/grupo-sugerido` | `descripcion` | `{"grupo":"…","grupo_origen":"…"}`; no escribe |
| `POST /api/debts` | `fecha` (no futura), `deudor` (JD/Pinki), `monto`, `nota`, `moneda` opcional (ARS/USD: `monto` en dólares, sigue al oficial) | `201 {"debt":{...}}`; suma a la deuda, no a gastos |
| `POST /api/debts/pagos` | `pago_id` (UUID), `mes` en pantalla, `fecha`, `pagador`, `moneda`, `monto`, `aplica_a` (id o `null`), `simular`; al confirmar `esperado:{antes,dolar,partes}` tal como los devolvió la simulación | `{"payment":{antes,despues,partes,saldado_todo,dolar,repetido}}`; `409` si cambió la deuda o el dólar |
| `DELETE /api/debts/pagos/:pago_id` | Sin cuerpo | `{"deleted":true,"pago_id":"…"}`; reabre la deuda puntual que completó; `409` si quedó dentro de un saldado posterior |
| `POST /api/debts/:id/saldar`, `DELETE /api/debts/:id` | Sin cuerpo | `{"debt":{...}}` / `{"deleted":true,"id":N}`; `404` no existe, `409` ya saldada |
| `DELETE /api/expenses/:id` | Sin cuerpo | `{"deleted":true,"id":N}` |
| `POST /api/expenses/:id/saldar` | Sin cuerpo | `{"expense":{...}}`; `404` si no existe, `409` si ya está borrado, ya saldado, o `pagado_por='Común'` |
| `POST /api/expenses/saldar-todas` | Sin cuerpo | `{"expenses":[...],"count":N,"total":F}`; `409` si no había ninguna deuda pendiente. Salda EXACTAMENTE el mismo universo que la deuda neta (`getDebtRows()`/`debt_pending_through_month`): gastos activos pagados por `JD`/`Pinki`, no saldados, cuya CONTRAPARTE tenga proporción > 0 — un gasto pagado 100% por quien lo pagó no se toca. |
| `GET /api/income` | Sin parámetros | `{"income":[...]}` |
| `POST /api/income` | `fecha`, `monto`, `moneda`, `categoria`, `persona`, `descripcion_original` | `201 {"income":{...}}` |
| `PATCH /api/income/:id` | Subconjunto no vacío de los campos del alta | `{"income":{...}}` |
| `GET /api/fixed?dateISO=YYYY-MM-DD` | `dateISO` opcional | `{"fixed":[...]}`; una versión activa por serie |
| `GET /api/fixed/versions` | Sin parámetros | `{"versions":[...]}`; todas las versiones |
| `GET /api/fixed/range?fromISO=...&toISO=...` | Dos fechas obligatorias | `{"range":[{"fijo_grupo_id":N,"tramos":[...]}]}` |
| `GET /api/fixed/:id/historial` | `id` de cualquier versión | `{"historial":[...]}` |
| `POST /api/fixed` | `nombre`, `monto_estimado`, `periodicidad`, `responsable`, `vigente_desde` obligatorios; `categoria`/`subcategoria` opcionales (texto libre, sin catálogo cerrado a nivel de dominio; el dashboard sugiere el catálogo de Gasto en el `<select>`); `tipo_proporcion`/`proporcion_jd` según tabla de reparto | `201 {"fixed":{...}}` |
| `PATCH /api/fixed/:id` | `vigente_desde` obligatorio + cambios (incluidos `categoria`/`subcategoria`) | `{"fixed":{...}}` con id de la nueva versión |
| `DELETE /api/fixed/:id` | `{"fecha_baja":"YYYY-MM-DD"}` | `{"fixed":{...}}` con versión inactiva nueva |
| `GET /api/summary?month=YYYY-MM` | `month` opcional | Con mes: objeto resumen; sin mes: `{"months":[...]}` |

No existe `DELETE /api/income/:id`. `:id` es un entero decimal positivo (no
se admiten ids tipo `F-1`).

`PATCH /api/expenses/:id` no admite editar `cuotas_total` (ni `cuota_nro`,
`cuota_ref`, `saldado`): un gasto con cuotas ya expandido es N filas
independientes, y cambiar `cuotas_total` en una sola fila dejaría la serie
inconsistente — ver detalle en `README-api.md`. Tampoco recalcula
`avisos_credito` al editar `monto`/`medio_pago` de un gasto en Crédito
(limitación conocida).

### Reparto de gastos fijos (regla vigente, ver `db.resolve_fixed_split`)

| Responsable | Entrada admitida | Valores guardados y devueltos |
| --- | --- | --- |
| `Común`, dinámico | Omitir ambos campos, o `"tipo_proporcion":"dinamica"` sin `proporcion_jd` (o `null`) | `"tipo_proporcion":"dinamica","proporcion_jd":null` |
| `Común`, manual | `"tipo_proporcion":"custom","proporcion_jd":N` (`0..100`) | `"tipo_proporcion":"custom","proporcion_jd":N` |
| `JD` | Omitir los campos de reparto o enviarlos como `null` | `"tipo_proporcion":null,"proporcion_jd":100` |
| `Pinki` | Omitir los campos de reparto o enviarlos como `null` | `"tipo_proporcion":null,"proporcion_jd":0` |

**No se aceptan valores de reparto explícitos para un responsable
personal** (`JD`/`Pinki`): es redundante con el 100/0 implícito y la API
responde `400` si se envían. Ver punto 2 de `INTEGRACION.md` para el
ajuste equivalente en `migrar_datos_reales.py`.

### `categoria`/`subcategoria` de un fijo en `PATCH /api/fixed/:id` (brief
t_38a7253f F1b-fix2, hallazgo 2 del revisor)

| Payload | Resultado en la nueva versión |
| --- | --- |
| Campo ausente | Hereda el valor de la versión vigente |
| `"categoria": null` (sin tocar `subcategoria`) | Vacía `categoria` Y `subcategoria` (cascada) |
| `"subcategoria": null` (sin tocar `categoria`) | Vacía solo `subcategoria`; `categoria` se hereda |
| `"categoria": "X"` (string no vacío) | Reemplaza `categoria` |
| `"subcategoria": "Y"` con `categoria` resultante `null` | `400`: no puede quedar `subcategoria` sin `categoria` |

El dashboard (`collectForm` en `app.js`) aplica la misma regla antes de
enviar el `PATCH`: elegir "Sin categoría/subcategoría" sobre un valor ya
guardado manda `null` explícito; dejar el `<select>` sin tocar omite el
campo. Cambiar la categoría resetea el `<select>` de subcategoría
(`onFixedCategoriaChange`), así que la subcategoría vieja nunca viaja
heredada junto a una categoría nueva.

## Query permitida y rutas vía proxy

El proxy (`middleware.js`) solo reenvía la query documentada en
`README-proxy.md` por ruta (p.ej. `month` solo en `GET /api/expenses` y
`GET /api/summary`, `dateISO` solo en `GET /api/fixed`, `fromISO`/`toISO`
obligatorias en `GET /api/fixed/range`). Una query no listada devuelve
`400` antes de llegar a `api.py`.

## Fuera de alcance de este contrato

- El valor real de `VPS_API_BASE_URL` / `VPS_INTERNAL_SECRET` — los define
  el operador en Vercel, nunca este repositorio.
- Activación de infraestructura (VPS, deploy de Vercel) y el smoke test
  remoto de login/cookie/logout/`next()`/endpoints — pendientes, ver
  `INTEGRACION.md`.
- Endpoints no listados en la tabla de rutas (no hay más superficie que la
  que exponen `api.py` y `middleware.js` hoy).

## F4 Supermercado (candidato, sin desplegar)

Ver [contrato y QA](../../docs/F4-SUPERMERCADO-QA.md). Rutas autenticadas por sesión y secreto: `GET /api/supermercado`, `POST /api/supermercado/categorias`, `PATCH|DELETE /api/supermercado/categorias/:id`, `POST /api/supermercado/productos`, `PATCH|DELETE /api/supermercado/productos/:id`, `PATCH /api/supermercado/productos/:id/stock`, `GET /api/supermercado/productos/:id/historial?cursor=ID`, `GET /api/supermercado/lista.pdf`. La última retorna PDF binario A4 o JSON 409 «No falta nada».

`POST /api/supermercado/compras` (2026-12): body `{"lote_id": "8-64 [A-Za-z0-9_-]", "items": [{"id": 1}, {"id": 2, "cantidad": 0.5}]}` (1-200 ítems, ids únicos). Sin `cantidad` completa el stock hasta el deseado (`max(actual, deseado)`); con `cantidad` > 0 la suma. Atómico (una transacción); productos inexistentes o dados de baja vuelven `estado: "omitido"`, los ya completos `sin_cambios`, el resto `actualizado` con `antes`/`despues`/`version` y auditoría `compra`. Respuesta 201 `{lote_id, resultados, repetido:false}`; repetir el mismo `lote_id` devuelve 200 con el resultado guardado y `repetido:true` sin volver a escribir (reintento seguro tras un corte de red). 400 ante cualquier dato inválido, sin escribir.

Los productos públicos incluyen `version` (alta=1). Todo PATCH/DELETE de producto, incluso stock, exige `expected_version` entero positivo en JSON. DELETE lleva cuerpo JSON. Ausente/inválido: 400; obsoleto: 409 con mensaje de recarga, sin mutación ni auditoría. La baja de categoría incrementa versiones de productos reasignados. Historial: máximo 50 eventos por respuesta, orden id descendente, `next_cursor` entero o null y `has_more` booleano; cursor inválido/inexistente: 400, producto nunca existente: 404, soft deleted: 200. Hay límite técnico de 1000 productos y 100 categorías activos; alta excedida: 409. Listado de categorías, productos y resumen se calcula desde un snapshot SQLite.

En la UI, `liveMode` y el banner snapshot describen Finanzas y otros módulos; Supermercado informa disponibilidad propia. Solo un `GET /api/supermercado` autenticado con estructura válida habilita `supermercadoWriteAvailable` y los controles de alta, edición, stock y baja. El gate exige IDs positivos únicos del catálogo, `categoria_id` explícito y perteneciente al catálogo o `null` en cada producto, un ID por categoría en `resumen.categorias` más `id:null` para «Sin categoría», sin duplicados, y cantidades/conteos utilizables por la vista. Antes de esa lectura, tras una recarga fallida o una mutación 401/403, el módulo queda en solo lectura/no disponible y `superMutate` rechaza escrituras sin llamar a la API. Las lecturas simultáneas se coalescen; los refrescos solicitados durante una transacción de escritura y verificación se difieren. El PDF y el historial son lecturas con semántica propia; su disponibilidad no implica permiso de escritura. El proxy y el servidor mantienen autenticación y controles de origen en cada operación; este flag es solo un gate de interfaz. El harness local no implementa `/api/health` ni habilita Finanzas.

### QA2 web de Supermercado (candidato)

El cliente usa solo `GET /api/supermercado` para verificación automática al abrir, recuperar conexión, foco/visibilidad y cada 60 segundos visible; el polling jamás escribe. `PATCH /api/supermercado/productos/:id/stock` lleva exclusivamente `stock_actual` numérico válido y `expected_version` de la lectura verificada. Una cola del módulo serializa operaciones PATCH + GET verificador; los borradores posteriores del mismo producto se coalescen y mantienen su versión confirmada. Una respuesta PATCH 200 requiere lectura posterior que confirme `version` y `stock_actual` antes de anunciar éxito; si otra sesión cambió luego el stock, se muestra el valor actual y se pide decisión. Ante error o 409, la cola pendiente se pausa con borradores y reintento explícito. 401/403 revoca disponibilidad de escritura. Un POST administrativo durante autosave se rechaza sin resetear su formulario. Historial usa cursor real de 50 eventos, snapshots `antes`/`despues` sin convertir `null` a cero y paginación acumulativa. Como el backend auditado hoy conserva `categoria_id` y no el nombre histórico, la UI muestra referencia `#id`, nombre actual aclarado o baja actual; solo usa un nombre histórico si el snapshot lo trae explícitamente. Ver [guion QA2](../../docs/F4-QA2-FRONTEND.md).

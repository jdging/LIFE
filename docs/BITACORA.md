# Bitácora del Proyecto

### [2026-12-31] - Pagos parciales y deudas en dólares
**Pedido de Juan:** poder saldar una parte de la deuda ingresando un monto y anotar deudas en dólares que sigan al dólar.
- Un pago es un contra-asiento en `deuda_arrastres` (`tipo='pago'`, `lab/pagos.py`): neto, cierre y reapertura lo cuentan sin casos especiales.
- Un pago en pesos a una deuda en US$ descuenta dólares al valor del día: lo ya pagado no se encarece. A cuenta de todo cubre primero los pesos y después los dólares, de la deuda más vieja a la más nueva.
- Dólar oficial venta guardado en el servidor (`lab/dolar.py`, vigencia una hora); sin red sigue con el último y la pantalla avisa si tiene más de un día.
- Revisar simula en el servidor; al confirmar se exige la misma deuda y el mismo dólar (409 si cambiaron). `pago_id` evita duplicados.
- `saldado_por` guarda qué pago completó una deuda puntual, para poder deshacerlo. "Saldar gastos y deudas" ahora llega hasta el mes en pantalla: antes saldaba también cuotas futuras.
- Al reabrir un cierre ya transferido, lo que era US$ queda en pesos.
- Los montos aceptan puntos de miles ("100.000") en todos los formularios.
- El detalle de deuda pasó de tabla a lista. Los fijos siguen saldándose al cerrar su mes.

### [2026-12-31] - Las salidas nuevas vienen mitad y mitad
**Pedido de Juan:** "las salidas son mitad mitad", con posibilidad de cambiarlo. Al cargar un gasto cuyo grupo es Comer afuera o Salidas y viajes, el reparto queda en 50/50 en vez de por sueldos. Sólo en el alta web; si se toca el reparto a mano, no se vuelve a cambiar. No modifica gastos existentes ni Telegram.

### [2026-12-31] - Aviso del ajuste de alquiler por ICL
**Pedido de Juan (25/12):** recordatorio en la página de cuándo cambia el alquiler, según arquiler.com. Quedó programado en `lab/alquiler-icl` sin publicar hasta hoy.
- Arriba en Gastos y Fijos; destacado desde 45 días antes. Contrato fijo en `ALQUILER` (app.js): $1.200.000 desde 01/02/2026, cada 4 meses. Si cambia el contrato, editar esa constante.
- El navegador consulta el ICL al BCRA (variable 40). Antes del valor del día de ajuste el monto es parcial; ya publicado, "Actualizar alquiler" abre el formulario precargado y nada se guarda sin confirmar.
- Las filas externas se validan y un error del aviso no corta la recarga del panel. Un ajuste vencido se carga desde el mes en curso.

### [2026-12-31] - Deuda neta incluye los fijos marcados en el Arranque
**Pedido de Juan:** poder marcar "Pinki pagó las expensas" y que la deuda refleje su parte. El CEO (decisión delegada por Juan) eligió la versión mínima: sólo front, sin tocar saldar, cierre ni base.
**Cambios (rama `lab/deuda-fijos`):**
- Tarjeta, detalle e impreso muestran gastos y deudas + fijos marcados de meses sin cerrar (`deudaTotal`, misma cuenta que la hoja del Arranque). Mes parcial: suma lo marcado y avisa qué falta.
- Botón "Marcar quién pagó un fijo": abre el primer mes incompleto (a fin de mes, el siguiente).
- "Saldar todas" pasa a "Saldar gastos y deudas (monto)": los fijos se saldan al cerrar su mes. Si no se pueden leer los fijos, la tarjeta dice "Incompleta".
- **Rige desde enero 2027** (`FIJOS_EN_DEUDA_DESDE`): Juan confirmó que lo anterior ya estaba arreglado por fuera, aunque diciembre figure sin cerrar. No cerrar diciembre para "limpiarlo": saldaría la deuda actual.
**Revisar el 31/1/2027:** si lo usan pero no cierran, evaluar saldar fijos sueltos; si no lo usan, sacarlo. Pendiente aparte: la tabla de deuda de 8 columnas en celular.

### [2026-12-30] - Gastos: grupos automáticos, "En qué se fue" y deudas anotadas a mano
**Pedido de Juan:** categoría y subcategoría "son como dos pasos extras" para gráficos que nunca mira y "están mal hechas". Dream team (CTO/CPO/UX/UI + CEO) y plan aprobado ("1a 2a"). Aclaró que los gastos "deuda…" son plata que Pinki le debía por tarjetas que pagó él.
**Cambios (rama `lab/grupos-resumen`):**
- La carga de gasto ya no pide categoría ni subcategoría: monto, "¿Qué fue?" (obligatorio) y un grupo detectado, corregible con un selector. No reconocido = "Sin grupo", nunca bloquea.
- `lab/clasificador.py` calcula el grupo AL LEER (manual > misma descripción corregida antes > palabras fuertes > categoría original > palabras débiles > Sin grupo). No se reescribe ninguna fila; elecciones manuales en la tabla nueva `grupo_manual` (por gasto raíz, auditadas).
- Se eliminaron Composición, torta, subcategorías y barras mensuales. Las reemplaza "En qué se fue", siempre abierto; suma igual que la tarjeta Total.
- Grupo "Entre nosotros": pagos entre JD y Pinki. No suma en totales ni tabla; se ve aparte. No altera deuda ni saldados.
- "Anotar una deuda" (detalle de Deuda neta): usa `deuda_arrastres`, que ya sumaba a la deuda sin ser gasto. Se puede saldar o eliminar de a una (auditado).
**Rutas nuevas:** `POST /api/expenses/grupo-sugerido`, `POST /api/debts`, `POST /api/debts/:id/saldar`, `DELETE /api/debts/:id`; `grupo` en alta/edición de gasto.
**Publicación:** backend primero (el front nuevo da de alta sin `categoria`). Después, marcar "Entre nosotros" los gastos 845, 866, 867 y 893 por `PATCH`.
**Límite:** el diccionario se armó mirando los datos existentes; su acierto real se mide con cargas nuevas. Revisar a los 30 días si el resumen sirvió; si no, se elimina.

### [2026-12-06] - Supermercado: rediseño UX (Comprar / Revisar / Catálogo) y compra en lote
**Pedido de Juan:** "tanto en smartphone como en compu es bastante tedioso" usar Supermercado; dream team (CTO/CPO/UX/UI) y plan aprobado ("1a 2a 3a": bloque front + bloque backend, tildar todo y guardar al final, abrir en Comprar si falta algo).
**Diagnóstico con datos reales (solo lectura):** 73 productos / 11 categorías bien guardados; auditoría con 74 altas (cargadas de a una) y apenas 10 cambios de stock desde noviembre. Tarjetas de ~310 px en celular (página de ~26.000 px).
**Cambios (rama `lab/super-ux`):**
- Tres modos en la misma pestaña. **Comprar** (por defecto si falta algo): solo lo que falta, agrupado, "llevar N"; tildes guardados en el celular (localStorage, sobreviven recarga y falta de señal); barra fija "Guardar compra (N)" con diálogo para corregir cantidades. **Revisar**: filas compactas (~56 px) con −/número/+ y autosave de siempre; filtros Todos/Faltan/Vacíos; tocar el nombre abre hoja con "Se acabó", "Lo tengo completo", Editar, Historial, Dar de baja. **Catálogo**: + Producto (diálogo con chips de unidad, aviso de duplicado y "Guardar y agregar otro"), + Varios de una (pegar un producto por renglón con vista previa y duplicados destildados), categorías, y "Sin categoría" primero.
- Se eliminó "Estado general" (gráficos y cobertura promedio); queda la línea de resumen y el contador en "Comprar". Desktop con índice lateral de categorías. Compartir lista como texto (Web Share / portapapeles); el PDF A4 sigue.
- Backend: `POST /api/supermercado/compras` (lote atómico con `lote_id` idempotente; cada ítem "completar hasta el deseado" o "sumar cantidad"; productos dados de baja se omiten; auditoría `compra` por producto). Dos celulares que completan lo mismo no chocan (el segundo da `sin_cambios`). Tabla nueva `supermercado_lotes`.
- `lab/supermercado.py` adopta el `init_schema` que ya corría en producción (SCHEMA_STATEMENTS + savepoint + validación) y que nunca se había commiteado; ahora el repo y lo desplegado coinciden salvo el agregado de lotes.
- Middleware: ruta `POST /api/supermercado/compras` en la whitelist + proxy.test.
**QA local:** Node 158/158 (10 nuevos en `supermercado-ux.test.mjs`; tests QA2/QA3 actualizados por textos nuevos: "✓ Guardado", "Hay X de Y", sin Estado general). Python 807 aprobadas (+9 en `test_supermercado_compras.py`) y las mismas 8 fallas preexistentes de PDF/Telegram. Chromium 390/1280 px sobre COPIA de la SQLite real: compra de 3 productos (uno con cantidad distinta) → stock y versiones correctas e historial "Compra en el súper"; sin señal los tildes quedan y el guardado se habilita al volver; alta de 5 de una en Verdulería con duplicado/repetido excluidos; "Guardar y agregar otro" conserva categoría y unidad. Revisar mide ~5.800 px en celular (antes ~26.000).
**Publicación:** Juan aprobó ("publica"). Backend `life-api.service` primero (api.py + supermercado.py; crea `supermercado_lotes` al arrancar) con backup y readback, después merge a main y Vercel con verificación de alias.

### [2026-12-04] - Arranque de mes: fijo pagado entre los dos y reabrir un mes cerrado
**Pedido de Juan:** las dos mejoras que quedaron pendientes ("dale"); después "publicá cuando termines".
**Cambios (rama `lab/arranque-reabrir-ambos`):** tercer botón "Ambos" por fijo: se elige cuánto puso JD (arranca en lo que le toca, así no mueve la cuenta hasta corregirlo) y Pinki puso el resto; `arranque_pagos` gana `pagador='Ambos'` + `monto_jd` (migración `_migrar_arranque_pagos_ambos` reconstruye la tabla conservando las filas, idempotente); API acepta `{monto_jd: n}`; PDF muestra "◐ JD $x + Pinki $y". Reabrir: "↩️ Reabrir <mes> para corregir" con dos opciones (la transferencia ya se hizo / no se hizo); `POST /api/arranque/reapertura` en una transacción borra el cierre, vuelve a dejar pendientes sólo los gastos/arrastres que ese cierre saldó (el cierre ahora guarda `_saldado` en la foto) y anota la reapertura en `arranque_reaperturas`. Si la transferencia se hizo, se descuenta (`ya_transferido`) y el próximo cierre muestra y verifica sólo la diferencia ("Falta transferir"). 409 si el cierre cambió (dos celulares).
**QA local:** Node 148/148; Python 798 aprobadas (+5) y mismas 8 fallas preexistentes de Telegram/PDF. Chromium sobre COPIA con la tabla vieja (migración conservó los 3 pagadores reales): alquiler entre los dos (JD 1.000.000) → Pinki → JD $ 335.924; cerrar, reabrir con transferencia hecha (deuda 381.882 vuelve), corregir alquiler a JD → falta $ 460.140 (335.924 + 460.140 = 796.064) y cierra; PDF 1 hoja (diciembre cerrado y enero con "Ambos"); 390 px sin desborde.
**Publicación:** Juan aprobó. Backend primero (migra `arranque_pagos` y crea `arranque_reaperturas` al arrancar), después web.

### [2026-12-04] - Arranque de mes: quién pagó cada fijo y transferencia final
**Pedido de Juan:** "JD pagó el alquiler y el seguro, y Pinki las expensas, y no sabíamos cómo era la matemática para ver cuánto debía Pinki a JD". Tildar quién paga cada cosa en la misma ventana, que diga al final cuánto le debe uno al otro y que tenga en cuenta las deudas. Quiere una función general, no arreglar diciembre (ese mes ya lo saldaron a mano: primero la deuda, después los fijos). Dream team CTO/CPO/UX/UI; Juan aprobó el plan.
**Cambios (rama `lab/arranque-pagadores`):** selector [JD | Pinki] por fijo (tocar el elegido lo destilda), guardado en servidor (`arranque_pagos`) para que los dos celulares vean lo mismo; "↺ Igual que el mes pasado" copia pagadores del mes anterior (nada se precarga solo). Hero nuevo: "X le transfiere a Y $N = fijos ± deuda", mini-tarjetas "le toca / pagó", tabla con columna Pagó y fila "Pagó cada uno", bloque "🧮 La cuenta". Provisorio si falta algún pagador (PDF con sello BORRADOR). Cierre: `POST /api/arranque/cierre` re-verifica pagadores guardados, deuda (pesos hacia arriba) y la cuenta dentro de `BEGIN IMMEDIATE`, salda la deuda incluida reusando `_saldar_deudas_en_tx` (refactor sin cambio de comportamiento de `saldar_todas_las_deudas`) y guarda la foto en `arranque_cierres`; mes cerrado = bloqueado y regenerado desde la foto (no "pierde" la deuda ya saldada). Proxy: rutas nuevas y PUT tratado como escritura (Origin exacto). Mobile: columnas Fijo · Pagó · Le toca (JD/Pinki apilados).
**Datos reales dic-2026 (copia):** JD alquiler + seguro, Pinki expensas, deuda Pinki → JD 381.882 → Pinki le transfiere a JD $ 796.064 (414.182 fijos + 381.882 deuda). Al revés (Pinki alquiler + expensas): JD → Pinki $ 664.076. Alquiler sin elegir: provisorio Pinki → JD $ 338.677.
**QA local:** Node 146/146 (arranque-mes reescrito para el modelo nuevo, proxy con rutas y PUT). Python 793 aprobadas (+10 en `test_arranque_api.py`), mismas 8 fallas preexistentes de PDF/Telegram (pymupdf). Chromium 1280/390 px sobre COPIA de la SQLite real: tildar, provisorio, "igual que el mes pasado", cierre (4 gastos saldados, card de deuda en $0, foto con 796.064), regenerar mes cerrado sin controles, PDF A4 de 1 hoja. Base real intacta.
**Publicación:** Juan aprobó ("publica así lo pruebo"). Backend `life-api.service` (api.py + db.py; crea `arranque_pagos` y `arranque_cierres` al arrancar) con backup y readback, después merge a main y Vercel con verificación de alias.
**Pendiente:** reabrir un mes cerrado y fijo pagado a medias quedan para después.

### [2026-12-03] - Gastos: "Arranque de mes" reemplaza al PDF genérico
**Pedido de Juan:** el PDF de Gastos tenía que decir cuánto pone cada uno a principio de mes para los fijos COMUNES que se pagan por transferencia, efectivo o débito, con la proporción del mes y compensando la deuda entre ambos ("si JD debe 50, JD pone 150 y Pinki 0"). Con color, nunca se imprime. Dream team CTO/CPO/UX/UI; Juan aprobó el plan y aclaró que gas, EPE e internet NO entran (van con la tarjeta) y que sí quiere el botón de saldar.
**Cambios (rama `lab/pdf-arranque-mes`):** botón "🌅 Arranque de mes" en Gastos abre una vista previa con selector de mes (anterior/actual/próximo), independiente del período y del filtro de persona. Cálculo puro `computeArranqueMes` (pesos enteros; la parte de Pinki de cada fila es total − JD; el deudor suma la deuda y el acreedor la resta; si la deuda supera la parte del acreedor, éste pone 0 y se informa el remanente). Proporción vía `getMonthProportion` con aviso cuando se usa la de un mes anterior. Deuda = `debt_pending_through_month` del mes (misma cifra que la card). Hoja A4 de una página a color (`#arranque-print`, `@page` sin márgenes inyectado sólo al imprimir, `print-color-adjust: exact`). Botón "Ya pusimos la plata → marcar deuda saldada" con confirmación y guarda de deuda cambiada; llama `POST /api/expenses/saldar-todas?hasta_mes=YYYY-MM` (nuevo parámetro opcional en API, `db.saldar_todas_las_deudas` y proxy) para no saldar cuotas de meses posteriores; deshabilitado si queda remanente (no hay saldado parcial). El resumen viejo del período queda como link secundario.
**Datos reales dic-2026 (copia):** alquiler 1.460.140 + expensas 72.644 + seguro 21.335 = $ 1.554.119; proporción JD 68,7 / Pinki 31,3; Pinki debe $ 381.882 → JD pone $ 685.411, Pinki $ 868.708.
**QA local:** Node 143/143 (11 nuevos en `arranque-mes.test.mjs`). Python 777 aprobadas (4 nuevas de `hasta_mes`), 1 omitida, mismas 8 fallas preexistentes de PDF/Telegram que el baseline. Chromium 1280/390 px sobre COPIA de la SQLite real: vista previa, PDF de 1 página A4, enero con proporción provisoria, saldado + readback (card en $0). La base diaria real no se tocó.
**Revisión independiente:** NO APTO por 1 mayor + 11 menores. Corregidos: el saldado manda `esperado_deudor`/`esperado_monto` y el backend recalcula la deuda dentro del `BEGIN IMMEDIATE` (409 sin saldar si cambió); texto del puente ya no afirma "deuda en $0" hasta que se marca saldada; meses deshabilitados durante la escritura y `saldada` atada al reporte que la originó; 2xx siempre recarga, 401 corta el modo vivo, recarga fallida usa `showWriteNotice` con reintento; `generateArranque` recarga fijos/proporciones en vivo; deuda en pesos hacia arriba (`arranqueDebtPesos`, centavos no desaparecen); `overflow: visible` al imprimir; `min-height: calc(297mm - 2px)`; montos mobile con `clamp`; Escape cierra y el foco vuelve. **Mayor resuelto (Juan eligió la opción 1):** compensación parcial = se saldan todos los gastos del corte y lo que falta queda en la tabla nueva `deuda_arrastres` (no es un gasto: no suma a totales; sí a `calcular_deudas_pendientes`, aparece en el detalle de deuda como "⏩ Deuda arrastrada" y en el Arranque como nota). `saldar-todas?…&arrastre_monto=N` (requiere `esperado_*`, N < esperado) lo crea en la misma transacción con auditoría; cualquier "Saldar todas" posterior salda también los arrastres del corte. Summary expone `debt_carryovers_pending`. Bimestrales: provisión mensual (hoy no hay ninguno).
**QA arrastre:** Python 783 aprobadas (+4) y mismas 8 preexistentes; Node 144/144; Chromium sobre copia con gasto de prueba de $ 3.000.000: deuda 3.381.882 → Pinki pone todo, se salda y queda arrastre de $ 2.314.589 (card y detalle), enero lo descuenta y avisa.
**QA tras correcciones:** Node 144/144; Python 779 aprobadas + mismas 8 preexistentes; Chromium sobre copia: PDF 1 hoja, 409 con monto alterado sin saldar, saldado + card en $0, Escape, 360 px con remanente simulado. Base real intacta (Pinki → JD $ 381.881,91).
**Publicación:** Juan aprobó publicar ("ok publica"). Orden: backend `life-api.service` (api.py + db.py; crea `deuda_arrastres` al arrancar) con backup y readback, después merge a main y Vercel con verificación de alias.

### [2026-12-03] - Crédito: los fijos suman al total del resumen
**Publicación previa:** el rediseño de cierres (`e615f4f`) se publicó el mismo día con OK de Juan: backend `life-api.service` actualizado (api.py/db.py, respaldo en `/home/ai-os/hermes/backups/life-cierres-20261203T184701Z`), luego push a `main` y alias `life-jdg7.vercel.app` → `dpl_8nomgZSjWQ21krfFo2tw1xUSLZae` (rollback: `dpl_8extBU4UkErPU9hvuNHZxMVnsg4i`).
**Pedido de Juan tras probarlo:** "incluiría en el total los gastos fijos". Cambia la regla anterior (fijos fuera del total fechado).
**Cambio:** el total del resumen = cargos con fecha + fijos en crédito estimados del MES DEL CIERRE (ej. Resumen de diciembre suma los fijos de diciembre), con desglose "3 cargos $X + 3 fijos estimados $Y" y el desplegable "incluidos en el total". Las vistas "Después del…" y "Gastos sin resumen" no llevan fijos, para no contarlos dos veces. Sin fecha inventada de débito. También aplica a la vista sin cierres (período calendario).
**QA local:** Node 132/132; Chromium 390 px sobre copia de la SQLite: diciembre $ 127.952,24 + $ 297.239,86 = $ 425.192,10.

### [2026-12-03] - Cierres de tarjeta: edición, carga sugerida y resumen protagonista
**Pedido de Juan:** "está difícil ponerlo y tampoco tiene la opción de editarlo. Está raro cómo quedó." Sus cierres reales (22/10, 19/11 con pago 02/12, 23/12) ya estaban bien guardados; el problema era la carga, la falta de edición y la presentación. Diseño con dream team CPO/UX/UI/CTO, aprobado por Juan. Decisión de Juan: cada resumen se nombra por el mes en que CIERRA ("Resumen de diciembre" = 20/11 → 23/12).
**Cambios (rama `lab/cierres-tarjeta`, sin commit):** `PATCH /api/tarjeta-vencimientos/<id>` (cierre y/o vencimiento_pago; null borra el pago; `mes` lo recalcula el backend; 409 si el mes ya tiene otro cierre; 400 si el pago no es posterior al cierre) + `db.update_tarjeta_vencimiento`; el POST también valida pago > cierre; proxy Vercel acepta PATCH en esa ruta. Front: arriba el resumen elegido (rango, "cierra en N días", total, vencimiento de pago con "+ agregar") con flechas ‹ › y selector; "Gestionar cierres" plegado con Editar por fila (cierre + pago, vista previa del rango y cargos, sugerencia de pago con la misma distancia que el último resumen), borrar con confirmación inline (sin confirm()), reordenamiento sólo con segundo toque. Alta con fecha sugerida (último cierre + 1 mes) y vista previa; mes duplicado ofrece "Editar ese cierre". Aviso si pasó el último cierre sin cargar el próximo. Ciclo completo si el cierre anterior está a ≤ 45 días (antes exigía meses consecutivos). El primer cierre deja de verse como "Inicio desconocido"; sin jerga ("2026-12", "incompleto", "Sin asignar"). Cargos en lista apilada (sin tabla que desborde en mobile); fijos estimados en un desplegable fuera del total. Arreglado `--line-soft` inexistente y `.super-form button` que pisaba el verde de los botones.
**QA local:** Node 131/131. Python 773 aprobadas, 1 omitida; 8 fallas preexistentes de PDF/Telegram idénticas al baseline previo al cambio (entorno de test). Chromium 390/1280 px con API WSGI real sobre una COPIA de la SQLite real: agregar pago (sugerido 05/01/2027) y readback, reordenamiento con aviso + confirmación, duplicado → editar, alta sugerida 23/01/2027, borrado inline, aviso con fecha simulada 26/12; cero errores de página. La base diaria real no se tocó.
**Revisión independiente:** APTO con 6 menores; corregidos todos (edición colgada si el cierre se borra en otra pestaña, borrador tipeado conservado ante error, encabezado correcto con un solo cierre, mensaje 409 con fila legacy, vista previa con filtro de persona y montos del total, navegación por índice, textos condicionales, botones del resumen deshabilitados durante escrituras). Node 132/132 tras correcciones; Python sin cambios (773 + 8 preexistentes).
**Pendiente:** QA visual de Juan, commit y publicación (backend `life-api.service` primero, después Vercel) sólo con su OK.

### [2026-11-18] - Recetas v2: navegación, porciones y borrado recuperable
**Cambios en LAB:** cards compactas, cerradas inicialmente, con expansión nativa por teclado y conservación del estado al buscar o actualizar. El editor guarda porciones sin escalar ingredientes. Borrar pide confirmación y archiva de manera reversible; Deshacer restaura la ficha. El API conserva ingredientes y claves de ingesta, usa control de versión y no cambia el esquema.
**QA local:** Node 114/114. Python 768 aprobadas, 1 omitida (fixture real ausente), 52.988 subtests aprobados. Chromium 390/1280 px con API real y SQLite temporal: expandir, editar porciones y pasos, cancelar borrado, archivar, deshacer, recargar, y crear sin errores de página. La revisión detectó que el Deshacer efímero no alcanzaba y que errores definitivos podían trabar otras acciones. Se agregó el listado autenticado de Archivadas y los rechazos definitivos liberan la acción. En el candidato corregido, Node 123/123, Python 771 aprobadas (1 omitida), y Chromium restauró una ficha con su contenido y porciones intactos desde Archivadas después de recargar. Tras una restauración confirmada, si otra pestaña archivó una versión posterior, la verificación consulta Archivadas, informa el cambio y libera los controles sin reescribir. Regresión rojo → verde, Node 124/124 y recorrido de Chromium 390/1280 px repetido. La revisión independiente final dio APTO: confirmó que una nueva restauración explícita usa la versión actualizada, sin reintentar la escritura anterior. Sin publicación ni activación de Telegram.

### [2026-11-18] - Recetas editables y candidato de ingesta por Lasso
**Cambios:** buscador/editor web, ficha de título con ingredientes y pasos, `GET/POST/PATCH /api/recetas`, migración aditiva y escritura atómica. Se conservan notas y metadatos; se indica cuando faltan pasos. El adaptador por DM agrega clave de reintento y no sobreescribe recetas por coincidencia de título.
**QA local:** Python 741 aprobadas, 1 omitida por fixture real fuera de la rama y 52.971 subtests aprobados al integrar; Node 102/102. Chromium en 390 y 1280 px con API WSGI real, proxy local de prueba y SQLite efímera: ingesta simulada de Telegram, replay con mismo ID, edición y recarga de una única ficha, alta web y cero errores de página. El proxy de Vercel tiene pruebas Node separadas; no se probó Vercel vivo ni un DM real.
**Correcciones de revisión:** el editor mantiene la clave y el contenido exactos ante respuesta incierta, verifica la lectura por ID antes de confirmar, distingue la versión desactualizada de otros conflictos y revalida el listado al volver a la pestaña. Node pasó 108/108 y Python 761 aprobadas, 1 omitida (fixture real ausente) y 52.971 subtests aprobados después de esos cambios. Chromium repitió el recorrido integrado a 390/1280 px y comprobó que un alta posterior aparece al volver a la pestaña, sin recargar toda la página. El plugin exige el encabezado explícito de texto `Guardá esta receta:` en un DM nuevo autenticado, ligado al mensaje original; un duplicado requiere el código exacto de la propuesta en un mensaje posterior. El modelo ordena los datos pero no concede permiso para guardar.
**Rechazo después de un timeout:** un rechazo de tamaño o validación desbloquea el borrador conservando su clave de alta. Si SQLite ya recibió la solicitud original, la API devuelve su ficha; ante contenidos distintos, el editor no confirma los cambios y señala qué ficha editar. Las dos regresiones se verificaron rojo → verde y Node pasó 109/109.
**Cierre de QA local:** la revisión independiente focalizada cerró el bloqueo final (APTO). Chromium repitió el flujo final a 390/1280 px con API y SQLite efímeras, sin errores de página. Queda por verificar el transporte real de Telegram en un piloto autorizado; no se modificó el perfil activo.
**Piloto autorizado:** API candidata y SQLite inicialmente vacía en un directorio separado, con escucha únicamente `127.0.0.1:8874`; GET autenticado devolvió 200. Se preparó y validó el paquete del plugin, sin instalarlo ni reiniciar Lasso: su conexión Telegram estaba `retrying` antes de la intervención y el `getMe` autenticado expiró tanto por GET como por POST. No se rotaron credenciales ni se inició otro poller.
**Preview web aislada:** servicio temporal `life-recetas-preview`, loopback 8875, accesible por túnel SSH autorizado. Sirve sólo los tres assets del dashboard y el API de recetas de prueba; rechaza finanzas, snapshots y escrituras con origen ajeno. Se comprobó alta, edición y lectura HTTP y visibilidad de la ficha y del botón de alta en Chromium. Permite QA web aun con Telegram de Lasso en `retrying`.
**Límite:** rama `lab/recetas`, sin publicar; el bot activo y el backend diario no se modificaron. La guía del candidato del plugin indica cómo ensayar con base aislada y contexto del gateway.

### [2026-11-05] - Corrección #6: ciclos por CIERRE, candidato local sin publicar
**Objetivo:** respetar la aclaración de Juan: los límites del resumen son cierres reales; el vencimiento de pago es un dato separado y opcional.
**Cambios:** se completaron y refinaron los cambios en curso de `lab/reinvencion`. API/SQLite guardan `cierre` + `vencimiento_pago`. La migración conserva fechas legacy como pagos (`vencimiento_legacy` conserva además el original), deja su cierre en NULL hasta confirmación y repara esquemas incompletos idempotentemente. Alta inicial con anterior/próximo cierre; backfill histórico sin restricción de orden; primer ciclo y meses faltantes se marcan desconocidos y sus cargos quedan Sin asignar. Selector dedicado actual/históricos sobre todos los gastos, independiente del calendario global (conserva filtro de persona). Rango `(cierre anterior, cierre actual]`, mostrado desde el día siguiente al anterior. Total fechado del ciclo separado del total calendario de la tarjeta principal. Los fijos sin fecha real de cargo se muestran sólo como referencia mensual estimada/sin asignar, fuera del total fechado, sin inventar débitos al día 1. POSTs iniciales secuenciales con readback tras fallo, estado parcial visible y reintento idempotente; guardia contra doble envío y desbloqueo antes del render final/actualización global de controles.
**Verificación:** `node --test tests/*.test.mjs` desde `src/lab-dashboard`: **96 aprobadas, 0 fallidas** (15 tests VM de cierres, más regresiones de gastos/fijos/formularios/proxy). `/tmp/life-test-venv/bin/python -m pytest tests -q -rs` desde `lab`: **705 aprobadas, 13 omitidas, 52.961 subtests aprobados**. Omisiones: fixture real `finanzas_raw.json` ausente y dependencia opcional PyMuPDF no instalada. Pruebas sólo contra SQLite efímera y API/DOM simulados; no DB real. `git diff --check` sin errores.
**Siguiente / límites:** pendiente revisión visual/manual y autorización de publicación. No hubo commits, push, deploy, cambios de servicios ni escrituras de producción. El candidato no promete conciliación bancaria exacta para fijos sin fecha de cargo. Este apartado corrige el modelo de vencimientos descripto en la entrada histórica que sigue; no está desplegado.

### [2026-11-05] - Mejora #6 Juan (cerrada): rediseño UI vencimientos de tarjeta
**Pedido:** "no está muy didáctica" + revisar con UX/UI, CPO, CTO y
front-end-developer.
**Causa real (informe del equipo, `/home/ai-os/informe-vencimientos-
tarjeta-UX.md`):** el form pedía 2 campos (Mes + Vence) para un solo
concepto -- Juan solo tiene la fecha de vencimiento en la cabeza, "mes"
era metadata interna disfrazada de decisión del usuario. Además la lista
mostraba la fecha de cierre pero nunca el RANGO que generaba: no se veía
el efecto de cargar el dato, solo su definición algebraica en prosa.
**Cambios (commit `6fa6024`, `main`, desplegado, frontend-only):**
- Un solo input (fecha); "mes" se deriva en JS antes del POST.
- La lista reusa `creditCycles()` (ya existía) para mostrar el rango
  completo por ciclo, no solo la fecha de cierre.
- Estado vacío con ejemplo numérico concreto.
- Mes duplicado: mensaje específico citando el vencimiento existente.
- `confirm()` antes de borrar un vencimiento que no es el más reciente.
- Deliberadamente no implementado: bloquear fecha "retrógrada" -- sin
  beneficio real de corrección (`creditCycles()` reordena solo), reduce
  flexibilidad de backfill sin necesidad.
**Verificación:** 6 tests nuevos (`tarjeta-vencimientos.test.mjs`).
Suite completa 87/87 Node, 694/694 Python.
**Estado de la lista de 7 mejoras de Juan:** las 7 cerradas. "Recetas/
inventario Fase 3" (kanban viejo) ya estaba construido al revisarlo
(pestañas completas en el dashboard nuevo). Quedan sin alcance definido:
bot conversacional, sync a Sheets, "LIFE v2" -- a la espera de que Juan
priorice/aclare antes de construir algo ahí.

### [2026-11-05] - Mejora #4 Juan (en curso): CLI de lectura de facturas gas/EPE/internet
**Lo que Juan mandó:** 3 PDFs reales al bot de Telegram del perfil
`lasso` (Litoral Gas, EPE Santa Fe, Telecom/internet).
**Hallazgo al leerlas:** los 3 gastos fijos ya cargados (`Gas`, `Epe`,
`Internet`) tenían montos casi idénticos a estas facturas (diferencia de
1 centavo por redondeo) con `vigente_desde` de hoy/ayer -- Juan ya las
había cargado a mano antes de mandarlas. No hizo falta tocar nada en la
base real; esta ronda fue para construir y validar el parseo contra
texto real, no para corregir un monto desactualizado.
**Construido (commit `437db0f`, `main`, sin tocar `api.py`/`db.py` ni el
backend desplegado):** `lab/facturas_fijas.py`, CLI nuevo con el mismo
patrón que `telegram_ingesta.py` (nunca abre SQLite directo, todo por
`/api/*`). `extraer` detecta proveedor y monto por regex (Litoral Gas:
"TOTAL A PAGAR hasta el..."; EPE: cuotas 1/2 con su importe y
vencimiento; Telecom: "saldo total es de... y vence el día...").
`actualizar` hace `PATCH /api/fixed/<id>` y exige `--confirmado`.
**Pendiente de decidir con Juan:** EPE factura el bimestre en 2 cuotas
mensuales distintas -- hoy el CLI usa siempre la Cuota 1 como monto
representativo del fijo mensual; falta confirmar si eso está bien o
prefiere la Cuota 2 o un promedio.
**Lección registrada en el skill:** `vigente_desde` de una actualización
tiene que ser hoy (o la fecha de emisión), nunca la fecha de
vencimiento -- `GET /api/fixed` muestra la versión vigente A HOY, una
con fecha futura queda "programada" y no se ve todavía (me hizo fallar
un test hasta notarlo).
**Verificación:** 11 tests nuevos en `test_facturas_fijas.py` (los 3
formatos reales + CLI + PATCH contra la app WSGI real con historial).
Suite completa 691/691 Python, 81/81 Node.
**Siguiente:** el flujo real todavía no corre solo -- cuando llegue una
factura nueva por Telegram, el agente que atiende ese chat lee el PDF
directo (extracción nativa, sin pasar por este CLI para la lectura) y
usa esta lógica/CLI para proponer+confirmar+aplicar. Falta decidir cuota
EPE y, más adelante, sumar más proveedores si aparecen.

### [2026-11-05] - Mejora #3 Juan (cerrada): Supermercado sin "orden" manual + alta inline
**Pedido:** "sacar lo de ingresar el orden de las categorías... que sea
alfabético. Darle una vuelta de tuerca a la configuración, un + para
agregar categoría y un + para agregar artículo en cada categoría, así
sacamos la parte del final de configuración."
**Cambios (commit `3ffca62`, `main`, desplegado):**
- Campo "Orden" sacado del formulario de categoría. Toda visualización
  (grupos de productos, lista de categorías, select) ahora ordena
  alfabéticamente (`localeCompare` es-AR), ignorando el valor guardado.
- Backend sin tocar: `orden` sigue NOT NULL en `supermercado_categorias`,
  pero el frontend lo autocompleta solo (alta = siguiente entero, edición
  = conserva el existente) sin pedírselo a Juan.
- Se eliminó el `<details id="supermercado-admin">` del pie de la
  pestaña. En su lugar: franja "+ Agregar categoría" / "+ Agregar
  producto" arriba de la lista, y un botón "+" redondo en cada
  encabezado de grupo que abre el alta de producto con la categoría ya
  preseleccionada (`addSuperProductToCategory`).
**Verificación:** 2 tests nuevos + 1 ajustado en `supermercado.test.mjs`
(orden alfabético con fixture `orden` desordenado a propósito; botón +
de grupo). Suite completa 81/81 Node, 680/680 Python. No pude ver la
build logueado como Juan (Vercel exige SSO del equipo en la URL cruda y
no tengo el DASHBOARD_PASSWORD de la app) — queda pendiente que Juan
confirme visualmente.
**Siguiente:** sync opcional a Google Sheets (pendiente del kanban
original, sin pedido explícito reciente de Juan).

### [2026-11-05] - FIX CRÍTICO: proxy de Vercel bloqueaba /api/tarjeta-vencimientos
**Síntoma de Juan:** "Finanzas y otros módulos · los datos live no se
pudieron verificar. Snapshot de solo lectura..." en el dashboard en vivo,
y "no tengo los gastos de noviembre cargados".
**Causa raíz real (no era pérdida de datos):** `middleware.js` (el proxy de
Vercel hacia el backend real) tiene un whitelist explícito de rutas
permitidas (`PROXY_ROUTES`) separado del whitelist del propio backend
(`api.py`). Al agregar `/api/tarjeta-vencimientos` (mejora #5) sólo quedó
permitida en el backend, nunca en este whitelist del proxy. `loadLive()`
pide esa ruta dentro de un único `Promise.all()` junto con expenses/income/
fixed/summary: al rechazarla el proxy, TODO el `Promise.all` fallaba y la
app caía a `loadSnapshot()` (modo solo lectura con los `data/*.json`
viejos del repo, sin las cargas de noviembre) — de ahí el banner y los
"gastos faltantes". La base de datos real nunca se tocó ni perdió nada
(verificado en el incidente anterior: 244 gastos, 223 activos, intactos).
**Fix (commit `6f53911`, `main`, desplegado):** agregadas `GET/POST
/api/tarjeta-vencimientos` y `DELETE /api/tarjeta-vencimientos/:id` a
`PROXY_ROUTES`. 3 tests nuevos en `proxy.test.mjs` (mismo caso
parametrizado que cubre todas las demás rutas). Suite completa 76/76 Node.
**Lección para la próxima ruta nueva:** agregar un endpoint nuevo a
`api.py` (backend) NO alcanza para que funcione en producción — también
hay que agregarlo al whitelist de `middleware.js` (proxy de Vercel). Dos
listas separadas, dos lugares para tocar.
**Verificación:** desplegado y re-aliaseado; `/api/tarjeta-vencimientos`
ahora responde 401 sin sesión igual que `/api/health`/`/api/expenses`
(antes probablemente devolvía un 404/403 distinto por no estar en el
whitelist). Falta confirmación de Juan mirando el dashboard real.

### [2026-11-05] - Mejora #4 Juan (cerrada): filtro de medio de pago en "el fondo"
**Aclaración de Juan:** "los gastos del fondo" = la tabla de abajo de la
pestaña Gastos (`#tabla-gastos`), no Inversiones. Esa tabla YA tenía filtro
de persona, filtro de categoría y orden por click en columna con flechita
indicadora (`sortState`/`.arrow`, ya existía en el código). La segunda
consulta CPO (con el target corregido) confirmó que el único gap real era
un filtro por medio de pago.
**Cambios (commit `e51d93d`, `main`, pusheado y desplegado):** select
"Medio de pago" junto a los filtros existentes, mismo patrón que categoría
(opciones derivadas de los datos del período, AND con los demás filtros
activos). Sin cambios de backend ni de datos.
**Verificación:** 1 bloque de test nuevo en `forms.test.mjs`. Suite
completa 76/76 Node, 680/680 Python. Deploy: Vercel nuevo build de
Production, alias `life-jdg7.vercel.app` re-apuntado y confirmado estable.
**Incidente paralelo:** Juan reportó no ver sus gastos de siempre después
del primer pase a producción. Verificado en el momento: DB real intacta
(244 gastos, 223 activos, últimas cargas del 4/11 presentes), backend y
túnel Tailscale sirviendo correctamente los mismos datos. Causa más
probable: caché de navegador/CDN durante los 3 re-aliases seguidos del
pase anterior, no pérdida de datos real — ninguna migración de este
proyecto borra filas, solo agrega tablas/columnas nuevas vacías.
**Siguiente:** queda pendiente (no pedida todavía por Juan en esta sesión,
filtro de fecha) como posible segunda vuelta si lo necesita; por ahora se
sigue con el resto de la lista ordenada: sync a Sheets y config de
Supermercado.

### [2026-11-05] - Pase a producción real (main + backend) y aclaración "fondo"
**Pedido de Juan:** no veía cambios en https://life-jdg7.vercel.app/ — todo
el trabajo de hoy estaba en `lab/reinvencion`, nunca había llegado a `main`
ni al backend real. Autorización explícita en el momento: "hacé lo
necesario con Vercel y GitHub para levantar lo último, tenés acceso
completo a ambos". También aclaró que "los gastos del fondo" (mejora
pendiente) se refiere al fondo/abajo de la pantalla de Gastos, no a
Inversiones/FCI — era la hipótesis A del CPO, descartada.
**GitHub:** merge de `lab/reinvencion` a `main` (`310a2d0`, sin conflictos,
sólo divergía en un commit de docs); 76/76 Node + 680/680 Python corridos
sobre `main` antes de pushear. `git push origin main:main`.
**Vercel:** nuevo deployment de Production autodisparado por el push
(`life-noxjqfe19-jdg7.vercel.app`, build desde `main` vía
`life-git-main-jdg7.vercel.app`). El alias `life-jdg7.vercel.app` estaba
pineado a un deployment de 3 días — re-aliaseado al nuevo
(`vercel alias set`). Se intentó `vercel domains add life-jdg7.vercel.app
life` para que siguiera production automáticamente, pero NO funcionó
como se esperaba (`vercel domains inspect` sigue devolviendo "no access",
y un push de docs posterior no re-aliaseó solo) -- queda confirmado que
cada push a `main` necesita un `vercel alias set <deployment-nuevo>
life-jdg7.vercel.app` manual después del deploy automático, no hay forma
de dejarlo en automático con las herramientas probadas hoy.
**Backend real (`life-api.service`, puerto 8765):** backup previo en
`/home/ai-os/hermes/backups/life-api-deploy-20261105T125526Z/` (api.py,
db.py, validaciones.py + copia de `lasso.sqlite`). Se copiaron los 3
archivos actualizados desde `main` (NO se tocó `supermercado.py` ni
`models.py`: tienen una diferencia de 80 líneas contra git de un parche
sin commitear de la ronda F4, fuera de alcance de hoy). Reinicio del
servicio: ~1 segundo de caída. Verificado post-deploy: `/api/health` OK,
`/api/tarjeta-vencimientos` nuevo responde, `/api/expenses` y `/api/fixed`
sin cambios (mismo tamaño de respuesta que antes del reinicio). DB real
intacta: 244 gastos, 48 gastos_fijos (43 con `medio_pago` ya seteado de
antes), tabla `tarjeta_vencimientos` nueva creada vacía.
**Siguiente:** segunda consulta CPO en curso (`proc_63d4be190c57`) para la
mejora #4 de la lista ordenada, ahora apuntada correctamente a la tabla
"Detalle de gastos" (`#tabla-gastos`) al final de la pestaña Gastos — esa
tabla YA tiene filtro de persona/categoría y columnas ordenables por click;
falta precisar qué le falta exactamente (fecha/medio de pago, visibilidad
del orden) antes de tocar código.

### [2026-11-05] - Mejora #5 Juan: vencimientos de tarjeta y crédito por ciclo
**Objetivo:** quinto ítem de la lista ordenada (vencimientos de tarjeta, una
sola tarjeta en uso).
**Cambios (commit `03219bb`, `lab/reinvencion`, sin push a main):** tabla
nueva `tarjeta_vencimientos` (mes→fecha real de vencimiento, upsert por mes)
+ endpoints `GET/POST/DELETE /api/tarjeta-vencimientos`. En el dashboard, un
panel de alta/baja de vencimientos siempre visible en "Carga en crédito"
(incluso sin cargos todavía); con al menos un vencimiento cargado,
`creditCycles()`/`creditCycleForDate()` agrupan gastos y fijos en crédito
por CICLO entre vencimientos consecutivos (no por mes calendario), con un
bloque "Ciclo abierto" para lo posterior al último vencimiento. Sin ningún
vencimiento cargado el comportamiento es exactamente el de antes
(compatibilidad total).
**Verificación:** 17 tests nuevos (`test_tarjeta_vencimientos.py`) + 1 nuevo
en `test_api.py` (CRUD/validaciones/auth por HTTP) + fixtures de
`forms.test.mjs` actualizadas. Suite completa: 76/76 Node, 680/680 Python
(13 skipped preexistentes), sin regresiones.
**En curso en paralelo:** consulta de rol CPO (proceso en background,
`proc_9977b412dcc6`) sobre el ítem #4 de la lista ordenada ("filtros/orden
de los gastos del fondo") — hallazgo del coordinador: no existe ninguna
pantalla llamada "fondo"; la hipótesis más fuerte es la pestaña
"Inversiones", que hoy es sólo un placeholder vacío sin construir. Es una
ampliación de alcance real vs. lo que Juan pidió literalmente (agregar
filtros a algo que no existe todavía), así que se consulta al CPO para
una propuesta concreta antes de construir nada, en vez de asumir el alcance.
**Siguiente:** sync opcional a Google Sheets (pendiente del kanban) y/o
rediseño de configuración de Supermercado (#7 original de Juan), mientras
se espera el resultado del CPO para el ítem de "fondo".

### [2026-11-05] - Mejora #4 Juan: tarjeta de crédito en gastos fijos
**Objetivo:** tercer ítem de la lista ordenada. Juan insistió en seguir sin
pausar ("tenés que seguir solo siempre") — se retoma de inmediato sin pedir
autorización adicional, según lo ya acordado.
**Hallazgo:** el dashboard ya agrupaba fijos con `medio_pago='Crédito'` en
`creditFixedItems()` para la vista de carga de crédito, pero el campo nunca
estuvo expuesto: faltaba en el `<select>` del formulario Y en el whitelist
de la API (`ALLOWED_FIXED_CREATE_FIELDS`/`PATCH_FIELDS`) — quedaba
inalcanzable aunque la columna de la tabla y la lógica de agregación ya
existían.
**Cambios (commit `514db8c`, `lab/reinvencion`, sin push a main):** selector
"Medio de pago" en el alta/edición de gasto fijo (`src/lab-dashboard/app.js`);
`medio_pago` sumado al whitelist y a `validar_gasto_fijo` (opcional, mismos
valores que un gasto variable) en `lab/api.py`/`lab/validaciones.py`;
`db.crear_version_fijo` acepta `medio_pago` con el mismo centinela
omitido/None/valor que `categoria`/`subcategoria`, y se agregó al check de
"sin cambios reales" para que cambiar sólo el medio de pago cuente como
edición válida.
**Verificación:** 8 tests nuevos en `test_fijos_versionado.py` (alta,
herencia, cambio explícito, limpieza, no-op, validación) + fixtures de
`forms.test.mjs` actualizadas. Suite completa: 76/76 Node, 662/662 Python
(13 skipped preexistentes), sin regresiones.
**Siguiente:** filtros/orden en la vista de gastos del fondo (#5 de la lista
ordenada) — ese ítem pide diseño del CTO antes de implementar.

### [2026-11-05] - Mejora #3 Juan: cotización dólar oficial para gastos en USD
**Objetivo:** siguiente ítem de la lista ordenada tras #1 (coma/punto). Juan: "no
te veo siguiendo" tras el primer cierre — se retoma en el mismo hilo sin volver
a consultarle, según autorización ya dada.
**Cambios (commit `f2f592a`, `lab/reinvencion`, sin push a main):** toggle de
moneda ARS/USD en el alta/edición de gasto (`src/lab-dashboard/app.js`). Con
USD, `updateExpenseMonedaHint()` busca la cotización oficial en
`dolarapi.com/v1/dolares/oficial` (cacheada 10' en memoria, sin API key) y
muestra siempre la otra moneda en chiquito como referencia (ARS→USD o
USD→ARS). Al enviar, `collectForm()` convierte el monto tipeado en USD a ARS
con esa cotización (los totales/gráficos existentes sólo agregan ARS); si no
hay cotización fresca, bloquea el envío con error claro en vez de guardar a
mitad de convertir. La descripción guarda `[USD X @ $Y oficial]` como
trazabilidad del monto original.
**Verificación:** 7 tests nuevos (`tests/dolar-oficial.test.mjs`, fetch
mockeado, sin llamados reales a la API) + suite completa 76/76 Node sin
regresiones.
**Siguiente:** tarjeta de crédito en gastos fijos (#4 de la lista ordenada).

### [2026-11-05] - Mejora #1 Juan: coma y punto válidos para ingresar montos
**Objetivo:** Juan trajo una lista de 7 mejoras + se confirmó que ítem previo de
CRUD web general ya estaba cerrado. Se ordenó la lista de más rápida a más
larga/difícil (mezclando lo pendiente del kanban: bot conversacional, recetas/
inventario Fase 3, sync Sheets, LIFE v2) y Juan autorizó avanzar sin consultar,
llamando al CTO si hace falta desbloqueo, sin parar.
**Cambios (commit `3c07225`, `lab/reinvencion`, sin push a main):** los inputs de
monto (gasto, ingreso, fijo, inventario: `monto`, `monto_estimado`,
`valor_estimado`, `precio_ars`, `cotizacion_usd_compra`, `precio_usd_compra`,
`precio_venta_estimado_usd`) eran `type="number"`, cuyo separador decimal
aceptado depende del locale del dispositivo — tipear el que el input no
esperaba dejaba el campo vacío/inválido sin aviso claro. Pasaron a
`type="text" inputmode="decimal"` y se agregó `normalizeDecimalInput()` en
`src/lab-dashboard/app.js`, que acepta tanto `,` como `.` como separador
decimal (no separador de miles) antes de validar (`validMoney`/
`validMoneyOptional`) o convertir a `Number` en el payload.
**Verificación:** suite completa de `src/lab-dashboard/tests` (69/69 Node)
corrida por mí en `lab/reinvencion` tras el fast-forward a `32a8872`, sin
regresiones. No se tocó `main`, API/DB real, ni infraestructura.
**Siguiente:** continuar con el resto de la lista ordenada (dólar oficial,
tarjeta en gastos fijos, filtros de fondo con CTO, vencimientos de tarjeta,
sync Sheets, config Supermercado inline, recetas/inventario, lectura de
facturas por Telegram/Gmail, bot conversacional, LIFE v2) sin pausar salvo
bloqueo real.

### [2026-10-30] - F4 QA3: integración de stock y PDF, trazabilidad corregida
**Alcance:** en `lab/f4-qa3-integracion`, sobre `85a08183e908c8c4826006d2215a2a425e62707f`, quedaron integrados el paso de stock de **una unidad** por botón/flecha con fracciones manuales preservadas y el PDF A4 de Supermercado con columnas centradas por página y estética LIFE existente. Guías: `docs/F4-QA3-STOCK.md` y `docs/F4-QA3-PDF.md`. El manifiesto `evidencia/qa3-manifest.json` registra las 11 rutas integradas; esta corrección documental actualiza únicamente las dos rutas de contexto.
**Verificación del coordinador sobre el integrado:** `evidencia/node-integracion.log`: 69/69; `evidencia/pytest-integracion.log`: 666 aprobadas, 1 omitida, 52.961 subtests aprobados y un warning de `fitz`; `evidencia/browser-qa3-final.log`: Chromium real aprobó `+1` conservando fracciones, un solo PATCH al pulsar `+` tras edición manual, decimales manuales y de formulario, límites 0/máximo, conservación de nodos y foco, 409/401, cuatro anchos móviles/escritorio (320/390/768/1280), descarga PDF y cero errores de página. El coordinador generó cinco PDF demo y sus PNG; `evidencia/pdf-inspeccion.json` registra A4, columnas 1/2/3 y últimas páginas de 1/2 columnas, con error de centrado inferior a 0,01 pt. El revisor PDF `9a5bfb11` dictaminó APTO. Los archivos fuente permanecen sin cambios desde esas pruebas.
**Dictamen y pendientes:** el revisor final `68d633ff-5c53-498a-b145-fc0aeaa694bc` no encontró P0/P1/P2 funcionales en stock ni PDF y consideró el código/QA funcional APTO, pero declaró **NO APTO para preparar commit/publicación LAB de esa versión** por el P2 documental que motiva esta entrada. El QA final independiente `0ef54034-471b-42bf-8dde-f77749a3d20c` dictaminó **APTO para preparar el candidato LAB y avanzar a una preview para la prueba de Juan**, sin P0/P1/P2 funcionales; señaló el mismo P2 documental como no bloqueante para la preview. La corrección documental está en revalidación independiente. Siguen pendientes la prueba manual/visual de Juan, la revisión visual de R.P., Safari físico y la prueba de la versión exacta en Vercel; no hay aceptación global de publicación ni aceptación de Juan. No hubo commit, push, merge ni deploy QA3; web/API continúan en `85a08183`. Sin cambios en `main`, recetas, DB/datos reales, servicios ni infraestructura. En los wrappers de implementación no se ejecutaron tests ni producto; las pruebas citadas arriba fueron posteriores y las ejecutó el coordinador.

### [2026-10-30] - F4 QA3 stock de a una unidad, etapa previa al integrado (t_ec6b1b10)
**Objetivo:** atender el QA2 de Juan: acciones de stock de 1 en 1 y fracciones manuales kg/L intactas, según su confirmación «sí».
**Cambios:** en la UI Lab de Supermercado, stock actual tiene botones accesibles de sumar/restar 1 y teclas Arriba/Abajo equivalentes. Los stocks Actual y Deseado del formulario reciben el mismo paso; `step=any` en tiempo de ejecución permite decimales manuales sin `stepMismatch`. El cálculo con seis decimales escalados respeta 0 y 1.000.000.000, no convierte entradas inválidas en cero y conserva la fracción. Se reutiliza el autosave QA2 con cola global PATCH + GET, borradores y conflictos; la acción de botón del mismo producto no dispara un blur que guarde un valor intermedio. La reconciliación mantiene nodos/foco y actualiza el nombre accesible ante renombre. Se agregaron pruebas Node candidatas y guía Chromium en `docs/F4-QA3-STOCK.md`.
**Estado de esa etapa:** el implementador revisó el diff estáticamente y no ejecutó producto ni tests por instrucción del wrapper. Entonces quedaban pendientes Node, Python/F3 y Chromium real con límites, fracciones, foco, cola, 409/401 y GET tardío. Juan todavía debía aceptar esa versión y R.P. revisar el aspecto visual. El PDF QA3 corría en otro candidato; luego se integró y verificó como registra la entrada superior. En esta etapa no hubo commit, push, merge, deploy ni cambios en datos reales, main, infraestructura o recetas.

### [2026-10-29] - F4 QA2, tres P2 finales en candidato aislado (t_bf741aac)
**Objetivo:** cerrar los hallazgos de revisión y QA final sin ampliar producto.
**Cambios:** los borradores limpios de stock adoptan valor y versión de cada GET válido, incluso con input enfocado, y se retiran si el producto desaparece; los sucios conservan conflicto y temporizador cancelado ante baja. El gate del snapshot contrasta faltante, porcentaje, estado y resúmenes global/por categoría con el contrato canónico, con tolerancia numérica pequeña y `0/0` como Vacío. La reconciliación elimina nodos de texto de carga/error al llegar datos válidos y mantiene nodos de controles por ID. Se agregaron regresiones con tres productos, fracciones, resúmenes falsos, borradores limpio/sucio, `TextNode` inicial y recuperación con cambio de categoría.
**Verificación:** lectura de los dos informes finales y revisión estática del código/fixtures. El implementador no ejecutó producto ni tests por restricción del wrapper; el coordinador debe repetir Node y Chromium. Los resultados anteriores 57/57 Node y 663 Python no validan estos cambios. Pendientes: API/PDF remoto por Viktor, revisión visual de R.P. y aceptación de Juan. Sin backend, DB/infra/main, recetas, PDF, commit, push, merge ni publicación.

### [2026-10-27] - F2 punto 8, candidato aislado `f2-tarjeta` (t_48075693)
**Objetivo:** retirar identificación de tarjeta/banco del flujo LIFE laboratorio sin alterar datos históricos, medio de pago ni cuotas.
**Cambios:** formulario y paneles web sin identificación; API de gastos sin entrada/salida `tarjeta_id` ni catálogo `/api/tarjetas`; Telegram sin búsqueda ni pregunta de tarjeta, con faltantes consolidados y confirmación explícita; exportador futuro sin el campo; documentación y pruebas sintéticas adaptadas. Se conserva el esquema SQLite histórico y sus valores.
**Verificación:** inspección estática y revisión de diff; tests no ejecutados por restricción de esta corrida. Sin servicios reales, commit, push, merge ni deploy.
**Estado posterior:** `src/lab-dashboard/data/gastos.json` (export estático, no la base) se regeneró sin la clave `tarjeta_id` (189 filas, resto de datos idéntico); suite sintética verde (pytest 642, node 21). El procedimiento Telegram real se actualizó (ver `lab/PROCEDIMIENTO-TELEGRAM-F2.md`).

> Registro cronológico de cada sesión de trabajo. Cada entrada documenta qué se hizo, qué se decidió y qué queda pendiente.

---
### [2026-04-11] - Sesión 26
**Objetivo:** 6 bug fixes / mejoras en vista Gastos de Finanzas: T1 fijos filtrados por persona en detalle, T2 fijos con crédito en card Crédito, T3 centralizar lógica de etiqueta tarjeta, T4 (diagnóstico barras), T5 subtotales jd_comun/pinki_comun en torta, T6 sub-labels card total 3 capas.
**Logros:**
- **T1 (renderFijosDetailTable con filtro persona):** La tabla de detalle de fijos mostraba todos los ítems sin importar el filtro de persona activo. Agregado bloque de filtro pre-map usando `getRowPct()` con las 5 ramas del filtro. Footer `tfoot` ahora suma solo los ítems filtrados (`fijosParaMostrar.reduce`).
- **T2 (Capa 3 en card Crédito):** `renderCreditoCard()` y `toggleCreditoDetail()` ahora incluyen gastos fijos con `medio_pago === 'Crédito'`. En `renderCreditoCard` se aplica filtro persona antes de agregar al total. En `toggleCreditoDetail` se muestran todos los fijos de crédito sin filtro de persona (panel de detalle completo).
- **T3 (getTarjetaLabel global helper):** Centralizada la lógica de resolución de ID → label de tarjeta en función global `getTarjetaLabel(id)`. Usa `t.label` (columna H de la Sheet Tarjetas) como primera opción; fallback a `banco + ' – ' + nombre`. Eliminadas dos closures locales `labelTarjeta` redundantes (una en `renderCuotasDetailTable`, otra en `renderCreditoDetailPanel`). Corregida referencia huérfana en template string.
- **T4 (diagnóstico barras):** El usuario confirmó que las etiquetas SÍ aparecen pero solo si la barra tiene cierto largo (MIN_PCT_LABEL = 8). Comportamiento by design, no bug. No requirió cambio.
- **T5 (subtotales jd_comun/pinki_comun en torta):** `renderGastosPie()` ahora muestra bloque "Común / Propio" cuando el filtro persona es `jd_comun` o `pinki_comun`. Cálculo: Común = monto * pct_persona / 100 donde ambos participan; Propio = monto donde pct === 100. Se muestra la proporción de cada uno sobre el total.
- **T6 (sub-labels card total, 3 capas):** Los sub-labels "JD: $X · Pinki: $Y" del card Total en modo `comun` ahora calculan correctamente las 3 capas: (1) gastos variables (cuota_nro === 1 únicamente para no doble-contar), (2) fijos (todos, via S.fixed.data), (3) cuotas comprometidas (filterCuotasComprometidas + applyPersonaFiltro). Antes solo usaba `filteredRows` con cuota_nro > 1 incluidos, causando doble-conteo y omitiendo fijos.
**Pendientes:**
- ⚠ MANUAL (pendiente de sesiones anteriores): NEW deployment `finanzas-api.js` para activar fix T2 falsy-zero + fix C1 subcategoria en getProportions + lastDay + remoción id_appsheet
- ⚠ MANUAL: Ejecutar `setupTriggers()` en Apps Script (instala `onGastosFijosChange`)
- ⚠ MANUAL: Eliminar col `id_appsheet_log` de Log + col `id_appsheet` de GastosFijos
**Notas:** El bug en T6 fue sutil: `filteredRows` ya tiene cuota_nro > 1 excluidos para el total `varTotal`, pero el sub-label usaba esas mismas filas — siendo inconsistente con el total real que incluye `fixTotal` y `cuotasTotal`. La solución fue replicar las 3 capas exactas del total en los sub-labels. Además, el scale de `getRowPct()` (0-100, no 0-1) fue crítico — todas las condiciones usan `=== 100`, `=== 0`, `> 0`.

### [2026-04-12] - Sesión 27
**Objetivo:** 3 fixes independientes en Finanzas: T1 bug card deuda incluye gastos sin participación del otro, T2 trigger corrige proporcion_jd vacío cuando AppSheet no toca el campo, T3 sacar Compras y Recetario del sidebar de Finanzas.
**Logros:**
- **T1 (panel deuda incluye gastos que no involucran al otro):** `renderDeuda()` ya tenía el filtro correcto desde Sesión 24. El bug real estaba en `toggleDeudaDetail()`: cuando el usuario abre el panel haciendo clic en la card, se reconstruían los rows con `.filter(r => r.pago === p1 || r.pago === p2)` sin aplicar el check `getRowPct`. Corregido: `toggleDeudaDetail()` ahora aplica el mismo filtro de 3 condiciones que `renderDeuda()` — excluye pago=Común y excluye filas donde la contraparte tiene pct=0.
- **T2 (proporcion_jd vacío en trigger):** En `apps-script/finanzas-triggers.js`, nuevo paso "── 3. CORREGIR proporcion_jd VACÍO" en `onLogChange()`. Si `tipo_proporcion === 'custom'` y `proporcion_jd` está vacío/null/undefined, escribe 0 en esa celda. Guard `cols.tipo_proporcion >= 0 && cols.proporcion_jd >= 0` para backward compatibility. Raíz: AppSheet envía `proporcion_jd` vacío cuando el usuario no toca el campo en el formulario; el sistema interpretaba ese vacío como 50/50 por el fallback en `getRowPct`.
- **T3 (sidebar Finanzas):** Eliminados los bloques HTML de Compras y Recetario del sidebar de `src/finanzas/index.html` (links externos que no corresponden al módulo).
- **F13 (drill-down respeta filtro persona):** `renderSubcatChart(cat)` filtraba los rows por categoría pero ignoraba `_gastosPersonaFiltro`. Corregido: se envuelve con `applyPersonaFiltro(...)` antes de agrupar por subcategoría. Ahora el drilldown es consistente con la torta principal — en modo "JD" solo muestra subcategorías donde JD participa.
**Pendientes:**
- ⚠ MANUAL: Guardar `finanzas-triggers.js` en el editor de Apps Script (ya ejecutado por el usuario).
**Notas:** El diagnóstico de T1 reveló una asimetría entre el path "render automático" (que usa `debtRows` ya filtrado) y el path "abrir panel" (que reconstruía rows sin filtro). El primer path era correcto; el segundo no. La lección: cuando una función se puede invocar desde dos lugares distintos, verificar que ambos paths apliquen las mismas reglas de filtrado. F13 ya estaba implementado structuralmente — faltaba solo la consistencia con el filtro persona.

### [2026-04-16] - Sesión 28
**Objetivo:** Mejorar la UX de la tabla de detalle en la vista Gastos (Finanzas).
**Logros:**
- Se reemplazaron los `id` de los botones de filtro de persona por la clase `.persona-filter-btn` y el atributo `data-filter` para poder sincronizar múltiples botoneras (arriba de la vista y arriba de la tabla).
- La función `renderGastosTable()` fue reescrita por completo. Ahora recibe las filas ya filtradas por el filtro global de persona.
- Se implementaron variables de estado locales (`_tableSortCol`, `_tableSortDir`, `_tableFilterCat`, `_tableFilterPago`) para permitir ordenamiento por columnas (asc/desc) haciendo clic en los encabezados.
- Se agregaron `<select>` integrados en los encabezados de "Categoría" y "Pagó" para filtrar subconjuntos de datos dentro de la tabla sin afectar el resto del dashboard.
**Pendientes:** Sin pendientes críticos.
**Notas:** El uso de `querySelectorAll` en lugar de `getElementById` fue clave para mantener la sincronía visual de los botones de filtro al estar duplicados en la UI.

### [2026-06-02] - Sesión 30
**Objetivo:** Auditoría completa del módulo Finanzas usando el loop Claude(spec)→Codex(impl)→Claude(review). Punto de entrada: bug reportado por JD — "en Gastos Fijos no aparece ninguno este mes; el mes pasado aparecen pero la suma no da el total".
**Logros:**
- **Fase 0 (diagnóstico estático):** Causa raíz del síntoma = la visibilidad y el total de los fijos estaban acoplados a la proporción dinámica del mes vía `getRowPct()`. En un mes con proporción 100/0 (un solo salario cargado), el filtro `pct1>0 && pct2>0` descartaba TODOS los fijos compartidos. Además, card vs detalle usaban sets distintos.
- **F-A:** Nuevo helper `getFixedKind(item)` → 'shared' | 'personal_p1' | 'personal_p2', clasificando por `tipo_proporcion`/`proporcion_jd` (propiedad del gasto), NO por la proporción del mes. `renderFijosDetailTable()` y `computeFixedForPersona('comun')` ahora incluyen solo fijos `shared`. Card común === footer del detalle.
- **F-A.1:** Sub-línea "JD · Pinki" del card Total ahora suma solo fijos `shared` × meses del período (para que sub1+sub2 === total, incluso con un fijo personal presente). `computeFixedForPersona('comun')` = suma shared × `getMonthsInPeriod().length || 1`. Limpieza de comentario huérfano.
- **F-B:** Bimestrales `/2` en ramas multi-mes de `computeFixedTotalForPeriod()` y `computePresupuestoParts()`. El `history` del API guarda monto crudo sin `es_bimestral`; el front mapea el flag desde `S.fixed.data`. Sin tocar Apps Script (decisión: fix en front).
- **F-C:** Propagado `getFixedKind` + `× meses` a `renderCreditoCard()` y `toggleCreditoDetail()` (el fix F-A no se había propagado a la card de Crédito — Bug A reaparecía ahí).
- **F-D:** Sorts de fecha null-safe en `renderInversiones()` y `renderIngresos()`. Eliminado el `console.log('[CUOTAS DEBUG]…')` de `renderGastos()`.
- **Resto del módulo auditado y confirmado sano:** Deuda (card↔panel↔saldar coherentes), carga inicial con manejo de errores, Inversiones (patrimonial, sin proporción).
- Todos los cambios SOLO en `src/finanzas/index.html`. Cada fix verificado con `node --check` sobre el JS inline extraído.
**Decisiones:**
- **D1 (DEC-029) — ingreso con pago='Común':** No se usa en la práctica. Si llegara a pasar, JD y Pinki dividen por fuera y cargan lo de cada uno por separado. Sin cambios de código.
- **D2 (DEC-030) — gasto variable en mes con proporción 100/0:** Se deja como está. Que un gasto compartido lo banque 100% quien ganó ese mes es el comportamiento esperado de la proporción dinámica. Sin cambios de código.
**Pendientes:**
- Estas correcciones son SOLO frontend — NO requieren re-deploy de Apps Script.
- ⚠ MANUAL (heredados de sesiones previas, siguen abiertos): NEW deployment de `finanzas-api.js`; ejecutar `setupTriggers()`; eliminar cols `id_appsheet_log` (Log) e `id_appsheet` (GastosFijos).
- Aceptados sin urgencia: H1 (API pública — uso solo de la pareja), H8 (lógica de fijos triplicada/cuadruplicada — candidata a unificar en helper).
**Notas:** El loop por fases atrapó dos regresiones que un QA de un solo paso se hubiera comido: la sub-línea del card Total en F-A.1 (quedó sumando todos los fijos mientras el total ya contaba solo shared) y la card de Crédito en F-C (no propagaba el nuevo criterio). El patrón recurrente del módulo: lógica duplicada en varios lugares; arreglar una copia y olvidar las otras.

### [2026-10-17] - Integración CRUD LIFE: cierre de suite (candidato aislado `lab/reinvencion`, t_ce790609)
**Objetivo:** Cerrar la integración aislada de API + reparto de fijos + formularios + proxy (candidato `integration-crud-v1`, continuación autorizada por Juan con "ok seguí"). Trabajo en workdir aislado (`candidates/integration-crud-v1`), nunca sobre `lab/reinvencion` real ni `main`.
**Contexto del hito (NO aplicado a producción, pendiente de aceptación de Juan e integración por el coordinador):** Revisor de código **APTO** (run `a9042de1`). QA Codex **APTO** (run `e7916108`). La API HTTP local (`api.py`/`db.py`/`models.py`/`validaciones.py`) ya trae incorporado el dominio de fijos con reparto (`resolve_fixed_split`) e historial de versiones del mismo día. Formularios (`src/lab-dashboard/app.js`/`index.html`/`style.css`) y proxy (`middleware.js` + tests) ya integrados en el candidato previo, sin tocar en esta sesión.
**Logros:**
- **Mapping de fijos:** `lab/fijos_series_mapping.json` (propuesta de agrupación de Juan, aún "no validada") ya estaba copiado al candidato; con eso presente, los 6 `ERROR` de `tests/test_unificar_fijos.py` quedan resueltos — confirmado trazando a mano los 6 casos de test contra el contenido del mapping. No se aplicó ningún `--apply` sobre datos reales.
- **Regresión real corregida (responsable personal vs reparto explícito):** `db.py` rechaza `tipo_proporcion`/`proporcion_jd` explícitos para responsable `JD`/`Pinki` vía `resolve_fixed_split` (`FixedSplitError`, intencional — reparto 100/0 ya implícito). `migrar_datos_reales.py::migrar_gastos_fijos` dejó de reenviar esos campos cuando el responsable mapeado es personal (quedan `None`, el reparto es implícito). Ajustados `tests/test_finanzas.py` (test de alta con responsable personal, + nuevo test que confirma el rechazo explícito) y `tests/test_migracion.py::TestGastosFijosResponsable` a la nueva semántica (`tipo_proporcion=None` para fijos personales, `proporcion_jd` sigue siendo 100/0). `db.py` NO se tocó — la validación se mantiene como está, por decisión previa ya revisada.
- **Dataset real excluido documentado:** `tests/test_migracion.py::TestSanityCheckDatasetReal` marcado con `@unittest.skip(...)` sin tocar su lógica (depende de `finanzas_raw.json` real, excluido a propósito de este candidato aislado). Documentado en `INTEGRACION.md` como gate a correr en el repo real, con backup, antes de cualquier integración futura. No se generó ningún `finanzas_raw.json` falso.
- **`api-contract.md` realineado:** reescrito para reflejar el contrato real ya implementado (`README-api.md` de `api.py` + `README-proxy.md` de `middleware.js`): dos capas de auth (cookie `dashboard_session` navegador→proxy, `X-Internal-Proxy-Secret` proxy→API), sin inventar URLs/secretos/servicios.
- **`INTEGRACION.md` (nuevo):** lista exacta de archivos a aplicar al repo real, comandos de verificación (pytest + node) y pendientes explícitos (activación de infra, QA manual de Juan).
**Pendientes:**
- Activación de infraestructura real (VPS/API + Vercel) — fuera de alcance de un candidato aislado sin main/infra/deploy.
- QA manual de Juan sobre el conjunto completo antes de fusionar al repo real `lab/reinvencion`.
- `TestSanityCheckDatasetReal` solo puede correr en el repo real, con `finanzas_raw.json` real y backup previo.
**Notas:** Esta sesión no tuvo acceso a una herramienta de shell/ejecución; los puntos 1 y 2 se verificaron por lectura y trazado manual del código contra los datos del mapping/fixtures, no por una corrida real de `pytest`/`node`. El comando de verificación completo queda documentado en `INTEGRACION.md` para que el coordinador lo corra y confirme el resultado — no se marcó nada en verde sin esa confirmación pendiente.

### [2026-10-27] - F1 fix4: hallazgos del revisor independiente (NO APTO) + QA (candidato aislado `f1-correcciones`, t_38a7253f)
**Objetivo:** Corregir en `LIFE/` (candidato `candidates/f1-correcciones`, nunca sobre `lab/reinvencion` real) los 6 hallazgos de la revisión independiente + QA sobre F1 (puntos 1,2,6,7,10,12 del plan por fases de Juan), sin tocar tarjeta/banco (F2) ni gráficos/filtros (F3).
**Logros:**
- **[ALTA] Hallazgo 1 (`saldar_todas_las_deudas` saldaba de más):** nuevo helper `db._pct_contraparte` replica el criterio de `getDebtRows()`/`getRowPct()` del dashboard (y el de `calcular_deudas_pendientes`): un gasto pagado 100% por quien lo pagó (contraparte en 0%) no genera deuda real. `saldar_todas_las_deudas` ahora filtra por ese criterio antes de armar el `UPDATE` — un gasto 100% JD o 100% Pinki queda sin tocar; uno compartido o 100% de la contraparte sí se salda.
- **[ALTA] Hallazgo 2 (commit antes de validar el total):** nuevo `db._validar_monto_saldable` valida cada monto (finito, ≤2 decimales, acotado a 1e12) y el total se calcula ANTES del `UPDATE`/`commit`, dentro de la misma transacción. El handler `saldar_todas_expenses` de `api.py` ya no valida nada después de escribir — solo serializa lo que devuelve `db.py`. Un monto legacy inválido levanta `ValueError` (409) sin saldar ninguna fila.
- **[ALTA] Hallazgo 3 (snapshot de auditoría antes de reservar la transacción):** `saldar_todas_las_deudas` ahora hace `BEGIN IMMEDIATE` antes del `SELECT` (mismo patrón que `delete_expense` en `api.py`), así el snapshot de auditoría no puede desalinearse de lo que el `UPDATE` termina tocando. Toda la función (SELECT + validación + UPDATE + auditoría) corre en una sola transacción; cualquier fallo (incluido un `DROP TABLE auditoria` forzado en el test) revierte el `UPDATE` también.
- **[MEDIA] Hallazgo 4 (`renderDeudaDetail` colspan roto):** tras quitar la columna "Mes" la tabla quedó en 8 columnas; el `tfoot` usaba `colspan="6"` + 3 celdas (9 columnas). Corregido a `colspan="5"`. Agregado test de markup que verifica que `thead` y `tfoot` cubren la misma cantidad de columnas.
- **Punto 5 (cobertura faltante):** agregado test de edición de gasto con el atajo `jd_100` en `collectForm` (antes solo existía para `pinki_100`).
- **Punto 6 (bug "Mitad y mitad" rechazado por el backend):** `collectForm` traduce `tipo_proporcion:'50/50'` a `tipo_proporcion:'custom'` con `proporcion_jd:50`/`proporcion_pinki:50`, mismo criterio que los atajos `jd_100`/`pinki_100`. Tests para alta y edición, más test de markup que confirma que editar un gasto guardado como `custom` 50/50 preselecciona correctamente "Manual por porcentajes" con ambos campos en 50 (el backend nunca persiste `'50/50'` literal, así que no hay un valor que reconstruir).
- Tests nuevos: `lab/tests/test_finanzas.py` (universo de `saldar_todas_las_deudas`, monto inválido, fallo de auditoría forzado, test con dos conexiones reales demostrando que `BEGIN IMMEDIATE` bloquea escrituras concurrentes), `lab/tests/test_api.py` (mismos casos a nivel HTTP), `src/lab-dashboard/tests/forms.test.mjs` (50/50, jd_100 edición, markup de columnas de `renderDeudaDetail`).
- Documentación actualizada: `src/lab-dashboard/api-contract.md` y `lab/README-api.md` (universo exacto de `saldar-todas` con el criterio de proporción de la contraparte > 0, y la secuencia BEGIN IMMEDIATE → validar → UPDATE → auditar → commit).
**Pendientes:**
- No se pudo correr `pytest`/`node` en esta sesión (sin acceso a shell/ejecución) — todo se verificó por lectura y trazado manual del código contra los tests nuevos y existentes. Pendiente que el coordinador corra `pytest` (debería seguir en 606+ nuevos) y `node --test` (21+ nuevos) y confirme el resultado antes de cualquier integración a `lab/reinvencion`.
- Mismo patrón de "validar después del commit" existe en el handler `saldar_expense` (saldado individual) — fuera de alcance de este fix4 (el brief solo señaló `saldar-todas`), queda anotado para una futura revisión si se decide tocarlo.
**Notas:** El hallazgo 1 es el mismo patrón de asimetría ya documentado en sesiones previas de Finanzas ("cuando una función se puede invocar desde dos lugares, verificar que ambos apliquen el mismo filtro") — acá la asimetría era entre el backend (saldaba TODO pagado_por JD/Pinki) y el frontend (`getDebtRows()`, que ya excluía proporción-contraparte-0 desde antes). La corrección alinea el backend al criterio que el frontend ya tenía bien.

### [2026-10-27] - F1b: correcciones del QA manual de Juan sobre F1 (candidato aislado `f1b-qa-juan`, t_38a7253f)
**Objetivo:** Corregir en `LIFE/` (candidato `candidates/f1b-qa-juan`, nunca sobre `lab/reinvencion` real) los 2 hallazgos del QA manual de Juan por Telegram sobre F1 ya integrada: (A) el formulario de gastos fijos no sugería categoría/subcategoría, (B) la tabla de detalle de gastos mostraba montos confusos con un filtro de persona activo.
**Logros:**
- **Hallazgo A (categorías sugeridas en fijos):** el formulario de fijo (alta y edición) ahora usa el mismo catálogo de `/api/categories?tipo=Gasto` que el de gasto, vía `<select>` Categoría + `<select>` Subcategoría dependiente (`formFixedCategorySelects`, reutiliza `onExpenseCategoriaChange()` porque ambos forms comparten los ids `#field-categoria`/`#field-subcategoria`). Dos diferencias a propósito respecto del form de gasto: los selects quedan OPCIONALES (sin `required`, igual que valida el dominio en `validar_gasto_fijo`), y un valor ya guardado que no esté en el catálogo (fijo legacy, o el catálogo cambió) se conserva como opción extra seleccionada en vez de perderse en silencio. `openForm` ahora espera el catálogo también para `kind IN ('fixed','fixed-edit')` (antes solo para gasto); si el fetch falla o el catálogo viene vacío, se muestra el mismo aviso `form-warning` que gasto ("No se pudo cargar el catálogo...") y se cae a un fallback de texto libre + datalist armado desde `DATA.fijos` (`formFixedCategoryText`) — nunca queda un input libre silencioso sin avisar.
  - Backend: `gastos_fijos.subcategoria` (columna ya existente) ahora se valida (`validaciones.validar_gasto_fijo`, misma regla que `categoria`: opcional, no vacía si se especifica), se acepta en alta (`ALLOWED_FIXED_CREATE_FIELDS`) y edición (`ALLOWED_FIXED_PATCH_FIELDS`), y se versiona con herencia igual que `categoria` en `db.crear_version_fijo` (nuevo parámetro `subcategoria=None`, hereda de la versión vigente si se omite, entra en el cálculo de "cambio real", y ya no queda hardcodeada a `anterior["subcategoria"]` en el `INSERT`). La tabla de "fijos" del desplegable (`renderFijosDetail`) ya mostraba `categoria`/`subcategoria` combinadas (`f.categoria + ' / ' + f.subcategoria`) desde antes de este fix — no requirió cambio.
- **Hallazgo B (tabla de detalle de gastos, montos confusos):** la columna "Monto" de la tabla de detalle (`renderGastosTable`) ahora muestra siempre el TOTAL del gasto (`monto_propio`), nunca la porción recortada por el filtro de persona activo — "$ JD"/"$ Pinki" ya mostraban (y siguen mostrando) la porción de cada uno, calculada siempre a partir del total, nunca del filtro. Con un filtro de persona activo (`jd`/`jd_comun` o `pinki`/`pinki_comun`), la columna de esa persona se resalta con una clase CSS nueva (`.td-persona-jd` / `.td-persona-pinki`, bold + color acento de esa persona); con `comun` (sin una persona puntual) no se resalta ninguna. El ordenamiento por "Monto" (`TABLE_KEY_MAP.monto_total`) pasó de ordenar por `monto` (la porción filtrada) a ordenar por `monto_propio` (el total mostrado) — antes, con un filtro de persona activo, el orden visual podía no corresponder a los valores mostrados. Los cards/totales de la vista Gastos no se tocaron (usan sus propios cálculos, no la tabla). El resumen imprimible (`printGastosResumen`/`renderPrintSummary`) no se ve afectado: usa `filterGastosPeriod` directo, sin pasar por `gastosTableRows` ni por el filtro de persona.
- Tests nuevos: `src/lab-dashboard/tests/forms.test.mjs` — catálogo de categoría/subcategoría de fijo con éxito/fallback/caché compartida con gasto (sección nueva "CATÁLOGO DE CATEGORÍAS EN EL FORM DE FIJO"), `formMarkup` con catálogo real (select opcional, valor fuera de catálogo preservado), herencia de `subcategoria` en `collectForm`/`describeForm`, y una sección nueva de Hallazgo B con los montos reales del QA (gasto 856: $15.600 custom 50/50; gasto 857: $7.000 dinámico 69.4113/30.5887 de octubre 2026) verificando Monto/$JD/$Pinki con filtros `jd_comun` y `comun`, el resaltado de columna por filtro, y el orden ascendente por Monto usando el total. `lab/tests/test_fijos.py` (nuevas clases `TestValidarGastoFijoSubcategoria`/`TestCrearVersionFijoSubcategoria`, espejo exacto de las de `categoria`), `lab/tests/test_api.py` (`test_fixed_subcategoria_optional_versioned_and_inherited`, espejo de `test_fixed_categoria_optional_versioned_and_inherited`).
- Documentación actualizada: `lab/README-api.md` (tabla de endpoints + sección "Categoría de un fijo" extendida a `subcategoria`) y `src/lab-dashboard/api-contract.md`.
**Pendientes:**
- No se pudo correr `pytest`/`node` en esta sesión (sin acceso a shell/ejecución, el wrapper del rol implementador solo tiene herramientas de lectura/escritura de archivos) — todo se verificó por lectura y trazado manual del código contra los tests nuevos y existentes, prestando especial cuidado a los harnesses de `forms.test.mjs` que ejecutan `app.js` dentro de `vm.runInNewContext` con slices parciales del archivo (riesgo ya señalado en brief: una función movida fuera de su slice, o una variable no declarada en el sandbox, rompe el test sin que el bug esté en la lógica real). En particular se verificó a mano que extender la carga de catálogo de `openForm` a `'fixed'/'fixed-edit'` no rompe el harness `modalCycleApi` (que no incluye `loadCategoriasGasto` en su slice): la llamada sin red cae en un `ReferenceError` capturado de forma SÍNCRONA por el `try/catch` ya existente (el `await` nunca llega a suspender nada porque el error ocurre evaluando la llamada, no esperando su resultado), así que el ciclo completo del modal sigue corriendo sin cruzar ningún microtask, igual que antes de este cambio. Pendiente que el coordinador corra `pytest` y `node --test` (ambas suites deberían seguir en verde, con los tests nuevos de esta sesión sumados) y confirme antes de cualquier integración a `lab/reinvencion`.
- No se encontró `captura-qa.jpg` en la raíz del workdir (mencionada en el brief para el hallazgo B) — se trabajó solo con la descripción textual del hallazgo, que alcanzaba para identificar la causa exacta (columna "Monto" leyendo el campo ya recortado por `applyPersonaMonto` en vez de `monto_propio`).
**Notas:** El hallazgo A era el mismo patrón ya visto en el form de gasto antes de t_ce790609: un `<input>` con `datalist` armado desde datos que no tenían la categoría poblada (los fijos cargados tenían `categoria` vacía), así que nunca sugería nada y parecía "roto" sin ningún aviso. La solución reutiliza el mismo mecanismo de catálogo que ya existía para gasto (misma caché en memoria, mismo aviso de fallback), en vez de duplicar lógica nueva. El hallazgo B no era un bug de cálculo (cada número ya era correcto) sino de qué dato se le pega a cada columna — un caso más de "dos columnas que parecen contradecirse sin estar mal", que conviene validar visualmente con captura, no solo con el número aislado.

### [2026-10-27] - F1b-fix2: hallazgos del revisor (NO APTO) sobre F1b + QA (candidato aislado `f1b-qa-juan`, t_38a7253f)
**Objetivo:** Corregir en `LIFE/` (mismo candidato `candidates/f1b-qa-juan`, nunca sobre `lab/reinvencion` real) los 2 hallazgos del revisor independiente sobre la sesión F1b anterior (dictamen NO APTO) más 2 ítems de cobertura pedidos por QA: (1) el form de fijo caía a texto libre si fallaba el catálogo, sin fail-closed real; (2) "Sin categoría/subcategoría" en edición de un fijo no vaciaba el valor (el campo vacío se omitía y el backend heredaba).
**Logros:**
- **[P1] Fail-closed real sin catálogo:** `openForm()` ya no cae a `formFixedCategoryText` para `'fixed'/'fixed-edit'` cuando el catálogo falla o viene vacío. En su lugar bloquea el formulario completo (ni nombre ni monto quedan editables): solo un aviso (`renderFixedCatalogBlocked`) y un botón "Reintentar" (`retryFixedCatalog`, vuelve a pedir `/api/categories?tipo=Gasto`; si falla otra vez, sigue bloqueado). `#form-submit` queda oculto y deshabilitado mientras `activeForm.catalogBlocked` sea `true`; `handleFormSubmit` repite el chequeo como defensa en profundidad. Gasto NO cambió: conserva su fallback a texto libre (no fue objeto de este hallazgo y ya tenía categoría obligatoria). `formFixedCategoryText`/`formMarkup` siguen soportando un catálogo `undefined` como función pura (lo sigue cubriendo el test de F1 #5, `formMarkup` llamado directo sin catálogo) — lo que cambió es que `openForm` ya no toma ese camino para fijos.
- **[P2] Semántica explícita omitido/null para `categoria`/`subcategoria` de fijo en edición:**
  - Backend (`db.py`): `crear_version_fijo` cambia el default de `categoria`/`subcategoria` de `None` al centinela `_FIXED_UNSET` (mismo patrón que `tipo_proporcion`/`proporcion_jd`), y delega la resolución a la nueva función pública `resolve_fixed_categoria(categoria, subcategoria, anterior)`: AUSENTE hereda, `None` explícito vacía, string no vacío reemplaza; vaciar `categoria` sin tocar `subcategoria` vacía ambas en cascada. Lanza `FixedCategoriaError` (subclase de `ValueError`) si el resultado deja `subcategoria` sin `categoria`.
  - Regla cruzada también en `validaciones.validar_gasto_fijo` (defensa en profundidad, cubre además `insert_gasto_fijo`/alta): `subcategoria` no puede quedar asignada sin `categoria`.
  - `api.py` (`update_fixed`): extrae `categoria`/`subcategoria` con `data.get(campo, db._FIXED_UNSET)` en vez de `data.get(campo)` (distingue ausente de `null`), y llama a `db.resolve_fixed_categoria` como pre-chequeo (antes de tocar la base) para devolver `400` en vez del `409` genérico de `ValueError`.
  - Frontend (`app.js`, `collectForm`): en edición, elegir "Sin categoría/subcategoría" sobre un valor que antes existía manda `null` explícito; si el valor no cambió respecto a la versión vigente (`row`), se omite (hereda). Alta sigue igual (vacío = omitir, sin versión anterior). Nueva validación cruzada en el propio form (`errors.subcategoria`) como segunda capa de defensa — en el uso normal, `onExpenseCategoriaChange()` ya resetea el `<select>` de subcategoría al cambiar de categoría, así que la subcategoría vieja nunca viaja heredada junto a una categoría nueva sin pasar por este camino.
- **Cobertura pedida por QA:** test de orden DESCENDENTE por "Monto" con filtro de persona activo (complementa el ascendente de la sesión F1b anterior); test de `formMarkup('fixed-edit', ...)` con categoría EN catálogo pero subcategoría FUERA de él (combinación mixta, distinta de la ya cubierta con ambas afuera).
- Tests nuevos: `lab/tests/test_fijos.py` (regla cruzada en `validar_gasto_fijo`, asignar subcategoría sin categoría previa lanza `FixedCategoriaError`, asignar categoría+subcategoría juntas, vaciar categoría vacía también subcategoría, vaciar solo subcategoría, conflicto explícito rechazado), `lab/tests/test_api.py` (`test_fixed_categoria_subcategoria_null_explicito_vs_omitido`: heredar/cambiar/vaciar-cascada/vaciar-solo-subcategoria/422→400 por HTTP, con historial completo), `src/lab-dashboard/tests/forms.test.mjs` (fail-closed + reintento reemplaza el test de fallback a texto libre de fijo; semántica omitido/null en `collectForm` para las 4 combinaciones + cambio de categoría de punta a punta con el `<select>` dependiente real; combinación categoría-en-catálogo + subcategoría-fuera; orden DESC por Monto con persona activa).
- Documentación actualizada: `lab/README-api.md` y `src/lab-dashboard/api-contract.md` (tabla + reglas de la semántica omitido/null y la regla cruzada), esta entrada de `docs/BITACORA.md`, `docs/CONTEXTO.md` y `report.md`.
**Pendientes:**
- No se pudo correr `pytest`/`node` en esta sesión (sin acceso a shell/ejecución, el wrapper del rol implementador solo tiene herramientas de lectura/escritura de archivos) — todo se verificó por lectura y trazado manual contra los tests existentes y nuevos, incluido repasar a mano cada harness de `forms.test.mjs` que corre slices parciales de `app.js` en `vm.runInNewContext` (riesgo ya señalado en briefs anteriores: una función fuera de su slice rompe el test sin que el bug esté en la lógica real) para confirmar que `renderFixedCatalogBlocked`/`retryFixedCatalog` quedan dentro del slice `formField(` → `routeForForm(` que usa `makeExpenseFormHarness`. Pendiente que el coordinador corra `pytest` (debería seguir en 627+ nuevos) y `node --test` (21+ nuevos) y confirme antes de cualquier integración a `lab/reinvencion`.
- La decisión de usar `400` (no `422`) para la regla cruzada "subcategoria sin categoria" es deliberada, no un olvido: en este código las validaciones de payload nuevo de escritura devuelven `400`; `422` se usa para datos almacenados/acumulados inválidos (ver `lab/README-api.md`), con una excepción documentada: `GET /api/categories` devuelve `422` si `tipo` está ausente o es inválido (`api.py`, cubierto en `test_api.py`). El brief QA mencionaba `422`; se interpreta como "unprocessable" en sentido genérico, no como el código literal de este contrato. Si Juan prefiere `422` literal para esta regla puntual, es un cambio de una palabra en `api.py` (`update_fixed`) y sus tests.
**Notas:** El patrón "centinela para distinguir omitido de `None` explícito" ya existía en este mismo archivo para `tipo_proporcion`/`proporcion_jd` (`resolve_fixed_split`, `_FIXED_UNSET`) desde antes de F1b — este fix extiende exactamente el mismo patrón a `categoria`/`subcategoria` en vez de inventar uno nuevo. La cascada "vaciar categoría vacía también subcategoría" evita un estado intermedio sin sentido (subcategoría de una categoría que ya no existe) sin necesidad de que el front mande dos `null` explícitos cuando el usuario solo tocó un `<select>`.

### [2026-10-27] - F1b-fix6: historial, resumen Revisar y catálogo inválido (t_38a7253f)
**Objetivo:** Corregir los tres hallazgos del dictamen independiente NO APTO en el candidato aislado `f1b-qa-juan`, rama `lab/reinvencion`.
**Cambios:**
- El historial visible de cada fijo muestra categoría y subcategoría de cada versión, con etiquetas explícitas para campos vacíos de registros legacy. La columna Cambios compara ambos campos: asignarlos, cambiarlos o vaciarlos ya no aparece como «Sin cambio en los campos mostrados».
- El resumen «Revisar» de una edición resuelve cada campo por separado: valor enviado, `null` explícito o herencia de la fila actual si se omitió. Refleja también el vaciado en cascada de subcategoría al vaciar categoría.
- La carga del catálogo exige una lista no vacía de objetos con `categoria` de tipo string no vacío y `subcategorias` como array de strings no vacíos. Rechaza la respuesta completa si alguna entrada falla, no crea el texto `undefined` ni guarda esa respuesta en caché; el fijo mantiene el bloqueo y puede reintentar. Gastos conserva su fallback de texto libre.
- Se agregaron regresiones en `src/lab-dashboard/tests/fijos.test.mjs` y `src/lab-dashboard/tests/forms.test.mjs` para el historial, las combinaciones de edición, `[{}]`, campos inválidos, reintento válido y el fallback existente de gastos.
**Verificación:** revisión estática de los cambios; no se ejecutaron suites ni producto porque los permisos de esta corrida lo prohíben. Los conteos de ejecuciones anteriores pertenecen a otras corridas y no verifican este fix.

### [2026-10-28] - F4 Supermercado (candidato aislado)
**Objetivo:** stock, categorías, lista PDF A4 y auditoría, sin recetas ni datos reales.
**Cambios:** `lab/supermercado.py` agrega esquema y cálculos; `lab/api.py` expone CRUD/historial/PDF; `src/lab-dashboard` integra proxy y pestaña; `lab/supermercado_pdf.py` genera A4; se agregaron tests Python/Node, script de demos y contrato QA en `docs/F4-SUPERMERCADO-QA.md`.
**Verificación:** solo revisión estática. No se ejecutaron suites Python/Node, servidor ni generador PDF: la restricción final del wrapper prohíbe tests y producto en esta corrida. Los PDF demo quedan pendientes de generar en QA. Sin commit, push, merge, deploy ni aprobación de Juan.

### [2026-10-28] - F4 v2 Supermercado: corrección de test y guía QA (candidato aislado)
**Alcance:** solo `lab/tests/test_supermercado.py` y documentación F4/contexto; sin cambios en backend, proxy, frontend, datos reales ni servicios. Se mantiene el alcance autorizado en `lab/reinvencion` por DEC-LAB-001.
**Cambios:** el control de nombre inválido usa `"bad\nname"` (salto de línea real) y se añadió un test separado para `r"bad\nname"` (barra literal seguida de `n`, válido y preservado). La guía QA sitúa `TMPDIR`, venv y `--basetemp` en el scratch externo canónico; retira el comando de API directa que no daba una sesión de dashboard protegida. No se agregó harness web: queda documentado el bloqueo y sus requisitos de seguridad.
**Evidencia previa del coordinador, v1:** Python 645 passed / 1 failed / 1 skipped; Node 24/24; PDF A4 sintéticos de 1 y 10 páginas generados. El fallo Python era el test con el literal equivocado. **Verificación v2:** solo lectura/revisión estática; por instrucción del wrapper, el implementador no ejecutó tests, producto ni servidor. El coordinador debe repetir las suites con temporal externo. No hay aprobación QA de Juan, commit, push, merge ni deploy.

### [2026-10-28] - F4 v3 Supermercado: concurrencia, límites y QA reproducible (candidato aislado)
**Alcance:** correcciones de revisión 2, 3 y 4 dentro del workdir autorizado; sin recetas, DB cotidiana, datos reales ni servicios. DEC-LAB-001 y autorización F4 de Juan vigentes.
**Cambios:** versión optimista de producto con migración idempotente, 400/409 y auditoría solo en commit; baja de categoría incrementa versiones y conserva snapshots. Listado/resumen usa snapshot SQLite; historial paginado con cursor y límite de 50, topes técnicos de 1000 productos/100 categorías. UI envía versión y muestra conflicto con recarga sin reintento de escritura; historial avanza por páginas. Proxy valida cursor; pruebas Python/Node cubren conflictos, límites, rutas y PDF. `lab/qa_supermercado.py` prepara servidor WSGI local descartable con DB sintética nueva, Basic de prueba, Host/Origin exactos y allowlist; no se inició.
**Verificación:** solo revisión estática de la implementación; wrapper prohíbe ejecutar producto, tests o servidor. Coordinador debe correr los comandos de `docs/F4-SUPERMERCADO-QA.md` y Juan el QA de navegador. Evidencia v2 previa: Python 647 passed / 1 skipped, Node 24/24, PDF demo regenerados. Sin commit, push, merge, deploy ni aceptación de Juan.

### [2026-10-28] - F4 v4 Supermercado: carrera UI y cobertura de edición (candidato aislado)
**Alcance:** solo `src/lab-dashboard/app.js`, `src/lab-dashboard/tests/supermercado.test.mjs`, `lab/tests/test_supermercado.py`, `src/lab-dashboard/api-contract.md` y documentación F4/contexto. Se mantienen DEC-LAB-001 y la autorización F4 de Juan.
**Cambios:** `ensureComprasLoaded` encadena y devuelve el refresh forzado cuando hay GET pendiente; invalida la respuesta anterior para que no sobrescriba cache ni render tras un PATCH. Una prueba JS con GET viejo, PATCH exitoso y GET nuevo diferidos ejecuta `superMutate` real y verifica stock/versión final y reapertura de pestaña. Una prueba Python cubre edición general exitosa de cinco campos, incremento de versión, auditoría antes/después, GET calculado y rechazo de validación sin mutación ni auditoría. El contrato health incorpora `inventory` y `supermercado`.
**Evidencia previa del coordinador, v3 (no valida v4):** `evidencia/pytest-v3-final.log` 655 passed/1 skipped (`test_migracion.py:344` necesita `finanzas_raw.json` real ausente intencionalmente); `evidencia/node-v3.log` 27/27; `evidencia/browser-v3.log` Chromium 390×844 con alta decimal, historial, stock, descarga y «No falta nada»; `evidencia/browser-v3-edicion.log` Chromium 1280×900 con submit real de edición, XSS mostrado como texto, historial, PDF y conflicto rechazado entre dos contextos. Ambos recorridos de navegador registraron cero errores; PDF demo v3 regenerados y descargas A4 leídas. El implementador no ejecutó tests ni producto en v4; el coordinador debe repetirlos. Juan aún debe hacer QA web y decidir la ponderación por conteo; revisión visual/UX de R.P. pendiente. Originales XLSX/BAS ausentes y límite CP1252 vigentes.
**Empaquetado:** la omisión de `marca/jdg/` en el snapshot de revisión v3 fue un filtro del coordinador, no una eliminación candidata. `.lasso-runs` es evidencia operativa fuera del diff integrable. `evidencia/f4-v3.patch` y `evidencia/f4-v3-manifest.json` enumeran 20 archivos; `git apply --check` pasó sobre repo limpio sin aplicar. El diff v4 queda a cargo del coordinador. Sin recetas, main, producción, planilla real, servicios, commit, push, merge, deploy ni aceptación final de Juan.

### [2026-10-28] - F4 v5 Supermercado: estado propio y gate de escritura (candidato aislado)
**Alcance:** corrección P2 del QA v4 en los archivos autorizados de UI, pruebas y documentación; DEC-LAB-001 y autorización F4 de Juan vigentes.
**Cambios:** el banner global delimita snapshot/live a Finanzas y otros módulos y remite al estado propio de Supermercado. `GET /api/supermercado` válido habilita controles de escritura; antes de esa lectura, en recarga fallida y tras mutación 401/403, `superMutate` no envía escrituras y los controles quedan deshabilitados. La revisión de GET impide que una respuesta invalidada reactive escrituras después de un fallo nuevo. Se agregaron pruebas VM de funciones reales para transiciones de disponibilidad, rechazo sin fetch, controles, carrera y banner. Se mantienen `expected_version`, proxy y autenticación por operación.
**Verificación:** no se ejecutaron tests ni producto en este wrapper. QA v4 anterior: Python 656 passed/1 skipped, Node 28/28, Chromium móvil y desktop sin errores; observación P2 originó v5 y esa evidencia no lo valida. El coordinador debe repetir QA y Juan debe hacer QA manual. Pendientes Safari/iPhone físico, autenticación Vercel real, originales XLSX/BAS, ponderación por conteo, CP1252 y revisión visual de R.P. Sin recetas, main, planilla/DB real, commit, push, merge, deploy ni aceptación final.

### [2026-10-29] - F4 integrado sobre F3 para rama de prueba
**Alcance:** workdir filtrado basado en `origin/lab/reinvencion` `d636a6cc763c3751f2b02585a7014fbf66e1c228`; publicación futura del coordinador en `lab/supermercado-f4`. F3 ya estaba en esa base y sus mejoras/tests no se atribuyen a F4.
**Cambios:** se integró el delta F4 v5 de backend, proxy, contrato, UI y tests. En `app.js`, `index.html` y `style.css` se fusionó solo la parte de Supermercado y su texto de disponibilidad para conservar gráficos, filtros, historia mensual, meses e ingresos de F3. Supermercado toma un lock de mutación antes del primer `await`, niega el segundo submit/clic sin otro fetch, mantiene controles inactivos hasta terminar escritura y recarga, y lo libera en `finally`; una API revocada o lectura fallida sigue sin habilitar escrituras. Pruebas VM nuevas cubren doble alta, GET concurrente y recuperación tras error. `docs/F4-PREVIEW-API.md` registra el traspaso a Viktor, separación Vercel/VPS, DB de prueba y pendientes de validación.
**Verificación:** el implementador no corrió suites, producto ni servicios. El coordinador debe ejecutar los comandos de `docs/F4-SUPERMERCADO-QA.md` y revisar la integración F3/F4 antes de commit/push. No se actualizó API, DB real, credenciales, main ni Vercel; no hubo QA ni aceptación de Juan. El lock evita duplicación por doble clic en la misma pestaña, sin prometer deduplicación entre clientes.

### [2026-10-29] - F4 QA2 web: revisión de Supermercado en candidato aislado
**Alcance:** puntos 1–6 y 8 del QA de Juan, skill front-end-developer aplicada al stack vanilla. Solo rutas frontend, pruebas y documentación autorizadas.
**Cambios:** stock agrupado por categoría, indicadores textuales y barras de conteos/cobertura sin mezclar unidades; administración plegada; historial modal legible con SVG de auditoría y paginación; lectura automática moderada y autosave de stock por edición válida con verificación, cola por producto y resolución explícita de 409. Se quitaron botones manuales de actualizar/guardar stock. Pruebas nuevas y antiguas ajustadas al flujo.
**Verificación:** `node --check` de app.js y tests de Supermercado sin errores de sintaxis. No se ejecutaron suites ni producto en este wrapper; el coordinador debe correrlas y Juan hacer nuevo QA manual según `docs/F4-QA2-FRONTEND.md`. Sin aceptación final, commit, push, merge, deploy, DB real, backend, PDF ni recetas. Identidad visual existente; revisión final de Juan/R.P.
**Ajuste final QA2:** el gráfico histórico no conecta eventos de unidades distintas; lista y snapshots mantienen unidad/categoría de cada versión. Un borrador de producto dado de baja permanece visible hasta descartarlo. Stock diario queda antes de los gráficos y la administración en el orden visual.

### [2026-10-29] - F4 QA2 web: corrección P1/P2 previa a integración
**Alcance:** corrección del informe WEB `a16d4e0e-dff4-4a97-b72e-4568f96f78dc` en el candidato aislado y solo rutas frontend/documentación autorizadas; DEC-LAB-001 y autorización de Juan vigentes. El informe anterior fue **NO APTO** por una carrera P1 y dos problemas P2; no implica aprobación de esta versión.
**Cambios:** autosave de stock serializado a nivel de módulo, cada PATCH junto con su GET verificador, coalescencia del último borrador por producto, refrescos diferidos y pausa explícita de la cola ante error/conflicto/autorización. Envíos administrativos durante autosave se rechazan con mensaje sin reset del formulario. El gate de snapshot exige referencias de categoría presentes y válidas, catálogo/resumen sin duplicados y estructura/cantidades usadas en la vista. El historial evita presentar nombres actuales como históricos: muestra `#id`, aclara nombre actual o categoría ya no disponible, y reserva el nombre histórico para snapshots que lo traigan explícitamente. Pruebas VM deterministas con promesas diferidas cubren la carrera entre productos, reedición durante GET, foco/poll, submit administrativo, pausa y recuperación, gate corrupto y categorías renombradas/eliminadas. Se conservaron los fixtures corregidos del candidato anterior.
**Verificación pendiente:** en este wrapper no se ejecutaron producto ni tests. El coordinador había confirmado Node 46/46 y Python 663 aprobadas/1 omitida/1 warning de fitz antes de estas correcciones; esos resultados no validan el cambio actual. El Chromium básico previo cubrió agrupación, blur, SVG, cierre y responsive; el recorrido avanzado terminó en timeout y no cuenta como aprobado. El diagnóstico 401 aislado anterior mostró un PATCH, error visible, gate revocado y borrador intacto. Repetir Node y navegador con carreras P1, luego nuevo QA de Juan y revisión visual de R.P. Sin aceptación, commit, push, merge, deploy, datos reales, backend, PDF ni recetas.

### [2026-10-29] - F4 QA2 web: pérdida de foco por reconstrucción en blur
**Alcance:** candidato F4 QA2 frontend y documentación autorizada, dentro de DEC-LAB-001 y el alcance de autosave/UX confirmado por Juan.
**Hallazgo:** el coordinador informó Node 55/55 para `782fb0f3`, pero Chromium real mostró que al salir de un stock limpio hacia el siguiente input, el blur reconstruía toda la lista y eliminaba el nodo destino antes de registrar su edición. El mismo riesgo existía al completar el GET verificador y al intentar abrir Historial/Editar.
**Cambio:** reconciliación de grupos y artículos por ID, preservando inputs y botones. Las etiquetas, cobertura, estado y resúmenes se actualizan con la lectura del servidor; el valor de un input limpio se sincroniza al perder foco. Un cambio de categoría mueve el artículo existente y recupera foco/caret si se interrumpe. Se evita recrear administración/opciones cuando no cambiaron. Regresiones de funciones reales cubren blur hacia otro input e Historial, metadatos y GET tardío con reagrupación y borrador activo. Cola, verificación y fail closed siguen vigentes.
**Verificación pendiente:** el implementador no ejecutó tests ni producto en este wrapper. El 55/55 es anterior a este cambio; el coordinador debe repetir Node y Chromium 320/390/768/1280 más el recorrido avanzado. Sin commit, publicación, aceptación de Juan, backend, DB real, main, infraestructura, recetas ni PDF.

### [2026-12-02] - Fijos comunes dinámicos invisibles en Comunes / Pinki+Común
**Síntoma:** alquiler, expensas, EPE, internet, gas y seguro (responsable Común, reparto dinámico) no aparecían en el filtro Comunes ni en Pinki+Común; sí en JD+Común.
**Causa:** con diciembre con solo el sueldo de JD cargado, el resumen del mes daba 100/0. `getMonthProportion` lo tomaba como válido, `fixedAllocation` daba pct2=0 y `allocationAmount('comun' | 'pinki_comun')` lo descartaba. Los gastos variables dinámicos tenían el mismo problema.
**Cambio:** `getMonthProportion` (app.js) solo usa un mes como referencia si tiene ingresos y ambos porcentajes son > 0; si no, usa el último mes anterior con reparto completo. Sin datos previos cae en 50/50. Test nuevo en `fijos.test.mjs`; `forms.test.mjs` ajustado (antes fijaba que 100/0 se respetaba tal cual).
**Verificación:** Node 124/124. Con datos vivos (DB solo lectura) los 6 fijos Común pasan de `null` a monto en Comunes y Pinki+Común. Sin commit ni deploy. Pendiente: el backend (`calcular_proporcion_mes`, deudas) sigue devolviendo 100/0 para el mes parcial; no se tocó.

"""Pagos parciales de deuda (pedido Juan 2026-12-31).

Un pago es un contra-asiento en `deuda_arrastres` (`tipo='pago'`): si Pinki
paga $100, JD le "debe" $100 a Pinki. Así el neto, saldar todo, el cierre del
Arranque y su reapertura lo cuentan sin casos especiales.

- Pago a una deuda (`aplica_a`): se guarda en la moneda de ESA deuda. Pesos
  contra una deuda en US$ descuentan dólares al valor del día, para que lo ya
  pagado no se encarezca si sube el dólar.
- Pago a cuenta: cubre primero lo que se debe en pesos; el excedente descuenta
  las deudas en US$, de la más vieja a la más nueva. Lo que sobre queda a favor.
- `pago_id` (lo genera el celular) agrupa las filas de un pago y evita que un
  doble toque lo registre dos veces.
"""
import db
import dolar

_MINIMO_USD = 0.0001  # los US$ se guardan con 4 decimales


class PagoConflict(ValueError):
    """La deuda o el dólar cambiaron desde que se mostró: 409."""


def _neto(conn, mes):
    """Pesos con signo: positivo = Pinki le debe a JD. Mismo corte que la tarjeta."""
    deuda = db.calcular_deudas_pendientes(conn, hasta_mes=mes)
    return deuda["monto"] if deuda["deudor"] != "JD" else -deuda["monto"]


def _queda(deuda, filas):
    """Lo que falta de `deuda` en su propia moneda."""
    campo = "monto_usd" if deuda["moneda"] == "USD" else "monto"
    pagado = sum(f[campo] for f in filas if f["aplica_a"] == deuda["id"])
    return round(deuda[campo] - pagado, 4 if campo == "monto_usd" else 2)


def _repartir(pago, filas, venta, neto):
    """Lista de (moneda, monto, deuda_id) que registra el pago."""
    en_usd = pago["moneda"] == "USD"
    if pago["aplica_a"] is not None:
        deuda = next((f for f in filas if f["id"] == pago["aplica_a"] and f["tipo"] == "deuda"), None)
        if deuda is None:
            raise PagoConflict("Esa deuda ya no está pendiente.")
        if deuda["deudor"] != pago["pagador"]:
            raise ValueError(f"Esa deuda es de {deuda['deudor']}, no de {pago['pagador']}.")
        queda = _queda(deuda, filas)
        if deuda["moneda"] == "USD":
            monto, margen = pago["monto"] if en_usd else round(pago["monto"] / venta, 4), 1 / venta
            maximo = f"US$ {_numero(queda)} ($ {_numero(queda * venta)})"
        else:
            monto, margen = round(pago["monto"] * venta, 2) if en_usd else pago["monto"], 1
            maximo = f"$ {_numero(queda)}"
        if monto > queda + margen:
            raise ValueError(f"De esa deuda quedan {maximo}. Si pagó de más, registralo a cuenta de todo.")
        return [(deuda["moneda"], min(monto, queda), deuda["id"])]
    pesos = round(pago["monto"] * venta, 2) if en_usd else pago["monto"]
    signo = 1 if pago["pagador"] == "Pinki" else -1
    dolares = [(f, _queda(f, filas)) for f in filas
               if f["tipo"] == "deuda" and f["moneda"] == "USD" and f["deudor"] == pago["pagador"]]
    usd_neto = sum(f["monto"] * (1 if f["deudor"] == "Pinki" else -1) for f in filas if f["moneda"] == "USD")
    debe_en_pesos = max(0.0, round(signo * (neto - usd_neto), 2))
    a_pesos = min(pesos, debe_en_pesos) if dolares else pesos
    resto = round(pesos - a_pesos, 2)
    partes = []
    for deuda, queda in dolares:
        usd = min(round(resto / venta, 4), queda)
        if usd < _MINIMO_USD:
            continue
        partes.append(("USD", usd, deuda["id"]))
        resto = max(0.0, round(resto - usd * venta, 2))
    if resto > 0 and resto > _MINIMO_USD * venta:  # menos que eso es redondeo de la conversión
        a_pesos = round(a_pesos + resto, 2)
    return ([("ARS", a_pesos, None)] if a_pesos >= 0.01 else []) + partes


def _numero(valor):
    return f"{valor:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".").removesuffix(",00")


def registrar_pago(conn, pago, actor, *, simular):
    """Registra (o sólo simula) un pago. Devuelve el neto antes y después, qué
    cubrió y si dejó todo saldado. ValueError = dato inválido."""
    mes = pago["mes"]  # el que se ve en pantalla, no el de la fecha del pago
    conn.execute("BEGIN IMMEDIATE")
    try:
        if conn.execute("SELECT 1 FROM deuda_arrastres WHERE pago_id = ?", (pago["pago_id"],)).fetchone():
            conn.rollback()
            return {"pago_id": pago["pago_id"], "repetido": True}
        cotizacion = dolar.guardado(conn)
        venta = cotizacion["venta"] if cotizacion else None
        filas = db.get_arrastres_pendientes(conn, hasta_mes=mes)
        if venta is None and (pago["moneda"] == "USD" or any(f["moneda"] == "USD" for f in filas)):
            raise PagoConflict("Todavía no hay cotización del dólar. Probá de nuevo en unos minutos.")
        antes = _neto(conn, mes)
        esperado = pago.get("esperado")
        if esperado is not None and (abs(esperado["antes"] - antes) >= 0.01 or esperado["dolar"] != venta):
            raise PagoConflict("La deuda o el dólar cambiaron desde que lo revisaste. Volvé a revisarlo.")
        partes = _repartir(pago, filas, venta, antes)
        if not partes or any(moneda == "USD" and monto < _MINIMO_USD for moneda, monto, _ in partes):
            raise ValueError("El monto es demasiado chico para descontar algo.")
        deudas = {f["id"]: {"nota": f["nota"], "debia": _queda(f, filas)} for f in filas if f["tipo"] == "deuda"}
        vista = [{"moneda": m, "monto": v, "aplica_a": d, **deudas.get(d, {})} for m, v, d in partes]
        if esperado is not None and esperado["partes"] != vista:
            raise PagoConflict("La deuda cambió desde que lo revisaste. Volvé a revisarlo.")
        receptor = "JD" if pago["pagador"] == "Pinki" else "Pinki"
        nota = f"Pagó {'US$' if pago['moneda'] == 'USD' else '$'} {_numero(pago['monto'])}"
        if pago["moneda"] == "USD" or any(moneda == "USD" for moneda, _, _ in partes):
            nota += f" (dólar $ {_numero(venta)})"
        for moneda, monto, deuda_id in partes:
            usd = monto if moneda == "USD" else None
            pesos = max(0.01, round(monto * venta, 2)) if moneda == "USD" else monto
            cursor = conn.execute(
                "INSERT INTO deuda_arrastres (fecha, deudor, acreedor, monto, nota, saldado, created_at, "
                "moneda, monto_usd, tipo, aplica_a, pago_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, 'pago', ?, ?)",
                (pago["fecha"], receptor, pago["pagador"], pesos, nota, db._now(), moneda, usd, deuda_id, pago["pago_id"]),
            )
            fila = dict(conn.execute("SELECT * FROM deuda_arrastres WHERE id = ?", (cursor.lastrowid,)).fetchone())
            db._auditar(conn, "deuda_arrastres", fila["id"], "pago", actor, None, fila)
        despues = _neto(conn, mes)
        saldado_todo = abs(despues) < 1
        if saldado_todo:
            db._saldar_deudas_en_tx(conn, actor, mes, None, None)
        else:
            filas = db.get_arrastres_pendientes(conn, hasta_mes=mes)
            for deuda in [f for f in filas if any(p[2] == f["id"] for p in partes)]:
                if _queda(deuda, filas) * (venta if deuda["moneda"] == "USD" else 1) < 1:
                    db.saldar_deuda_en_tx(conn, deuda["id"], actor, pago["pago_id"])
            despues = _neto(conn, mes)
    except Exception:
        conn.rollback()
        raise
    if simular:
        conn.rollback()
    else:
        conn.commit()
    return {
        "pago_id": pago["pago_id"], "repetido": False, "antes": antes, "despues": 0.0 if saldado_todo else despues,
        "saldado_todo": saldado_todo, "dolar": cotizacion,
        "partes": vista,
    }


def pagos_que_completaron(conn, limite=5):
    """Últimos pagos que terminaron de saldar una deuda puntual y todavía se
    pueden deshacer: ya no figuran entre los pendientes."""
    return [dict(f) for f in conn.execute(
        "SELECT * FROM deuda_arrastres p WHERE tipo = 'pago' AND saldado_por = pago_id AND NOT EXISTS ("
        "SELECT 1 FROM deuda_arrastres o WHERE o.pago_id = p.pago_id AND o.saldado IS NOT NULL "
        "AND o.saldado_por IS NOT p.pago_id) GROUP BY pago_id ORDER BY id DESC LIMIT ?", (limite,))]


def eliminar_pago(conn, pago_id, actor):
    """Deshace un pago completo y reabre la deuda puntual que haya completado.
    False si no existe; ValueError si quedó dentro de un saldado posterior."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        filas = [dict(f) for f in conn.execute("SELECT * FROM deuda_arrastres WHERE pago_id = ?", (pago_id,))]
        if any(f["saldado"] is not None and f["saldado_por"] != pago_id for f in filas):
            raise ValueError("Ese pago ya quedó dentro de una deuda saldada: no se puede deshacer.")
        for fila in [dict(f) for f in conn.execute("SELECT * FROM deuda_arrastres WHERE saldado_por = ?", (pago_id,))]:
            conn.execute("UPDATE deuda_arrastres SET saldado = NULL, saldado_por = NULL WHERE id = ?", (fila["id"],))
            db._auditar(conn, "deuda_arrastres", fila["id"], "reabrir", actor, fila, {**fila, "saldado": None, "saldado_por": None})
        for fila in filas:
            conn.execute("DELETE FROM deuda_arrastres WHERE id = ?", (fila["id"],))
            db._auditar(conn, "deuda_arrastres", fila["id"], "baja", actor, fila, None)
    except Exception:
        conn.rollback()
        raise
    conn.commit()
    return bool(filas)

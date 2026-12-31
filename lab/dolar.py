"""Dólar oficial venta para las deudas anotadas en US$ (2026-12-31).

El servidor guarda la última cotización: tarjeta, detalle y Arranque valúan
igual desde cualquier celular, y si la fuente se cae se sigue con la última.
La consulta a la red se hace siempre FUERA de una transacción.
"""
import http.client
import json
import sqlite3
import time
import urllib.request
from datetime import datetime, timezone

URL = "https://dolarapi.com/v1/dolares/oficial"
VIGENCIA_S = 3600
REINTENTO_S = 300
_ultimo_fallo = 0.0


def guardado(conn):
    """{"venta", "obtenida_en"} de la última cotización, o None."""
    fila = conn.execute("SELECT venta, obtenida_en FROM cotizacion_dolar WHERE id = 1").fetchone()
    return {"venta": fila[0], "obtenida_en": fila[1]} if fila else None


def consultar():
    """Cotización actual. Levanta ante red caída o respuesta inesperada."""
    pedido = urllib.request.Request(URL, headers={"User-Agent": "LIFE/1.0"})
    with urllib.request.urlopen(pedido, timeout=3) as respuesta:
        venta = json.loads(respuesta.read(20000)).get("venta")
    if isinstance(venta, bool) or not isinstance(venta, (int, float)) or not 1 <= venta <= 10_000_000:
        raise ValueError("cotización inválida")
    return round(float(venta), 2)


def actualizar(conn):
    """Refresca si pasó la vigencia y devuelve la última cotización (o None).
    Nunca levanta por la red: se sigue con la guardada."""
    global _ultimo_fallo
    actual = guardado(conn)
    if actual is not None:
        edad = datetime.now(timezone.utc) - datetime.fromisoformat(actual["obtenida_en"])
        if edad.total_seconds() < VIGENCIA_S or time.monotonic() - _ultimo_fallo < REINTENTO_S and _ultimo_fallo:
            return actual
    try:
        venta = consultar()
    except (OSError, http.client.HTTPException, ValueError, AttributeError):
        _ultimo_fallo = time.monotonic()
        return actual
    _ultimo_fallo = 0.0
    try:
        conn.execute(
            "INSERT INTO cotizacion_dolar (id, venta, obtenida_en) VALUES (1, ?, ?) "
            "ON CONFLICT (id) DO UPDATE SET venta = excluded.venta, obtenida_en = excluded.obtenida_en",
            (venta, datetime.now(timezone.utc).isoformat()),
        )
        conn.commit()
    except sqlite3.OperationalError:  # base ocupada: se reintenta en la próxima lectura
        conn.rollback()
        return actual
    return guardado(conn)

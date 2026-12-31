"""API HTTP local (WSGI, stdlib) para LIFE — scope candidato gastos/ingresos/fijos.

Expone sobre SQLite (vía `db.py`, con ajuste puntual del historial) los endpoints
descritos en el brief t_ce790609. `create_app(db_path, internal_secret)` es la
única forma de obtener la app: ambos parámetros son explícitos y obligatorios
(falla cerrado si faltan, nunca usa `db.DEFAULT_DB_PATH`). Importar este
módulo no abre sockets ni escucha nada — eso solo ocurre si se ejecuta como
script (`python api.py ...`), siempre en host fijo 127.0.0.1.

No hay autenticación de usuario real: todas las rutas `/api/*` exigen el
header `X-Internal-Proxy-Secret` (comparación constant-time). El "actor" de
toda escritura queda fijo en `SERVER_ACTOR` — esta capa nunca confía en una
identidad JD/Pinki declarada por el cliente.
"""

import argparse
import hmac
import json
import math
import re
import sqlite3
import sys
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal, DecimalException
from urllib.parse import parse_qs
from uuid import uuid4
from wsgiref.simple_server import make_server

import clasificador
import db
import dolar
import pagos
import recetas
import validaciones
import supermercado

MAX_BODY_BYTES = 64 * 1024
MAX_MONEY = Decimal("1000000000000")
MAX_INSTALLMENTS = 120
MAX_SQLITE_ID = 9223372036854775807
SERVER_ACTOR = "sesion_compartida:no_verificado"
HOST = "127.0.0.1"

_MONTH_RE = re.compile(r"^\d{4}-\d{2}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _valid_money(value, *, positive=True):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    if isinstance(value, float) and not math.isfinite(value):
        return False
    amount = Decimal(str(value))
    return (not positive or amount > 0) and abs(amount) <= MAX_MONEY and amount * 100 == (amount * 100).to_integral_value()


def _stored_money(value):
    if not _valid_money(value):
        raise ValueError("monto almacenado inválido")
    return Decimal(str(value))


def _bounded_sum(values):
    total = sum(values, Decimal(0))
    if abs(total) > MAX_MONEY:
        raise ValueError("acumulado fuera de rango")
    return total

ALLOWED_EXPENSE_FIELDS = {
    "fecha", "monto", "moneda", "categoria", "subcategoria", "medio_pago",
    "pagado_por", "descripcion_original", "tipo_proporcion",
    "proporcion_jd", "proporcion_pinki", "cuotas_total",
}


def _public_expense(row):
    """Keep legacy database values intact while omitting card identity from HTTP."""
    return {key: value for key, value in row.items() if key != "tarjeta_id"}


def _public_expenses(conn, rows):
    return [_public_expense(row) for row in clasificador.anotar(conn, rows)]


def _public_telegram_draft(row):
    if row is None:
        return None
    public = dict(row)
    partial = public.get("payload_parcial")
    if isinstance(partial, dict):
        public["payload_parcial"] = {
            key: value for key, value in partial.items()
            if key not in ("tarjeta", "tarjeta_id", "banco")
        }
    if public.get("campo_pendiente") in ("tarjeta", "tarjeta_id", "banco"):
        public["campo_pendiente"] = None
    return public
# PATCH /api/expenses/:id (t_b5c6e680, punto 3): mismo set que
# `ALLOWED_EXPENSE_FIELDS` menos `cuotas_total` -- ver justificación en
# `db.GASTO_CAMPOS_EDITABLES`. Debe seguir en sync con esa constante.
EXPENSE_EDITABLE_FIELDS = ALLOWED_EXPENSE_FIELDS - {"cuotas_total"}
ALLOWED_INCOME_CREATE_FIELDS = {
    "fecha", "monto", "moneda", "categoria", "persona", "descripcion_original",
}
INCOME_EDITABLE_FIELDS = {
    "fecha", "monto", "moneda", "categoria", "persona", "descripcion_original",
}
ALLOWED_INVENTORY_FIELDS = {
    "nombre", "categoria", "ubicacion", "valor_estimado", "fecha_adquisicion", "notas",
    "precio_ars", "cotizacion_usd_compra", "precio_usd_compra", "proporcion_jd",
    "precio_venta_estimado_usd", "estado",
}
INVENTORY_EDITABLE_FIELDS = set(ALLOWED_INVENTORY_FIELDS)
# Campos monetarios opcionales de paridad con el legacy (t_0e38e74e): a
# diferencia de `valor_estimado`, admiten 0 (ver `validar_inventario_bien`
# en db.py) — por eso se validan con `positive=False`.
INVENTORY_MONEY_OPTIONAL_FIELDS = (
    "precio_ars", "cotizacion_usd_compra", "precio_usd_compra", "precio_venta_estimado_usd",
)
ALLOWED_FIXED_CREATE_FIELDS = {
    "nombre", "monto_estimado", "periodicidad", "vigente_desde", "responsable",
    "tipo_proporcion", "proporcion_jd", "categoria", "subcategoria", "medio_pago",
}
ALLOWED_FIXED_PATCH_FIELDS = {
    "nombre", "monto_estimado", "periodicidad", "responsable", "vigente_desde",
    "tipo_proporcion", "proporcion_jd", "categoria", "subcategoria", "medio_pago",
}
CATEGORY_TIPOS = ("Gasto", "Ingreso", "Inversión")

# --- Telegram (brief S2/S3, T2) ---------------------------------------------

TELEGRAM_ID_FIELDS = ("chat_id", "telegram_user_id", "telegram_message_id")
# Strings de dígitos, con '-' inicial opcional (los chat_id de grupo de
# Telegram son negativos); longitud acotada para no aceptar basura arbitraria.
_TELEGRAM_ID_RE = re.compile(r"^-?\d{1,32}$")

ALLOWED_EXPENSE_TELEGRAM_FIELDS = ALLOWED_EXPENSE_FIELDS | set(TELEGRAM_ID_FIELDS) | {"comprobante", "confirmado"}
ALLOWED_INCOME_TELEGRAM_FIELDS = ALLOWED_INCOME_CREATE_FIELDS | set(TELEGRAM_ID_FIELDS) | {"comprobante", "confirmado"}

ALLOWED_COMPROBANTE_FIELDS = {
    "hash_archivo", "texto_extraido", "monto_detectado", "fecha_detectada",
    "comercio_detectado", "ruta_archivo", "nro_operacion", "received_at",
}
MAX_COMPROBANTE_HASH_LENGTH = 128
MAX_COMPROBANTE_TEXT_LENGTH = 4000
MAX_COMPROBANTE_PATH_LENGTH = 512
# Número de operación bancaria (ej. Mercado Pago): solo dígitos -- mismo
# criterio que `_TELEGRAM_ID_RE` de más abajo, pero sin signo, nunca lo trae.
_NRO_OPERACION_RE = re.compile(r"^\d{1,32}$")


def _valid_optional_telegram_ids(data, fields):
    for field in fields:
        if field not in data:
            continue
        value = data[field]
        if value is None:
            continue
        if not isinstance(value, str) or not _TELEGRAM_ID_RE.match(value):
            return False
    return True


def _valid_comprobante_payload(comprobante):
    """Valida el sub-objeto opcional `comprobante` de `POST
    /api/expenses/telegram` e `/api/income/telegram` (brief S2/S3, punto 2).
    No toca la base de datos ni infiere valores: solo forma y rangos.
    """
    if not isinstance(comprobante, dict):
        return False
    if set(comprobante) - ALLOWED_COMPROBANTE_FIELDS:
        return False

    hash_archivo = comprobante.get("hash_archivo")
    if (
        not isinstance(hash_archivo, str)
        or not hash_archivo.strip()
        or len(hash_archivo) > MAX_COMPROBANTE_HASH_LENGTH
    ):
        return False

    for campo in ("texto_extraido", "comercio_detectado"):
        valor = comprobante.get(campo)
        if valor is not None and (
            not isinstance(valor, str) or len(valor) > MAX_COMPROBANTE_TEXT_LENGTH
        ):
            return False

    ruta_archivo = comprobante.get("ruta_archivo")
    if ruta_archivo is not None and (
        not isinstance(ruta_archivo, str)
        or not ruta_archivo.strip()
        or len(ruta_archivo) > MAX_COMPROBANTE_PATH_LENGTH
    ):
        return False

    fecha_detectada = comprobante.get("fecha_detectada")
    if fecha_detectada is not None and not _is_iso_date(fecha_detectada):
        return False

    monto_detectado = comprobante.get("monto_detectado")
    if monto_detectado is not None:
        if not _valid_money(monto_detectado, positive=False) or monto_detectado < 0:
            return False

    nro_operacion = comprobante.get("nro_operacion")
    if nro_operacion is not None and not (
        isinstance(nro_operacion, str) and _NRO_OPERACION_RE.match(nro_operacion)
    ):
        return False

    received_at = comprobante.get("received_at")
    if received_at is not None:
        if not isinstance(received_at, str):
            return False
        try:
            received = datetime.fromisoformat(received_at.replace("Z", "+00:00"))
        except ValueError:
            return False
        if received.tzinfo is None or received.utcoffset() is None or received > datetime.now(timezone.utc):
            return False

    return True

_STATUS_TEXT = {
    200: "OK", 201: "Created",
    400: "Bad Request", 401: "Unauthorized", 404: "Not Found",
    405: "Method Not Allowed", 409: "Conflict", 413: "Payload Too Large",
    422: "Unprocessable Content",
    500: "Internal Server Error",
}


def _public_carryover(row):
    """Saldo de deuda arrastrado (tabla deuda_arrastres) para la API."""
    if row is None:
        return None
    return {
        "id": row["id"], "fecha": row["fecha"], "deudor": row["deudor"],
        "acreedor": row["acreedor"], "monto": float(_stored_money(row["monto"])),
        "nota": row["nota"], "saldado": row["saldado"],
        "moneda": row["moneda"], "monto_usd": row["monto_usd"], "tipo": row["tipo"],
        "aplica_a": row["aplica_a"], "pago_id": row["pago_id"],
    }


def _is_iso_month(value):
    if not isinstance(value, str) or not _MONTH_RE.match(value):
        return False
    try:
        date.fromisoformat(f"{value}-01")
    except ValueError:
        return False
    return True


def _is_iso_date(value):
    if not isinstance(value, str) or not _DATE_RE.match(value):
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def _reject_json_constant(token):
    raise ValueError(f"constante JSON no permitida: {token}")


def _parse_json_int(token):
    # math.isfinite() in the domain converts ints to float; cap before that conversion.
    if len(token.lstrip("-")) > 308:
        raise ValueError("entero JSON fuera de rango")
    return int(token)


def _unique_json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("clave JSON duplicada")
        result[key] = value
    return result


def _valid_optional_strings(data, fields):
    return all(
        data[field] is None or isinstance(data[field], str)
        for field in fields if field in data
    )


def _valid_optional_money(data, fields, *, positive=False):
    """Igual que `_valid_money`, pero para campos opcionales de un payload
    (presentes o no en `data`). `None` siempre es válido (campo omitido);
    si el campo está presente con un valor, debe cumplir el formato general
    de montos (finito, hasta dos decimales, dentro de `MAX_MONEY`).
    """
    return all(
        data[field] is None or _valid_money(data[field], positive=positive)
        for field in fields if field in data
    )


def _sugerir_precio_usd_compra(payload):
    """Completa `payload['precio_usd_compra']` in-place cuando llegan
    `precio_ars` y `cotizacion_usd_compra` sin `precio_usd_compra` explícito
    (brief t_0e38e74e punto 2: paridad con el legacy, que deja esta cuenta
    en manos del frontend — acá se adelanta en el servidor para que la
    sugerencia quede persistida igual si el cliente no la calculó).

    No hace nada si `precio_usd_compra` ya viene en el payload (nunca pisa
    un valor explícito, incluido `0`), si falta alguno de los dos datos de
    origen, o si no son monetariamente válidos (ver `_valid_money`) —
    `cotizacion_usd_compra` además debe ser estrictamente positiva para
    poder dividir. Redondeo a 2 decimales con `ROUND_HALF_UP`, igual
    criterio que `insert_gasto_con_cuotas` para montos.
    """
    if "precio_usd_compra" in payload:
        return
    precio_ars = payload.get("precio_ars")
    cotizacion = payload.get("cotizacion_usd_compra")
    if not _valid_money(precio_ars, positive=False) or not _valid_money(cotizacion, positive=True):
        return
    sugerido = (Decimal(str(precio_ars)) / Decimal(str(cotizacion))).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    payload["precio_usd_compra"] = float(sugerido)


class _RequestContext:
    def __init__(self, method, path, query, path_params, body, headers):
        self.method = method
        self.path = path
        self.query = query
        self.path_params = path_params
        self.body = body
        self.headers = headers

    def query_param(self, name):
        values = self.query.get(name)
        return values[0] if values else None


class _App:
    ROUTES = (
        ("GET", re.compile(r"^/api/supermercado$"), "supermercado_list"),
        ("GET", re.compile(r"^/api/supermercado/lista\.pdf$"), "supermercado_pdf"),
        ("GET", re.compile(r"^/api/supermercado/productos/(?P<id>\d+)/historial$"), "supermercado_history"),
        ("POST", re.compile(r"^/api/supermercado/categorias$"), "supermercado_category_create"),
        ("PATCH", re.compile(r"^/api/supermercado/categorias/(?P<id>\d+)$"), "supermercado_category_update"),
        ("DELETE", re.compile(r"^/api/supermercado/categorias/(?P<id>\d+)$"), "supermercado_category_delete"),
        ("POST", re.compile(r"^/api/supermercado/productos$"), "supermercado_product_create"),
        ("PATCH", re.compile(r"^/api/supermercado/productos/(?P<id>\d+)$"), "supermercado_product_update"),
        ("PATCH", re.compile(r"^/api/supermercado/productos/(?P<id>\d+)/stock$"), "supermercado_stock_update"),
        ("POST", re.compile(r"^/api/supermercado/compras$"), "supermercado_purchase"),
        ("DELETE", re.compile(r"^/api/supermercado/productos/(?P<id>\d+)$"), "supermercado_product_delete"),
        ("GET", re.compile(r"^/api/health$"), "health"),
        ("GET", re.compile(r"^/api/expenses$"), "list_expenses"),
        ("POST", re.compile(r"^/api/expenses$"), "create_expense"),
        ("PATCH", re.compile(r"^/api/expenses/(?P<id>\d+)$"), "update_expense"),
        ("DELETE", re.compile(r"^/api/expenses/(?P<id>\d+)$"), "delete_expense"),
        ("POST", re.compile(r"^/api/expenses/(?P<id>\d+)/saldar$"), "saldar_expense"),
        ("POST", re.compile(r"^/api/expenses/saldar-todas$"), "saldar_todas_expenses"),
        ("POST", re.compile(r"^/api/expenses/grupo-sugerido$"), "suggest_group"),
        ("POST", re.compile(r"^/api/debts$"), "create_debt"),
        ("POST", re.compile(r"^/api/debts/pagos$"), "create_debt_payment"),
        ("DELETE", re.compile(r"^/api/debts/pagos/(?P<pago_id>[0-9a-f-]{36})$"), "delete_debt_payment"),
        ("POST", re.compile(r"^/api/debts/(?P<id>\d+)/saldar$"), "settle_debt"),
        ("DELETE", re.compile(r"^/api/debts/(?P<id>\d+)$"), "delete_debt"),
        ("GET", re.compile(r"^/api/income$"), "list_income"),
        ("POST", re.compile(r"^/api/income$"), "create_income"),
        ("PATCH", re.compile(r"^/api/income/(?P<id>\d+)$"), "update_income"),
        ("DELETE", re.compile(r"^/api/income/(?P<id>\d+)$"), "delete_income"),
        ("GET", re.compile(r"^/api/recetas$"), "list_recetas"),
        ("POST", re.compile(r"^/api/recetas$"), "create_receta"),
        ("GET", re.compile(r"^/api/recetas/archivadas$"), "list_recetas_archivadas"),
        ("GET", re.compile(r"^/api/recetas/(?P<id>[0-9]+)$"), "get_receta"),
        ("PATCH", re.compile(r"^/api/recetas/(?P<id>[0-9]+)$"), "update_receta"),
        ("GET", re.compile(r"^/api/inventory$"), "list_inventory"),
        ("POST", re.compile(r"^/api/inventory$"), "create_inventory"),
        ("PATCH", re.compile(r"^/api/inventory/(?P<id>\d+)$"), "update_inventory"),
        ("DELETE", re.compile(r"^/api/inventory/(?P<id>\d+)$"), "delete_inventory"),
        ("GET", re.compile(r"^/api/fixed/versions$"), "list_fixed_versions"),
        ("GET", re.compile(r"^/api/fixed/range$"), "fixed_range"),
        ("GET", re.compile(r"^/api/fixed/(?P<id>\d+)/historial$"), "fixed_historial"),
        ("GET", re.compile(r"^/api/fixed$"), "list_fixed"),
        ("POST", re.compile(r"^/api/fixed$"), "create_fixed"),
        ("PATCH", re.compile(r"^/api/fixed/(?P<id>\d+)$"), "update_fixed"),
        ("DELETE", re.compile(r"^/api/fixed/(?P<id>\d+)$"), "delete_fixed"),
        ("GET", re.compile(r"^/api/summary$"), "summary"),
        ("GET", re.compile(r"^/api/categories$"), "list_categories"),
        ("GET", re.compile(r"^/api/tarjeta-vencimientos$"), "list_tarjeta_vencimientos"),
        ("POST", re.compile(r"^/api/tarjeta-vencimientos$"), "create_tarjeta_vencimiento"),
        ("PATCH", re.compile(r"^/api/tarjeta-vencimientos/(?P<id>\d+)$"), "update_tarjeta_vencimiento"),
        ("DELETE", re.compile(r"^/api/tarjeta-vencimientos/(?P<id>\d+)$"), "delete_tarjeta_vencimiento"),
        ("GET", re.compile(r"^/api/arranque$"), "get_arranque"),
        ("PUT", re.compile(r"^/api/arranque/pagos$"), "set_arranque_pagos"),
        ("POST", re.compile(r"^/api/arranque/cierre$"), "cerrar_arranque"),
        ("POST", re.compile(r"^/api/arranque/reapertura$"), "reabrir_arranque"),
        # --- Telegram (brief S2/S3, T2): rutas internas, no se agregan al
        # proxy de Vercel (middleware.js no se toca).
        ("POST", re.compile(r"^/api/expenses/telegram$"), "create_expense_telegram"),
        ("POST", re.compile(r"^/api/income/telegram$"), "create_income_telegram"),
        ("GET", re.compile(r"^/api/comprobantes/dedupe$"), "comprobantes_dedupe"),
        ("GET", re.compile(r"^/api/avisos-credito/pendientes$"), "avisos_credito_pendientes_handler"),
        ("POST", re.compile(r"^/api/avisos-credito/marcar-enviados$"), "avisos_credito_marcar_enviados_handler"),
        # --- Telegram (brief S2/S3, T3): estado conversacional expuesto para
        # que el CLI determinista pueda leer/escribir/borrar un borrador sin
        # importar `db.py` directo (ver justificación en CTO-DISENO.md §1(a)).
        ("GET", re.compile(r"^/api/telegram/borrador$"), "get_telegram_borrador"),
        ("PUT", re.compile(r"^/api/telegram/borrador$"), "set_telegram_borrador"),
        ("DELETE", re.compile(r"^/api/telegram/borrador$"), "clear_telegram_borrador"),
    )
    QUERY_FIELDS = {
        "supermercado_history": {"cursor"},
        "list_expenses": {"month"}, "list_fixed": {"dateISO"},
        "fixed_range": {"fromISO", "toISO"}, "summary": {"month"},
        "saldar_todas_expenses": {"hasta_mes", "esperado_deudor", "esperado_monto", "arrastre_monto"},
        "list_categories": {"tipo"},
        "get_arranque": {"mes"},
        "comprobantes_dedupe": {"hash", "monto", "fecha", "comercio", "nro_operacion"},
        "get_telegram_borrador": {"chat", "usuario"},
        "set_telegram_borrador": {"chat", "usuario"},
        "clear_telegram_borrador": {"chat", "usuario"},
    }

    def __init__(self, db_path, internal_secret):
        self.db_path = db_path
        self.internal_secret = internal_secret
        self._memory_conn = None
        if db_path == ":memory:":
            self._memory_uri = f"file:life-api-{uuid4().hex}?mode=memory&cache=shared"
            self._memory_conn = self._open_memory_connection()
            db.init_db(self._memory_conn)
        else:
            bootstrap = db.get_connection(db_path)
            try:
                db.init_db(bootstrap)
            finally:
                bootstrap.close()

    # --- infraestructura WSGI -------------------------------------------

    def __call__(self, environ, start_response):
        try:
            return self._handle(environ, start_response)
        except (ValueError, OverflowError, DecimalException):
            return self._error(start_response, 422, "datos almacenados o acumulados inválidos.")
        except sqlite3.OperationalError as exc:
            if "locked" in str(exc).lower() or "busy" in str(exc).lower():
                return self._error(start_response, 409, "base de datos ocupada; reintentar.")
            return self._json(start_response, 500, {"error": "internal_error"})
        except Exception:
            return self._json(start_response, 500, {"error": "internal_error"})

    def _open_memory_connection(self):
        conn = sqlite3.connect(self._memory_uri, uri=True)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _get_connection(self):
        if self._memory_conn is not None:
            return self._open_memory_connection()
        return db.get_connection(self.db_path)

    def _release_connection(self, conn):
        conn.close()

    def close(self):
        """Release the anchor for a shared in-memory database."""
        if self._memory_conn is not None:
            self._memory_conn.close()
            self._memory_conn = None

    @staticmethod
    def _extract_headers(environ):
        headers = {}
        if environ.get("CONTENT_TYPE"):
            headers["CONTENT-TYPE"] = environ["CONTENT_TYPE"]
        for key, value in environ.items():
            if key.startswith("HTTP_"):
                headers[key[5:].replace("_", "-")] = value
        return headers

    def _check_secret(self, headers):
        provided = headers.get("X-INTERNAL-PROXY-SECRET")
        if not isinstance(provided, str) or not provided:
            return False
        return hmac.compare_digest(provided.encode("utf-8"), self.internal_secret.encode("utf-8"))

    def _match_route(self, method, path):
        allowed_methods = set()
        for route_method, pattern, handler_name in self.ROUTES:
            match = pattern.match(path)
            if match is None:
                continue
            allowed_methods.add(route_method)
            if route_method == method:
                return (handler_name, match.groupdict()), None
        return None, (allowed_methods or None)

    def _handle(self, environ, start_response):
        method = environ.get("REQUEST_METHOD", "GET").upper()
        path = environ.get("PATH_INFO") or "/"
        query = parse_qs(environ.get("QUERY_STRING", ""), keep_blank_values=True)
        headers = self._extract_headers(environ)

        if not self._check_secret(headers):
            return self._error(start_response, 401, "falta o es inválido el header X-Internal-Proxy-Secret.")
        if any(len(values) != 1 for values in query.values()):
            return self._error(start_response, 400, "parámetro de query repetido.")

        raw_length = environ.get("CONTENT_LENGTH") or "0"
        try:
            content_length = int(raw_length)
        except (TypeError, ValueError):
            return self._error(start_response, 400, "Content-Length inválido.")
        if content_length < 0:
            return self._error(start_response, 400, "Content-Length inválido.")
        if content_length > MAX_BODY_BYTES:
            return self._error(start_response, 413, "el cuerpo excede el límite de 64KiB.")

        result, allowed_methods = self._match_route(method, path)
        if result is None:
            if allowed_methods:
                return self._error(
                    start_response, 405, "método no permitido para esta ruta.",
                    extra_headers=[("Allow", ", ".join(sorted(allowed_methods)))],
                )
            return self._error(start_response, 404, "ruta no encontrada.")

        handler_name, path_params = result
        if set(query) - self.QUERY_FIELDS.get(handler_name, set()):
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        if "id" in path_params:
            raw_id = path_params["id"]
            if len(raw_id) > 19 or not 1 <= int(raw_id) <= MAX_SQLITE_ID:
                return self._error(start_response, 400, "id fuera de rango.")
        if method in {"GET", "DELETE"} and handler_name not in {"delete_fixed", "supermercado_product_delete"} and content_length:
            return self._error(start_response, 400, "esta ruta no acepta un cuerpo.")
        body = environ["wsgi.input"].read(content_length) if content_length > 0 else b""
        if len(body) != content_length:
            return self._error(start_response, 400, "cuerpo incompleto.")
        ctx = _RequestContext(method, path, query, path_params, body, headers)

        conn = self._get_connection()
        try:
            return getattr(self, handler_name)(ctx, conn, start_response)
        finally:
            self._release_connection(conn)

    # --- helpers de request/response ------------------------------------

    def _json(self, start_response, status, payload):
        body = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
        headers = [
            ("Content-Type", "application/json; charset=utf-8"),
            ("Content-Length", str(len(body))),
            ("Cache-Control", "no-store"),
        ]
        start_response(f"{status} {_STATUS_TEXT.get(status, '')}", headers)
        return [body]

    def _error(self, start_response, status, message, errors=None, extra_headers=None):
        payload = {"error": message}
        if errors:
            payload["errors"] = errors
        body = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
        headers = [
            ("Content-Type", "application/json; charset=utf-8"),
            ("Content-Length", str(len(body))),
            ("Cache-Control", "no-store"),
        ]
        if extra_headers:
            headers.extend(extra_headers)
        start_response(f"{status} {_STATUS_TEXT.get(status, '')}", headers)
        return [body]

    def _parse_json(self, ctx, start_response):
        content_type = (ctx.headers.get("CONTENT-TYPE") or "").split(";")[0].strip().lower()
        if content_type != "application/json":
            return None, self._error(start_response, 400, "Content-Type debe ser application/json.")
        if not ctx.body:
            return None, self._error(start_response, 400, "se requiere un cuerpo JSON.")
        try:
            parsed = json.loads(
                ctx.body.decode("utf-8"), parse_constant=_reject_json_constant,
                parse_int=_parse_json_int, object_pairs_hook=_unique_json_object,
            )
        except (ValueError, UnicodeDecodeError):
            return None, self._error(start_response, 400, "JSON inválido.")
        if not isinstance(parsed, dict):
            return None, self._error(start_response, 400, "el cuerpo debe ser un objeto JSON.")
        return parsed, None

    def _unknown_fields(self, keys, allowed):
        extra = sorted(set(keys) - allowed)
        return extra or None

    # --- health ----------------------------------------------------------

    def health(self, ctx, conn, start_response):
        return self._json(start_response, 200, {
            "ok": True,
            "capabilities": ["expenses", "income", "fixed", "inventory", "supermercado"],
            "mode": "live",
        })

    # --- expenses ----------------------------------------------------------

    def list_expenses(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), {"month"})
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        month = ctx.query_param("month")
        if month is not None and not _is_iso_month(month):
            return self._error(start_response, 400, "month debe ser 'YYYY-MM' válido.")
        rows = db.get_gastos(conn)
        if month is not None:
            rows = [row for row in rows if (row.get("fecha") or "")[:7] == month]
        for row in rows:
            _stored_money(row["monto"])
        return self._json(start_response, 200, {"expenses": _public_expenses(conn, rows)})

    def create_expense(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        grupo = data.pop("grupo", None)
        if grupo is not None and grupo not in clasificador.GRUPOS_MANUALES:
            return self._error(start_response, 400, "grupo inválido.")
        unknown = self._unknown_fields(data.keys(), ALLOWED_EXPENSE_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        # La web ya no pide categoría: se guarda el literal (el grupo se calcula
        # al leer). Una categoría enviada sigue validándose como siempre.
        data.setdefault("categoria", clasificador.SIN_CLASIFICAR)
        if "fecha" in data and not _is_iso_date(data["fecha"]):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")
        if not _valid_optional_strings(data, {
            "moneda", "subcategoria", "medio_pago", "descripcion_original",
        }):
            return self._error(start_response, 400, "campos de texto inválidos.")
        errores = validaciones.validar_expense(data)
        if errores:
            return self._error(start_response, 400, "payload de gasto inválido.")
        if not _valid_money(data.get("monto")):
            return self._error(start_response, 400, "monto fuera de rango o con más de dos decimales.")

        cuotas_total = data.get("cuotas_total")
        if cuotas_total is None:
            cuotas_total = 1
        if cuotas_total > MAX_INSTALLMENTS or Decimal(str(data["monto"])) * 100 < cuotas_total:
            return self._error(start_response, 400, "cuotas_total fuera de rango para el monto.")

        gasto = dict(data)
        gasto["confirmado"] = True
        gasto["origen"] = "api"
        gasto["chat_id"] = None

        try:
            resultado = db.insert_gasto_con_cuotas(conn, gasto, cuotas_total)
        except OverflowError:
            return self._error(start_response, 400, "monto fuera de rango.")
        except (ValueError, sqlite3.IntegrityError):
            return self._error(start_response, 409, "no se pudo crear el gasto.")

        ids = resultado if isinstance(resultado, list) else [resultado]
        if grupo is not None:
            # El gasto ya está guardado: si la base se ocupa justo acá, un error
            # invitaría a reintentar y duplicarlo. Queda con grupo automático.
            try:
                db.fijar_grupo_gasto(conn, ids[0], grupo, SERVER_ACTOR)
                conn.commit()
            except sqlite3.OperationalError:
                conn.rollback()
        creados = [row for row in db.get_gastos(conn) if row["id"] in ids]
        avisos_nuevos = self._avisos_credito_por_alta_o_baja(conn, gasto.get("medio_pago"), creados)
        return self._json(start_response, 201, {
            "expenses": _public_expenses(conn, creados), "avisos_credito_nuevos": avisos_nuevos,
        })

    @staticmethod
    def _avisos_credito_por_alta_o_baja(conn, medio_pago, filas):
        """Tras un alta o baja de gasto en `medio_pago='Crédito'` (brief
        S2/S3, punto 2): corre `detectar_umbrales_credito` para el mes de
        cada fila involucrada (una por cuota en un alta con cuotas) y
        devuelve la lista consolidada de avisos nuevos. `filas` es una
        lista de dicts de `gastos` (debe incluir `fecha`); si `medio_pago`
        no es `'Crédito'` o no hay filas, no corre nada.
        """
        if medio_pago != "Crédito" or not filas:
            return []
        avisos_nuevos = []
        for mes in sorted({(fila.get("fecha") or "")[:7] for fila in filas if fila.get("fecha")}):
            resultado = db.detectar_umbrales_credito(conn, mes)
            avisos_nuevos.extend(resultado["nuevos"])
        return avisos_nuevos

    def update_expense(self, ctx, conn, start_response):
        gasto_id = int(ctx.path_params["id"])
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        # `grupo`: string = elección manual, null = volver a automático.
        cambia_grupo = "grupo" in data
        grupo = data.pop("grupo", None)
        if grupo is not None and grupo not in clasificador.GRUPOS_MANUALES:
            return self._error(start_response, 400, "grupo inválido.")
        unknown = self._unknown_fields(data.keys(), EXPENSE_EDITABLE_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if not data and not cambia_grupo:
            return self._error(start_response, 400, "se requiere al menos un campo para editar.")
        if "fecha" in data and not _is_iso_date(data["fecha"]):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")
        if not _valid_optional_strings(data, {
            "moneda", "subcategoria", "medio_pago", "descripcion_original",
        }):
            return self._error(start_response, 400, "campos de texto inválidos.")

        existentes = db.get_gastos(conn)
        fila = next((row for row in existentes if row["id"] == gasto_id), None)
        if fila is None:
            return self._error(start_response, 404, f"no existe gasto id={gasto_id}.")

        resultante = {**fila, **data}
        errores = validaciones.validar_expense(resultante)
        if errores:
            return self._error(start_response, 400, "edición de gasto inválida.")
        if not _valid_money(resultante.get("monto")):
            return self._error(start_response, 400, "monto fuera de rango o con más de dos decimales.")

        try:
            # Misma transacción: actualizar_gasto confirma ambos cambios.
            if cambia_grupo:
                db.fijar_grupo_gasto(conn, gasto_id, grupo, SERVER_ACTOR)
            if data:
                db.actualizar_gasto(conn, gasto_id, data)
            conn.commit()
        except OverflowError:
            conn.rollback()
            return self._error(start_response, 400, "monto fuera de rango.")
        except ValueError:
            conn.rollback()
            return self._error(start_response, 409, "no se pudo editar el gasto.")

        actualizado = next(row for row in db.get_gastos(conn) if row["id"] == gasto_id)
        return self._json(start_response, 200, {"expense": _public_expenses(conn, [actualizado])[0]})

    def delete_expense(self, ctx, conn, start_response):
        gasto_id = int(ctx.path_params["id"])
        # Reservar el escritor antes de leer evita una promoción de snapshot
        # obsoleto si dos conexiones intentan borrar la misma fila a la vez.
        conn.execute("BEGIN IMMEDIATE")
        fila = conn.execute(
            "SELECT deleted_at, monto, fecha, medio_pago FROM gastos WHERE id = ?", (gasto_id,)
        ).fetchone()
        if fila is None:
            conn.rollback()
            return self._error(start_response, 404, f"no existe gasto id={gasto_id}.")
        if fila["deleted_at"] is not None:
            conn.rollback()
            return self._error(start_response, 404, f"no existe gasto id={gasto_id}.")
        if not _valid_money(fila["monto"]):
            conn.rollback()
            return self._error(start_response, 422, "datos almacenados inválidos.")
        try:
            db.eliminar_gasto_logico(conn, gasto_id, SERVER_ACTOR)
        except ValueError:
            return self._error(start_response, 409, "no se pudo borrar el gasto.")
        avisos_nuevos = self._avisos_credito_por_alta_o_baja(
            conn, fila["medio_pago"], [{"fecha": fila["fecha"]}]
        )
        return self._json(start_response, 200, {
            "deleted": True, "id": gasto_id, "avisos_credito_nuevos": avisos_nuevos,
        })

    def suggest_group(self, ctx, conn, start_response):
        """Grupo que recibiría una descripción nueva. No escribe nada; es POST
        para que el texto no quede en URLs ni logs."""
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        texto = data.get("descripcion")
        if set(data) != {"descripcion"} or not isinstance(texto, str) or len(texto) > 500:
            return self._error(start_response, 400, "se requiere descripcion (texto).")
        grupo, origen = clasificador.clasificar(texto, aprendidos=clasificador.aprendidos(conn))
        return self._json(start_response, 200, {"grupo": grupo, "grupo_origen": origen})

    # --- deudas anotadas a mano -------------------------------------------

    @staticmethod
    def _is_debt_date(value):
        # Un día de margen: el servidor corre en UTC. Una fecha futura no se
        # vería en la deuda del mes hasta ese día.
        return _is_iso_date(value) and value <= (date.today() + timedelta(days=1)).isoformat()

    def create_debt_payment(self, ctx, conn, start_response):
        """Pago parcial. `simular` devuelve el resultado exacto sin guardar; al
        confirmar, `esperado` repite lo que se mostró (409 si cambió)."""
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        requeridos = {"pago_id", "mes", "fecha", "pagador", "moneda", "monto", "aplica_a", "simular"}
        if set(data) - {"esperado"} != requeridos:
            return self._error(start_response, 400, "se requieren pago_id, mes, fecha, pagador, moneda, monto, aplica_a y simular.")
        if not isinstance(data["pago_id"], str) or not re.fullmatch(r"[0-9a-f-]{36}", data["pago_id"]):
            return self._error(start_response, 400, "pago_id inválido.")
        if not self._is_debt_date(data["fecha"]):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida y no futura.")
        if not isinstance(data["mes"], str) or not _is_iso_date(data["mes"] + "-01") or not (
            data["fecha"][:7] <= data["mes"] <= (date.today() + timedelta(days=1)).isoformat()[:7]
        ):
            return self._error(start_response, 400, "mes debe ser 'YYYY-MM', no futuro ni anterior a la fecha.")
        if data["pagador"] not in ("JD", "Pinki") or data["moneda"] not in ("ARS", "USD"):
            return self._error(start_response, 400, "pagador o moneda inválidos.")
        if not _valid_money(data["monto"]) or data["moneda"] == "USD" and data["monto"] > 100_000_000:
            return self._error(start_response, 400, "monto fuera de rango o con más de dos decimales.")
        aplica_a = data["aplica_a"]
        if aplica_a is not None and (isinstance(aplica_a, bool) or not isinstance(aplica_a, int) or not 1 <= aplica_a <= MAX_SQLITE_ID):
            return self._error(start_response, 400, "aplica_a inválido.")
        esperado = data.get("esperado")
        numero = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
        if not isinstance(data["simular"], bool) or not data["simular"] and esperado is None:
            return self._error(start_response, 400, "para confirmar se requiere esperado.")
        if esperado is not None and not (
            isinstance(esperado, dict) and set(esperado) == {"antes", "dolar", "partes"} and numero(esperado["antes"])
            and isinstance(esperado["partes"], list)
            and (esperado["dolar"] is None or numero(esperado["dolar"]))
        ):
            return self._error(start_response, 400, "esperado inválido.")
        # Sólo al revisar se consulta la red: al confirmar rige el dólar mostrado.
        if data["simular"] and (data["moneda"] == "USD" or self._hay_deuda_usd(conn)):
            dolar.actualizar(conn)
        try:
            resultado = pagos.registrar_pago(conn, data, SERVER_ACTOR, simular=data["simular"])
        except pagos.PagoConflict as exc:
            return self._error(start_response, 409, str(exc))
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        return self._json(start_response, 200, {"payment": resultado})

    @staticmethod
    def _hay_deuda_usd(conn):
        return conn.execute("SELECT 1 FROM deuda_arrastres WHERE saldado IS NULL AND moneda = 'USD' LIMIT 1").fetchone() is not None

    def delete_debt_payment(self, ctx, conn, start_response):
        pago_id = ctx.path_params["pago_id"]
        try:
            existia = pagos.eliminar_pago(conn, pago_id, SERVER_ACTOR)
        except ValueError as exc:
            return self._error(start_response, 409, str(exc))
        if not existia:
            return self._error(start_response, 404, "no existe ese pago.")
        return self._json(start_response, 200, {"deleted": True, "pago_id": pago_id})

    def create_debt(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        if set(data) - {"moneda"} != {"fecha", "deudor", "monto", "nota"}:
            return self._error(start_response, 400, "se requieren fecha, deudor, monto y nota.")
        if data.get("moneda", "ARS") not in ("ARS", "USD"):
            return self._error(start_response, 400, "moneda debe ser 'ARS' o 'USD'.")
        if not self._is_debt_date(data["fecha"]):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida y no futura.")
        if data["deudor"] not in ("JD", "Pinki"):
            return self._error(start_response, 400, "deudor debe ser 'JD' o 'Pinki'.")
        if not _valid_money(data["monto"]):
            return self._error(start_response, 400, "monto fuera de rango o con más de dos decimales.")
        nota = data["nota"]
        if not isinstance(nota, str) or not nota.strip() or len(nota) > 200:
            return self._error(start_response, 400, "nota obligatoria, hasta 200 caracteres.")
        if data.get("moneda") == "USD":
            cotizacion = dolar.actualizar(conn)
            if cotizacion is None:
                return self._error(start_response, 503, "no se pudo consultar el dólar; probá en unos minutos.")
            if data["monto"] * cotizacion["venta"] > MAX_MONEY:
                return self._error(start_response, 400, "monto fuera de rango.")
        deuda = db.crear_deuda(conn, {**data, "nota": nota.strip()}, SERVER_ACTOR)
        return self._json(start_response, 201, {"debt": _public_carryover(deuda)})

    def _close_debt(self, ctx, conn, start_response, borrar):
        deuda_id = int(ctx.path_params["id"])
        try:
            deuda = db.cerrar_deuda(conn, deuda_id, SERVER_ACTOR, borrar=borrar)
        except ValueError as exc:
            return self._error(start_response, 409, str(exc))
        if deuda is None:
            return self._error(start_response, 404, f"no existe deuda id={deuda_id}.")
        cuerpo = {"deleted": True, "id": deuda_id} if borrar else {"debt": _public_carryover(deuda)}
        return self._json(start_response, 200, cuerpo)

    def settle_debt(self, ctx, conn, start_response):
        return self._close_debt(ctx, conn, start_response, borrar=False)

    def delete_debt(self, ctx, conn, start_response):
        return self._close_debt(ctx, conn, start_response, borrar=True)

    def saldar_expense(self, ctx, conn, start_response):
        gasto_id = int(ctx.path_params["id"])
        # db.saldar_gasto es autocontenida (mismo patrón que
        # eliminar_gasto_logico): hace su propio SELECT + UPDATE condicionado
        # + rollback interno en caso de falla, así que no hace falta reservar
        # el escritor desde el handler (no leemos nada antes de llamarla).
        try:
            actualizada = db.saldar_gasto(conn, gasto_id, SERVER_ACTOR)
        except ValueError as exc:
            mensaje = str(exc)
            if mensaje.startswith(f"No existe ningún gasto con id={gasto_id}"):
                return self._error(start_response, 404, f"no existe gasto id={gasto_id}.")
            return self._error(start_response, 409, mensaje)
        _stored_money(actualizada["monto"])
        return self._json(start_response, 200, {"expense": _public_expense(actualizada)})

    def saldar_todas_expenses(self, ctx, conn, start_response):
        # Mismo patrón atómico que db.saldar_gasto: db.saldar_todas_las_deudas
        # reserva el escritor (BEGIN IMMEDIATE) y hace su propio SELECT +
        # validación de montos/total + UPDATE condicionado + rollback interno,
        # así que no hace falta reservar nada ni validar nada desde el
        # handler. La validación de montos y el cálculo del total ya
        # ocurrieron ANTES del commit (brief t_38a7253f, hallazgo 2 del
        # revisor): este handler solo serializa lo ya calculado, nunca valida
        # después de que la escritura quedó confirmada.
        # `hasta_mes` opcional (reporte "Arranque de mes"): salda sólo la deuda
        # con fecha hasta el fin de ese mes, igual que la card de deuda.
        # (Los parámetros permitidos se validan en QUERY_FIELDS.)
        hasta_mes = ctx.query_param("hasta_mes")
        if hasta_mes is not None and not _is_iso_month(hasta_mes):
            return self._error(start_response, 400, "hasta_mes debe ser 'YYYY-MM' válido.")
        # Deuda que el usuario vio (deudor + pesos enteros hacia arriba): si no
        # coincide con la recalculada dentro de la transacción, 409 sin saldar.
        esperado_deudor = ctx.query_param("esperado_deudor")
        esperado_monto = ctx.query_param("esperado_monto")
        esperado = None
        if esperado_deudor is not None or esperado_monto is not None:
            if esperado_deudor not in ("JD", "Pinki") or not re.fullmatch(r"[1-9]\d{0,14}", esperado_monto or ""):
                return self._error(start_response, 400, "esperado_deudor y esperado_monto deben venir juntos y ser válidos.")
            esperado = (esperado_deudor, int(esperado_monto))
        # Compensación parcial: lo que falta queda como deuda arrastrada.
        arrastre_monto = ctx.query_param("arrastre_monto")
        arrastre = None
        if arrastre_monto is not None:
            if esperado is None or not re.fullmatch(r"[1-9]\d{0,14}", arrastre_monto) or int(arrastre_monto) >= esperado[1]:
                return self._error(start_response, 400, "arrastre_monto requiere la deuda esperada y debe ser menor que ella.")
            arrastre = int(arrastre_monto)
        try:
            resultado = db.saldar_todas_las_deudas(
                conn, SERVER_ACTOR, hasta_mes=hasta_mes, esperado=esperado, arrastre=arrastre,
            )
        except ValueError as exc:
            return self._error(start_response, 409, str(exc))
        return self._json(start_response, 200, {
            "expenses": [_public_expense(row) for row in resultado["expenses"]],
            "count": resultado["count"],
            "total": resultado["total"],
            "carryovers_settled": resultado["carryovers_settled"],
            "carryover": _public_carryover(resultado["carryover"]),
        })

    # --- income ----------------------------------------------------------

    def list_income(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), set())
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        rows = db.get_ingresos(conn)
        for row in rows:
            _stored_money(row["monto"])
        return self._json(start_response, 200, {"income": rows})

    def create_income(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), ALLOWED_INCOME_CREATE_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if "fecha" in data and not _is_iso_date(data["fecha"]):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")
        if not _valid_optional_strings(data, {"moneda", "descripcion_original"}):
            return self._error(start_response, 400, "campos de texto inválidos.")
        errores = validaciones.validar_ingreso(data)
        if errores:
            return self._error(start_response, 400, "payload de ingreso inválido.")
        if not _valid_money(data.get("monto")):
            return self._error(start_response, 400, "monto fuera de rango o con más de dos decimales.")

        ingreso = dict(data)
        ingreso["confirmado"] = True
        ingreso["origen"] = "api"

        try:
            nuevo_id = db.insert_ingreso(conn, ingreso)
        except OverflowError:
            return self._error(start_response, 400, "monto fuera de rango.")
        except ValueError:
            return self._error(start_response, 409, "no se pudo crear el ingreso.")

        creado = next(row for row in db.get_ingresos(conn) if row["id"] == nuevo_id)
        return self._json(start_response, 201, {"income": creado})

    def update_income(self, ctx, conn, start_response):
        income_id = int(ctx.path_params["id"])
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), INCOME_EDITABLE_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if not data:
            return self._error(start_response, 400, "se requiere al menos un campo para editar.")
        if "fecha" in data and not _is_iso_date(data["fecha"]):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")
        if not _valid_optional_strings(data, {"moneda", "descripcion_original"}):
            return self._error(start_response, 400, "campos de texto inválidos.")

        existentes = db.get_ingresos(conn)
        fila = next((row for row in existentes if row["id"] == income_id), None)
        if fila is None:
            return self._error(start_response, 404, f"no existe ingreso id={income_id}.")

        resultante = {**fila, **data}
        errores = validaciones.validar_ingreso(resultante)
        if errores:
            return self._error(start_response, 400, "edición de ingreso inválida.")
        if not _valid_money(resultante.get("monto")):
            return self._error(start_response, 400, "monto fuera de rango o con más de dos decimales.")

        try:
            db.actualizar_ingreso(conn, income_id, data)
        except OverflowError:
            return self._error(start_response, 400, "monto fuera de rango.")
        except ValueError:
            return self._error(start_response, 409, "no se pudo editar el ingreso.")

        actualizado = next(row for row in db.get_ingresos(conn) if row["id"] == income_id)
        return self._json(start_response, 200, {"income": actualizado})

    def delete_income(self, ctx, conn, start_response):
        income_id = int(ctx.path_params["id"])
        # Mismo patrón que delete_expense: reservar el escritor antes de leer
        # evita una promoción de snapshot obsoleto si dos conexiones intentan
        # borrar la misma fila a la vez.
        conn.execute("BEGIN IMMEDIATE")
        fila = conn.execute("SELECT deleted_at, monto FROM ingresos WHERE id = ?", (income_id,)).fetchone()
        if fila is None:
            conn.rollback()
            return self._error(start_response, 404, f"no existe ingreso id={income_id}.")
        if fila["deleted_at"] is not None:
            conn.rollback()
            return self._error(start_response, 404, f"no existe ingreso id={income_id}.")
        if not _valid_money(fila["monto"]):
            conn.rollback()
            return self._error(start_response, 422, "datos almacenados inválidos.")
        try:
            db.eliminar_ingreso_logico(conn, income_id, SERVER_ACTOR)
        except ValueError:
            return self._error(start_response, 409, "no se pudo borrar el ingreso.")
        return self._json(start_response, 200, {"deleted": True, "id": income_id})

    def list_recetas(self, ctx, conn, start_response):
        return self._json(start_response, 200, {"recetas": db.get_recetas_publicas(conn)})

    def list_recetas_archivadas(self, ctx, conn, start_response):
        return self._json(start_response, 200, {"recetas": db.get_recetas_archivadas(conn)})

    def get_receta(self, ctx, conn, start_response):
        rows = db.get_recetas_publicas(conn, int(ctx.path_params["id"]))
        if not rows:
            return self._error(start_response, 404, "receta no encontrada.")
        return self._json(start_response, 200, rows[0])

    def create_receta(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        try:
            data = recetas.validate(data, create=True)
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        try:
            created, recipe = db.create_public_recipe(conn, data)
        except db.DuplicateRecipeError:
            return self._json(start_response, 409, {
                "error": "ya existe una receta con ese título.", "code": "receta_duplicada",
            })
        if recipe is None:
            return self._error(start_response, 404, "receta no disponible.")
        return self._json(start_response, 201 if created else 200, recipe)

    def update_receta(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        try:
            data = recetas.validate(data, create=False)
            recipe_id = int(ctx.path_params["id"])
            if "activa" in data:
                recipe = db.set_public_recipe_active(conn, recipe_id, data["version"], data["activa"])
            else:
                recipe = db.update_public_recipe(conn, recipe_id, data)
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        except db.StaleRecipeError:
            return self._json(start_response, 409, {
                "error": "la receta cambió; volvé a cargarla antes de editar.",
                "code": "version_desactualizada",
            })
        if recipe is None:
            return self._error(start_response, 404, "receta no encontrada.")
        return self._json(start_response, 200, recipe)

    # --- inventory ----------------------------------------------------------

    def list_inventory(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), set())
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        rows = db.get_inventario_bienes(conn)
        for row in rows:
            _stored_money(row["valor_estimado"])
        return self._json(start_response, 200, {"inventory": rows})

    def create_inventory(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), ALLOWED_INVENTORY_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if "fecha_adquisicion" in data and not _is_iso_date(data["fecha_adquisicion"]):
            return self._error(start_response, 400, "fecha_adquisicion debe ser 'YYYY-MM-DD' válida.")
        if not _valid_optional_strings(data, {"categoria", "ubicacion", "notas"}):
            return self._error(start_response, 400, "campos de texto inválidos.")
        if not _valid_optional_money(data, INVENTORY_MONEY_OPTIONAL_FIELDS):
            return self._error(start_response, 400, "campos monetarios fuera de rango o con más de dos decimales.")
        _sugerir_precio_usd_compra(data)
        errores = db.validar_inventario_bien(data)
        if errores:
            return self._error(start_response, 400, "payload de bien de inventario inválido.")
        if not _valid_money(data.get("valor_estimado")):
            return self._error(start_response, 400, "valor_estimado fuera de rango o con más de dos decimales.")

        try:
            nuevo_id = db.insert_inventario_bien(conn, dict(data))
        except OverflowError:
            return self._error(start_response, 400, "valor_estimado fuera de rango.")
        except ValueError:
            return self._error(start_response, 409, "no se pudo crear el bien de inventario.")

        creado = next(row for row in db.get_inventario_bienes(conn) if row["id"] == nuevo_id)
        return self._json(start_response, 201, {"inventory": creado})

    def update_inventory(self, ctx, conn, start_response):
        bien_id = int(ctx.path_params["id"])
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), INVENTORY_EDITABLE_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if not data:
            return self._error(start_response, 400, "se requiere al menos un campo para editar.")
        # A diferencia del alta, el PATCH acepta `fecha_adquisicion: null`
        # explícito para permitir vaciar el campo (t_0e38e74e, hallazgo 3 del
        # revisor 46d4f3d5): solo se valida el formato ISO cuando viene con
        # un valor no nulo.
        if (
            "fecha_adquisicion" in data
            and data["fecha_adquisicion"] is not None
            and not _is_iso_date(data["fecha_adquisicion"])
        ):
            return self._error(start_response, 400, "fecha_adquisicion debe ser 'YYYY-MM-DD' válida.")
        if not _valid_optional_strings(data, {"categoria", "ubicacion", "notas"}):
            return self._error(start_response, 400, "campos de texto inválidos.")
        if not _valid_optional_money(data, INVENTORY_MONEY_OPTIONAL_FIELDS):
            return self._error(start_response, 400, "campos monetarios fuera de rango o con más de dos decimales.")
        _sugerir_precio_usd_compra(data)

        existentes = db.get_inventario_bienes(conn)
        fila = next((row for row in existentes if row["id"] == bien_id), None)
        if fila is None:
            return self._error(start_response, 404, f"no existe bien de inventario id={bien_id}.")

        resultante = {**fila, **data}
        errores = db.validar_inventario_bien(resultante)
        if errores:
            return self._error(start_response, 400, "edición de bien de inventario inválida.")
        if not _valid_money(resultante.get("valor_estimado")):
            return self._error(start_response, 400, "valor_estimado fuera de rango o con más de dos decimales.")

        try:
            db.actualizar_inventario_bien(conn, bien_id, data)
        except OverflowError:
            return self._error(start_response, 400, "valor_estimado fuera de rango.")
        except ValueError:
            return self._error(start_response, 409, "no se pudo editar el bien de inventario.")

        actualizado = next(row for row in db.get_inventario_bienes(conn) if row["id"] == bien_id)
        return self._json(start_response, 200, {"inventory": actualizado})

    def delete_inventory(self, ctx, conn, start_response):
        bien_id = int(ctx.path_params["id"])
        # Mismo patrón que delete_income: reservar el escritor antes de leer
        # evita una promoción de snapshot obsoleto si dos conexiones intentan
        # borrar la misma fila a la vez.
        conn.execute("BEGIN IMMEDIATE")
        fila = conn.execute(
            "SELECT deleted_at, valor_estimado FROM inventario_bienes WHERE id = ?", (bien_id,)
        ).fetchone()
        if fila is None:
            conn.rollback()
            return self._error(start_response, 404, f"no existe bien de inventario id={bien_id}.")
        if fila["deleted_at"] is not None:
            conn.rollback()
            return self._error(start_response, 404, f"no existe bien de inventario id={bien_id}.")
        if not _valid_money(fila["valor_estimado"]):
            conn.rollback()
            return self._error(start_response, 422, "datos almacenados inválidos.")
        try:
            db.eliminar_inventario_bien_logico(conn, bien_id, SERVER_ACTOR)
        except ValueError:
            return self._error(start_response, 409, "no se pudo borrar el bien de inventario.")
        return self._json(start_response, 200, {"deleted": True, "id": bien_id})

    # --- fixed ----------------------------------------------------------

    def list_fixed(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), {"dateISO"})
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        date_iso = ctx.query_param("dateISO")
        if date_iso is not None and not _is_iso_date(date_iso):
            return self._error(start_response, 400, "dateISO debe ser 'YYYY-MM-DD' válida.")
        vigentes = db.get_fijos_vigentes(conn, fecha=date_iso)
        for version in vigentes:
            _stored_money(version["monto_estimado"])
        resultado = [{**v, "monto_mensual": db.monto_mensual(v)} for v in vigentes]
        return self._json(start_response, 200, {"fixed": resultado})

    def list_fixed_versions(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), set())
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        todas = db.get_gastos_fijos(conn, solo_activos=False)
        for version in todas:
            _stored_money(version["monto_estimado"])
        resultado = [{**v, "monto_mensual": db.monto_mensual(v)} for v in todas]
        return self._json(start_response, 200, {"versions": resultado})

    def fixed_range(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), {"fromISO", "toISO"})
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        from_iso = ctx.query_param("fromISO")
        to_iso = ctx.query_param("toISO")
        if from_iso is None or to_iso is None:
            return self._error(start_response, 400, "fromISO y toISO son obligatorios.")
        if not _is_iso_date(from_iso) or not _is_iso_date(to_iso):
            return self._error(start_response, 400, "fromISO y toISO deben ser fechas 'YYYY-MM-DD' válidas.")
        for version in db.get_gastos_fijos(conn, solo_activos=False):
            _stored_money(version["monto_estimado"])
        try:
            resultado = db.fijos_por_rango(conn, from_iso, to_iso)
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        return self._json(start_response, 200, {"range": resultado})

    def fixed_historial(self, ctx, conn, start_response):
        version_id = int(ctx.path_params["id"])
        todas = db.get_gastos_fijos(conn, solo_activos=False)
        fila = next((row for row in todas if row["id"] == version_id), None)
        if fila is None:
            return self._error(start_response, 404, f"no existe versión de gasto fijo id={version_id}.")
        grupo = fila["fijo_grupo_id"] or fila["id"]
        for version in todas:
            if (version["fijo_grupo_id"] or version["id"]) == grupo:
                _stored_money(version["monto_estimado"])
        return self._json(start_response, 200, {"historial": db.historial_fijo(conn, grupo)})

    def create_fixed(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), ALLOWED_FIXED_CREATE_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")

        responsable = data.get("responsable")
        if not isinstance(responsable, str) or not responsable.strip():
            return self._error(start_response, 400, "responsable es obligatorio.")
        if responsable not in validaciones.PAGADO_POR_VALIDOS:
            return self._error(start_response, 400, "responsable inválido.")

        errores = validaciones.validar_gasto_fijo(data)
        if errores:
            return self._error(start_response, 400, "payload de gasto fijo inválido.")
        if not _valid_money(data.get("monto_estimado")):
            return self._error(start_response, 400, "monto_estimado fuera de rango o con más de dos decimales.")
        try:
            db.resolve_fixed_split(
                responsable, data.get("tipo_proporcion", db._FIXED_UNSET),
                data.get("proporcion_jd", db._FIXED_UNSET),
            )
        except db.FixedSplitError:
            return self._error(start_response, 400, "reparto de gasto fijo inválido.")

        try:
            nuevo_id = db.insert_gasto_fijo(conn, dict(data), actor=SERVER_ACTOR)
        except OverflowError:
            return self._error(start_response, 400, "monto fuera de rango.")
        except ValueError:
            return self._error(start_response, 409, "no se pudo crear el gasto fijo.")

        creado = next(row for row in db.get_gastos_fijos(conn, solo_activos=False) if row["id"] == nuevo_id)
        creado = {**creado, "monto_mensual": db.monto_mensual(creado)}
        return self._json(start_response, 201, {"fixed": creado})

    def update_fixed(self, ctx, conn, start_response):
        fijo_id = int(ctx.path_params["id"])
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), ALLOWED_FIXED_PATCH_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if not data:
            return self._error(start_response, 400, "se requiere al menos un campo para editar.")

        vigente_desde = data.get("vigente_desde")
        if vigente_desde is None:
            return self._error(start_response, 400, "vigente_desde es obligatorio para crear una nueva versión.")
        if not _is_iso_date(vigente_desde):
            return self._error(start_response, 400, "vigente_desde debe ser 'YYYY-MM-DD' válida.")

        periodicidad = data.get("periodicidad")
        if periodicidad is not None and periodicidad not in ("mensual", "bimestral"):
            return self._error(start_response, 400, "periodicidad debe ser mensual o bimestral.")

        responsable = data.get("responsable")
        if "responsable" in data and responsable not in validaciones.PAGADO_POR_VALIDOS:
            return self._error(start_response, 400, "responsable inválido.")

        nombre = data.get("nombre")
        if nombre is not None and (not isinstance(nombre, str) or not nombre.strip()):
            return self._error(start_response, 400, "nombre, si se especifica, no puede estar vacío.")

        # Centinela `db._FIXED_UNSET` (brief t_38a7253f F1b-fix2, hallazgo 2
        # del revisor): distingue el campo AUSENTE (hereda) de `null`
        # EXPLÍCITO (vacía) -- `data.get("categoria")` solo, sin default,
        # confundía ambos casos en el mismo `None`.
        categoria = data.get("categoria", db._FIXED_UNSET)
        if categoria not in (db._FIXED_UNSET, None) and (not isinstance(categoria, str) or not categoria.strip()):
            return self._error(start_response, 400, "categoria, si se especifica, no puede estar vacía.")

        subcategoria = data.get("subcategoria", db._FIXED_UNSET)
        if subcategoria not in (db._FIXED_UNSET, None) and (not isinstance(subcategoria, str) or not subcategoria.strip()):
            return self._error(start_response, 400, "subcategoria, si se especifica, no puede estar vacía.")

        # medio_pago (mejora Juan 2026-11-05, #4 lista de mejoras): mismo
        # centinela omitido/None/valor que categoria/subcategoria.
        medio_pago = data.get("medio_pago", db._FIXED_UNSET)
        if medio_pago not in (db._FIXED_UNSET, None) and medio_pago not in validaciones.MEDIOS_PAGO_VALIDOS:
            return self._error(start_response, 400, "medio_pago inválido.")

        monto_estimado = data.get("monto_estimado")
        if monto_estimado is not None:
            errores = validaciones.validar_fixed_update({"monto_estimado": monto_estimado})
            if errores:
                return self._error(start_response, 400, "monto_estimado inválido.")

        todas = db.get_gastos_fijos(conn, solo_activos=False)
        fila = next((row for row in todas if row["id"] == fijo_id), None)
        if fila is None:
            return self._error(start_response, 404, f"no existe gasto fijo id={fijo_id}.")
        grupo = fila["fijo_grupo_id"] or fijo_id
        anterior = db._version_vigente_en(conn, grupo, vigente_desde)
        if anterior is not None and not _valid_money(monto_estimado if monto_estimado is not None else anterior["monto_estimado"]):
            return self._error(start_response, 400, "monto_estimado fuera de rango o con más de dos decimales.")
        if anterior is not None:
            json.dumps(anterior, allow_nan=False)
            nuevo_responsable = responsable if responsable is not None else anterior["responsable"]
            if nuevo_responsable not in validaciones.PAGADO_POR_VALIDOS:
                return self._error(start_response, 400, "responsable válido es obligatorio al editar.")
            try:
                db.resolve_fixed_split(
                    nuevo_responsable, data.get("tipo_proporcion", db._FIXED_UNSET),
                    data.get("proporcion_jd", db._FIXED_UNSET), anterior,
                )
            except db.FixedSplitError:
                return self._error(start_response, 400, "reparto de gasto fijo inválido.")
            try:
                db.resolve_fixed_categoria(categoria, subcategoria, anterior)
            except db.FixedCategoriaError:
                return self._error(start_response, 400, "subcategoria no puede quedar asignada sin categoria.")

        try:
            nuevo_id = db.crear_version_fijo(
                conn, fijo_id,
                monto_nuevo=monto_estimado,
                vigente_desde=vigente_desde,
                responsable=responsable,
                nombre=nombre,
                periodicidad=periodicidad,
                categoria=categoria,
                subcategoria=subcategoria,
                medio_pago=medio_pago,
                actor=SERVER_ACTOR,
                **{key: data[key] for key in ("tipo_proporcion", "proporcion_jd") if key in data},
            )
        except db.FixedNoChangeError:
            return self._error(start_response, 400, "la edición no tiene cambios reales.")
        except db.FixedSplitError:
            return self._error(start_response, 400, "reparto de gasto fijo inválido.")
        except db.FixedCategoriaError:
            return self._error(start_response, 400, "subcategoria no puede quedar asignada sin categoria.")
        except OverflowError:
            return self._error(start_response, 400, "monto fuera de rango.")
        except ValueError:
            return self._error(start_response, 409, "no se pudo crear la versión.")

        nueva = next(row for row in db.get_gastos_fijos(conn, solo_activos=False) if row["id"] == nuevo_id)
        nueva = {**nueva, "monto_mensual": db.monto_mensual(nueva)}
        return self._json(start_response, 200, {"fixed": nueva})

    def delete_fixed(self, ctx, conn, start_response):
        fijo_id = int(ctx.path_params["id"])
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), {"fecha_baja"})
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        fecha_baja = data.get("fecha_baja")
        if not _is_iso_date(fecha_baja):
            return self._error(start_response, 400, "fecha_baja es obligatoria y debe ser 'YYYY-MM-DD' válida.")

        todas = db.get_gastos_fijos(conn, solo_activos=False)
        fila = next((row for row in todas if row["id"] == fijo_id), None)
        if fila is None:
            return self._error(start_response, 404, f"no existe gasto fijo id={fijo_id}.")
        grupo = fila["fijo_grupo_id"] or fijo_id
        anterior = db._version_vigente_en(conn, grupo, fecha_baja)
        if anterior is not None and not _valid_money(anterior["monto_estimado"]):
            return self._error(start_response, 422, "datos almacenados inválidos.")
        if anterior is not None:
            json.dumps(anterior, allow_nan=False)

        try:
            nuevo_id = db.dar_baja_fijo(conn, fijo_id, fecha_baja, SERVER_ACTOR)
        except ValueError:
            return self._error(start_response, 409, "no se pudo dar de baja la serie.")

        baja = next(row for row in db.get_gastos_fijos(conn, solo_activos=False) if row["id"] == nuevo_id)
        baja = {**baja, "monto_mensual": db.monto_mensual(baja)}
        return self._json(start_response, 200, {"fixed": baja})

    # --- summary ----------------------------------------------------------

    def summary(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), {"month"})
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        month = ctx.query_param("month")
        if month is not None and not _is_iso_month(month):
            return self._error(start_response, 400, "month debe ser 'YYYY-MM' válido.")

        if month is not None:
            cotizacion = dolar.actualizar(conn) if self._hay_deuda_usd(conn) else None
            return self._json(start_response, 200, {**self._build_month_summary(conn, month), "dollar": cotizacion,
                "debt_payments_undoable": [_public_carryover(row) for row in pagos.pagos_que_completaron(conn)],
            })

        meses = self._meses_presentes(conn)
        resumenes = [self._build_month_summary(conn, mes) for mes in meses]
        return self._json(start_response, 200, {"months": resumenes})

    @staticmethod
    def _meses_presentes(conn):
        gastos = db.get_gastos(conn)
        ingresos = db.get_ingresos(conn)
        meses = {row["fecha"][:7] for row in gastos if row.get("fecha")}
        meses |= {row["fecha"][:7] for row in ingresos if row.get("fecha")}
        return sorted(meses)

    @staticmethod
    def _build_month_summary(conn, month):
        gastos = db.get_gastos(conn)
        ingresos = db.get_ingresos(conn)
        fijos = db.get_gastos_fijos(conn, solo_activos=False)
        # Las funciones de deuda y proporción del dominio acumulan floats/SQL
        # REAL. Verificar todo el ledger que pueden recorrer antes de llamarlas.
        _bounded_sum(_stored_money(row["monto"]) for row in gastos)
        _bounded_sum(_stored_money(row["monto"]) for row in ingresos)
        if any(row["categoria"] == "Salario" and row["persona"] not in validaciones.PERSONA_INGRESO_VALIDOS for row in ingresos):
            raise ValueError("persona de salario almacenada inválida")
        for row in fijos:
            _stored_money(row["monto_estimado"])
        for row in gastos:
            if row["tipo_proporcion"] == "custom":
                jd, pinki = row["proporcion_jd"], row["proporcion_pinki"]
                if (any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not 0 <= v <= 100 for v in (jd, pinki))
                        or abs(jd + pinki - 100) > validaciones.TOLERANCIA_PROPORCION):
                    raise ValueError("proporción almacenada inválida")
        gastos_mes = [row for row in gastos if (row.get("fecha") or "")[:7] == month]
        ingresos_mes = [row for row in ingresos if (row.get("fecha") or "")[:7] == month]
        fijos_vigentes = db.get_fijos_vigentes(conn, fecha=db._ultimo_dia_mes(month))
        # Los pagos entre JD y Pinki son deuda saldada, no consumo.
        total_gastos = _bounded_sum(
            _stored_money(row["monto"]) for row in clasificador.anotar(conn, gastos_mes)
            if row["grupo"] != clasificador.ENTRE_NOSOTROS
        )
        total_ingresos = _bounded_sum(_stored_money(row["monto"]) for row in ingresos_mes)
        total_fijos = _bounded_sum(Decimal(str(db.monto_mensual(f))) for f in fijos_vigentes)
        return {
            "month": month,
            "expenses_total": float(total_gastos),
            "income_total": float(total_ingresos),
            "fixed_total_mensual": float(total_fijos),
            "proportion": db.calcular_proporcion_mes(conn, month),
            "debt_month": db.calcular_deudas_mes(conn, month),
            "debt_pending_through_month": db.calcular_deudas_pendientes(conn, hasta_mes=month),
            "debt_carryovers_pending": [
                _public_carryover(row) for row in db.get_arrastres_pendientes(conn, hasta_mes=month)
            ],
            "debt_status": db.calcular_estado_saldado_mes(conn, month),
        }

    # --- categories --------------------------------------------------------

    def list_categories(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), {"tipo"})
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        tipo = ctx.query_param("tipo")
        if tipo not in CATEGORY_TIPOS:
            return self._error(
                start_response, 422,
                "tipo es obligatorio y debe ser 'Gasto', 'Ingreso' o 'Inversión'.",
            )
        categories = []
        index_by_categoria = {}
        for row in db.get_categorias(conn, tipo):
            categoria = row["categoria"]
            if categoria not in index_by_categoria:
                index_by_categoria[categoria] = len(categories)
                categories.append({"categoria": categoria, "subcategorias": []})
            subcategoria = row["subcategoria"]
            if not subcategoria:
                continue
            subcategorias = categories[index_by_categoria[categoria]]["subcategorias"]
            if subcategoria not in subcategorias:
                subcategorias.append(subcategoria)
        return self._json(start_response, 200, {"categories": categories})

    # --- Vencimientos de tarjeta (mejora Juan 2026-11-05, #6 lista de
    # mejoras): agenda mínima para que el dashboard agrupe la carga de
    # crédito por ciclo (entre cierres) en vez de por mes calendario.
    # Una sola tarjeta en uso -- no hay selector de tarjeta ni tarjeta_id.

    def list_tarjeta_vencimientos(self, ctx, conn, start_response):
        vencimientos = db.get_tarjeta_vencimientos(conn)
        return self._json(start_response, 200, {"vencimientos": vencimientos})

    def create_tarjeta_vencimiento(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), {"mes", "cierre", "vencimiento_pago"})
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        mes = data.get("mes")
        cierre = data.get("cierre")
        vencimiento_pago = data.get("vencimiento_pago")
        if not isinstance(mes, str) or not re.match(r"^\d{4}-(0[1-9]|1[0-2])$", mes):
            return self._error(start_response, 400, "mes es obligatorio y debe ser 'YYYY-MM'.")
        if not _is_iso_date(cierre):
            return self._error(start_response, 400, "cierre es obligatorio y debe ser 'YYYY-MM-DD' válida.")
        if vencimiento_pago is not None and not _is_iso_date(vencimiento_pago):
            return self._error(start_response, 400, "vencimiento_pago debe ser 'YYYY-MM-DD' válida si se incluye.")
        if vencimiento_pago is not None and vencimiento_pago <= cierre:
            return self._error(start_response, 400, "vencimiento_pago debe ser posterior al cierre.")
        try:
            fila = db.set_tarjeta_vencimiento(conn, mes, cierre, vencimiento_pago)
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        return self._json(start_response, 201, {"vencimiento": fila})

    # Edición de un cierre existente (mejora Juan 2026-12-03). Campos
    # opcionales: omitido = se conserva; vencimiento_pago null = se borra.
    # `mes` lo recalcula el backend desde `cierre`; 409 si choca con otro.
    def update_tarjeta_vencimiento(self, ctx, conn, start_response):
        vencimiento_id = int(ctx.path_params["id"])
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), {"cierre", "vencimiento_pago"})
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if not data:
            return self._error(start_response, 400, "no hay cambios: mandá cierre y/o vencimiento_pago.")
        kwargs = {}
        if "cierre" in data:
            if not _is_iso_date(data["cierre"]):
                return self._error(start_response, 400, "cierre debe ser 'YYYY-MM-DD' válida.")
            kwargs["cierre"] = data["cierre"]
        if "vencimiento_pago" in data:
            pago = data["vencimiento_pago"]
            if pago is not None and not _is_iso_date(pago):
                return self._error(start_response, 400, "vencimiento_pago debe ser 'YYYY-MM-DD' válida o null.")
            kwargs["vencimiento_pago"] = pago
        try:
            fila = db.update_tarjeta_vencimiento(conn, vencimiento_id, **kwargs)
        except db.TarjetaVencimientoConflict as exc:
            return self._error(start_response, 409, str(exc))
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        if fila is None:
            return self._error(start_response, 404, f"no existe vencimiento id={vencimiento_id}.")
        return self._json(start_response, 200, {"vencimiento": fila})

    def delete_tarjeta_vencimiento(self, ctx, conn, start_response):
        vencimiento_id = int(ctx.path_params["id"])
        existia = db.eliminar_tarjeta_vencimiento(conn, vencimiento_id)
        if not existia:
            return self._error(start_response, 404, f"no existe vencimiento id={vencimiento_id}.")
        return self._json(start_response, 200, {"deleted": True})

    # --- Arranque de mes: quién pagó cada fijo y cierre -------------------
    # Pedido Juan 2026-12-04: cada uno paga fijos enteros; el arranque guarda
    # quién pagó cada uno y, al cerrar, salda la deuda incluida en la
    # transferencia neta y guarda una foto del reporte (ver db.cerrar_arranque).

    def get_arranque(self, ctx, conn, start_response):
        mes = ctx.query_param("mes")
        if not _is_iso_month(mes):
            return self._error(start_response, 400, "mes debe ser 'YYYY-MM' válido.")
        return self._json(start_response, 200, db.get_arranque(conn, mes))

    def set_arranque_pagos(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        if self._unknown_fields(data.keys(), {"mes", "pagos"}):
            return self._error(start_response, 400, "campos desconocidos.")
        mes, pagos = data.get("mes"), data.get("pagos")
        if not _is_iso_month(mes):
            return self._error(start_response, 400, "mes debe ser 'YYYY-MM' válido.")
        if not isinstance(pagos, dict) or not 0 < len(pagos) <= 50:
            return self._error(start_response, 400, "pagos debe ser un objeto {fijo_grupo_id: 'JD'|'Pinki'|null}.")
        normalizados = {}
        for clave, pagador in pagos.items():
            if not re.fullmatch(r"[1-9]\d{0,15}", clave) or int(clave) > MAX_SQLITE_ID:
                return self._error(start_response, 400, "fijo_grupo_id inválido.")
            if isinstance(pagador, dict):
                monto_jd = pagador.get("monto_jd")
                if set(pagador) != {"monto_jd"} or isinstance(monto_jd, bool) or not isinstance(monto_jd, int) \
                        or not 0 <= monto_jd <= 10**15:
                    return self._error(start_response, 400, "entre los dos: {monto_jd: pesos enteros que puso JD}.")
            elif pagador is not None and pagador not in ("JD", "Pinki"):
                return self._error(start_response, 400, "pagador debe ser 'JD', 'Pinki', null o {monto_jd}.")
            normalizados[int(clave)] = pagador
        try:
            resultado = db.set_arranque_pagos(conn, mes, normalizados, SERVER_ACTOR)
        except db.ArranqueConflict as exc:
            return self._error(start_response, 409, str(exc))
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        return self._json(start_response, 200, resultado)

    @staticmethod
    def _par_arranque(valor):
        """{deudor, monto} en pesos enteros; monto 0 ⇔ deudor null."""
        if not isinstance(valor, dict) or set(valor) != {"deudor", "monto"}:
            return None
        deudor, monto = valor["deudor"], valor["monto"]
        if isinstance(monto, bool) or not isinstance(monto, int) or not 0 <= monto <= 10**15:
            return None
        if (monto == 0) != (deudor is None) or deudor not in (None, "JD", "Pinki"):
            return None
        return (deudor, monto)

    def reabrir_arranque(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        if self._unknown_fields(data.keys(), {"mes", "transferencia_hecha", "esperado"}):
            return self._error(start_response, 400, "campos desconocidos.")
        mes = data.get("mes")
        if not _is_iso_month(mes):
            return self._error(start_response, 400, "mes debe ser 'YYYY-MM' válido.")
        if not isinstance(data.get("transferencia_hecha"), bool):
            return self._error(start_response, 400, "transferencia_hecha debe ser true o false.")
        esperado = self._par_arranque(data.get("esperado"))
        if esperado is None:
            return self._error(start_response, 400, "esperado debe ser {deudor, monto} del cierre.")
        try:
            resultado = db.reabrir_arranque(conn, mes, SERVER_ACTOR, data["transferencia_hecha"], esperado)
        except db.ArranqueConflict as exc:
            return self._error(start_response, 409, str(exc))
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        return self._json(start_response, 200, resultado)

    def cerrar_arranque(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        if self._unknown_fields(data.keys(), {"mes", "deuda", "transferencia", "snapshot"}):
            return self._error(start_response, 400, "campos desconocidos.")
        mes = data.get("mes")
        if not _is_iso_month(mes):
            return self._error(start_response, 400, "mes debe ser 'YYYY-MM' válido.")

        deuda = self._par_arranque(data.get("deuda"))
        transferencia = self._par_arranque(data.get("transferencia"))
        if deuda is None or transferencia is None:
            return self._error(start_response, 400, "deuda y transferencia deben ser {deudor, monto} en pesos enteros.")
        snapshot = data.get("snapshot")
        if not isinstance(snapshot, dict):
            return self._error(start_response, 400, "snapshot debe ser un objeto.")
        try:
            cierre = db.cerrar_arranque(conn, mes, SERVER_ACTOR, snapshot, deuda, transferencia)
        except db.ArranqueConflict as exc:
            return self._error(start_response, 409, str(exc))
        except ValueError as exc:
            return self._error(start_response, 400, str(exc))
        return self._json(start_response, 201, {"cierre": cierre})

    # --- Telegram (brief S2/S3, T2) -----------------------------------------
    #
    # Rutas internas: no se agregan al proxy de Vercel (middleware.js no se
    # toca). Misma auth (`X-Internal-Proxy-Secret`), mismo formato de
    # errores y las mismas validaciones de las rutas equivalentes sin
    # `/telegram`.

    def create_expense_telegram(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), ALLOWED_EXPENSE_TELEGRAM_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if data.get("confirmado") is not True:
            return self._error(start_response, 400, "confirmado=true es obligatorio.")
        if not _is_iso_date(data.get("fecha")):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")
        if data.get("pagado_por") not in validaciones.PAGADO_POR_VALIDOS:
            return self._error(start_response, 400, "pagado_por es obligatorio.")
        if data.get("medio_pago") not in ("Crédito", "Débito", "Efectivo", "Transferencia"):
            return self._error(start_response, 400, "medio_pago es obligatorio o inválido.")
        if "fecha" in data and not _is_iso_date(data["fecha"]):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")
        if not _valid_optional_strings(data, {
            "moneda", "subcategoria", "medio_pago", "descripcion_original",
        }):
            return self._error(start_response, 400, "campos de texto inválidos.")
        if not _valid_optional_telegram_ids(data, TELEGRAM_ID_FIELDS):
            return self._error(
                start_response, 400,
                "chat_id/telegram_user_id/telegram_message_id deben ser dígitos (con '-' inicial opcional).",
            )
        comprobante = data.get("comprobante")
        if comprobante is not None and not _valid_comprobante_payload(comprobante):
            return self._error(start_response, 400, "comprobante inválido.")
        errores = validaciones.validar_telegram_expense(data)
        if errores:
            return self._error(start_response, 400, "payload de gasto inválido.")
        if not _valid_money(data.get("monto")):
            return self._error(start_response, 400, "monto fuera de rango o con más de dos decimales.")

        cuotas_total = data.get("cuotas_total")
        if cuotas_total is None:
            cuotas_total = 1
        if cuotas_total > MAX_INSTALLMENTS or Decimal(str(data["monto"])) * 100 < cuotas_total:
            return self._error(start_response, 400, "cuotas_total fuera de rango para el monto.")

        gasto = {key: value for key, value in data.items() if key != "comprobante"}
        gasto["confirmado"] = True
        gasto["origen"] = "telegram"

        try:
            resultado = db.insert_gasto_telegram(conn, gasto, cuotas_total, comprobante)
        except db.ComprobanteDuplicadoError:
            return self._error(start_response, 409, "comprobante duplicado: ya fue registrado.")
        except OverflowError:
            return self._error(start_response, 400, "monto fuera de rango.")
        except (ValueError, sqlite3.IntegrityError):
            return self._error(start_response, 409, "no se pudo crear el gasto.")

        gasto_ids = resultado["gasto_ids"]
        creados = [row for row in db.get_gastos(conn) if row["id"] in gasto_ids]
        avisos_nuevos = self._avisos_credito_por_alta_o_baja(conn, gasto.get("medio_pago"), creados)

        respuesta = {"expenses": [_public_expense(row) for row in creados], "avisos_credito_nuevos": avisos_nuevos}
        if resultado["comprobante_id"] is not None:
            respuesta["comprobante"] = self._comprobante_por_id(conn, resultado["comprobante_id"])
        return self._json(start_response, 201, respuesta)

    def create_income_telegram(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), ALLOWED_INCOME_TELEGRAM_FIELDS)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")
        if data.get("confirmado") is not True:
            return self._error(start_response, 400, "confirmado=true es obligatorio.")
        if not _is_iso_date(data.get("fecha")):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")
        if "fecha" in data and not _is_iso_date(data["fecha"]):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")
        if not _valid_optional_strings(data, {"moneda", "descripcion_original"}):
            return self._error(start_response, 400, "campos de texto inválidos.")
        if not _valid_optional_telegram_ids(data, TELEGRAM_ID_FIELDS):
            return self._error(
                start_response, 400,
                "chat_id/telegram_user_id/telegram_message_id deben ser dígitos (con '-' inicial opcional).",
            )
        comprobante = data.get("comprobante")
        if comprobante is not None and not _valid_comprobante_payload(comprobante):
            return self._error(start_response, 400, "comprobante inválido.")
        errores = validaciones.validar_telegram_ingreso(data)
        if errores:
            return self._error(start_response, 400, "payload de ingreso inválido.")
        if not _valid_money(data.get("monto")):
            return self._error(start_response, 400, "monto fuera de rango o con más de dos decimales.")

        ingreso = {key: value for key, value in data.items() if key != "comprobante"}
        ingreso["confirmado"] = True
        ingreso["origen"] = "telegram"

        try:
            resultado = db.insert_ingreso_telegram(conn, ingreso, comprobante)
        except db.ComprobanteDuplicadoError:
            return self._error(start_response, 409, "comprobante duplicado: ya fue registrado.")
        except OverflowError:
            return self._error(start_response, 400, "monto fuera de rango.")
        except (ValueError, sqlite3.IntegrityError):
            return self._error(start_response, 409, "no se pudo crear el ingreso.")

        creado = next(row for row in db.get_ingresos(conn) if row["id"] == resultado["ingreso_id"])
        respuesta = {"income": creado}
        if resultado["comprobante_id"] is not None:
            respuesta["comprobante"] = self._comprobante_por_id(conn, resultado["comprobante_id"])
        return self._json(start_response, 201, respuesta)

    @staticmethod
    def _comprobante_por_id(conn, comprobante_id):
        fila = conn.execute(
            "SELECT * FROM comprobantes_telegram WHERE id = ?", (comprobante_id,)
        ).fetchone()
        return dict(fila)

    def comprobantes_dedupe(self, ctx, conn, start_response):
        unknown = self._unknown_fields(
            ctx.query.keys(), {"hash", "monto", "fecha", "comercio", "nro_operacion"},
        )
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        hash_archivo = ctx.query_param("hash")
        if (
            not isinstance(hash_archivo, str)
            or not hash_archivo.strip()
            or len(hash_archivo) > MAX_COMPROBANTE_HASH_LENGTH
        ):
            return self._error(start_response, 400, "hash es obligatorio.")

        monto_raw = ctx.query_param("monto")
        monto = None
        if monto_raw is not None:
            try:
                monto = float(monto_raw)
            except ValueError:
                return self._error(start_response, 400, "monto debe ser numérico.")
            if not math.isfinite(monto):
                return self._error(start_response, 400, "monto debe ser numérico.")

        fecha = ctx.query_param("fecha")
        if fecha is not None and not _is_iso_date(fecha):
            return self._error(start_response, 400, "fecha debe ser 'YYYY-MM-DD' válida.")

        comercio = ctx.query_param("comercio")

        nro_operacion = ctx.query_param("nro_operacion")
        if nro_operacion is not None and not _NRO_OPERACION_RE.match(nro_operacion):
            return self._error(start_response, 400, "nro_operacion debe ser numérico.")

        resultado = db.buscar_comprobante_dedupe(
            conn, hash_archivo, monto=monto, fecha=fecha, comercio=comercio,
            nro_operacion=nro_operacion,
        )
        return self._json(start_response, 200, resultado)

    def avisos_credito_pendientes_handler(self, ctx, conn, start_response):
        unknown = self._unknown_fields(ctx.query.keys(), set())
        if unknown:
            return self._error(start_response, 400, "parámetros de query desconocidos.")
        return self._json(
            start_response, 200, {"avisos_credito": db.avisos_credito_pendientes(conn)}
        )

    def avisos_credito_marcar_enviados_handler(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        unknown = self._unknown_fields(data.keys(), {"items"})
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")

        items = data.get("items")
        if not isinstance(items, list) or not items:
            return self._error(start_response, 400, "items debe ser una lista no vacía.")
        for item in items:
            if not isinstance(item, dict) or set(item) != {"mes", "umbral"}:
                return self._error(
                    start_response, 400, "cada item debe tener exactamente 'mes' y 'umbral'.",
                )
            if not _is_iso_month(item["mes"]):
                return self._error(start_response, 400, "mes debe ser 'YYYY-MM' válido.")
            umbral = item["umbral"]
            if isinstance(umbral, bool) or not isinstance(umbral, int) or umbral < 0:
                return self._error(start_response, 400, "umbral debe ser un entero >= 0.")

        actualizados = db.marcar_avisos_credito_enviados(conn, items)
        return self._json(start_response, 200, {"actualizados": actualizados})

    # --- Telegram (brief S2/S3, T3): borrador conversacional -------------
    #
    # Expone `db.get_estado`/`set_estado`/`clear_estado` (ya usadas por el
    # borrador independiente por `(chat_id, usuario)`, ver T1) para que el
    # CLI determinista (`telegram_ingesta.py`) pueda leer/escribir/borrar un
    # borrador pendiente sin importar `db.py` directo -- misma auth
    # `X-Internal-Proxy-Secret`, misma ruta interna no proxyeada por Vercel.
    # `chat`/`usuario` son identificadores de dominio arbitrarios (no se
    # valida formato de dígitos como en `TELEGRAM_ID_FIELDS`): el esquema ya
    # acepta cualquier string no vacío para `telegram_chat_id` (ver
    # fixtures de `tests/test_telegram_api.py`, p.ej. `'chat-9'`).

    def get_telegram_borrador(self, ctx, conn, start_response):
        chat = ctx.query_param("chat")
        if not isinstance(chat, str) or not chat.strip():
            return self._error(start_response, 400, "chat es obligatorio.")
        usuario = ctx.query_param("usuario") or None
        estado = db.get_estado(conn, chat, usuario=usuario)
        return self._json(start_response, 200, {"borrador": _public_telegram_draft(estado)})

    def set_telegram_borrador(self, ctx, conn, start_response):
        chat = ctx.query_param("chat")
        if not isinstance(chat, str) or not chat.strip():
            return self._error(start_response, 400, "chat es obligatorio.")
        usuario = ctx.query_param("usuario") or None

        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        allowed = {"estado", "campo_pendiente", "payload_parcial", "mensaje_original", "intent_detectado"}
        unknown = self._unknown_fields(data.keys(), allowed)
        if unknown:
            return self._error(start_response, 400, "campos desconocidos.")

        estado = data.get("estado")
        if not isinstance(estado, str) or not estado.strip():
            return self._error(start_response, 400, "estado es obligatorio.")
        campo_pendiente = data.get("campo_pendiente")
        if campo_pendiente is not None and not isinstance(campo_pendiente, str):
            return self._error(start_response, 400, "campo_pendiente debe ser texto.")
        payload_parcial = data.get("payload_parcial")
        if payload_parcial is not None and not isinstance(payload_parcial, dict):
            return self._error(start_response, 400, "payload_parcial debe ser un objeto.")
        if isinstance(payload_parcial, dict):
            payload_parcial = _public_telegram_draft({"payload_parcial": payload_parcial})["payload_parcial"]
        if campo_pendiente in ("tarjeta", "tarjeta_id", "banco"):
            campo_pendiente = None
        mensaje_original = data.get("mensaje_original")
        if mensaje_original is not None and not isinstance(mensaje_original, str):
            return self._error(start_response, 400, "mensaje_original debe ser texto.")
        intent_detectado = data.get("intent_detectado", "gasto")
        if not isinstance(intent_detectado, str) or not intent_detectado.strip():
            return self._error(start_response, 400, "intent_detectado debe ser texto no vacío.")

        db.set_estado(
            conn, chat, estado=estado, campo_pendiente=campo_pendiente,
            payload_parcial=payload_parcial, mensaje_original=mensaje_original,
            usuario=usuario, intent_detectado=intent_detectado,
        )
        nuevo = db.get_estado(conn, chat, usuario=usuario)
        return self._json(start_response, 200, {"borrador": _public_telegram_draft(nuevo)})

    def clear_telegram_borrador(self, ctx, conn, start_response):
        chat = ctx.query_param("chat")
        if not isinstance(chat, str) or not chat.strip():
            return self._error(start_response, 400, "chat es obligatorio.")
        usuario = ctx.query_param("usuario") or None
        db.clear_estado(conn, chat, usuario=usuario)
        return self._json(start_response, 200, {"cleared": True})


    # --- supermercado F4 --------------------------------------------------

    def supermercado_list(self, ctx, conn, start_response):
        conn.execute("BEGIN")
        try:
            cats = supermercado.categories(conn)
            rows = supermercado.products(conn, cats)
            result = {"categorias": cats, "productos": rows, "resumen": supermercado.summary(rows, cats)}
        finally:
            conn.rollback()
        return self._json(start_response, 200, result)

    def supermercado_pdf(self, ctx, conn, start_response):
        conn.execute("BEGIN")
        try:
            rows = supermercado.products(conn)
        finally:
            conn.rollback()
        if not any(row["a_comprar"] > 0 for row in rows):
            return self._error(start_response, 409, "No falta nada")
        try:
            from supermercado_pdf import build_pdf
            body = build_pdf(rows)
        except ImportError:
            return self._error(start_response, 500, "falta la dependencia PDF del servidor")
        start_response("200 OK", [("Content-Type", "application/pdf"),
                                   ("Content-Disposition", 'attachment; filename="lista-supermercado.pdf"'),
                                   ("Content-Length", str(len(body))), ("Cache-Control", "no-store")])
        return [body]

    def supermercado_history(self, ctx, conn, start_response):
        raw_cursor = ctx.query_param("cursor")
        if raw_cursor is not None and (not raw_cursor.isascii() or not raw_cursor.isdecimal() or
                                       len(raw_cursor) > 19 or not 1 <= int(raw_cursor) <= MAX_SQLITE_ID):
            return self._error(start_response, 400, "cursor inválido")
        try:
            page = supermercado.history(conn, int(ctx.path_params["id"]), int(raw_cursor) if raw_cursor else None)
        except LookupError:
            return self._error(start_response, 404, "producto inexistente")
        except ValueError:
            return self._error(start_response, 400, "cursor inválido")
        return self._json(start_response, 200, page)

    def _supermercado_write(self, ctx, conn, start_response, operation, allowed, required=()):
        data = {}
        if ctx.method != "DELETE" or operation == "product_delete":
            data, err = self._parse_json(ctx, start_response)
            if err is not None:
                return err
            if set(data) - allowed or not set(required).issubset(data) or not data:
                return self._error(start_response, 400, "campos inválidos o faltantes")
        if operation in {"product_update", "stock_update", "product_delete"}:
            version = data.get("expected_version")
            if isinstance(version, bool) or not isinstance(version, int) or version < 1 or version > MAX_SQLITE_ID:
                return self._error(start_response, 400, "expected_version inválida o faltante")
        if operation == "product_update" and set(data) == {"expected_version"}:
            return self._error(start_response, 400, "indicá al menos un campo para editar")
        row_id = int(ctx.path_params["id"]) if "id" in ctx.path_params else None
        try:
            if operation == "category_create":
                row = supermercado.category_create(conn, data)
            elif operation == "category_update":
                row = supermercado.category_update(conn, row_id, data)
            elif operation == "category_delete":
                supermercado.category_delete(conn, row_id)
                row = None
            elif operation == "product_create":
                row = supermercado.product_create(conn, data)
            elif operation == "product_update":
                row = supermercado.product_update(conn, row_id, data)
            elif operation == "stock_update":
                row = supermercado.product_update(conn, row_id, data, stock_only=True)
            else:
                row = supermercado.product_delete(conn, row_id, data["expected_version"])
        except supermercado.VersionConflict as exc:
            return self._error(start_response, 409, str(exc))
        except supermercado.CapacityExceeded as exc:
            return self._error(start_response, 409, str(exc))
        except (ValueError, KeyError):
            return self._error(start_response, 400, "datos de supermercado inválidos")
        except LookupError:
            return self._error(start_response, 404, "registro inexistente")
        except sqlite3.IntegrityError:
            return self._error(start_response, 409, "categoría duplicada o referencia inválida")
        return self._json(start_response, 201 if operation.endswith("create") else 200,
                          {"registro": row, "deleted": True} if operation == "product_delete" else
                          {"registro": row} if row is not None else {"deleted": True})

    def supermercado_category_create(self, ctx, conn, start_response):
        return self._supermercado_write(ctx, conn, start_response, "category_create", {"nombre", "orden"}, {"nombre", "orden"})

    def supermercado_category_update(self, ctx, conn, start_response):
        return self._supermercado_write(ctx, conn, start_response, "category_update", {"nombre", "orden"})

    def supermercado_category_delete(self, ctx, conn, start_response):
        return self._supermercado_write(ctx, conn, start_response, "category_delete", set())

    def supermercado_product_create(self, ctx, conn, start_response):
        fields = {"categoria_id", "producto", "unidad", "stock_deseado", "stock_actual"}
        return self._supermercado_write(ctx, conn, start_response, "product_create", fields, fields - {"categoria_id"})

    def supermercado_product_update(self, ctx, conn, start_response):
        return self._supermercado_write(ctx, conn, start_response, "product_update", {"categoria_id", "producto", "unidad", "stock_deseado", "stock_actual", "expected_version"}, {"expected_version"})

    def supermercado_stock_update(self, ctx, conn, start_response):
        return self._supermercado_write(ctx, conn, start_response, "stock_update", {"stock_actual", "expected_version"}, {"stock_actual", "expected_version"})

    def supermercado_purchase(self, ctx, conn, start_response):
        data, err = self._parse_json(ctx, start_response)
        if err is not None:
            return err
        try:
            result = supermercado.purchase_batch(conn, data)
        except (ValueError, KeyError, TypeError):
            return self._error(start_response, 400, "compra inválida")
        return self._json(start_response, 200 if result["repetido"] else 201, result)

    def supermercado_product_delete(self, ctx, conn, start_response):
        return self._supermercado_write(ctx, conn, start_response, "product_delete", {"expected_version"}, {"expected_version"})

def create_app(db_path, internal_secret):
    """Fábrica única de la app. Falla cerrado si falta cualquiera de los dos
    parámetros explícitos — nunca usa `db.DEFAULT_DB_PATH` ni un secreto
    implícito."""
    if not isinstance(db_path, str) or not db_path.strip():
        raise ValueError("db_path es obligatorio y debe ser un string no vacío (sin default).")
    if not isinstance(internal_secret, str) or not internal_secret.strip():
        raise ValueError("internal_secret es obligatorio y debe ser un string no vacío (sin default).")
    return _App(db_path, internal_secret)


def _parse_cli_args(argv):
    parser = argparse.ArgumentParser(
        description=(
            "Servidor HTTP local (solo 127.0.0.1) de la API candidata LIFE. "
            "Sin despliegue, sin escucha pública, sin defaults de datos reales."
        ),
    )
    parser.add_argument("--port", type=int, required=True, help="Puerto explícito en 127.0.0.1.")
    parser.add_argument(
        "--db-path", required=True,
        help="Ruta explícita al archivo SQLite, o ':memory:' para una base efímera de un solo proceso.",
    )
    secret_group = parser.add_mutually_exclusive_group(required=True)
    secret_group.add_argument(
        "--secret",
        help="Valor explícito del secreto interno. Queda visible en la lista de procesos; preferir --secret-file.",
    )
    secret_group.add_argument(
        "--secret-file",
        help="Ruta a un archivo cuyo contenido (sin salto de línea final) es el secreto interno.",
    )
    return parser.parse_args(argv)


def main(argv=None):
    args = _parse_cli_args(sys.argv[1:] if argv is None else argv)
    if args.secret_file:
        with open(args.secret_file, "r", encoding="utf-8") as fh:
            secret = fh.read().strip()
    else:
        secret = args.secret

    app = create_app(args.db_path, secret)
    httpd = make_server(HOST, args.port, app)
    print(f"API candidata LIFE escuchando en http://{HOST}:{args.port} (solo localhost).", file=sys.stderr)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()

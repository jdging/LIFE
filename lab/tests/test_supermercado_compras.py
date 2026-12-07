"""Compra en lote del súper y bootstrap del esquema (datos sintéticos, SQLite temporal)."""
import io
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

import db
import supermercado
from api import create_app

SECRET = "synthetic-test-secret"


class CompraLoteTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get("TMPDIR"))
        self.path = str(Path(self.tmp.name) / "synthetic.sqlite")
        self.app = create_app(self.path, SECRET)

    def tearDown(self):
        self.app.close()
        self.tmp.cleanup()

    def request(self, method, path, payload=None, raw=None):
        body = raw if raw is not None else (json.dumps(payload).encode() if payload is not None else b"")
        environ = {"REQUEST_METHOD": method, "PATH_INFO": path, "CONTENT_LENGTH": str(len(body)),
                   "CONTENT_TYPE": "application/json" if body else "", "QUERY_STRING": "",
                   "wsgi.input": io.BytesIO(body), "HTTP_X_INTERNAL_PROXY_SECRET": SECRET}
        response = {}

        def start(status, headers):
            response["status"] = int(status.split()[0])
            response["headers"] = dict(headers)
        response["body"] = b"".join(self.app(environ, start))
        if response["headers"]["Content-Type"].startswith("application/json"):
            response["json"] = json.loads(response["body"])
        return response

    def create(self, producto, desired, current, unidad="u"):
        result = self.request("POST", "/api/supermercado/productos", {
            "producto": producto, "unidad": unidad, "categoria_id": None,
            "stock_deseado": desired, "stock_actual": current})
        self.assertEqual(result["status"], 201, result)
        return result["json"]["registro"]

    def stock(self):
        rows = self.request("GET", "/api/supermercado")["json"]["productos"]
        return {row["producto"]: row for row in rows}

    def test_completar_y_sumar_en_un_lote_con_auditoria(self):
        yerba = self.create("Yerba", 2, 0, "kg")
        leche = self.create("Leche", 4, 1, "L")
        harina = self.create("Harina de almendras", 1, 0.2, "kg")
        result = self.request("POST", "/api/supermercado/compras", {"lote_id": "lote-0001", "items": [
            {"id": yerba["id"]}, {"id": leche["id"], "cantidad": 6}, {"id": harina["id"], "cantidad": 0.5}]})
        self.assertEqual(result["status"], 201, result)
        estados = {row["id"]: row for row in result["json"]["resultados"]}
        self.assertEqual(estados[yerba["id"]]["despues"], 2)
        self.assertEqual(estados[leche["id"]]["despues"], 7)
        self.assertAlmostEqual(estados[harina["id"]]["despues"], 0.7)
        stock = self.stock()
        self.assertEqual((stock["Yerba"]["stock_actual"], stock["Yerba"]["version"]), (2, 2))
        self.assertEqual(stock["Leche"]["stock_actual"], 7)
        self.assertEqual(stock["Harina de almendras"]["stock_actual"], 0.7)
        history = self.request("GET", f'/api/supermercado/productos/{yerba["id"]}/historial')["json"]["historial"]
        self.assertEqual([row["operacion"] for row in history], ["compra", "alta"])
        self.assertEqual(history[0]["antes"]["stock_actual"], "0")
        self.assertEqual(history[0]["despues"]["stock_actual"], "2")

    def test_reintento_del_mismo_lote_no_suma_dos_veces(self):
        leche = self.create("Leche", 4, 1, "L")
        payload = {"lote_id": "lote-reintento", "items": [{"id": leche["id"], "cantidad": 2}]}
        first = self.request("POST", "/api/supermercado/compras", payload)
        second = self.request("POST", "/api/supermercado/compras", payload)
        self.assertEqual((first["status"], second["status"]), (201, 200))
        self.assertTrue(second["json"]["repetido"])
        self.assertEqual(second["json"]["resultados"], first["json"]["resultados"])
        self.assertEqual(self.stock()["Leche"]["stock_actual"], 3)

    def test_dos_celulares_completan_el_mismo_producto_sin_conflicto(self):
        arroz = self.create("Arroz", 3, 0)
        first = self.request("POST", "/api/supermercado/compras", {"lote_id": "celu-juan-1", "items": [{"id": arroz["id"]}]})
        second = self.request("POST", "/api/supermercado/compras", {"lote_id": "celu-pinki-1", "items": [{"id": arroz["id"]}]})
        self.assertEqual(first["json"]["resultados"][0]["estado"], "actualizado")
        self.assertEqual(second["status"], 201)
        self.assertEqual(second["json"]["resultados"][0]["estado"], "sin_cambios")
        self.assertEqual(self.stock()["Arroz"]["stock_actual"], 3)
        self.assertEqual(self.stock()["Arroz"]["version"], 2)

    def test_producto_dado_de_baja_se_omite_sin_abortar_el_lote(self):
        sal = self.create("Sal", 1, 0)
        aceite = self.create("Aceite", 2, 0, "L")
        self.assertEqual(self.request("DELETE", f'/api/supermercado/productos/{sal["id"]}', {"expected_version": 1})["status"], 200)
        result = self.request("POST", "/api/supermercado/compras", {"lote_id": "lote-baja-1", "items": [
            {"id": sal["id"]}, {"id": aceite["id"]}, {"id": 999}]})
        self.assertEqual(result["status"], 201)
        self.assertEqual([row["estado"] for row in result["json"]["resultados"]], ["omitido", "actualizado", "omitido"])
        self.assertEqual(self.stock()["Aceite"]["stock_actual"], 2)

    def test_lote_invalido_no_escribe_nada(self):
        leche = self.create("Leche", 4, 1, "L")
        invalid = [
            {"lote_id": "corto", "items": [{"id": leche["id"]}]},
            {"lote_id": "lote con espacios", "items": [{"id": leche["id"]}]},
            {"lote_id": "lote-vacio-1", "items": []},
            {"lote_id": "lote-duplic-1", "items": [{"id": leche["id"]}, {"id": leche["id"]}]},
            {"lote_id": "lote-negat-1", "items": [{"id": leche["id"], "cantidad": -1}]},
            {"lote_id": "lote-cero-01", "items": [{"id": leche["id"], "cantidad": 0}]},
            {"lote_id": "lote-texto-1", "items": [{"id": leche["id"], "cantidad": "2"}]},
            {"lote_id": "lote-extra-1", "items": [{"id": leche["id"], "stock_actual": 9}]},
            {"lote_id": "lote-bool-01", "items": [{"id": True}]},
            {"lote_id": "lote-campo-1", "items": [{"id": leche["id"]}], "expected_version": 1},
            {"lote_id": "lote-mucho-1", "items": [{"id": i} for i in range(1, 202)]},
            {"lote_id": "lote-tope-01", "items": [{"id": leche["id"], "cantidad": 1000000000}]},
        ]
        for payload in invalid:
            with self.subTest(payload=str(payload)[:60]):
                self.assertEqual(self.request("POST", "/api/supermercado/compras", payload)["status"], 400)
        self.assertEqual(self.request("POST", "/api/supermercado/compras", raw=b"[1]")["status"], 400)
        self.assertEqual(self.stock()["Leche"]["stock_actual"], 1)
        self.assertEqual(self.stock()["Leche"]["version"], 1)
        with sqlite3.connect(self.path) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM supermercado_lotes").fetchone()[0], 0)

    def test_metodos_no_permitidos(self):
        self.assertIn(self.request("GET", "/api/supermercado/compras")["status"], {404, 405})


class SchemaBootstrapTest(unittest.TestCase):
    """El bootstrap adoptado del backend desplegado (savepoint + validación)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get("TMPDIR"))
        self.path = str(Path(self.tmp.name) / "synthetic.sqlite")

    def tearDown(self):
        self.tmp.cleanup()

    def test_agrega_tabla_de_lotes_a_una_base_existente_sin_tocar_datos(self):
        conn = sqlite3.connect(self.path)
        conn.row_factory = sqlite3.Row
        # Base con el esquema F4 previo (sin supermercado_lotes) y un producto real.
        for statement in supermercado.SCHEMA_STATEMENTS[:-1]:
            conn.execute(statement)
        conn.execute("INSERT INTO supermercado_productos(producto,unidad,stock_deseado,stock_actual) VALUES ('Yerba','kg','2','1')")
        conn.commit()
        supermercado.init_schema(conn)
        supermercado.init_schema(conn)
        names = {row[0] for row in conn.execute("SELECT name FROM sqlite_master")}
        self.assertIn("supermercado_lotes", names)
        self.assertEqual(conn.execute("SELECT producto, stock_actual, version FROM supermercado_productos").fetchone()[:], ("Yerba", "1", 1))
        conn.close()

    def test_bootstrap_dentro_de_una_transaccion_usa_savepoint(self):
        conn = sqlite3.connect(self.path)
        conn.execute("CREATE TABLE ajena (x INTEGER)")
        conn.commit()
        conn.execute("INSERT INTO ajena VALUES (1)")
        self.assertTrue(conn.in_transaction)
        supermercado.init_schema(conn)
        self.assertTrue(conn.in_transaction, "no debe cerrar la transacción del llamador")
        conn.rollback()
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM ajena").fetchone()[0], 0)
        conn.close()

    def test_init_db_completo_es_idempotente(self):
        with db.get_connection(self.path) as conn:
            db.init_db(conn)
            db.init_db(conn)
            names = {row[0] for row in conn.execute("SELECT name FROM sqlite_master")}
        self.assertTrue(set(supermercado.SCHEMA_NAMES) <= names)


if __name__ == "__main__":
    unittest.main()

"""Arranque de mes con pagadores (pedido Juan 2026-12-04): quién pagó cada
fijo, transferencia neta con deuda incluida y cierre del mes.

Datos SINTÉTICOS salvo el caso de diciembre 2026, que usa los montos reales
que Juan validó (alquiler + seguro JD, expensas Pinki, deuda Pinki → JD).
"""
import json
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import db  # noqa: E402
from tests.test_api import WsgiApiTestCase  # noqa: E402


class TransferenciaPuraTest(unittest.TestCase):
    def test_diciembre_real(self):
        lineas = [
            {"total": 1460140, "jd": 1002753, "pinki": 457387, "pagador": "JD"},
            {"total": 72644, "jd": 49888, "pinki": 22756, "pagador": "Pinki"},
            {"total": 21335, "jd": 14652, "pinki": 6683, "pagador": "JD"},
        ]
        self.assertEqual(db.calcular_transferencia_arranque(lineas, ("Pinki", 381882)), ("Pinki", 796064))
        self.assertEqual(db.calcular_transferencia_arranque(lineas, (None, 0)), ("Pinki", 414182))
        # Pinki paga alquiler + expensas, JD el seguro: se da vuelta.
        otra = [dict(l, pagador=p) for l, p in zip(lineas, ("Pinki", "Pinki", "JD"))]
        self.assertEqual(db.calcular_transferencia_arranque(otra, ("Pinki", 381882)), ("JD", 664076))

    def test_a_mano_y_deuda_de_jd(self):
        lineas = [{"total": 100, "jd": 50, "pinki": 50, "pagador": "JD"}]
        self.assertEqual(db.calcular_transferencia_arranque(lineas, ("JD", 50)), (None, 0))
        self.assertEqual(db.calcular_transferencia_arranque(lineas, ("JD", 80)), ("JD", 30))


class ArranqueApiTest(WsgiApiTestCase):
    def setUp(self):
        super().setUp()
        self.alquiler = self.request("POST", "/api/fixed", self.fixed(
            nombre="Alquiler", monto_estimado=1000, medio_pago="Transferencia", vigente_desde="2026-01-01"))[1]["fixed"]
        self.expensas = self.request("POST", "/api/fixed", self.fixed(
            nombre="Expensas", monto_estimado=100, medio_pago="Transferencia", vigente_desde="2026-01-01"))[1]["fixed"]
        # Sin sueldos: reparto 50/50. JD paga 100 → Pinki le debe 50.
        self.gasto_id = self.request("POST", "/api/expenses", self.expense(
            fecha="2026-12-05", monto=100, pagado_por="JD"))[1]["expenses"][0]["id"]

    def gid(self, fijo):
        return fijo.get("fijo_grupo_id") or fijo["id"]

    def snapshot(self, alquiler="JD", expensas="Pinki"):
        return {"lines": [
            {"id": self.gid(self.alquiler), "nombre": "Alquiler", "total": 1000, "jd": 500, "pinki": 500, "pagador": alquiler},
            {"id": self.gid(self.expensas), "nombre": "Expensas", "total": 100, "jd": 50, "pinki": 50, "pagador": expensas},
        ]}

    def put_pagos(self, pagos, mes="2026-12"):
        return self.request("PUT", "/api/arranque/pagos", {"mes": mes, "pagos": {str(k): v for k, v in pagos.items()}})

    def cerrar(self, **overrides):
        body = {
            "mes": "2026-12", "deuda": {"deudor": "Pinki", "monto": 50},
            "transferencia": {"deudor": "Pinki", "monto": 500}, "snapshot": self.snapshot(),
        }
        body.update(overrides)
        return self.request("POST", "/api/arranque/cierre", body)

    def test_get_vacio_y_validaciones(self):
        status, body, _ = self.request("GET", "/api/arranque?mes=2026-12")
        self.assertEqual(status, 200)
        self.assertEqual(body, {"mes": "2026-12", "pagos": {}, "pagos_mes_anterior": {}, "cierre": None})
        for path in ("/api/arranque", "/api/arranque?mes=2026-13", "/api/arranque?mes=2026-12&x=1"):
            self.assertEqual(self.request("GET", path)[0], 400, path)

    def test_put_guarda_borra_y_copia_mes_anterior(self):
        a, e = self.gid(self.alquiler), self.gid(self.expensas)
        status, body, _ = self.put_pagos({a: "JD", e: "Pinki"}, mes="2026-11")
        self.assertEqual(status, 200, body)
        self.assertEqual(body["pagos"], {str(a): "JD", str(e): "Pinki"})
        status, body, _ = self.request("GET", "/api/arranque?mes=2026-12")
        self.assertEqual(body["pagos"], {})
        self.assertEqual(body["pagos_mes_anterior"], {str(a): "JD", str(e): "Pinki"})
        status, body, _ = self.put_pagos({a: "Pinki"})
        self.assertEqual(body["pagos"], {str(a): "Pinki"})
        status, body, _ = self.put_pagos({a: None})
        self.assertEqual((status, body["pagos"]), (200, {}))
        # Auditado.
        conn = sqlite3.connect(self.db_path)
        n = conn.execute("SELECT COUNT(*) FROM auditoria WHERE tabla = 'arranque_pagos'").fetchone()[0]
        conn.close()
        self.assertEqual(n, 4)

    def test_put_rechaza_basura(self):
        a = self.gid(self.alquiler)
        for body in (
            {"mes": "2026-12", "pagos": {str(a): "Comun"}},
            {"mes": "2026-12", "pagos": {"0": "JD"}},
            {"mes": "2026-12", "pagos": {"abc": "JD"}},
            {"mes": "2026-12", "pagos": {}},
            {"mes": "2026-12", "pagos": [a]},
            {"mes": "2026-13", "pagos": {str(a): "JD"}},
            {"mes": "2026-12", "pagos": {str(a): "JD"}, "x": 1},
            {"mes": "2026-12", "pagos": {"999999": "JD"}},
        ):
            self.assertEqual(self.request("PUT", "/api/arranque/pagos", body)[0], 400, body)
        # Todo o nada: un fijo inexistente no deja guardado el válido.
        self.assertEqual(self.put_pagos({a: "JD", 999999: "JD"})[0], 400)
        self.assertEqual(self.request("GET", "/api/arranque?mes=2026-12")[1]["pagos"], {})

    def test_cerrar_salda_deuda_guarda_foto_y_bloquea(self):
        self.put_pagos({self.gid(self.alquiler): "JD", self.gid(self.expensas): "Pinki"})
        status, body, _ = self.cerrar()
        self.assertEqual(status, 201, body)
        cierre = body["cierre"]
        self.assertEqual((cierre["deudor"], cierre["monto"]), ("Pinki", 500))
        self.assertEqual((cierre["deuda_deudor"], cierre["deuda_monto"]), ("Pinki", 50))
        self.assertEqual(cierre["gastos_saldados"], 1)
        self.assertEqual(cierre["snapshot"]["lines"][0]["nombre"], "Alquiler")
        gastos = {row["id"]: row for row in self.request("GET", "/api/expenses")[1]["expenses"]}
        self.assertIsNotNone(gastos[self.gasto_id]["saldado"])
        summary = self.request("GET", "/api/summary?month=2026-12")[1]
        self.assertEqual(summary["debt_pending_through_month"]["monto"], 0)
        self.assertEqual(summary["expenses_total"], 100.0, "cerrar no crea gastos")
        self.assertEqual(summary["debt_carryovers_pending"], [], "sin arrastre: la transferencia cubre todo")
        # Regenerar: la foto conserva la deuda aunque ya esté saldada.
        status, body, _ = self.request("GET", "/api/arranque?mes=2026-12")
        self.assertEqual(body["cierre"]["deuda_monto"], 50)
        # Mes cerrado: ni pagadores ni segundo cierre.
        self.assertEqual(self.put_pagos({self.gid(self.alquiler): "Pinki"})[0], 409)
        self.assertEqual(self.cerrar()[0], 409)

    def test_cerrar_sin_deuda(self):
        self.request("POST", f"/api/expenses/{self.gasto_id}/saldar")
        self.put_pagos({self.gid(self.alquiler): "JD", self.gid(self.expensas): "Pinki"})
        status, body, _ = self.cerrar(deuda={"deudor": None, "monto": 0}, transferencia={"deudor": "Pinki", "monto": 450})
        self.assertEqual(status, 201, body)
        self.assertEqual(body["cierre"]["gastos_saldados"], 0)

    def test_cerrar_409_no_escribe_nada(self):
        a, e = self.gid(self.alquiler), self.gid(self.expensas)
        self.put_pagos({a: "JD", e: "Pinki"})
        casos = [
            {"deuda": {"deudor": "Pinki", "monto": 49}},                  # deuda distinta
            {"transferencia": {"deudor": "Pinki", "monto": 499}},          # cuenta mal
            {"snapshot": self.snapshot(expensas="JD"),                    # otro celular cambió
             "transferencia": {"deudor": "Pinki", "monto": 1050}},
        ]
        for caso in casos:
            status, body, _ = self.cerrar(**caso)
            self.assertEqual(status, 409, (caso, body))
        gastos = {row["id"]: row for row in self.request("GET", "/api/expenses")[1]["expenses"]}
        self.assertIsNone(gastos[self.gasto_id]["saldado"])
        self.assertIsNone(self.request("GET", "/api/arranque?mes=2026-12")[1]["cierre"])

    def test_cerrar_400(self):
        self.put_pagos({self.gid(self.alquiler): "JD"})
        malos = [
            {"snapshot": {"lines": []}},
            {"snapshot": self.snapshot(expensas=None)},                     # falta un pagador
            {"snapshot": {"lines": [{"id": 1, "total": 10, "jd": 6, "pinki": 5, "pagador": "JD"}]}},
            {"snapshot": {"lines": [{"id": 1, "total": 10.5, "jd": 5, "pinki": 5.5, "pagador": "JD"}]}},
            {"deuda": {"deudor": "Pinki", "monto": 0}},
            {"deuda": {"deudor": None, "monto": 5}},
            {"transferencia": {"deudor": "X", "monto": 5}},
            {"transferencia": {"deudor": "JD", "monto": 1.5}},
            {"x": 1},
        ]
        for caso in malos:
            self.assertEqual(self.cerrar(**caso)[0], 400, caso)

    def test_cierre_y_pagos_no_tocan_gastos(self):
        self.put_pagos({self.gid(self.alquiler): "JD", self.gid(self.expensas): "Pinki"})
        antes = self.request("GET", "/api/summary?month=2026-12")[1]["expenses_total"]
        self.cerrar()
        conn = sqlite3.connect(self.db_path)
        n = conn.execute("SELECT COUNT(*) FROM gastos").fetchone()[0]
        snap = json.loads(conn.execute("SELECT snapshot_json FROM arranque_cierres").fetchone()[0])
        conn.close()
        self.assertEqual(n, 1)
        self.assertEqual(snap["lines"][1]["pagador"], "Pinki")
        self.assertEqual(self.request("GET", "/api/summary?month=2026-12")[1]["expenses_total"], antes)


if __name__ == "__main__":
    unittest.main()

"""Pagos parciales y deudas en US$ (pedido Juan 2026-12-31)."""
import sys
import unittest
import uuid
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import db  # noqa: E402
import dolar  # noqa: E402
from tests.test_api import WsgiApiTestCase  # noqa: E402


class PagosTest(WsgiApiTestCase):
    def setUp(self):
        super().setUp()
        self.venta = 1655.0
        dolar._ultimo_fallo = 0.0
        for objetivo, valor in ((dolar, {"consultar": mock.Mock(side_effect=lambda: self.venta)}), (dolar, {"VIGENCIA_S": 0})):
            parche = mock.patch.multiple(objetivo, **valor)
            parche.start()
            self.addCleanup(parche.stop)

    # --- ayudas ---
    def deuda(self, monto, moneda="ARS", deudor="Pinki", fecha="2026-04-10", nota="algo"):
        status, body, _ = self.request("POST", "/api/debts", {
            "fecha": fecha, "deudor": deudor, "monto": monto, "nota": nota, "moneda": moneda})
        self.assertEqual(status, 201, body)
        return body["debt"]

    def resumen(self, mes="2026-04"):
        return self.request("GET", f"/api/summary?month={mes}")[1]

    def neto(self, mes="2026-04"):
        d = self.resumen(mes)["debt_pending_through_month"]
        return d["monto"] if d["deudor"] != "JD" else -d["monto"]

    def pago(self, monto, **cambios):
        cambios.setdefault("mes", cambios.get("fecha", "2026-04-20")[:7])
        return {"pago_id": str(uuid.uuid4()), "fecha": "2026-04-20", "pagador": "Pinki", "moneda": "ARS",
                "monto": monto, "aplica_a": None, "simular": True, **cambios}

    def pagar(self, monto, esperado_status=200, **cambios):
        """Revisa y confirma, como el celular."""
        datos = self.pago(monto, **cambios)
        status, body, _ = self.request("POST", "/api/debts/pagos", datos)
        if status == 200:
            vista = body["payment"]
            status, body, _ = self.request("POST", "/api/debts/pagos", {
                **datos, "simular": False,
                "esperado": {"antes": vista["antes"], "dolar": vista["dolar"]["venta"] if vista["dolar"] else None,
                             "partes": vista["partes"]}})
            if status == 200:
                self.assertEqual({k: v for k, v in vista.items()}, body["payment"], "lo confirmado es lo revisado")
        self.assertEqual(status, esperado_status, body)
        return body.get("payment") or body

    # --- pesos ---
    def test_parcial_en_pesos_y_deshacer(self):
        self.request("POST", "/api/expenses", self.expense(monto=66172, tipo_proporcion="custom", proporcion_jd=50, proporcion_pinki=50))
        self.deuda(351273)
        self.assertEqual(self.neto(), 384359)
        r = self.pagar(100000)
        self.assertEqual((r["antes"], r["despues"], self.neto()), (384359, 284359, 284359))
        self.assertEqual(self.resumen()["expenses_total"], 66172, "un pago no es un gasto")
        self.assertEqual(self.request("DELETE", f"/api/debts/pagos/{r['pago_id']}")[0], 200)
        self.assertEqual(self.neto(), 384359)
        self.assertEqual(self.request("DELETE", f"/api/debts/pagos/{r['pago_id']}")[0], 404)

    def test_pago_total_salda_todo_y_tolera_el_redondeo(self):
        self.request("POST", "/api/expenses", self.expense(monto=100.5, tipo_proporcion="custom", proporcion_jd=0, proporcion_pinki=100))
        self.deuda(1000.02)
        r = self.pagar(1101)
        self.assertTrue(r["saldado_todo"])
        self.assertEqual((self.neto(), self.resumen()["debt_carryovers_pending"]), (0, []))
        self.assertIsNotNone(self.request("GET", "/api/expenses")[1]["expenses"][0]["saldado"])
        self.assertEqual(self.request("DELETE", f"/api/debts/pagos/{r['pago_id']}")[0], 409)

    def test_pagar_de_mas_deja_saldo_a_favor(self):
        self.deuda(1000)
        self.assertEqual(self.pagar(1500)["despues"], -500)

    def test_deuda_puntual_se_salda_sola_y_no_admite_de_mas(self):
        tarjeta, otra = self.deuda(351273.38), self.deuda(5000)
        self.assertIn("quedan", self.pagar(351275, 400, aplica_a=tarjeta["id"])["error"])
        self.pagar(100000, aplica_a=tarjeta["id"])
        self.pagar(251273, aplica_a=tarjeta["id"])
        pendientes = self.resumen()["debt_carryovers_pending"]
        self.assertEqual([p["id"] for p in pendientes], [otra["id"]])
        self.assertEqual(self.neto(), 5000)

    def test_quien_paga_debe_ser_el_deudor(self):
        self.pagar(10, 400, aplica_a=self.deuda(100, deudor="JD")["id"])
        self.pagar(10, 409, aplica_a=999)

    # --- dólares ---
    def test_flota_y_el_pago_descuenta_dolares(self):
        notebook = self.deuda(500, "USD")
        self.assertEqual(self.neto(), 827500)
        self.pagar(200000, aplica_a=notebook["id"])
        self.assertAlmostEqual(self.neto(), 627500, delta=1)
        self.venta = 1800.0
        self.assertAlmostEqual(self.neto(), 379.1541 * 1800, delta=1)
        r = self.pagar(682477.38, aplica_a=notebook["id"])
        self.assertTrue(r["saldado_todo"])
        self.venta = 3000.0
        self.assertEqual(self.neto(), 0, "saldada queda congelada")

    def test_a_cuenta_cubre_pesos_y_el_resto_dolares(self):
        self.deuda(100000)
        self.deuda(500, "USD")
        r = self.pagar(300000)
        self.assertEqual([(p["moneda"], p["monto"]) for p in r["partes"]], [("ARS", 100000), ("USD", 120.8459)])
        self.venta = 1800.0
        self.assertAlmostEqual(self.neto(), 379.1541 * 1800, delta=1)
        self.assertEqual(self.request("DELETE", f"/api/debts/pagos/{r['pago_id']}")[0], 200)
        self.assertEqual(self.neto(), 100000 + 900000)

    def test_a_cuenta_menor_que_los_pesos_no_toca_dolares(self):
        self.deuda(100000)
        self.deuda(500, "USD")
        self.assertEqual([p["moneda"] for p in self.pagar(40000)["partes"]], ["ARS"])

    def test_a_cuenta_reparte_en_varias_deudas_usd_y_salda_la_vieja(self):
        vieja, nueva = self.deuda(10, "USD", fecha="2026-04-01"), self.deuda(20, "USD", fecha="2026-04-02")
        r = self.pagar(15, moneda="USD")
        self.assertEqual([(p["aplica_a"], p["debia"], p["monto"]) for p in r["partes"]], [(vieja["id"], 10, 10), (nueva["id"], 20, 5)])
        self.assertEqual({p["id"] for p in self.resumen()["debt_carryovers_pending"]} & {vieja["id"], nueva["id"]}, {nueva["id"]})
        self.assertAlmostEqual(self.neto(), 15 * 1655, delta=0.1)
        self.assertEqual(self.request("DELETE", f"/api/debts/pagos/{r['pago_id']}")[0], 200)
        self.assertEqual(self.neto(), 30 * 1655, "deshacer reabre la que había quedado saldada")

    def test_deshacer_no_rompe_un_pago_que_completo_otro(self):
        d, _ = self.deuda(1000), self.deuda(5000)
        primero, segundo = self.pagar(400, aplica_a=d["id"]), self.pagar(600, aplica_a=d["id"])
        self.assertEqual(self.request("DELETE", f"/api/debts/pagos/{primero['pago_id']}")[0], 409)
        self.assertEqual([p["pago_id"] for p in self.resumen()["debt_payments_undoable"]], [segundo["pago_id"]])
        self.assertEqual(self.request("DELETE", f"/api/debts/pagos/{segundo['pago_id']}")[0], 200)
        self.assertEqual((self.neto(), self.resumen()["debt_payments_undoable"]), (5600, []))
        self.assertEqual(self.request("DELETE", f"/api/debts/pagos/{primero['pago_id']}")[0], 200)
        self.assertEqual(self.neto(), 6000)

    def test_monto_que_no_alcanza_a_descontar_nada_se_rechaza(self):
        d = self.deuda(100, "USD")
        self.pagar(0.05, 400)
        self.pagar(0.05, 400, aplica_a=d["id"])

    def test_sin_partes_en_cero_por_redondeo(self):
        self.deuda(10, "USD", fecha="2026-04-01")
        self.deuda(20, "USD", fecha="2026-04-02")
        self.assertEqual(len(self.pagar(16550.05)["partes"]), 1)

    def test_saldar_todo_con_dolares_y_pagos(self):
        self.deuda(100, "USD")
        self.pagar(100000)
        status, _, _ = self.request("POST", "/api/expenses/saldar-todas?hasta_mes=2026-04&esperado_deudor=Pinki&esperado_monto=65500")
        self.assertEqual((status, self.neto(), self.resumen()["debt_carryovers_pending"]), (200, 0, []))

    def test_base_anterior_migra_sin_cambiar_montos(self):
        import sqlite3
        conn = sqlite3.connect(":memory:")
        conn.row_factory = sqlite3.Row
        db.init_db(conn)
        conn.execute("DROP TABLE deuda_arrastres")
        conn.execute("CREATE TABLE deuda_arrastres (id INTEGER PRIMARY KEY, fecha TEXT, deudor TEXT, acreedor TEXT, "
                     "monto REAL, nota TEXT, saldado TEXT, created_at TEXT)")
        conn.execute("INSERT INTO deuda_arrastres VALUES (1, '2026-04-01', 'Pinki', 'JD', 351273.38, 'x', NULL, 'x')")
        db.init_db(conn)
        db.init_db(conn)
        fila = db.get_arrastres_pendientes(conn, "2026-04")[0]
        self.assertEqual((fila["monto"], fila["moneda"], fila["tipo"]), (351273.38, "ARS", "deuda"))

    def test_pago_en_dolares_a_deuda_en_pesos(self):
        self.deuda(331000)
        self.assertEqual(self.pagar(100, moneda="USD")["despues"], 165500)

    # --- consistencia ---
    def test_doble_toque_registra_una_vez(self):
        self.deuda(1000)
        datos = self.pago(100, simular=False, esperado={"antes": 1000, "dolar": None, "partes": [
            {"moneda": "ARS", "monto": 100, "aplica_a": None}]})
        self.assertFalse(self.request("POST", "/api/debts/pagos", datos)[1]["payment"]["repetido"])
        self.assertTrue(self.request("POST", "/api/debts/pagos", datos)[1]["payment"]["repetido"])
        self.assertEqual(self.neto(), 900)

    def test_409_si_cambio_la_deuda_o_el_dolar(self):
        self.deuda(100, "USD")
        partes = self.request("POST", "/api/debts/pagos", self.pago(10))[1]["payment"]["partes"]
        bien = {"antes": 165500, "dolar": 1655, "partes": partes}
        for mal in ({**bien, "antes": 1}, {**bien, "dolar": 1600},
                    {**bien, "partes": [{**partes[0], "debia": 99}]}):
            self.assertEqual(self.request("POST", "/api/debts/pagos", self.pago(10, simular=False, esperado=mal))[0], 409)
        self.assertEqual(self.neto(), 165500)

    def test_simular_no_guarda_y_confirmar_no_consulta_la_red(self):
        self.deuda(100, "USD")
        vista = self.request("POST", "/api/debts/pagos", self.pago(10))[1]["payment"]
        self.assertEqual(self.neto(), 165500)
        dolar.consultar.reset_mock()
        self.venta = 1900.0
        status, _, _ = self.request("POST", "/api/debts/pagos", self.pago(
            10, simular=False, esperado={"antes": vista["antes"], "dolar": 1655, "partes": vista["partes"]}))
        self.assertEqual(status, 200)
        dolar.consultar.assert_not_called()

    def test_eliminar_y_saldar_deuda_con_pagos(self):
        d = self.deuda(1000)
        pago = self.pagar(300, aplica_a=d["id"])
        self.assertEqual(self.request("DELETE", f"/api/debts/{d['id']}")[0], 409)
        fila = next(p for p in self.resumen()["debt_carryovers_pending"] if p["pago_id"] == pago["pago_id"])
        for metodo, ruta in (("DELETE", ""), ("POST", "/saldar")):
            self.assertEqual(self.request(metodo, f"/api/debts/{fila['id']}{ruta}")[0], 409)
        self.assertEqual(self.request("POST", f"/api/debts/{d['id']}/saldar")[0], 200)
        self.assertEqual((self.neto(), self.resumen()["debt_carryovers_pending"]), (0, []))

    def test_cierre_atrasado_cuenta_el_pago_posterior(self):
        self.deuda(1000, fecha="2026-04-30")
        self.pagar(400, fecha="2026-05-02")
        self.assertEqual(self.neto("2026-04"), 600)
        self.assertEqual(self.neto("2026-05"), 600)

    def test_pago_con_fecha_vieja_se_mide_contra_el_mes_en_pantalla(self):
        self.deuda(1000)
        self.deuda(500, fecha="2026-05-10")
        r = self.pagar(1000, fecha="2026-04-20", mes="2026-05")
        self.assertEqual((r["antes"], r["despues"], r["saldado_todo"]), (1500, 500, False))

    def test_reabrir_un_cierre_con_dolares(self):
        self.request("POST", "/api/fixed", self.fixed(vigente_desde="2026-04-01"))
        for transferida, esperado in ((False, 180000), (True, 165500)):
            with self.subTest(transferida=transferida), db_abierta(self.db_path) as conn:
                conn.execute("DELETE FROM deuda_arrastres")
                conn.commit()
                self.venta = 1655.0
                self.deuda(100, "USD")
                conn.execute("INSERT OR REPLACE INTO arranque_pagos (mes, fijo_grupo_id, pagador, actualizado_en) VALUES ('2026-04', 1, 'JD', 'x')")
                conn.commit()
                foto = {"lines": [{"id": 1, "total": 100, "jd": 100, "pinki": 0, "pagador": "JD"}]}
                previo = db._ya_transferido_arranque(conn, "2026-04")
                previo_jd = previo["monto"] if previo["deudor"] == "Pinki" else -previo["monto"]
                neta = db.calcular_transferencia_arranque(foto["lines"], ("Pinki", 165500), previo_jd)
                db.cerrar_arranque(conn, "2026-04", "t", foto, ("Pinki", 165500), neta)
                self.assertEqual(self.neto(), 0)
                db.reabrir_arranque(conn, "2026-04", "t", transferida, neta)
                self.venta = 1800.0
                self.assertEqual(self.neto(), esperado)
                import json
                antes, despues = conn.execute("SELECT antes_json, despues_json FROM auditoria WHERE tabla = 'deuda_arrastres' "
                                              "AND accion = 'reabrir' ORDER BY id DESC LIMIT 1").fetchone()
                self.assertEqual((json.loads(antes)["monto_usd"], json.loads(despues)["saldado"]), (100, None))

    # --- cotización ---
    def test_sin_red_sigue_con_la_ultima(self):
        dolar.consultar.side_effect = OSError("sin red")
        self.assertEqual(self.request("POST", "/api/debts", {
            "fecha": "2026-04-10", "deudor": "Pinki", "monto": 1, "nota": "x", "moneda": "USD"})[0], 503)
        dolar.consultar.side_effect = lambda: 1655.0
        self.deuda(100, "USD")
        import http.client
        dolar.consultar.side_effect = http.client.IncompleteRead(b"")
        r = self.resumen()
        self.assertEqual((r["debt_pending_through_month"]["monto"], r["dollar"]["venta"]), (165500, 1655))
        dolar.consultar.reset_mock()
        self.resumen()
        dolar.consultar.assert_not_called()  # no insiste en cada lectura

    def test_solo_pesos_no_consulta_la_red(self):
        self.deuda(100)
        self.pagar(10)
        self.assertIsNone(self.resumen()["dollar"])
        dolar.consultar.assert_not_called()

    def test_rechaza_datos_invalidos(self):
        self.deuda(100)
        for malo in ({"monto": 0}, {"monto": -1}, {"monto": 1.001}, {"monto": "5"}, {"pagador": "Común"}, {"moneda": "EUR"},
                     {"aplica_a": 0}, {"aplica_a": True}, {"pago_id": "x"}, {"fecha": "2026-02-30"}, {"fecha": "2999-01-01"},
                     {"simular": 1}, {"mes": "2026-03"}, {"mes": 4}, {"mes": "2026-13"}, {"mes": "2099-12"}, {"simular": False}, {"esperado": {}}, {"extra": 1}):
            self.assertEqual(self.request("POST", "/api/debts/pagos", {**self.pago(5), **malo})[0], 400, malo)
        self.assertEqual(self.request("POST", "/api/debts", {
            "fecha": "2026-04-10", "deudor": "Pinki", "monto": 1, "nota": "x", "moneda": "EUR"})[0], 400)


class db_abierta:
    def __init__(self, ruta):
        self.conn = db.get_connection(ruta)

    def __enter__(self):
        return self.conn

    def __exit__(self, *_):
        self.conn.close()


if __name__ == "__main__":
    unittest.main()

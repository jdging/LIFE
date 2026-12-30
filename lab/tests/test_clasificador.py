"""Grupos calculados, elección manual y deudas anotadas (pedido Juan 2026-12-30)."""
import sqlite3
import sys
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import clasificador as k  # noqa: E402
import db  # noqa: E402
from tests.test_api import WsgiApiTestCase  # noqa: E402


class ClasificarTest(unittest.TestCase):
    def grupo(self, *args, **kwargs):
        return k.clasificar(*args, **kwargs)[0]

    def test_normaliza_tildes_repetidas_plurales_y_aclaraciones(self):
        for texto in ("Huevoosss", "huevo", "HUEVOS (2 maples)", "huévos [USD 3 @ $1 oficial]"):
            self.assertEqual(self.grupo(texto), "Comida en casa", texto)

    def test_palabra_fuerte_gana_a_la_categoria_vieja(self):
        self.assertEqual(self.grupo("Starbucks", "Comida", "Almacén"), "Comer afuera")
        self.assertEqual(self.grupo("Piedritss y piedritas", "Hogar", None), "Mascotas")

    def test_categoria_vieja_gana_a_palabra_debil(self):
        self.assertEqual(self.grupo("Tomates", "Hogar", "Jardin"), "Casa")
        self.assertEqual(self.grupo("Tomates", k.SIN_CLASIFICAR, None), "Comida en casa")

    def test_no_adivina(self):
        for texto in ("Mercado Libre", "", None, "Regalo y shampoo", "xyz"):
            self.assertEqual(self.grupo(texto), k.SIN_GRUPO, texto)
        # Letras colapsadas: "para" no es "parra"; "agua oxigenada" no es agua.
        self.assertEqual(self.grupo("Para cubrecama"), "Casa")
        self.assertEqual(self.grupo("Agua oxigenada"), "Salud y cuidado")
        self.assertEqual(self.grupo("Crema de leche"), "Comida en casa")

    def test_toda_semilla_y_mapa_apunta_a_un_grupo_valido(self):
        destinos = {g for _, g in k._SEMILLAS_FUERTES + k._SEMILLAS_DEBILES} | set(k._POR_CATEGORIA.values())
        destinos |= {g for subs in k._POR_SUBCATEGORIA.values() for g in subs.values()}
        self.assertLessEqual(destinos, set(k.GRUPOS))


class GrupoApiTest(WsgiApiTestCase):
    def alta(self, **cambios):
        payload = self.expense(**cambios)
        if "categoria" not in cambios:
            del payload["categoria"]
        status, body, _ = self.request("POST", "/api/expenses", payload)
        self.assertEqual(status, 201, body)
        return body["expenses"]

    def lista(self):
        return {g["id"]: g for g in self.request("GET", "/api/expenses")[1]["expenses"]}

    def test_alta_sin_categoria_y_con_categoria(self):
        nuevo = self.alta(descripcion_original="Sushi")[0]
        self.assertEqual((nuevo["categoria"], nuevo["grupo"], nuevo["grupo_origen"]),
                         (k.SIN_CLASIFICAR, "Comer afuera", "detectado"))
        viejo = self.alta(categoria="Mascotas", descripcion_original="xyz")[0]
        self.assertEqual((viejo["categoria"], viejo["grupo"]), ("Mascotas", "Mascotas"))
        for categoria in ("", None):
            self.assertEqual(self.request("POST", "/api/expenses", self.expense(categoria=categoria))[0], 400)

    def test_eleccion_manual_se_aprende_y_se_revierte(self):
        a = self.alta(descripcion_original="La distinción", grupo="Comer afuera")[0]
        self.assertEqual((a["grupo"], a["grupo_origen"]), ("Comer afuera", "manual"))
        b = self.alta(descripcion_original="la distincionn")[0]
        self.assertEqual((b["grupo"], b["grupo_origen"]), ("Comer afuera", "aprendido"))
        status, body, _ = self.request("PATCH", f"/api/expenses/{a['id']}", {"grupo": None})
        self.assertEqual((status, body["expense"]["grupo"]), (200, k.SIN_GRUPO))
        self.assertEqual(self.lista()[b["id"]]["grupo"], k.SIN_GRUPO)

    def test_generica_y_entre_nosotros_no_se_propagan(self):
        self.alta(descripcion_original="Mercado Libre", grupo="Casa")
        self.assertEqual(self.alta(descripcion_original="Mercado Libre")[0]["grupo"], k.SIN_GRUPO)
        self.alta(descripcion_original="deuda x", grupo=k.ENTRE_NOSOTROS)
        self.assertEqual(self.alta(descripcion_original="deuda x")[0]["grupo"], k.SIN_GRUPO)

    def test_cuotas_comparten_grupo_y_categoria_original_no_cambia(self):
        filas = self.alta(categoria="Hogar", subcategoria="Jardin", descripcion_original="algo", cuotas_total=3)
        status, _, _ = self.request("PATCH", f"/api/expenses/{filas[2]['id']}", {"grupo": "Personal", "monto": 50})
        self.assertEqual(status, 200)
        ahora = self.lista()
        self.assertEqual({ahora[f["id"]]["grupo"] for f in filas}, {"Personal"})
        self.assertEqual({(ahora[f["id"]]["categoria"], ahora[f["id"]]["subcategoria"]) for f in filas},
                         {("Hogar", "Jardin")})
        self.assertEqual(ahora[filas[2]["id"]]["monto"], 50)

    def test_edicion_invalida_no_deja_el_grupo_cambiado(self):
        a = self.alta(descripcion_original="xyz")[0]
        self.assertEqual(self.request("PATCH", f"/api/expenses/{a['id']}", {"grupo": "Casa", "monto": -1})[0], 400)
        self.assertEqual(self.request("PATCH", f"/api/expenses/{a['id']}", {"grupo": "Inventado"})[0], 400)
        self.assertEqual(self.request("PATCH", f"/api/expenses/{a['id']}", {})[0], 400)
        self.assertEqual(self.lista()[a["id"]]["grupo"], k.SIN_GRUPO)

    def test_fallos_a_mitad_de_camino(self):
        # El alta ya se guardó: un bloqueo al fijar el grupo no debe invitar a reintentar.
        with mock.patch.object(db, "fijar_grupo_gasto", side_effect=sqlite3.OperationalError("database is locked")):
            a = self.alta(descripcion_original="xyz", grupo="Casa")[0]
        self.assertEqual((a["grupo"], len(self.lista())), (k.SIN_GRUPO, 1))
        # En la edición, si falla el resto, el grupo tampoco cambia.
        with mock.patch.object(db, "actualizar_gasto", side_effect=ValueError):
            self.assertEqual(self.request("PATCH", f"/api/expenses/{a['id']}", {"grupo": "Casa", "monto": 5})[0], 409)
        self.assertEqual(self.lista()[a["id"]]["grupo"], k.SIN_GRUPO)

    def test_entre_nosotros_no_suma_al_total_ni_toca_la_deuda(self):
        a = self.alta(descripcion_original="deuda tarjeta", monto=100, tipo_proporcion="custom",
                      proporcion_jd=0, proporcion_pinki=100)[0]
        antes = self.request("GET", "/api/summary?month=2026-04")[1]
        self.request("PATCH", f"/api/expenses/{a['id']}", {"grupo": k.ENTRE_NOSOTROS})
        despues = self.request("GET", "/api/summary?month=2026-04")[1]
        self.assertEqual((antes["expenses_total"], despues["expenses_total"]), (100, 0))
        for campo in ("debt_month", "debt_pending_through_month", "debt_status", "proportion"):
            self.assertEqual(antes[campo], despues[campo])

    def test_sugerencia_no_escribe(self):
        status, body, _ = self.request("POST", "/api/expenses/grupo-sugerido", {"descripcion": "Nafta"})
        self.assertEqual((status, body["grupo"]), (200, "Transporte"))
        self.assertEqual(self.lista(), {})
        for malo in ({}, {"descripcion": 3}, {"descripcion": "a", "x": 1}, {"descripcion": "a" * 501}):
            self.assertEqual(self.request("POST", "/api/expenses/grupo-sugerido", malo)[0], 400)


class DeudaAnotadaTest(WsgiApiTestCase):
    def deuda(self, **cambios):
        return {"fecha": "2026-04-20", "deudor": "Pinki", "monto": 1234.56, "nota": "Tarjetas abril", **cambios}

    def resumen(self):
        return self.request("GET", "/api/summary?month=2026-04")[1]

    def test_suma_a_la_deuda_y_no_a_los_gastos(self):
        status, body, _ = self.request("POST", "/api/debts", self.deuda())
        self.assertEqual((status, body["debt"]["acreedor"]), (201, "JD"))
        r = self.resumen()
        self.assertEqual(r["debt_pending_through_month"], {"deudor": "Pinki", "acreedor": "JD", "monto": 1234.56})
        self.assertEqual(r["expenses_total"], 0)
        self.request("POST", "/api/debts", self.deuda(deudor="JD", monto=234.56))
        self.assertEqual(self.resumen()["debt_pending_through_month"]["monto"], 1000)

    def test_saldar_y_eliminar(self):
        ids = [self.request("POST", "/api/debts", self.deuda())[1]["debt"]["id"] for _ in range(2)]
        status, body, _ = self.request("POST", f"/api/debts/{ids[0]}/saldar")
        self.assertEqual((status, body["debt"]["saldado"]), (200, date.today().isoformat()))
        self.assertEqual(self.request("POST", f"/api/debts/{ids[0]}/saldar")[0], 409)
        self.assertEqual(self.request("DELETE", f"/api/debts/{ids[0]}")[0], 409)
        self.assertEqual(self.request("DELETE", f"/api/debts/{ids[1]}")[1], {"deleted": True, "id": ids[1]})
        self.assertEqual(self.request("DELETE", f"/api/debts/{ids[1]}")[0], 404)
        self.assertEqual(self.resumen()["debt_carryovers_pending"], [])

    def test_rechaza_datos_invalidos(self):
        futura = (date.today() + timedelta(days=2)).isoformat()
        for malo in ({"fecha": "2026-02-30"}, {"fecha": futura}, {"deudor": "Común"}, {"monto": 0}, {"monto": -5},
                     {"monto": 1.001}, {"monto": "5"}, {"nota": " "}, {"nota": "a" * 201}, {"extra": 1}):
            self.assertEqual(self.request("POST", "/api/debts", self.deuda(**malo))[0], 400, malo)


if __name__ == "__main__":
    unittest.main()

"""Grupo de cada gasto, calculado al leer (pedido Juan 2026-12-30).

La carga ya no pide categoría ni subcategoría. El grupo sale, en este orden:
  1. elección manual sobre ese gasto (tabla `grupo_manual`, por gasto raíz:
     todas las cuotas comparten grupo);
  2. última elección manual sobre otro gasto con la MISMA descripción;
  3. palabras FUERTES de la descripción (ganan a la categoría vieja: rescatan
     "Starbucks" cargado en Almacén);
  4. categoría/subcategoría original, si la tiene;
  5. palabras DÉBILES (sólo deciden si no hay categoría vieja: "tomates" en
     Jardín eran plantines);
  6. "Sin grupo". Ante dos grupos posibles no adivina.

`gastos.categoria`/`subcategoria` nunca se reescriben: borrar este módulo y la
tabla deja todo como estaba.
"""
import re
import unicodedata

SIN_CLASIFICAR = "Sin clasificar"  # literal que guarda el alta sin categoría
SIN_GRUPO = "Sin grupo"
ENTRE_NOSOTROS = "Entre nosotros"  # pagos entre JD y Pinki: no son consumo
GRUPOS = (
    "Comer afuera", "Comida en casa", "Casa", "Salidas y viajes",
    "Transporte", "Salud y cuidado", "Mascotas", "Personal",
)
GRUPOS_MANUALES = GRUPOS + (ENTRE_NOSOTROS,)

_FUERTES = {
    "Comer afuera": """starbucks sundae mcflurry mcdonalds mostaza burger burguer hamburguesa
        hamburguesita sushi helado heladeria rapanui repanui twinkie twinky cerveceria restaurante
        restaurant delivery pedidosya rappi pizza pizzeria lomito chipa medialuna medialuncita
        cafeteria cantina norimoto sudestada barrilito alegro""",
    "Mascotas": """lilith ringo ringote veterinaria veterinario piedrita balanceado pipeta""",
    "Salud y cuidado": """farmacia farmacity shampoo cremita magistral anteojo evatest
        kinesiologia kine psicologo psicologa dentista medico remedio ibuprofeno
        cepillo+diente hilo+dental agua+oxigenada""",
    "Salidas y viajes": """cine showcase teatro recital reci airbnb booking hotel hostel pasaje vuelo""",
    "Transporte": """nafta uber cabify didi peaje sube puma+energy shell ypf estacionamiento""",
    "Casa": """alquiler expensa epe edenor internet ferreteria lavarropa destapa""",
    "Personal": "regalo regalito",
}
_DEBILES = {
    "Comida en casa": """super supermercado supere supermercadito verdu verdura verdurita verduleria fruta
        frutilla palta limon alcaucil tomate banana manzana papa carne carniceria pollo lomo milanesa hueso
        huevo leche yerba queso vino vinito pan polenta fideo arroz aceite dietetica dieteticasa almacen
        carrefour coto gallega campo+grande zahatar zaatar alcaparra hoja+de+parra agua
        crema+de+leche""",
    "Mascotas": "gato perro",
    "Comer afuera": "birra bar desayuno merienda brunch almuerzo cena empanada cafe cerveza torta panaderia factura gatorade kiosco kiosko fernet",
    "Casa": "flor flores lena gas aire caneria jabon detergente lavandina limpieza decoracion adorno cubrecama",
    "Salud y cuidado": "crema consulta perfume peluqueria",
    "Personal": """ropa zapatilla zapa remera pantalon borcego cargador curso libro gimnasio
        pilates""",
    "Transporte": "taxi remis movil",
    "Salidas y viajes": "entrada evento viaje",
}

_POR_SUBCATEGORIA = {
    "Comida": {
        "Supermercado": "Comida en casa", "Verdulería": "Comida en casa", "Carnicería": "Comida en casa",
        "Almacén": "Comida en casa", "Dietética": "Comida en casa",
        "Delivery": "Comer afuera", "Kiosko": "Comer afuera",
    },
    "Entretenimiento": {
        "Restaurantes": "Comer afuera", "Bares": "Comer afuera", "Panaderias": "Comer afuera",
        "Streaming": "Personal",
    },
    "Personal": {"Cuidado personal": "Salud y cuidado"},
}
_POR_CATEGORIA = {
    "Comida": "Comida en casa", "Entretenimiento": "Salidas y viajes", "Hogar": "Casa",
    "Mascotas": "Mascotas", "Personal": "Personal", "Salud": "Salud y cuidado", "Transporte": "Transporte",
}

# Descripciones que no dicen qué se compró: corregir una no enseña nada sobre otra.
_GENERICAS = {"mercado libre", "mercadolibre", "pedido mercado libre", "compra", "varios", "gasto", "tarjeta"}


def _palabras(texto):
    """Palabras comparables: sin tildes, sin (…)/[…], sin letras repetidas ni
    plural simple. "Huevoosss (2 maples)" y "huevo" dan lo mismo."""
    texto = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", str(texto or "").lower())
    texto = unicodedata.normalize("NFD", texto)
    texto = "".join(c for c in texto if not unicodedata.combining(c))
    palabras = (re.sub(r"(.)\1+", r"\1", p) for p in re.findall(r"[a-z]+", texto))
    return [p[:-1] if len(p) > 3 and p.endswith("s") else p for p in palabras]


def clave(texto):
    """Descripción normalizada completa, o None si es vacía o genérica."""
    palabras = " ".join(_palabras(texto))
    genericas = {" ".join(_palabras(g)) for g in _GENERICAS}
    return palabras if palabras and palabras not in genericas else None


def _compilar(diccionario):
    return [
        (tuple(p for parte in semilla.split("+") for p in _palabras(parte)), grupo)
        for grupo, semillas in diccionario.items() for semilla in semillas.split()
    ]


_SEMILLAS_FUERTES = _compilar(_FUERTES)
_SEMILLAS_DEBILES = _compilar(_DEBILES)


def _por_palabras(palabras, semillas):
    """Grupo único que sugieren las palabras; la frase más larga manda. None si
    no hay pista o si apuntan a grupos distintos."""
    mejor, grupos = 0, set()
    for frase, grupo in semillas:
        largo = len(frase)
        if largo < mejor or not any(tuple(palabras[i:i + largo]) == frase for i in range(len(palabras) - largo + 1)):
            continue
        if largo > mejor:
            mejor, grupos = largo, set()
        grupos.add(grupo)
    return grupos.pop() if len(grupos) == 1 else None


def clasificar(descripcion, categoria=None, subcategoria=None, aprendidos=None):
    """Devuelve (grupo, origen) sin elección manual propia. origen: 'aprendido'
    | 'detectado' | 'original' | 'ninguno'."""
    aprendido = (aprendidos or {}).get(clave(descripcion))
    if aprendido:
        return aprendido, "aprendido"
    palabras = _palabras(descripcion)
    fuerte = _por_palabras(palabras, _SEMILLAS_FUERTES)
    if fuerte:
        return fuerte, "detectado"
    original = _POR_SUBCATEGORIA.get(categoria, {}).get(subcategoria) or _POR_CATEGORIA.get(categoria)
    if original:
        return original, "original"
    debil = _por_palabras(palabras, _SEMILLAS_DEBILES)
    return (debil, "detectado") if debil else (SIN_GRUPO, "ninguno")


def raiz(gasto):
    return gasto.get("cuota_ref") or gasto["id"]


def _manuales(conn):
    return {r[0]: r[1] for r in conn.execute("SELECT gasto_id, grupo FROM grupo_manual")}


def aprendidos(conn):
    """{descripción normalizada: grupo} de las elecciones manuales; gana la más
    reciente. "Entre nosotros" es de un gasto puntual, nunca se propaga."""
    filas = conn.execute(
        "SELECT g.descripcion_original, m.grupo FROM grupo_manual m JOIN gastos g ON g.id = m.gasto_id "
        "WHERE m.grupo <> ? AND g.deleted_at IS NULL ORDER BY m.actualizado_en, m.gasto_id", (ENTRE_NOSOTROS,)
    ).fetchall()
    return {clave(texto): grupo for texto, grupo in filas if clave(texto)}


def anotar(conn, gastos):
    """Copia de `gastos` (dicts) con `grupo` y `grupo_origen` en cada fila."""
    manuales, memoria = _manuales(conn), aprendidos(conn)
    salida = []
    for gasto in gastos:
        manual = manuales.get(raiz(gasto))
        grupo, origen = (manual, "manual") if manual else clasificar(
            gasto.get("descripcion_original"), gasto.get("categoria"), gasto.get("subcategoria"), memoria)
        salida.append({**gasto, "grupo": grupo, "grupo_origen": origen})
    return salida

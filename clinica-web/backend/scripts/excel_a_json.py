"""Convierte los 3 Excel a JSON (backend/data). Uso: python excel_a_json.py <carpeta_con_excels>"""
import json, sys, os, warnings
from openpyxl import load_workbook
warnings.filterwarnings("ignore")
SRC = sys.argv[1] if len(sys.argv) > 1 else "."
OUT = os.path.join(os.path.dirname(__file__), "..", "data")
F = {"signos": "SIGNOS_VITALES.xlsx", "adultos": "farmacos_adultos_chile_v9.xlsx", "pediatricos": "farmacos_pediatricos_chile_v7.xlsx"}

def limpio(v):
    if isinstance(v, float): v = round(v, 4); return int(v) if v == int(v) else v
    return v.strip() if isinstance(v, str) else v

def tablas(ws, fuente):
    """Divide una hoja en tablas (titulo de seccion + encabezado + filas). Ignora celdas con formulas."""
    res, seccion, cab, orden = [], "", None, 0
    for row in ws.iter_rows(values_only=True):
        vals = [limpio(v) for v in row]
        vals = [None if isinstance(v, str) and v.startswith("=") else v for v in vals]
        n = sum(v not in (None, "") for v in vals)
        if n == 0: cab = None; continue
        if n == 1: seccion = next(v for v in vals if v not in (None, "")); cab = None; continue
        if cab is None: cab = [str(v or "").replace("\n", " ") for v in vals]; continue
        res.append({"fuente": fuente, "hoja": ws.title, "seccion": seccion, "orden": orden,
                    "columnas": cab, "fila": vals[:len(cab)]}); orden += 1
    return res

def catalogo(ws):
    h = [c.value for c in ws[1]]
    return [dict(zip(h, [limpio(c.value) for c in r])) for r in ws.iter_rows(min_row=2) if r[0].value]

guias = []
wb = load_workbook(os.path.join(SRC, F["signos"]))
for hoja in ("RANGOS_GUIA",): guias += tablas(wb[hoja], "signos_vitales")
anest = [g for g in guias if g["fila"][0] and "Dosis Max. (mg/kg)" in g["columnas"]]
anestesicos = [{"nombre": g["fila"][0], "concentracion": g["fila"][1], "dosis_max_mg_kg": g["fila"][2],
                "dosis_max_abs_mg": g["fila"][3], "mg_por_tubo": g["fila"][4], "observacion": g["fila"][5]} for g in anest]
guias = [g for g in guias if g not in anest]

wb = load_workbook(os.path.join(SRC, F["adultos"]))
adultos = catalogo(wb["Catálogo Adultos"])
for h in ("Profilaxis ATB Cirugía Dental", "Esquemas Rápidos Adultos", "Indicaciones y Evoluciones"):
    guias += tablas(wb[h], "adultos")
wb = load_workbook(os.path.join(SRC, F["pediatricos"]))
pediatrico = catalogo(wb["Catálogo Presentaciones"])
for h in ("Esquemas Odontopediatría", "Resumen Vademécum Chile"):
    guias += tablas(wb[h], "pediatricos")

for nombre, d in (("catalogo_adultos", adultos), ("catalogo_pediatrico", pediatrico), ("anestesicos", anestesicos), ("guias", guias)):
    json.dump(d, open(os.path.join(OUT, nombre + ".json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(nombre, len(d))

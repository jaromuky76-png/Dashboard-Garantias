import os
import json
import datetime
import xlsx_parser
import urllib.request
import re
import time
import shutil

# Configuración API Gestioo y caché
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_PATH = os.path.join(BASE_DIR, "api_cache.json")
BASE_API_URL = "https://taller.gestioo.net/taller/consulta/obtener_orden/"
HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
}

SKIP_KEYWORDS = [
    "DIAGNOSTICO", "MANTENIMIENTO", "MANO DE OBRA", "REVISION", 
    "LIMPIEZA", "AJUSTE", "CALIBRACION", "TRANSPORTE", "FLETE",
    "VISITA", "LEVANTAMIENTO", "ACTIVIDAD TECNICA", "INSTALACION", 
    "ARMADO", "CHEQUEO", "REPARACION", "PRUEBA", "DESPLAZAMIENTO",
    "SERVICIOS", "MANO OBRA"
]

MESES_MAP = {
    'ENERO': 1, 'FEBRERO': 2, 'MARZO': 3, 'ABRIL': 4,
    'MAYO': 5, 'JUNIO': 6, 'JULIO': 7, 'AGOSTO': 8,
    'SEPTIEMBRE': 9, 'OCTUBRE': 10, 'NOVIEMBRE': 11, 'DICIEMBRE': 12
}

output_js  = os.path.join(BASE_DIR, "data.js")
output_svc = os.path.join(BASE_DIR, "servicio_data.js")
output_pts = os.path.join(BASE_DIR, "parts_data.js")
output_seg = os.path.join(BASE_DIR, "seguimiento_data.js")
output_rep = os.path.join(BASE_DIR, "reportes_data.js")
PORTAL_DATA_JS = os.path.join(BASE_DIR, "portal_compradores", "data.js")

def load_cache():
    if os.path.exists(CACHE_PATH):
        try:
            with open(CACHE_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            pass
    return {}

def save_cache(cache):
    try:
        with open(CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False, indent=2)
    except Exception as e:
        pass

def clean_text(text):
    if text is None: return ""
    text = str(text).upper().strip()
    import unicodedata
    text = ''.join(c for c in unicodedata.normalize('NFD', text) if unicodedata.category(c) != 'Mn')
    return text

def is_spare_part(description):
    desc = clean_text(description)
    for kw in SKIP_KEYWORDS:
        if kw in desc:
            return False
    return True

def extract_order_code(url):
    if not isinstance(url, str): return None
    match = re.search(r'/orden/([^/?#]+)', url)
    if match: return match.group(1)
    return None

def extract_part_code(item):
    code = item.get("codigo")
    if code:
        code_str = str(code).strip()
        if len(code_str) == 9 and code_str.isdigit():
            return code_str
    desc = str(item.get("descripcion") or "")
    if desc:
        match = re.search(r'\b(\d{9})\b', desc.strip())
        if match: return match.group(1)
        match_start = re.match(r'^(\d{9})', desc.strip())
        if match_start: return match_start.group(1)
    return "N/A"

def clean_item_description(desc, part_code):
    if not desc: return ""
    desc_str = str(desc).strip()
    if part_code != "N/A" and desc_str.startswith(part_code):
        desc_str = desc_str[len(part_code):].strip(" -:.")
    return desc_str

def fetch_order_parts(order_code, cache):
    if order_code in cache: return cache[order_code]
    url = f"{BASE_API_URL}{order_code}"
    print(f"  -> Consultando API para {order_code}...")
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=10) as response:
            data = json.loads(response.read().decode('utf-8'))
            if data.get('error') == 0:
                parts = data.get('datos', {}).get('servicios_repuestos', [])
                cache[order_code] = parts
                time.sleep(0.5)  # Slightly faster but still polite
                return parts
    except Exception as e:
        print(f"     Error al consultar {order_code}: {e}")
    return []

def safe_str(v, default=''):
    if v is None: return default
    return str(v).strip()

def safe_int(v, default=1):
    try:
        return int(v) if v is not None else default
    except (ValueError, TypeError):
        return default

def fmt_datetime(v):
    if isinstance(v, datetime.datetime): return v.strftime('%Y-%m-%d %H:%M')
    if isinstance(v, datetime.date): return v.strftime('%Y-%m-%d 00:00')
    return ''

def parse_dt(s):
    if not s or not isinstance(s, str): return None
    s = s.strip()
    for fmt in ('%Y-%m-%d %H:%M', '%Y-%m-%d %H:%M:%S', '%Y-%m-%d', '%d/%m/%Y %H:%M', '%d/%m/%Y'):
        try:
            return datetime.datetime.strptime(s, fmt)
        except:
            pass
    return None

def is_valid_desc(d):
    if not d: return False
    du = clean_text(d)
    if du in ("--", "-", "**", "*", "0", "N/A", "#N/A", "NONE", "NULL", "", "DENTRO", "OFRECER SERVICIO"):
        return False
    if "VISITA A DOMICILIO" in du or "CONCEPTO DE DIAGNOSTICO" in du:
        return False
    return True

def normalize_brand(marca_raw, desc_raw=""):
    m = safe_str(marca_raw, "").upper().strip()
    m = re.sub(r'\s+', ' ', m)
    # Normalizar variantes ortográficas de POWERXL (mantener B+D y BLACK&DECKER estrictamente separados)
    if m in ("PORWERXL", "POWER XL", "PORWER XL", "POWERXL"):
        return "POWERXL"
    # Corregir typo conocido donde herramientas Milwaukee fueron digitadas bajo LG o Hisense
    if m in ("LG", "HISENSE") and "MILWAUKEE" in safe_str(desc_raw, "").upper():
        return "MILWAUKEE"
    return m if m else "DESCONOCIDA"

def clean_rms(v):
    s = safe_str(v, "")
    if clean_text(s) in ("", "--", "-", "0", "N/A", "#N/A", "NONE", "NULL", "**", "*"):
        return ""
    return s

def classify_category(desc, marca, act="", mod=""):
    text = " " + clean_text(f"{desc} {mod} {act}") + " "
    marca_u = clean_text(normalize_brand(marca, desc))

    # Regla explícita: B+D y marcas de pequeños electrodomésticos / cuidado personal
    if marca_u in ("B+D", "REMINGTON", "POWERXL", "OSTER", "HAMILTON BEACH", "NUTRI BULLET", "MAGIC BULLET"):
        return "Electrodomésticos"

    # 1. Audio y Video (TV)
    tv_keywords = [
        "TELEVISOR", " TV ", "TV-", "SMART TV", "QLED", "ULED", "QNED", "OLED", "NANOCELL",
        "SMART UHD", "SMART HD", "SMART LCD", "SMART FHD", "4K", "THINQ", "WEBOS",
        "PANTALLA", "PARLANTE", "BOCINA", "SOUNDBAR", "BARRA DE SONIDO", "AUDIO", "XBOOM",
        "TEATRO EN CASA", "SUBWOOFER", "RADIO", "AURICULAR", "AUDIFONO", "PROYECTOR"
    ]
    if any(k in text for k in tv_keywords) or re.search(r"\bTV\b", text) or re.search(r"\b(32|40|43|50|55|58|65|70|75|85|86)(A4|A6|Q6|QD|U6|U7|U8|UR|UT|UQ|UP|UA|LR|LM|LJ|UN|UM|NANO|QNED|OLED)", text):
        return "Audio y Video (TV)"

    # 2. Climatización (A/C)
    ac_keywords = [
        "BTU", "EVAPORADOR", "CONDENSADOR", "SEER", "MINI SPLIT", "MINISPLIT",
        "AIRE ACONDICIONADO", " A/C ", " AA ", "DESHUMIDIFICADOR", "DESHUMIFICADOR",
        "PURIFICADOR DE AIRE", "CORTINA DE AIRE", "ENFRIADOR DE AIRE", "CLIMATIZADOR",
        "ABANICO", "VENTILADOR", "EXTRACTOR DE AIRE"
    ]
    if any(k in text for k in ac_keywords) or re.search(r"\b(AP-\d+CW|AS-\d+|AU-\d+|VM\d+C|VR\d+|S4-W|US-W)\b", text):
        return "Climatización (A/C)"

    # 2b. Proteger herramientas específicas que contienen subcadenas de Línea Blanca (ej. HIDROLAVADORA, ARRANCADOR)
    if "HIDROLAVADORA" in text or "ARRANCADOR" in text:
        return "Herramientas y Maquinaria"

    # 3. Línea Blanca (Electrodomésticos mayores)
    lb_keywords = [
        "REFRIGERAD", "REGRIGERAD", "TORRE DE LAVADO", "CENTRO DE LAVADO",
        "CARGA SUPERIOR", "CARGA FRONTAL", "CONGELADOR", "FREEZER", "MICROONDAS",
        "MICROONDA", "ESTUFA", "COCINA", "QUEMADORES", "HORNO", "CAMPANA",
        "EXTRACTOR DE GRASA", "DISPENSADOR", "GP-DISP", "OASIS", "ENFRIADOR",
        "EXHIBIDOR", "MINI BAR", "MINIBAR", "FRIGOBAR", "LAVAVAJILLA", "ICE MAKER",
        "FABRICADOR DE HIELO"
    ]
    is_lavadora_lb = bool(re.search(r"(?<!HIDRO)LAVADORA", text))
    is_secadora_lb = ("SECADORA" in text and "CABELLO" not in text and "PELO" not in text and "MANO" not in text)
    if is_lavadora_lb or is_secadora_lb or any(k in text for k in lb_keywords) or marca_u in ("G-PLUS",):
        return "Línea Blanca"

    # 3b. Electrodomésticos (Pequeños electrodomésticos y cuidado personal)
    el_keywords = [
        "LICUADORA", "LICUADOR", "NUTRIBULLET", "MAGIC BULLET",
        "CAFETERA", "PERCOLADORA", "TOSTADOR", "SANDWICHERA", "WAFFLERA", "WAFLERA",
        "PLANCHA", "VAPORIZADOR", "FREIDORA", "AIR FRY", "OLLA", "ARROCERA",
        "BATIDORA", "PROCESADOR DE ALIMENTO", "EXTRACTOR DE JUGO", "EXPRIMIDOR",
        "ASPIRADORA", "HERVIDOR", "AFEITADORA", "SECADORA DE CABELLO", "ALISADORA",
        "CEPILLO EMISOR", "CORTADORA CABELLO", "CORTADORA DE CABELLO"
    ]
    if any(k in text for k in el_keywords):
        return "Electrodomésticos"

    # 4. Herramientas y Maquinaria
    hm_keywords = [
        "TALADRO", "ESMERIL", "SIERRA", "BOMBA", "HIDROLAVADORA", "HIDRONEUMATICO",
        "ARRANCADOR", "DESBROZADORA", "CORTACESPED", "CORTAGRAMA", "CORTA GRAMA", "TRACTOR",
        "PODADORA", "MOTOSIERRA", "MULTICUTTER", "MULTICUTTTER", "GENERADOR",
        "COMPRESOR", "SOLDADOR", "MOTOBOMBA", "PULIDORA", "LIJADORA", "ROTOMARTILLO",
        "DEMOLEDOR", "COMPACTADORA", "ALISADORA", "CANTEADORA", "CORTE RECTO DE CERAMICA",
        "CARRETILLA", "PALLET JACK", "MULTIMETRO", "LOCALIZADOR DE CIRCUITOS",
        "PISTOLA P/PINTAR", "PISTOLA DE CALOR", "SOPLADORA", "FUMIGADORA",
        "ATORNILLADOR", "LLAVE DE IMPACTO", "CORTADORA", "CEPILLO ELECTRICO",
        "ROUTER", "INGLETEADORA", "TRUPER", "PRETUL", "MAKITA", "DEWALT",
        "MILWAUKEE", "STANLEY", "KARCHER", "AQUAPRO", "TORO"
    ]
    if any(k in text for k in hm_keywords) or marca_u in (
        "TRUPER", "PRETUL", "MAKITA", "DEWALT", "MILWAUKEE", "STANLEY", "KARCHER",
        "AQUAPRO", "TORO", "ING-CO", "INGCO", "BEST VALUE", "HYUNDAI", "STIHL",
        "TROY BILT", "POULAN PRO", "MURRAY", "YARD MACHINE", "BRIGGS & STRATTON",
        "DUCATI", "KLEIN", "DELTA", "WEBER", "RUBI", "GOODYEAR", "AMV", "WERNER"
    ):
        return "Herramientas y Maquinaria"

    # 5. Protección Eléctrica / UPS
    pe_keywords = [
        "UPS", "PROTECTOR DE VOLTAJE", "REGULADOR", "BATERIA", "INVERSOR", "SUPRESOR",
        "ESTABILIZADOR", "CENTRO DE CARGA", "BREAKER", "DIMMER", "INTERRUPTOR",
        "TOMACORRIENTE", "TOMA HEMBRA", "GFCI", "MULTITOMA", "EXTENSION ELECTRICA",
        "TRANSFORMADOR", "REGLETA"
    ]
    if any(k in text for k in pe_keywords) or marca_u in ("FORZA", "AVTEK", "AVTECK", "EATON", "APC", "TRIPPLITE", "EAGLE", "VOLTECK", "LEVITON", "BTICINO"):
        return "Protección Eléctrica / UPS"

    # 6. Cerrajería y Seguridad
    cs_keywords = [
        "CERRADURA", "CERRAD.", "CERROJO", "CANDADO", "CAJA FUERTE", "CAJA DE SEGURIDAD",
        "CAMARA", "VIDEOPORTERO", "TIMBRE", "ALARMA", "SENSOR", "LLAVIN"
    ]
    if any(k in text for k in cs_keywords) or marca_u in ("YALE", "NEXXT", "RING", "SENTRY", "HERMEX", "PHILLIPS", "FANAL"):
        return "Cerrajería y Seguridad"

    # 7. Iluminación / Fontanería
    if_keywords = [
        "DUCHA", "TERMODUCHA", "CALENTADOR DE AGUA", "CALENTADOR DE PASO",
        "CALENTADOR ELECTRICO", "CALENTADOR A GAS", "LAMPARA", "LUMINARIA",
        "REFLECTOR", "BOMBILLO", "FOCO", "PANEL LED", "CINTA LED", "TUBO LED",
        "LLAVE", "GRIFO", "MONOMANDO", "INODORO", "LAVAMANOS", "SANITARIO",
        "VALVULA", "BANERA", "HIDROMASAJE", "PURIFICADOR DE AGUA", "TANQUE PARA AGUA",
        "SECADOR DE MANO", "ESPEJO"
    ]
    if any(k in text for k in if_keywords) or marca_u in (
        "LORENZETTI", "FAME", "TECNOLITE", "SYLVANIA", "ILUKON", "TITAN",
        "TITAN PLUS", "THERMO MASTER", "THERMO SOLUTION", "ECO SMART", "ECOSMART",
        "RHEEM", "FV", "PFISTER", "ASTRA", "FOSET", "GENEBRE", "AGD", "HUNTER"
    ):
        return "Iluminación / Fontanería"

    return "Otras Categorías"

def load_existing_json(filepath, var_name):
    if not os.path.exists(filepath): return []
    try:
        with open(filepath, 'r', encoding='utf-8') as f:
            content = f.read()
            match = re.search(r'' + var_name + r'\s*=\s*(\[.*\]);', content, flags=re.DOTALL)
            if match: return json.loads(match.group(1))
    except Exception as e:
        print(f"Error cargando {filepath}: {e}")
    return []

def load_existing_meta_files(filepath, meta_var_name="PRELOADED_META"):
    if not os.path.exists(filepath):
        return []
    try:
        with open(filepath, 'r', encoding='utf-8') as f:
            content = f.read()
            match = re.search(meta_var_name + r'\s*=\s*(\{.*\});', content, flags=re.DOTALL)
            if match:
                meta_obj = json.loads(match.group(1))
                return meta_obj.get('listaArchivos', [])
    except Exception as e:
        print(f"Error cargando meta de {filepath}: {e}")
    return []

def scan_stored_files(data_records=None):
    folder_ot = os.environ.get('OT_BASE_DIR', os.path.abspath(os.path.join(BASE_DIR, "..", "OT")))
    merged_map = {}

    # 1. Conservar historial previo guardado en PRELOADED_META (clave para Render donde no viven los .xlsx)
    for item in load_existing_meta_files(output_js, "PRELOADED_META"):
        u = str(item.get('unidad', '')).upper()
        a = str(item.get('anio', ''))
        m = str(item.get('mes', '')).upper()
        if u in ("CS", "MAESTROS") and a and m and m != "UNKNOWN":
            merged_map[(u, a, m)] = item

    # 2. Garantizar entrada por cada período que ya exista dentro de data_records
    if data_records:
        for row in data_records:
            u = str(row.get('unidad_negocio', '')).upper()
            a = str(row.get('anio', ''))
            m = str(row.get('mes', '')).upper()
            if u in ("CS", "MAESTROS") and a and m and (u, a, m) not in merged_map:
                default_name = f"ESTADO DE OT {m}.xlsx" if u == "CS" else f"ESTADO DE OT MAESTROS {m}.xlsx"
                merged_map[(u, a, m)] = {
                    "nombre": default_name,
                    "unidad": u,
                    "anio": a,
                    "mes": m,
                    "tamano_kb": 0.0,
                    "modificado": "Sincronizado"
                }

    # 3. Escanear carpeta fisica local/servidor para actualizar o agregar archivos presentes en disco
    if os.path.exists(folder_ot):
        for root, dirs, files in os.walk(folder_ot):
            for fl in sorted(files):
                if (fl.endswith(".xlsx") or fl.endswith(".xls")) and not fl.startswith("~") and "TABLA OFERTA" not in fl.upper():
                    path = os.path.join(root, fl)
                    try:
                        rel_path = os.path.relpath(root, folder_ot)
                        parts = rel_path.split(os.sep)
                        if len(parts) < 3:
                            continue
                        
                        unidad = parts[0].upper()
                        anio = str(parts[1])
                        mes = parts[2].upper()
                        if unidad not in ("CS", "MAESTROS"):
                            continue

                        file_stat = os.stat(path)
                        mod_time = datetime.datetime.fromtimestamp(file_stat.st_mtime).strftime('%Y-%m-%d %H:%M')
                        file_size_kb = round(file_stat.st_size / 1024, 1)
                        
                        merged_map[(unidad, anio, mes)] = {
                            "nombre": fl,
                            "unidad": unidad,
                            "anio": anio,
                            "mes": mes,
                            "tamano_kb": file_size_kb,
                            "modificado": mod_time
                        }
                    except Exception as e:
                        print(f"Error scanning file {path}: {e}")

    return sorted(
        merged_map.values(),
        key=lambda x: (x["unidad"], str(x["anio"]), MESES_MAP.get(x["mes"], 99))
    )

def save_json(filepath, var_name, data, desc, meta_var_name, file_registry=None):
    try:
        archivos = set()
        for row in data:
            u = row.get('unidad_negocio', '')
            a = row.get('anio', '')
            m = row.get('mes', '')
            archivos.add(f"{u}-{a}-{m}")
            
        meta = {
            "totalRegistros": len(data),
            "archivosProcessados": len(file_registry) if file_registry else len(archivos),
            "errores": 0
        }
        if file_registry is not None:
            meta["listaArchivos"] = file_registry
            
        with open(filepath, "w", encoding="utf-8") as f:
            f.write(f"// Generado por dashboard_updater.py -- {desc}\n")
            f.write(f"window.{var_name} = {json.dumps(data, ensure_ascii=False)};\n")
            f.write(f"window.{meta_var_name} = {json.dumps(meta, ensure_ascii=False)};\n")
        if os.path.abspath(filepath) == os.path.abspath(output_js):
            os.makedirs(os.path.dirname(PORTAL_DATA_JS), exist_ok=True)
            shutil.copy2(filepath, PORTAL_DATA_JS)
    except Exception as e:
        print(f"Error guardando {filepath}: {e}")

def remove_existing_period(data, unidad, anio, mes):
    return [x for x in data if not (str(x.get('anio')) == str(anio) and str(x.get('mes')).upper() == mes.upper() and str(x.get('unidad_negocio')).upper() == unidad.upper())]

def process_single_file(filepath, unidad, anio, mes, mes_num):
    print(f"Iniciando actualización incremental: {unidad} {mes} {anio}...")
    api_cache = load_cache()
    
    garantia_data = load_existing_json(output_js, 'PRELOADED_DATA')
    servicio_data = load_existing_json(output_svc, 'PRELOADED_SERVICIO')
    parts_data = load_existing_json(output_pts, 'partsData')
    seguimiento_data = load_existing_json(output_seg, 'PRELOADED_SEGUIMIENTO')
    reportes_data = load_existing_json(output_rep, 'REPORTES_DATA')
    
    # Remover registros viejos (excepto para seguimiento, que mantiene el historial)
    garantia_data = remove_existing_period(garantia_data, unidad, anio, mes)
    servicio_data = remove_existing_period(servicio_data, unidad, anio, mes)
    parts_data = remove_existing_period(parts_data, unidad, anio, mes)
    reportes_data = remove_existing_period(reportes_data, unidad, anio, mes)
    
    cnt_g, cnt_s, cnt_p, cnt_seg, cnt_rep = 0, 0, 0, 0, 0
    existing_seg = {f"{x.get('unidad_negocio', '')}-{x.get('ot', '')}" for x in seguimiento_data}
    
    try:
        sheet_names = xlsx_parser.get_xlsx_sheet_names(filepath)
        ot_sheet_name = None
        for name in sheet_names:
            if name.strip().upper() in ('OT', 'ESTADO DE OT'):
                ot_sheet_name = name
                break
        if not ot_sheet_name:
            ot_sheet_name = sheet_names[0] if sheet_names else 'OT'
            
        parser_generator = xlsx_parser.read_xlsx_rows_smart(filepath, ot_sheet_name)
        h = None
        
        for row, header_map in parser_generator:
            if header_map:
                h = header_map
                # Unificar indices
                ot_i = h.get('NO. OT', h.get('NO. OT/MR', -1))
                fecha_i = next((idx for k, idx in h.items() if "FECHA Y HR" in k or "FECHA DE CREACION" in k or "FECHA Y HORA" in k or "FECHA DE INGRESO" in k), -1)
                marca_i = h.get('MARCA', -1)
                rms_i = h.get('RMS', 23) if unidad.upper() == 'CS' else h.get('RMS EVAPORADOR', 19)
                rms_c_i = h.get('RMS CONDENSADOR', 20) if unidad.upper() != 'CS' else -1
                desc_i = h.get('DESCRIPCION DEL EQUIPO', h.get('DESCRIPCION DEL EVAPORADOR', -1))
                cant_i = h.get('CANT2', h.get('CANT', -1))
                tipo_i = next((idx for k, idx in h.items() if "TIPO DE GARANT" in clean_text(k) or "TIPO GARANT" in clean_text(k)), -1)
                acep_i = h.get('ACEPTACION', -1)
                link_i = h.get('LINK OT DIGITAL', -1)
                
                # Indices específicos para seguimiento
                validador_garantia_i = next((idx for k, idx in h.items() if "VALIDADOR DE GARANTI" in k or "VALIDACION DE GARANTIA" in k), 9)
                boleta_rnn_i = next((idx for k, idx in h.items() if "BOLETA/RNN" in k or "BOLETA" in k or "RNN" in k), 26)
                actividad_i = next((idx for k, idx in h.items() if "ACTIVIDAD" in k), -1 if unidad.upper() == "CS" else 9)
                externo_rnn_i = next((idx for k, idx in h.items() if "EXTERNO/RNN" in k or "EXTERNO" in k), 3)

                # CS specific
                cli_i = next((idx for k, idx in h.items() if "CLIENTE" in k or "NOMBRE" in k), -1)
                npp_i = next((idx for k, idx in h.items() if k == "NPP" or "NPP" in k), 18)
                mod_i = h.get('MODELO', -1)
                ser_i = next((idx for k, idx in h.items() if "SERIE" in k), -1)
                fd_i = h.get('FECHA Y HORA DE ENTREGA DE DIAGNOSTICO', -1)
                ff_i = h.get('FECHA Y HORA DE FINALIZACION DE OT', -1)
                estatus_i = h.get('ESTATUS', -1)

                # Maestros specific
                mod_e_i = h.get('MODELO EVARPORADOR', h.get('MODELO EVAPORADOR', -1))
                mod_c_i = h.get('MODELO DEL CONDENSADOR', h.get('MODELO CONDENSADOR', -1))
                ser_e_i = h.get('SERIE EVAPORADOR', -1)
                ser_c_i = h.get('SERIE CONDENSADOR', -1)
                desc_e_i = h.get('DESCRIPCION DEL EVAPORADOR', -1)
                desc_c_i = h.get('DESCRIPCION DEL CONDENSADOR', -1)
                fe_i = h.get('FECHA Y HORA DE FIN DE EJECUCION', -1)

                seg_map = {f"{x.get('unidad_negocio', '')}-{x.get('ot', '')}": x for x in seguimiento_data}
                continue
                
            if h:
                try:
                    tipo = safe_str(row[tipo_i] if tipo_i >= 0 and tipo_i < len(row) else None).upper()
                    
                    acep = safe_str(row[acep_i] if acep_i >= 0 and acep_i < len(row) else None).upper()
                    desc = safe_str(row[desc_i] if desc_i >= 0 and desc_i < len(row) else None, '')
                    marca = normalize_brand(row[marca_i] if marca_i >= 0 and marca_i < len(row) else None, desc)
                    if unidad.upper() == 'CS':
                        rms = clean_rms(row[rms_i] if rms_i >= 0 and rms_i < len(row) else None)
                    else:
                        rms_e = clean_rms(row[rms_i] if rms_i >= 0 and rms_i < len(row) else None)
                        rms_c = clean_rms(row[rms_c_i] if rms_c_i >= 0 and rms_c_i < len(row) else None)
                        rms = " / ".join([x for x in (rms_e, rms_c) if x])
                    cant = safe_int(row[cant_i] if cant_i >= 0 and cant_i < len(row) else None, 1)
                    ot_n = safe_str(row[ot_i] if ot_i >= 0 and ot_i < len(row) else None, '')
                    link = safe_str(row[link_i] if link_i >= 0 and link_i < len(row) else None, '')
                    fecha = row[fecha_i] if fecha_i >= 0 and fecha_i < len(row) else ""
                    
                    base = {
                        "marca": marca, "rms": rms, "descripcion": desc,
                        "fecha": fecha, "anio": int(anio), "mes": mes, "mesNum": int(mes_num),
                        "ot": ot_n, "unidad_negocio": unidad.upper()
                    }
                    
                    # Servicios (tab Servicios)
                    if tipo and "SERVICIO" in tipo and "GARANTIA" not in tipo:
                        servicio_data.append(base)
                        cnt_s += 1

                    # ----------------- SEGUIMIENTO DE TRAMITES -----------------
                    es_seguimiento = False
                    no_caso = ""
                    estado_inicial = "Pendiente de Subir"
                    
                    if unidad.upper() == 'CS':
                        # CS Logic
                        validador_garantia_val = safe_str(row[validador_garantia_i] if validador_garantia_i < len(row) else None).upper()
                        boleta_rnn_val = safe_str(row[boleta_rnn_i] if boleta_rnn_i < len(row) else None).strip()
                        
                        if "DENTRO" in validador_garantia_val:
                            # Es un reclamo de CS
                            es_seguimiento = True
                            
                            # Validar nomenclatura de LG e Hisense
                            if "LG" in marca:
                                # LG: RNN + 12 digitos
                                rnn_match = re.search(r'RNN\d{12}', boleta_rnn_val, re.IGNORECASE)
                                if rnn_match:
                                    no_caso = rnn_match.group(0).upper()
                                    estado_inicial = "Subido a Portal (Abierto)"
                                else:
                                    no_caso = "Falta trámite en portal"
                                    estado_inicial = "Pendiente de Subir"
                            elif "HISENSE" in marca:
                                # Hisense: 9 digitos
                                his_match = re.search(r'\b\d{9}\b', boleta_rnn_val)
                                if his_match:
                                    no_caso = his_match.group(0)
                                    estado_inicial = "Subido a Portal (Abierto)"
                                else:
                                    no_caso = "Falta trámite en portal"
                                    estado_inicial = "Pendiente de Subir"
                            else:
                                # Otras marcas
                                no_caso = boleta_rnn_val
                                if no_caso:
                                    estado_inicial = "Subido a Portal (Abierto)"
                                else:
                                    estado_inicial = "Pendiente de Subir"
                    else:
                        # MAESTROS Logic
                        # Solo LG y Hisense
                        if "LG" in marca or "HISENSE" in marca:
                            actividad_val = safe_str(row[actividad_i] if actividad_i < len(row) else None).upper()
                            externo_rnn_val = safe_str(row[externo_rnn_i] if externo_rnn_i < len(row) else None).strip()
                            
                            if "RECLAMO" in actividad_val:
                                es_seguimiento = True
                                
                                if "LG" in marca:
                                    rnn_match = re.search(r'RNN\d{12}', externo_rnn_val, re.IGNORECASE)
                                    if rnn_match:
                                        no_caso = rnn_match.group(0).upper()
                                        estado_inicial = "Subido a Portal (Abierto)"
                                    else:
                                        no_caso = "Falta trámite en portal"
                                        estado_inicial = "Pendiente de Subir"
                                elif "HISENSE" in marca:
                                    his_match = re.search(r'\b\d{9}\b', externo_rnn_val)
                                    if his_match:
                                        no_caso = his_match.group(0)
                                        estado_inicial = "Subido a Portal (Abierto)"
                                    else:
                                        no_caso = "Falta trámite en portal"
                                        estado_inicial = "Pendiente de Subir"

                    # Guardar en seguimiento
                    if es_seguimiento and ot_n:
                        key = f"{unidad.upper()}-{ot_n}"
                        if key not in seg_map:
                            # Agregar nuevo
                            seguimiento_data.append({
                                "ot": ot_n, "marca": marca, "descripcion": desc,
                                "fecha_ingreso": fecha, "unidad_negocio": unidad.upper(),
                                "anio": int(anio), "mes": mes, "mesNum": int(mes_num),
                                "estado": estado_inicial, "notes": "", "fecha_estimada": "",
                                "no_caso_portal": no_caso, "fecha_cierre_portal": "", "monto_mano_obra": 0
                            })
                            seg_map[key] = seguimiento_data[-1]
                            cnt_seg += 1
                        else:
                            # Actualizar si no está cerrado
                            existing_rec = seg_map[key]
                            if existing_rec.get("estado") != "Reclamado/Cerrado":
                                old_caso = existing_rec.get("no_caso_portal", "")
                                if (not old_caso or old_caso == "Falta trámite en portal") and no_caso and no_caso != "Falta trámite en portal":
                                    existing_rec["no_caso_portal"] = no_caso
                                    existing_rec["estado"] = "Subido a Portal (Abierto)"
                                if not existing_rec.get("descripcion") and desc:
                                    existing_rec["descripcion"] = desc
                                if not existing_rec.get("fecha_ingreso") and fecha:
                                    existing_rec["fecha_ingreso"] = fecha
                                # También podemos actualizar la marca o el mes/año
                                if not existing_rec.get("marca") and marca:
                                    existing_rec["marca"] = marca
                                existing_rec["anio"] = int(anio)
                                existing_rec["mes"] = mes
                                existing_rec["mesNum"] = int(mes_num)
                        
                    # Repuestos
                    es_parcial = 'PARCIAL' in tipo
                    es_svc_apro = 'SERVICIO' in tipo and acep == 'SI'
                    if es_parcial or es_svc_apro:
                        order_code = extract_order_code(link)
                        if order_code:
                            parts = fetch_order_parts(order_code, api_cache)
                            for p in parts:
                                if p and isinstance(p, dict):
                                    desc_part = p.get('descripcion', '')
                                    if is_spare_part(desc_part):
                                        part_code = extract_part_code(p)
                                        clean_desc = clean_item_description(desc_part, part_code)
                                        cant_part = safe_int(p.get('cantidad'), 1)
                                        parts_data.append({
                                            "ot": ot_n, "marca": marca, "codigo_repuesto": part_code,
                                            "descripcion": clean_desc, "cantidad": cant_part,
                                            "tipo_garantia": tipo, "aceptacion": acep, "link": link,
                                            "fecha": fecha, "anio": int(anio), "mes": mes, "mesNum": int(mes_num),
                                            "unidad_negocio": unidad.upper()
                                        })
                                        cnt_p += 1
                        
                    # ----------------- REPORTE DE GARANTIAS POR MARCA -----------------
                    cli = safe_str(row[cli_i] if cli_i >= 0 and cli_i < len(row) else '')
                    act_raw = safe_str(row[actividad_i] if actividad_i >= 0 and actividad_i < len(row) else '')
                    act_norm = clean_text(act_raw)
                    tipo_norm = re.sub(r'\s+', ' ', clean_text(tipo)).strip()
                    val_raw = safe_str(row[validador_garantia_i] if validador_garantia_i >= 0 and validador_garantia_i < len(row) else '')
                    val_norm = clean_text(val_raw)
                    boleta_val = safe_str(row[boleta_rnn_i] if unidad.upper() == 'CS' and boleta_rnn_i >= 0 and boleta_rnn_i < len(row) else (row[externo_rnn_i] if unidad.upper() != 'CS' and externo_rnn_i >= 0 and externo_rnn_i < len(row) else ''))

                    if unidad.upper() == 'CS':
                        npp_val = safe_str(row[npp_i] if npp_i >= 0 and npp_i < len(row) else '')
                        mod_val = safe_str(row[mod_i] if mod_i >= 0 and mod_i < len(row) else '')
                        ser = safe_str(row[ser_i] if ser_i >= 0 and ser_i < len(row) else '')
                        # En CS, Col S (NPP) es la columna oficial para modelo (sin mezclar jamás con RMS Col X)
                        if npp_val and npp_val not in ('--', '-', '0', 'N/A', '#N/A', 'None'):
                            modelo_rep = npp_val
                        elif mod_val and mod_val not in ('--', '-', '0', 'N/A', '#N/A', 'None'):
                            modelo_rep = mod_val
                        else:
                            modelo_rep = ''
                        desc_rep = desc if is_valid_desc(desc) else (act_raw if is_valid_desc(act_raw) else desc)
                    else:
                        mod_e = safe_str(row[mod_e_i] if mod_e_i >= 0 and mod_e_i < len(row) else '')
                        mod_c = safe_str(row[mod_c_i] if mod_c_i >= 0 and mod_c_i < len(row) else '')
                        ser_e = safe_str(row[ser_e_i] if ser_e_i >= 0 and ser_e_i < len(row) else '')
                        ser_c = safe_str(row[ser_c_i] if ser_c_i >= 0 and ser_c_i < len(row) else '')
                        desc_e = safe_str(row[desc_e_i] if desc_e_i >= 0 and desc_e_i < len(row) else '')
                        desc_c = safe_str(row[desc_c_i] if desc_c_i >= 0 and desc_c_i < len(row) else '')
                        desc_list = [d for d in (desc_e, desc_c) if is_valid_desc(d)]
                        desc_rep = " / ".join(desc_list) if desc_list else (act_raw if is_valid_desc(act_raw) else desc)
                        # En Maestros, Col V (modelo evaporador) / Col X (modelo condensador) sin mezclar jamás con RMS
                        mod_list = [m for m in (mod_e, mod_c) if m and m not in ('--', '-', '0', 'N/A', '#N/A', 'None')]
                        modelo_rep = " / ".join(mod_list) if mod_list else ''
                        ser_list = [s for s in (ser_e, ser_c) if s and s not in ('--', '0')]
                        ser = " / ".join(ser_list)

                    # REGLA 1: Excluir servicios y NO APLICA GARANTIA
                    if "NO APLICA" in tipo_norm:
                        continue
                    if "SERVICIO" in tipo_norm and "GARANTIA" not in tipo_norm:
                        continue
                    if any(x in act_norm for x in ["INSTALACION", "VISITA FUTURA INST", "MANTENIMIENTO", "DESINSTALACION", "REINSTALACION"]):
                        continue
                    if tipo_norm in ["ARMADO Y PRUEBA", "TRASFERENCIA VIA SISTEMA", "MANTO POSTVENTA"]:
                        continue

                    is_warranty = False
                    if unidad.upper() == 'CS':
                        if "GARANTIA" in tipo_norm or "DENTRO" in val_norm or tipo_norm in ["TRABAJANDO CORRECTAMENTE", "ACTIVO", "INV TIENDA"]:
                            is_warranty = True
                    else:
                        if "RECLAMO" in act_norm or "GARANTIA" in tipo_norm or "ASUME TIENDA" in tipo_norm:
                            is_warranty = True

                    if not is_warranty:
                        continue

                    # REGLA 2: Hisense y LG número de orden de portal (si no existe, va en blanco para auditoría de usuarios)
                    no_caso = ""
                    if "HISENSE" in marca:
                        m9 = re.search(r'\b(2\d{8})\b', boleta_val)
                        if not m9:
                            row_s = " ".join(str(c) for c in row if c is not None)
                            m9 = re.search(r'\b(2\d{8})\b', row_s)
                        if m9:
                            no_caso = m9.group(1)
                    elif "LG" in marca:
                        mrnn = re.search(r'RNN\d{12}', boleta_val, re.IGNORECASE)
                        if not mrnn:
                            row_s = " ".join(str(c) for c in row if c is not None)
                            mrnn = re.search(r'RNN\d{12}', row_s, re.IGNORECASE)
                        if mrnn:
                            no_caso = mrnn.group(0).upper()

                    # Categoría y Tiempos de Respuesta
                    categoria = classify_category(desc_rep, marca, act_raw, modelo_rep)
                    estatus_val = safe_str(row[estatus_i] if estatus_i >= 0 and estatus_i < len(row) else None).upper()
                    
                    dt_i = parse_dt(fecha)
                    fd_raw = row[fd_i] if unidad.upper() == 'CS' and fd_i >= 0 and fd_i < len(row) else (row[fe_i] if unidad.upper() != 'CS' and fe_i >= 0 and fe_i < len(row) else None)
                    ff_raw = row[ff_i] if ff_i >= 0 and ff_i < len(row) else None
                    
                    dt_d = parse_dt(fd_raw)
                    dt_f = parse_dt(ff_raw)
                    
                    dias_diag = None
                    dias_cierre = None
                    
                    if dt_i:
                        if dt_d and dt_d >= dt_i:
                            d_val = (dt_d - dt_i).total_seconds() / 86400.0
                            if d_val <= 120:
                                dias_diag = round(d_val, 1)
                        if dt_f and dt_f >= dt_i:
                            f_val = (dt_f - dt_i).total_seconds() / 86400.0
                            if f_val <= 180:
                                dias_cierre = round(f_val, 1)

                    if ot_n and marca and marca != "DESCONOCIDA":
                        is_strict_warranty = tipo_norm in ("GARANTIA TOTAL", "GARANTIA PARCIAL")
                        if is_strict_warranty:
                            rms_gar = rms if rms else "N/A"
                            garantia_data.append({
                                "marca": marca,
                                "rms": rms_gar,
                                "descripcion": desc_rep,
                                "modelo": modelo_rep,
                                "categoria": categoria,
                                "fecha": fecha,
                                "anio": int(anio),
                                "mes": mes,
                                "mesNum": int(mes_num),
                                "ot": ot_n,
                                "unidad_negocio": unidad.upper(),
                                "tipoGarantia": tipo_norm
                            })
                            cnt_g += 1
                        reportes_data.append({
                            "ot": ot_n,
                            "marca": marca,
                            "no_caso_marca": no_caso,
                            "cliente": cli,
                            "descripcion": desc_rep,
                            "modelo": modelo_rep,
                            "rms": rms,
                            "serie": ser,
                            "fecha": fecha,
                            "anio": int(anio),
                            "mes": mes,
                            "mesNum": int(mes_num),
                            "tipo_garantia": tipo if tipo else (val_raw.upper() if unidad.upper() == 'CS' else act_raw.upper()),
                            "categoria": categoria,
                            "estatus": estatus_val,
                            "fecha_diagnostico": fd_raw if isinstance(fd_raw, str) else "",
                            "fecha_cierre": ff_raw if isinstance(ff_raw, str) else "",
                            "dias_diagnostico": dias_diag,
                            "dias_cierre": dias_cierre,
                            "link": link,
                            "unidad_negocio": unidad.upper()
                        })
                        cnt_rep += 1

                except Exception as row_ex:
                    print(f"Error procesando fila {row[:4] if row else 'vacia'}: {row_ex}")
    except Exception as e:
        print(f"Error procesando {filepath}: {e}")
        import traceback; traceback.print_exc()
    finally:
        pass

    # Guardar cache y archivos
    save_cache(api_cache)
    file_reg = scan_stored_files(garantia_data)
    save_json(output_js, 'PRELOADED_DATA', garantia_data, "Garantias", "PRELOADED_META", file_reg)
    save_json(output_svc, 'PRELOADED_SERVICIO', servicio_data, "Servicios", "PRELOADED_META_SVC", file_reg)
    save_json(output_pts, 'partsData', parts_data, "Repuestos", "PARTS_META", file_reg)
    save_json(output_seg, 'PRELOADED_SEGUIMIENTO', seguimiento_data, "Seguimiento", "SEGUIMIENTO_META", file_reg)
    save_json(output_rep, 'REPORTES_DATA', reportes_data, "Reportes Marcas", "REPORTES_META", file_reg)
    
    print(f"Finalizado: {cnt_g} garantias, {cnt_s} servicios, {cnt_p} repuestos, {cnt_seg} nuevos seguimientos, {cnt_rep} reportes agregados.")
    return True

if __name__ == "__main__":
    reg = scan_stored_files()
    print(f"Scanned files count: {len(reg)}")
    if len(reg) > 0:
        print(f"Sample file: {reg[0]}")
    
    garantia_data = load_existing_json(output_js, 'PRELOADED_DATA')
    servicio_data = load_existing_json(output_svc, 'PRELOADED_SERVICIO')
    parts_data = load_existing_json(output_pts, 'partsData')
    seguimiento_data = load_existing_json(output_seg, 'PRELOADED_SEGUIMIENTO')
    reportes_data = load_existing_json(output_rep, 'REPORTES_DATA')
    
    save_json(output_js, 'PRELOADED_DATA', garantia_data, "Garantias", "PRELOADED_META", reg)
    save_json(output_svc, 'PRELOADED_SERVICIO', servicio_data, "Servicios", "PRELOADED_META_SVC", reg)
    save_json(output_pts, 'partsData', parts_data, "Repuestos", "PARTS_META", reg)
    save_json(output_seg, 'PRELOADED_SEGUIMIENTO', seguimiento_data, "Seguimiento", "SEGUIMIENTO_META", reg)
    save_json(output_rep, 'REPORTES_DATA', reportes_data, "Reportes Marcas", "REPORTES_META", reg)
    print("Preloaded files metadata populated in all JS files.")

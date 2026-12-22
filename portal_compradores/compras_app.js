/* ============================================================================
 * SINSA • Portal de Calidad y Garantías para Compradores
 * 100% Solo lectura • Sin PII • Simulador local de % de Falla por RMS
 * ============================================================================ */
(function () {
    'use strict';

    const MESES = [
        { num: 1, name: 'ENERO', short: 'Ene' },
        { num: 2, name: 'FEBRERO', short: 'Feb' },
        { num: 3, name: 'MARZO', short: 'Mar' },
        { num: 4, name: 'ABRIL', short: 'Abr' },
        { num: 5, name: 'MAYO', short: 'May' },
        { num: 6, name: 'JUNIO', short: 'Jun' },
        { num: 7, name: 'JULIO', short: 'Jul' },
        { num: 8, name: 'AGOSTO', short: 'Ago' },
        { num: 9, name: 'SEPTIEMBRE', short: 'Sep' },
        { num: 10, name: 'OCTUBRE', short: 'Oct' },
        { num: 11, name: 'NOVIEMBRE', short: 'Nov' },
        { num: 12, name: 'DICIEMBRE', short: 'Dic' }
    ];

    const MESES_NUM_MAP = {};
    MESES.forEach(m => { MESES_NUM_MAP[m.name] = m.num; MESES_NUM_MAP[m.num] = m; });

    const LS_KEYS = {
        MIS_MARCAS: 'sinsa_comprador_mis_marcas',
        SIM_QTY: 'sinsa_comprador_sim_qty',
        PASTED_RMS: 'sinsa_comprador_pasted_rms'
    };

    // Estado global
    const state = {
        rawData: [],
        meta: {},
        allBrands: [],
        allCategories: [],
        allYears: [],
        selectedBrands: new Set(), // vacío = todas
        categoria: 'ALL',
        tipo: 'ALL',
        unidad: 'ALL',
        desdeYM: 0,
        hastaYM: 0,
        search: '',
        onlySimulated: false,
        pageSize: 25,
        page: 1,
        sortCol: 'totalFallas',
        sortDir: 'desc',
        simQuantities: {}, // { simKey: number }
        pastedRmsSet: new Set(),
        filteredRecords: [],
        groupedAll: [],
        groupedDisplay: [],
        groupByKey: new Map(),
        topChartRows: []
    };

    let chartTop = null;
    let chartTrend = null;
    let toastTimer = null;

    // Utilitarios
    function escHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function normalizeRms(raw) {
        if (raw == null) return '';
        let s = String(raw).trim();
        if (!s) return '';
        const up = s.toUpperCase();
        if (['N/A', '#N/A', 'NA', 'NONE', 'NULL', '-', '--', '0', '*'].includes(up)) return '';
        if (/^\d+\.0+$/.test(s)) {
            s = s.replace(/\.0+$/, '');
        }
        return s.toUpperCase();
    }

    function ymValue(anio, mesNum) {
        return Number(anio) * 100 + Number(mesNum);
    }

    function formatYmLabel(ym) {
        const y = Math.floor(ym / 100);
        const m = ym % 100;
        const obj = MESES_NUM_MAP[m];
        return (obj ? obj.short : m) + ' ' + y;
    }

    function formatNumber(n) {
        return Number(n || 0).toLocaleString('es-NI');
    }

    function formatPct(val) {
        if (val == null || !isFinite(val)) return '—';
        return val.toFixed(2) + '%';
    }

    function getSemaphore(pct) {
        if (pct == null || !isFinite(pct)) {
            return { level: 'none', label: 'Sin simular', cls: 'badge-neutral', excelBg: 'F1F5F9', excelFg: '64748B' };
        }
        if (pct < 2) {
            return { level: 'green', label: 'Saludable', cls: 'badge-green', excelBg: 'DCFCE7', excelFg: '166534' };
        }
        if (pct <= 5) {
            return { level: 'amber', label: 'Atención', cls: 'badge-amber', excelBg: 'FEF3C7', excelFg: '92400E' };
        }
        return { level: 'red', label: 'Crítico', cls: 'badge-red', excelBg: 'FEE2E2', excelFg: '991B1B' };
    }

    function showToast(msg, isError) {
        const el = document.getElementById('toast');
        if (!el) return;
        el.textContent = msg;
        el.className = 'fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-xl text-xs font-bold animate-fadeIn border ' +
            (isError
                ? 'bg-red-900 text-white border-red-400'
                : 'bg-[#1E3524] text-white border-[#6CAE2A]');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.classList.add('hidden'); }, 3000);
    }

    function loadLocalStorage() {
        try {
            const rawQty = localStorage.getItem(LS_KEYS.SIM_QTY);
            if (rawQty) {
                const obj = JSON.parse(rawQty);
                if (obj && typeof obj === 'object') {
                    Object.keys(obj).forEach(k => {
                        const v = Number(obj[k]);
                        if (isFinite(v) && v > 0) state.simQuantities[k] = v;
                    });
                }
            }
            const rawPasted = localStorage.getItem(LS_KEYS.PASTED_RMS);
            if (rawPasted) {
                const arr = JSON.parse(rawPasted);
                if (Array.isArray(arr)) {
                    arr.forEach(x => {
                        const r = normalizeRms(x);
                        if (r) state.pastedRmsSet.add(r);
                    });
                }
            }
        } catch (e) {}
    }

    function saveSimStorage() {
        try {
            localStorage.setItem(LS_KEYS.SIM_QTY, JSON.stringify(state.simQuantities));
            localStorage.setItem(LS_KEYS.PASTED_RMS, JSON.stringify(Array.from(state.pastedRmsSet)));
        } catch (e) {}
    }

    function getSavedBrands() {
        try {
            const raw = localStorage.getItem(LS_KEYS.MIS_MARCAS);
            if (!raw) return [];
            const arr = JSON.parse(raw);
            return Array.isArray(arr) ? arr.filter(b => state.allBrands.includes(b)) : [];
        } catch (e) {
            return [];
        }
    }

    function getSimKey(row) {
        if (row.rmsNorm) return row.rmsNorm;
        return row.key;
    }

    // Inicialización de datos
    function initData() {
        state.rawData = Array.isArray(window.PRELOADED_DATA) ? window.PRELOADED_DATA : [];
        state.meta = window.PRELOADED_META || {};

        const brandSet = new Set();
        const catSet = new Set();
        const yearSet = new Set();
        let minYM = Infinity;
        let maxYM = 0;

        state.rawData.forEach(r => {
            if (r.marca) brandSet.add(String(r.marca).trim().toUpperCase());
            if (r.categoria) catSet.add(String(r.categoria).trim());
            const y = Number(r.anio);
            const m = Number(r.mesNum) || MESES_NUM_MAP[String(r.mes || '').toUpperCase()] || 0;
            if (y && m) {
                yearSet.add(y);
                const ym = ymValue(y, m);
                if (ym < minYM) minYM = ym;
                if (ym > maxYM) maxYM = ym;
            }
        });

        state.allBrands = Array.from(brandSet).sort((a, b) => a.localeCompare(b, 'es'));
        state.allCategories = Array.from(catSet).sort((a, b) => a.localeCompare(b, 'es'));
        state.allYears = Array.from(yearSet).sort((a, b) => a - b);
        state.minYM = minYM === Infinity ? 202501 : minYM;
        state.maxYM = maxYM === 0 ? 202612 : maxYM;

        // Coverage header
        const covEl = document.getElementById('header-coverage');
        if (covEl) {
            const filesCount = state.meta.archivosProcessados || (state.meta.listaArchivos ? state.meta.listaArchivos.length : 0);
            const rangeText = state.rawData.length
                ? `${formatYmLabel(state.minYM)} – ${formatYmLabel(state.maxYM)}`
                : 'Sin datos';
            covEl.textContent = `${formatNumber(state.rawData.length)} garantías · ${filesCount} archivos (${rangeText})`;
        }

        // Poblar categorías
        const catSel = document.getElementById('filter-categoria');
        if (catSel) {
            catSel.innerHTML = '<option value="ALL">Todas las Categorías</option>' +
                state.allCategories.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
        }

        // Poblar selects de período
        const populateMes = (id) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.innerHTML = MESES.map(m => `<option value="${m.num}">${m.name}</option>`).join('');
        };
        const populateAnio = (id) => {
            const el = document.getElementById(id);
            if (!el) return;
            const years = state.allYears.length ? state.allYears : [2025, 2026];
            el.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
        };
        populateMes('desde-mes');
        populateMes('hasta-mes');
        populateAnio('desde-anio');
        populateAnio('hasta-anio');

        // Rango por defecto: último año disponible (ej. ENE 2026 a DIC 2026)
        const defaultYear = state.allYears.includes(2026)
            ? 2026
            : (state.allYears.length ? state.allYears[state.allYears.length - 1] : 2026);
        setPeriod(defaultYear, 1, defaultYear, 12, defaultYear === 2026 ? '2026' : null);

        renderBrandCheckboxes('');
        updateBrandLabelAndChips();
    }

    function setPeriod(dYear, dMonth, hYear, hMonth, activeQuick) {
        const dA = document.getElementById('desde-anio');
        const dM = document.getElementById('desde-mes');
        const hA = document.getElementById('hasta-anio');
        const hM = document.getElementById('hasta-mes');
        if (dA) dA.value = String(dYear);
        if (dM) dM.value = String(dMonth);
        if (hA) hA.value = String(hYear);
        if (hM) hM.value = String(hMonth);
        state.desdeYM = ymValue(dYear, dMonth);
        state.hastaYM = ymValue(hYear, hMonth);

        document.querySelectorAll('[data-quick]').forEach(btn => {
            btn.classList.toggle('active', activeQuick != null && btn.dataset.quick === activeQuick);
        });
    }

    function applyQuickRange(kind) {
        const maxY = Math.floor(state.maxYM / 100);
        const maxM = state.maxYM % 100;
        const minY = Math.floor(state.minYM / 100);
        const minM = state.minYM % 100;

        if (kind === '3m' || kind === '6m') {
            const monthsBack = kind === '3m' ? 2 : 5;
            let totalM = (maxY * 12 + (maxM - 1)) - monthsBack;
            let dY = Math.floor(totalM / 12);
            let dM = (totalM % 12) + 1;
            if (ymValue(dY, dM) < state.minYM) {
                dY = minY;
                dM = minM;
            }
            setPeriod(dY, dM, maxY, maxM, kind);
        } else if (kind === '2026' && state.allYears.includes(2026)) {
            setPeriod(2026, 1, 2026, 12, '2026');
        } else if (kind === '2025' && state.allYears.includes(2025)) {
            setPeriod(2025, 1, 2025, 12, '2025');
        } else if (kind === 'all') {
            setPeriod(minY, minM, maxY, maxM, 'all');
        }
        state.page = 1;
        applyFiltersAndRender();
    }

    // Selector multi-marca
    function renderBrandCheckboxes(query) {
        const wrap = document.getElementById('marca-checkboxes');
        if (!wrap) return;
        const q = (query || '').trim().toUpperCase();
        const list = q ? state.allBrands.filter(b => b.includes(q)) : state.allBrands;

        if (list.length === 0) {
            wrap.innerHTML = '<div class="text-xs text-center text-[var(--text-muted)] py-4">No se encontraron marcas</div>';
            return;
        }

        wrap.innerHTML = list.map(b => {
            const checked = state.selectedBrands.has(b) ? 'checked' : '';
            return `<label class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--row-hover)] cursor-pointer text-xs font-semibold text-[var(--text-main)]">
                <input type="checkbox" value="${escHtml(b)}" ${checked} class="marca-cb w-4 h-4 rounded accent-[#4E8C1C]">
                <span class="truncate">${escHtml(b)}</span>
            </label>`;
        }).join('');

        wrap.querySelectorAll('.marca-cb').forEach(cb => {
            cb.addEventListener('change', () => {
                if (cb.checked) state.selectedBrands.add(cb.value);
                else state.selectedBrands.delete(cb.value);
                updateBrandLabelAndChips();
                state.page = 1;
                applyFiltersAndRender();
            });
        });
    }

    function updateBrandLabelAndChips() {
        const label = document.getElementById('marca-label');
        const selCount = document.getElementById('marca-sel-count');
        const chips = document.getElementById('active-brand-chips');
        const count = state.selectedBrands.size;

        if (count === 0) {
            if (label) label.textContent = `Todas las Marcas (${state.allBrands.length})`;
            if (selCount) selCount.textContent = 'Todas';
            if (chips) {
                chips.classList.add('hidden');
                chips.innerHTML = '';
            }
        } else {
            const arr = Array.from(state.selectedBrands).sort((a, b) => a.localeCompare(b, 'es'));
            if (label) {
                label.textContent = count === 1 ? arr[0] : `${count} marcas seleccionadas`;
            }
            if (selCount) selCount.textContent = `${count} sel.`;
            if (chips) {
                chips.classList.remove('hidden');
                chips.innerHTML = '<span class="text-[11px] font-bold text-[var(--text-muted)] mr-1">Activas:</span>' +
                    arr.map(b => `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EEF5E8] text-[#3F7316] dark:bg-[#1E3524] dark:text-[#A8DF76] border border-[#CFE4C0] dark:border-[#2E5238]">
                        ${escHtml(b)}
                        <button type="button" data-remove-brand="${escHtml(b)}" class="hover:text-red-600 cursor-pointer font-black leading-none">&times;</button>
                    </span>`).join('');
                chips.querySelectorAll('[data-remove-brand]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        state.selectedBrands.delete(btn.dataset.removeBrand);
                        renderBrandCheckboxes(document.getElementById('marca-search')?.value || '');
                        updateBrandLabelAndChips();
                        state.page = 1;
                        applyFiltersAndRender();
                    });
                });
            }
        }
    }

    // Filtrado y agrupación por RMS
    function applyFiltersAndRender() {
        const dYM = Math.min(state.desdeYM, state.hastaYM);
        const hYM = Math.max(state.desdeYM, state.hastaYM);

        // 1. Filtrar registros base
        state.filteredRecords = state.rawData.filter(r => {
            const y = Number(r.anio);
            const m = Number(r.mesNum) || MESES_NUM_MAP[String(r.mes || '').toUpperCase()] || 0;
            const ym = ymValue(y, m);
            if (ym < dYM || ym > hYM) return false;
            if (state.selectedBrands.size > 0 && !state.selectedBrands.has(String(r.marca || '').trim().toUpperCase())) return false;
            if (state.categoria !== 'ALL' && String(r.categoria || '').trim() !== state.categoria) return false;
            if (state.tipo !== 'ALL' && String(r.tipoGarantia || '').trim().toUpperCase() !== state.tipo) return false;
            if (state.unidad !== 'ALL' && String(r.unidad_negocio || '').trim().toUpperCase() !== state.unidad) return false;
            return true;
        });

        // 2. Agrupar por Marca + RMS (o Marca + SIN_RMS + Modelo/Descripción)
        const map = new Map();
        const foundRmsInPeriod = new Set();

        state.filteredRecords.forEach(r => {
            const marca = String(r.marca || 'SIN MARCA').trim().toUpperCase();
            const rmsNorm = normalizeRms(r.rms);
            const modelo = String(r.modelo || '').trim();
            const desc = String(r.descripcion || '').trim();
            const cat = String(r.categoria || 'Otras Categorías').trim();
            const isTotal = String(r.tipoGarantia || '').toUpperCase().includes('TOTAL');

            const key = rmsNorm
                ? `${marca}||${rmsNorm}`
                : `${marca}||SIN_RMS||${(modelo || desc || 'SIN_DESC').toUpperCase()}`;

            if (rmsNorm) foundRmsInPeriod.add(rmsNorm);

            let entry = map.get(key);
            if (!entry) {
                entry = {
                    key,
                    marca,
                    rmsNorm,
                    rmsDisplay: rmsNorm || 'Sin RMS',
                    modelo: '',
                    descripcion: '',
                    descCounts: new Map(),
                    catCounts: new Map(),
                    parcial: 0,
                    total: 0,
                    totalFallas: 0,
                    sinFallas: false,
                    ots: []
                };
                map.set(key, entry);
            }

            if (desc) {
                entry.descCounts.set(desc, (entry.descCounts.get(desc) || 0) + 1);
            }
            if (cat) {
                entry.catCounts.set(cat, (entry.catCounts.get(cat) || 0) + 1);
            }
            if (!entry.modelo && modelo) entry.modelo = modelo;

            if (isTotal) entry.total += 1;
            else entry.parcial += 1;
            entry.totalFallas += 1;
            entry.ots.push({
                ot: String(r.ot || ''),
                fecha: String(r.fecha || ''),
                mes: String(r.mes || ''),
                anio: r.anio || '',
                unidad: String(r.unidad_negocio || ''),
                tipo: isTotal ? 'GARANTIA TOTAL' : 'GARANTIA PARCIAL'
            });
        });

        // Finalizar mejor descripción y categoría
        const grouped = [];
        map.forEach(entry => {
            let bestDesc = '';
            let bestCount = -1;
            entry.descCounts.forEach((c, d) => {
                if (c > bestCount || (c === bestCount && d.length > bestDesc.length)) {
                    bestCount = c;
                    bestDesc = d;
                }
            });
            entry.descripcion = bestDesc || entry.modelo || 'Sin descripción registrada';

            let bestCat = 'Otras Categorías';
            let bestCatCnt = -1;
            entry.catCounts.forEach((c, ct) => {
                if (c > bestCatCnt) {
                    bestCatCnt = c;
                    bestCat = ct;
                }
            });
            entry.categoria = bestCat;

            entry.ots.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
            entry.simKey = getSimKey(entry);
            grouped.push(entry);
        });

        // 3. Agregar RMS pegados desde Excel con 0 fallas en el período
        const includeZero = document.getElementById('paste-include-zero')?.checked !== false;
        if (includeZero && state.pastedRmsSet.size > 0) {
            state.pastedRmsSet.forEach(rmsNorm => {
                if (!foundRmsInPeriod.has(rmsNorm) && state.simQuantities[rmsNorm] > 0) {
                    grouped.push({
                        key: `LISTA_COMPRADOR||${rmsNorm}`,
                        simKey: rmsNorm,
                        marca: 'Lista Comprador',
                        rmsNorm,
                        rmsDisplay: rmsNorm,
                        modelo: '',
                        descripcion: 'Sin reportes de garantía en el período seleccionado',
                        categoria: '—',
                        parcial: 0,
                        total: 0,
                        totalFallas: 0,
                        sinFallas: true,
                        ots: []
                    });
                }
            });
        }

        state.groupedAll = grouped;
        state.groupByKey = new Map();
        grouped.forEach(g => state.groupByKey.set(g.key, g));

        updateKPIs();
        renderTopProductsChart();
        renderTrendChart();
        updateTableDisplay();
    }

    function getRowMetrics(row) {
        const qty = Number(state.simQuantities[row.simKey]) || 0;
        const hasQty = qty > 0;
        const pctFalla = hasQty ? (row.totalFallas / qty) * 100 : null;
        const pctTotal = hasQty ? (row.total / qty) * 100 : null;
        const sem = getSemaphore(pctFalla);
        return { qty, hasQty, pctFalla, pctTotal, sem };
    }

    function updateKPIs() {
        const total = state.filteredRecords.length;
        let garTotal = 0;
        let garParcial = 0;
        state.filteredRecords.forEach(r => {
            if (String(r.tipoGarantia || '').toUpperCase().includes('TOTAL')) garTotal++;
            else garParcial++;
        });

        const affectedSkus = state.groupedAll.filter(g => !g.sinFallas).length;

        // Métricas globales de simulación sobre las filas visibles en groupedAll
        let simCount = 0;
        let simQtySum = 0;
        let simFallasSum = 0;
        const countedKeys = new Set();

        state.groupedAll.forEach(g => {
            const qty = Number(state.simQuantities[g.simKey]) || 0;
            if (qty > 0) {
                simCount++;
                simFallasSum += g.totalFallas;
                if (!countedKeys.has(g.simKey)) {
                    countedKeys.add(g.simKey);
                    simQtySum += qty;
                }
            }
        });

        document.getElementById('kpi-total-fallas').textContent = formatNumber(total);
        document.getElementById('kpi-total-fallas-sub').textContent =
            `${formatYmLabel(Math.min(state.desdeYM, state.hastaYM))} – ${formatYmLabel(Math.max(state.desdeYM, state.hastaYM))}`;

        document.getElementById('kpi-gar-total').textContent = formatNumber(garTotal);
        document.getElementById('kpi-gar-total-sub').textContent =
            total > 0 ? `${((garTotal / total) * 100).toFixed(1)}% del total de fallas` : '0.0% del total de fallas';

        document.getElementById('kpi-gar-parcial').textContent = formatNumber(garParcial);
        document.getElementById('kpi-gar-parcial-sub').textContent =
            total > 0 ? `${((garParcial / total) * 100).toFixed(1)}% del total de fallas` : '0.0% del total de fallas';

        const simLabel = document.getElementById('kpi-rms-sim-label');
        const simVal = document.getElementById('kpi-rms-sim');
        const simSub = document.getElementById('kpi-rms-sim-sub');
        const simBadge = document.getElementById('kpi-rms-sim-badge');
        const simPill = document.getElementById('sim-summary-pill');

        if (simQtySum > 0) {
            const globalPct = (simFallasSum / simQtySum) * 100;
            const sem = getSemaphore(globalPct);
            simLabel.textContent = 'Tasa Global Simulada';
            simVal.textContent = globalPct.toFixed(2) + '%';
            simVal.className = 'text-3xl font-black tabular-nums ' + (
                sem.level === 'green' ? 'text-[#00A859] dark:text-[#34D399]' :
                sem.level === 'amber' ? 'text-[#C87D12] dark:text-[#FCD34D]' :
                'text-[#DC2626] dark:text-[#F87171]'
            );
            simBadge.textContent = sem.label;
            simBadge.className = `px-2 py-0.5 rounded-full text-[10px] font-extrabold ${sem.cls}`;
            simSub.textContent = `${formatNumber(simFallasSum)} fallas / ${formatNumber(simQtySum)} unid. (${simCount} RMS)`;

            if (simPill) {
                simPill.classList.remove('hidden');
                simPill.textContent = `${simCount} artículo(s) simulado(s) · ${formatNumber(simQtySum)} unid. compradas`;
            }
        } else {
            simLabel.textContent = 'Artículos RMS Afectados';
            simVal.textContent = formatNumber(affectedSkus);
            simVal.className = 'text-3xl font-black text-[#00A859] dark:text-[#34D399] tabular-nums';
            simBadge.className = 'hidden';
            simSub.textContent = 'Ingrese unidades compradas para simular %';
            if (simPill) simPill.classList.add('hidden');
        }
    }

    // Tabla: búsqueda, filtro solo simulados, ordenamiento y paginación
    function updateTableDisplay() {
        const q = state.search.trim().toUpperCase();
        let rows = state.groupedAll.filter(g => {
            if (state.onlySimulated && !(Number(state.simQuantities[g.simKey]) > 0)) return false;
            if (!q) return true;
            return g.rmsDisplay.toUpperCase().includes(q)
                || g.descripcion.toUpperCase().includes(q)
                || g.modelo.toUpperCase().includes(q)
                || g.marca.toUpperCase().includes(q);
        });

        const dir = state.sortDir === 'asc' ? 1 : -1;
        rows.sort((a, b) => {
            const ma = getRowMetrics(a);
            const mb = getRowMetrics(b);
            let va, vb;
            switch (state.sortCol) {
                case 'marca': return a.marca.localeCompare(b.marca, 'es') * dir;
                case 'rms': return a.rmsDisplay.localeCompare(b.rmsDisplay, 'es') * dir;
                case 'parcial': va = a.parcial; vb = b.parcial; break;
                case 'total': va = a.total; vb = b.total; break;
                case 'qty': va = ma.qty; vb = mb.qty; break;
                case 'pctFalla':
                    va = ma.pctFalla == null ? -1 : ma.pctFalla;
                    vb = mb.pctFalla == null ? -1 : mb.pctFalla;
                    break;
                case 'pctTotal':
                    va = ma.pctTotal == null ? -1 : ma.pctTotal;
                    vb = mb.pctTotal == null ? -1 : mb.pctTotal;
                    break;
                case 'totalFallas':
                default:
                    va = a.totalFallas; vb = b.totalFallas; break;
            }
            if (va === vb) return b.totalFallas - a.totalFallas || a.rmsDisplay.localeCompare(b.rmsDisplay, 'es');
            return (va - vb) * dir;
        });

        state.groupedDisplay = rows;
        renderSortIndicators();
        renderTableBody();
    }

    function renderSortIndicators() {
        document.querySelectorAll('th.sortable').forEach(th => {
            const ind = th.querySelector('.sort-ind');
            if (!ind) return;
            if (th.dataset.sort === state.sortCol) {
                ind.textContent = state.sortDir === 'asc' ? '↑' : '↓';
                ind.className = 'sort-ind text-[#4E8C1C] dark:text-[#A8DF76] font-black';
            } else {
                ind.textContent = '↕';
                ind.className = 'sort-ind opacity-40';
            }
        });
    }

    function renderTableBody() {
        const tbody = document.getElementById('products-tbody');
        const countEl = document.getElementById('table-row-count');
        const infoEl = document.getElementById('pagination-info');
        const pagEl = document.getElementById('pagination-controls');
        if (!tbody) return;

        const totalRows = state.groupedDisplay.length;
        const pageSize = state.pageSize === 'ALL' ? Math.max(1, totalRows) : Number(state.pageSize);
        const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
        if (state.page > totalPages) state.page = totalPages;
        if (state.page < 1) state.page = 1;

        const startIdx = (state.page - 1) * pageSize;
        const endIdx = Math.min(totalRows, startIdx + pageSize);
        const slice = state.groupedDisplay.slice(startIdx, endIdx);

        if (countEl) {
            const totalAffected = state.groupedAll.filter(g => !g.sinFallas).length;
            const totalZero = state.groupedAll.filter(g => g.sinFallas).length;
            countEl.textContent = `${formatNumber(totalRows)} artículo(s) mostrado(s)` +
                (totalZero > 0 ? ` (${formatNumber(totalAffected)} con fallas · ${formatNumber(totalZero)} con 0 fallas)` : '');
        }

        if (slice.length === 0) {
            tbody.innerHTML = `<tr>
                <td colspan="11" class="text-center py-12 text-[var(--text-muted)] text-sm">
                    No hay artículos que coincidan con los filtros seleccionados.
                </td>
            </tr>`;
            if (infoEl) infoEl.textContent = '0 resultados';
            if (pagEl) pagEl.innerHTML = '';
            return;
        }

        tbody.innerHTML = slice.map(row => {
            const m = getRowMetrics(row);
            const rmsBadge = row.rmsNorm
                ? `<span class="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-[var(--bg-card-alt)] border border-[var(--border-card)] text-[var(--text-main)]">${escHtml(row.rmsDisplay)}</span>`
                : `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full badge-neutral">Sin RMS</span>`;

            const marcaBadge = row.sinFallas
                ? `<span class="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-[#EEF5E8] text-[#3F7316] dark:bg-[#1E3524] dark:text-[#A8DF76]">Lista Comprador</span>`
                : `<span class="font-extrabold text-xs text-[var(--text-main)]">${escHtml(row.marca)}</span>`;

            const modelLine = row.modelo
                ? `<div class="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">Mod: ${escHtml(row.modelo)}</div>`
                : '';

            const zeroTag = row.sinFallas
                ? `<span class="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded badge-green">0 fallas</span>`
                : '';

            const backupBtn = row.ots.length > 0
                ? `<button type="button" data-open-ots="${escHtml(row.key)}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-[#CFE4C0] dark:border-[#2E5238] bg-[#EEF5E8] dark:bg-[#1E3524] text-[#3F7316] dark:text-[#A8DF76] hover:bg-[#6CAE2A] hover:text-white transition-colors cursor-pointer whitespace-nowrap">
                        Ver OTs (${row.ots.length})
                   </button>`
                : `<span class="text-[11px] text-[var(--text-muted)]">—</span>`;

            return `<tr data-row-key="${escHtml(row.key)}">
                <td class="whitespace-nowrap">${marcaBadge}</td>
                <td class="text-center whitespace-nowrap">${rmsBadge}</td>
                <td class="max-w-[340px]">
                    <div class="font-semibold text-[var(--text-main)] leading-snug line-clamp-2" title="${escHtml(row.descripcion)}">${escHtml(row.descripcion)}${zeroTag}</div>
                    ${modelLine}
                </td>
                <td class="text-center font-bold tabular-nums text-[#C87D12] dark:text-[#FCD34D]">${formatNumber(row.parcial)}</td>
                <td class="text-center font-bold tabular-nums text-[#DC2626] dark:text-[#F87171]">${formatNumber(row.total)}</td>
                <td class="text-center font-black tabular-nums text-[var(--text-main)] text-sm">${formatNumber(row.totalFallas)}</td>
                <td class="text-right">
                    <input type="number" min="0" step="1" placeholder="0"
                        data-sim-key="${escHtml(row.simKey)}"
                        value="${m.hasQty ? m.qty : ''}"
                        class="sim-input ${m.hasQty ? 'has-value' : ''}"
                        aria-label="Unidades compradas para ${escHtml(row.rmsDisplay)}">
                </td>
                <td class="cell-pct-falla text-center font-extrabold tabular-nums">${formatPct(m.pctFalla)}</td>
                <td class="cell-pct-total text-center font-bold tabular-nums text-[var(--text-muted)]">${formatPct(m.pctTotal)}</td>
                <td class="cell-sem text-center whitespace-nowrap">
                    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${m.sem.cls}">${m.sem.label}</span>
                </td>
                <td class="text-center">${backupBtn}</td>
            </tr>`;
        }).join('');

        // Eventos en inputs de simulación (actualización in-place sin perder foco)
        tbody.querySelectorAll('.sim-input').forEach(inp => {
            inp.addEventListener('input', () => {
                const simKey = inp.dataset.simKey;
                const rawVal = inp.value.trim();
                const num = rawVal === '' ? 0 : Math.floor(Number(rawVal));
                if (isFinite(num) && num > 0) {
                    state.simQuantities[simKey] = num;
                    inp.classList.add('has-value');
                } else {
                    delete state.simQuantities[simKey];
                    inp.classList.remove('has-value');
                }
                saveSimStorage();

                // Actualizar in-place todas las filas visibles con ese simKey
                tbody.querySelectorAll('tr[data-row-key]').forEach(tr => {
                    const row = state.groupByKey.get(tr.dataset.rowKey);
                    if (!row || row.simKey !== simKey) return;
                    const m = getRowMetrics(row);
                    const cFalla = tr.querySelector('.cell-pct-falla');
                    const cTotal = tr.querySelector('.cell-pct-total');
                    const cSem = tr.querySelector('.cell-sem');
                    if (cFalla) cFalla.textContent = formatPct(m.pctFalla);
                    if (cTotal) cTotal.textContent = formatPct(m.pctTotal);
                    if (cSem) cSem.innerHTML = `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${m.sem.cls}">${m.sem.label}</span>`;
                });

                updateKPIs();
            });
        });

        // Botones "Ver OTs"
        tbody.querySelectorAll('[data-open-ots]').forEach(btn => {
            btn.addEventListener('click', () => openOtModal(btn.dataset.openOts));
        });

        // Paginación
        if (infoEl) {
            infoEl.textContent = `Mostrando ${formatNumber(startIdx + 1)} – ${formatNumber(endIdx)} de ${formatNumber(totalRows)} artículos`;
        }
        if (pagEl) {
            if (totalPages <= 1) {
                pagEl.innerHTML = '';
            } else {
                const btns = [];
                const mk = (label, p, disabled, active) =>
                    `<button type="button" data-page="${p}" ${disabled ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                        active
                            ? 'bg-[#4E8C1C] text-white border-[#4E8C1C]'
                            : disabled
                                ? 'opacity-40 cursor-not-allowed border-[var(--border-card)] text-[var(--text-muted)]'
                                : 'cursor-pointer border-[var(--border-input)] bg-[var(--bg-card)] text-[var(--text-main)] hover:border-[#6CAE2A]'
                    }">${label}</button>`;
                btns.push(mk('«', 1, state.page === 1, false));
                btns.push(mk('‹', state.page - 1, state.page === 1, false));
                const from = Math.max(1, state.page - 2);
                const to = Math.min(totalPages, state.page + 2);
                for (let p = from; p <= to; p++) btns.push(mk(String(p), p, false, p === state.page));
                btns.push(mk('›', state.page + 1, state.page === totalPages, false));
                btns.push(mk('»', totalPages, state.page === totalPages, false));
                pagEl.innerHTML = btns.join('');
                pagEl.querySelectorAll('[data-page]').forEach(b => {
                    b.addEventListener('click', () => {
                        state.page = Number(b.dataset.page);
                        renderTableBody();
                    });
                });
            }
        }
    }

    // Gráficos Chart.js
    function getChartColors() {
        const isDark = document.documentElement.classList.contains('dark');
        return {
            text: isDark ? '#B8DF98' : '#2F4F24',
            muted: isDark ? '#9BB39E' : '#4B5D4A',
            grid: isDark ? 'rgba(216, 230, 210, 0.08)' : 'rgba(46, 92, 22, 0.09)',
            total: '#EF4444',
            parcial: '#EAA234'
        };
    }

    function renderTopProductsChart() {
        const canvas = document.getElementById('chart-top-rms');
        if (!canvas || typeof Chart === 'undefined') return;
        const colors = getChartColors();

        const top = state.groupedAll
            .filter(g => !g.sinFallas && g.totalFallas > 0)
            .slice()
            .sort((a, b) => b.totalFallas - a.totalFallas || b.total - a.total)
            .slice(0, 10);

        state.topChartRows = top;

        const labels = top.map(g => {
            const descShort = g.descripcion.length > 26 ? g.descripcion.slice(0, 26) + '…' : g.descripcion;
            return `${g.rmsNorm || 'S/RMS'} · ${descShort}`;
        });

        if (chartTop) chartTop.destroy();
        chartTop = new Chart(canvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    { label: 'Garantía Total', data: top.map(g => g.total), backgroundColor: colors.total, borderRadius: 4, barThickness: 18 },
                    { label: 'Garantía Parcial', data: top.map(g => g.parcial), backgroundColor: colors.parcial, borderRadius: 4, barThickness: 18 }
                ]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                onClick: (_evt, elements) => {
                    if (elements && elements.length > 0) {
                        const row = state.topChartRows[elements[0].index];
                        if (row) openOtModal(row.key);
                    }
                },
                onHover: (evt, elements) => {
                    evt.native.target.style.cursor = elements.length ? 'pointer' : 'default';
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            title: (items) => {
                                const row = state.topChartRows[items[0].dataIndex];
                                return row ? `${row.marca} | RMS: ${row.rmsDisplay}` : '';
                            },
                            afterBody: (items) => {
                                const row = state.topChartRows[items[0].dataIndex];
                                if (!row) return '';
                                return [row.descripcion, `Total fallas: ${row.totalFallas}`];
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        stacked: true,
                        beginAtZero: true,
                        ticks: { color: colors.muted, precision: 0, font: { size: 11, weight: '600' } },
                        grid: { color: colors.grid }
                    },
                    y: {
                        stacked: true,
                        ticks: { color: colors.text, font: { size: 10.5, weight: '600' } },
                        grid: { display: false }
                    }
                }
            }
        });
    }

    function renderTrendChart() {
        const canvas = document.getElementById('chart-trend');
        if (!canvas || typeof Chart === 'undefined') return;
        const colors = getChartColors();

        const dYM = Math.min(state.desdeYM, state.hastaYM);
        const hYM = Math.max(state.desdeYM, state.hastaYM);

        // Construir mapa continuo de meses
        const buckets = new Map();
        let curY = Math.floor(dYM / 100);
        let curM = dYM % 100;
        const endY = Math.floor(hYM / 100);
        const endM = hYM % 100;
        let guard = 0;
        while ((curY < endY || (curY === endY && curM <= endM)) && guard < 120) {
            buckets.set(ymValue(curY, curM), { total: 0, parcial: 0 });
            curM++;
            if (curM > 12) { curM = 1; curY++; }
            guard++;
        }

        state.filteredRecords.forEach(r => {
            const y = Number(r.anio);
            const m = Number(r.mesNum) || MESES_NUM_MAP[String(r.mes || '').toUpperCase()] || 0;
            const ym = ymValue(y, m);
            if (!buckets.has(ym)) buckets.set(ym, { total: 0, parcial: 0 });
            const b = buckets.get(ym);
            if (String(r.tipoGarantia || '').toUpperCase().includes('TOTAL')) b.total++;
            else b.parcial++;
        });

        const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
        const labels = keys.map(formatYmLabel);

        if (chartTrend) chartTrend.destroy();
        chartTrend = new Chart(canvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    { label: 'Garantía Total', data: keys.map(k => buckets.get(k).total), backgroundColor: colors.total, borderRadius: 4, maxBarThickness: 38 },
                    { label: 'Garantía Parcial', data: keys.map(k => buckets.get(k).parcial), backgroundColor: colors.parcial, borderRadius: 4, maxBarThickness: 38 }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        callbacks: {
                            footer: (items) => {
                                const sum = items.reduce((s, it) => s + (it.parsed.y || 0), 0);
                                return `Total: ${sum}`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        stacked: true,
                        ticks: { color: colors.muted, font: { size: 10.5, weight: '600' } },
                        grid: { display: false }
                    },
                    y: {
                        stacked: true,
                        beginAtZero: true,
                        ticks: { color: colors.muted, precision: 0, font: { size: 11, weight: '600' } },
                        grid: { color: colors.grid }
                    }
                }
            }
        });
    }

    window.refreshPortalCharts = function () {
        renderTopProductsChart();
        renderTrendChart();
    };

    // Modal de OTs de respaldo
    function openOtModal(rowKey) {
        const row = state.groupByKey.get(rowKey);
        if (!row) return;
        const m = getRowMetrics(row);
        document.getElementById('ot-modal-title').textContent = `${row.marca} • RMS: ${row.rmsDisplay}`;
        document.getElementById('ot-modal-subtitle').textContent = row.descripcion + (row.modelo ? ` (Modelo: ${row.modelo})` : '');

        const statsEl = document.getElementById('ot-modal-stats');
        statsEl.innerHTML = `
            <span class="px-2.5 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--border-card)] text-[var(--text-main)]">Total Fallas: ${row.totalFallas}</span>
            <span class="px-2.5 py-1 rounded-full badge-red">G. Total: ${row.total}</span>
            <span class="px-2.5 py-1 rounded-full badge-amber">G. Parcial: ${row.parcial}</span>
            ${m.hasQty ? `<span class="px-2.5 py-1 rounded-full ${m.sem.cls}">Simulado: ${formatNumber(m.qty)} unid. · ${formatPct(m.pctFalla)} (${m.sem.label})</span>` : ''}
        `;

        const tbody = document.getElementById('ot-modal-tbody');
        if (row.ots.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="text-center py-8 text-[var(--text-muted)] text-xs">Sin órdenes de trabajo en el período seleccionado.</td></tr>';
        } else {
            tbody.innerHTML = row.ots.map(o => {
                const isTot = o.tipo.includes('TOTAL');
                return `<tr>
                    <td class="text-center font-mono font-bold text-[var(--text-main)]">${escHtml(o.ot)}</td>
                    <td class="text-center text-xs text-[var(--text-muted)]">${escHtml(o.fecha ? o.fecha.slice(0, 10) : '—')}</td>
                    <td class="text-center text-xs font-semibold text-[var(--text-main)]">${escHtml(o.mes)} ${escHtml(o.anio)}</td>
                    <td class="text-center text-xs font-bold text-[var(--text-muted)]">${escHtml(o.unidad)}</td>
                    <td class="text-center"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isTot ? 'badge-red' : 'badge-amber'}">${isTot ? 'Garantía Total' : 'Garantía Parcial'}</span></td>
                </tr>`;
            }).join('');
        }

        document.getElementById('ot-modal').classList.remove('hidden');
    }

    // Parseo de pegado masivo desde Excel
    function parsePastedList(text) {
        const lines = String(text || '').split(/\r?\n/);
        const aggregated = new Map();
        let skipped = 0;

        lines.forEach(line => {
            const trimmed = line.trim();
            if (!trimmed) return;

            let parts = trimmed.split(/\t|;|,/);
            if (parts.length < 2) {
                parts = trimmed.split(/\s{2,}/);
            }
            if (parts.length < 2) {
                parts = trimmed.split(/\s+/);
            }
            if (parts.length < 2) {
                skipped++;
                return;
            }

            const rmsRaw = parts[0].trim();
            // Si venían comas de miles al dividir por coma, reconstruir
            let qtyRaw = parts.slice(1).join('').trim();
            if (/\t|;/.test(trimmed)) {
                qtyRaw = parts[1].trim();
            } else if (/^[^,]+,\s*\d{1,3}(,\d{3})+/.test(trimmed)) {
                qtyRaw = parts.slice(1).join(',').trim();
            } else {
                qtyRaw = parts[1].trim();
            }

            const qtyClean = qtyRaw.replace(/,/g, '').replace(/\s+/g, '');
            const qty = Number(qtyClean);
            const rmsNorm = normalizeRms(rmsRaw);

            if (!rmsNorm || !isFinite(qty) || qty <= 0) {
                skipped++;
                return;
            }

            aggregated.set(rmsNorm, (aggregated.get(rmsNorm) || 0) + Math.floor(qty));
        });

        // Cruzar con garantías del período actual
        const presentRms = new Set();
        state.filteredRecords.forEach(r => {
            const rn = normalizeRms(r.rms);
            if (rn) presentRms.add(rn);
        });

        let withFailures = 0;
        let zeroFailures = 0;
        let totalUnits = 0;
        aggregated.forEach((q, rms) => {
            totalUnits += q;
            if (presentRms.has(rms)) withFailures++;
            else zeroFailures++;
        });

        return { aggregated, skipped, withFailures, zeroFailures, totalUnits };
    }

    function previewPastedList() {
        const text = document.getElementById('paste-textarea').value;
        const preview = document.getElementById('paste-preview');
        const res = parsePastedList(text);
        preview.classList.remove('hidden');

        if (res.aggregated.size === 0) {
            preview.innerHTML = `<span class="text-red-600 dark:text-red-400 font-bold">No se detectaron pares válidos (RMS + Cantidad).</span> Revisa el formato e intenta nuevamente.`;
            return;
        }
        preview.innerHTML = `
            <div class="font-bold text-[#3F7316] dark:text-[#A8DF76] mb-1">Cruce listo para aplicar:</div>
            <div class="flex flex-wrap gap-3 text-xs">
                <span><strong>${formatNumber(res.aggregated.size)}</strong> RMS únicos</span>
                <span><strong>${formatNumber(res.totalUnits)}</strong> unidades totales</span>
                <span class="text-[#C87D12] dark:text-[#FCD34D]"><strong>${formatNumber(res.withFailures)}</strong> con fallas en el período</span>
                <span class="text-[#00A859] dark:text-[#34D399]"><strong>${formatNumber(res.zeroFailures)}</strong> con 0 fallas</span>
                ${res.skipped > 0 ? `<span class="text-[var(--text-muted)]">(${res.skipped} línea(s) omitida(s) / encabezados)</span>` : ''}
            </div>
        `;
    }

    function applyPastedList() {
        const text = document.getElementById('paste-textarea').value;
        const res = parsePastedList(text);
        if (res.aggregated.size === 0) {
            showToast('No se detectaron datos válidos para simular.', true);
            return;
        }
        res.aggregated.forEach((qty, rms) => {
            state.simQuantities[rms] = qty;
            state.pastedRmsSet.add(rms);
        });
        saveSimStorage();
        document.getElementById('paste-modal').classList.add('hidden');
        state.onlySimulated = true;
        document.getElementById('btn-only-simulated').classList.add('active');
        state.page = 1;
        applyFiltersAndRender();
        showToast(`Simulación aplicada: ${res.aggregated.size} RMS (${res.zeroFailures} con 0 fallas).`);
    }

    // Exportación Excel Corporativa SINSA
    function exportarExcelCompradores() {
        if (typeof XLSX === 'undefined' || !XLSX.utils) {
            showToast('Librería de Excel no disponible. Recarga la página.', true);
            return;
        }

        const wb = XLSX.utils.book_new();
        const greenHeader = {
            font: { bold: true, color: { rgb: 'FFFFFF' }, name: 'Calibri', sz: 11 },
            fill: { fgColor: { rgb: '4E8C1C' } },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '3F7316' } },
                bottom: { style: 'thin', color: { rgb: '3F7316' } },
                left: { style: 'thin', color: { rgb: '3F7316' } },
                right: { style: 'thin', color: { rgb: '3F7316' } }
            }
        };
        const thinBorder = {
            top: { style: 'thin', color: { rgb: 'D8E6D2' } },
            bottom: { style: 'thin', color: { rgb: 'D8E6D2' } },
            left: { style: 'thin', color: { rgb: 'D8E6D2' } },
            right: { style: 'thin', color: { rgb: 'D8E6D2' } }
        };

        const dYM = Math.min(state.desdeYM, state.hastaYM);
        const hYM = Math.max(state.desdeYM, state.hastaYM);
        const marcasTxt = state.selectedBrands.size === 0 ? 'Todas las Marcas' : Array.from(state.selectedBrands).sort().join(', ');
        const totalFallas = state.filteredRecords.length;
        const garTotal = state.filteredRecords.filter(r => String(r.tipoGarantia || '').toUpperCase().includes('TOTAL')).length;
        const garParcial = totalFallas - garTotal;

        let simQtySum = 0;
        let simFallasSum = 0;
        const seen = new Set();
        state.groupedDisplay.forEach(g => {
            const q = Number(state.simQuantities[g.simKey]) || 0;
            if (q > 0) {
                simFallasSum += g.totalFallas;
                if (!seen.has(g.simKey)) {
                    seen.add(g.simKey);
                    simQtySum += q;
                }
            }
        });
        const globalPct = simQtySum > 0 ? (simFallasSum / simQtySum) * 100 : null;
        const globalSem = getSemaphore(globalPct);

        // HOJA 1: Resumen_Calidad_SINSA
        const summaryRows = [
            ['SINSA • SILVA INTERNACIONAL S.A. — REPORTE DE CALIDAD Y GARANTÍAS (COMPRADORES)'],
            ['Fecha de generación', new Date().toLocaleString('es-NI')],
            ['Período evaluado', `${formatYmLabel(dYM)} a ${formatYmLabel(hYM)}`],
            ['Marca(s)', marcasTxt],
            ['Categoría / Línea', state.categoria === 'ALL' ? 'Todas las Categorías' : state.categoria],
            ['Tipo de garantía', state.tipo === 'ALL' ? 'Todas (Total + Parcial)' : state.tipo],
            ['Unidad', state.unidad === 'ALL' ? 'Todas (CS + MAESTROS)' : state.unidad],
            ['Solo simulados', state.onlySimulated ? 'Sí' : 'No'],
            [],
            ['INDICADOR', 'VALOR'],
            ['Total Fallas Reportadas', totalFallas],
            ['Garantías Totales', garTotal],
            ['Garantías Parciales', garParcial],
            ['Artículos (RMS) en el reporte', state.groupedDisplay.length],
            ['Unidades Compradas (Simuladas)', simQtySum || '—'],
            ['% Global de Falla (Simulado)', globalPct != null ? Number((globalPct / 100).toFixed(4)) : '—'],
            ['Evaluación Semáforo Global', globalSem.label],
            [],
            ['LEYENDA DE SEMÁFORO', 'RANGO'],
            ['Verde — Saludable', '< 2.00%'],
            ['Ámbar — Atención', '2.00% a 5.00%'],
            ['Rojo — Crítico', '> 5.00%']
        ];

        const ws1 = XLSX.utils.aoa_to_sheet(summaryRows);
        ws1['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
        ws1['!cols'] = [{ wch: 36 }, { wch: 52 }];

        if (ws1['A1']) ws1['A1'].s = {
            font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 13, name: 'Calibri' },
            fill: { fgColor: { rgb: '4E8C1C' } },
            alignment: { horizontal: 'center', vertical: 'center' }
        };
        ['A10', 'B10', 'A19', 'B19'].forEach(addr => {
            if (ws1[addr]) ws1[addr].s = greenHeader;
        });
        for (let r = 1; r <= 7; r++) {
            const a = ws1[XLSX.utils.encode_cell({ r, c: 0 })];
            const b = ws1[XLSX.utils.encode_cell({ r, c: 1 })];
            if (a) a.s = { font: { bold: true, name: 'Calibri', sz: 10 }, fill: { fgColor: { rgb: 'EEF5E8' } }, border: thinBorder };
            if (b) b.s = { font: { name: 'Calibri', sz: 10 }, border: thinBorder, alignment: { wrapText: true } };
        }
        for (let r = 10; r <= 16; r++) {
            const a = ws1[XLSX.utils.encode_cell({ r, c: 0 })];
            const b = ws1[XLSX.utils.encode_cell({ r, c: 1 })];
            if (a) a.s = { font: { bold: true, name: 'Calibri', sz: 10 }, border: thinBorder };
            if (b) {
                b.s = { font: { bold: true, name: 'Calibri', sz: 10 }, border: thinBorder, alignment: { horizontal: 'center' } };
                if (r === 15 && globalPct != null) b.z = '0.00%';
                if (r === 16 && globalPct != null) {
                    b.s.fill = { fgColor: { rgb: globalSem.excelBg } };
                    b.s.font = { bold: true, color: { rgb: globalSem.excelFg }, name: 'Calibri', sz: 10 };
                }
            }
        }
        const legColors = [
            { r: 19, bg: 'DCFCE7', fg: '166534' },
            { r: 20, bg: 'FEF3C7', fg: '92400E' },
            { r: 21, bg: 'FEE2E2', fg: '991B1B' }
        ];
        legColors.forEach(lc => {
            const a = ws1[XLSX.utils.encode_cell({ r: lc.r, c: 0 })];
            const b = ws1[XLSX.utils.encode_cell({ r: lc.r, c: 1 })];
            if (a) a.s = { font: { bold: true, color: { rgb: lc.fg } }, fill: { fgColor: { rgb: lc.bg } }, border: thinBorder };
            if (b) b.s = { font: { bold: true, color: { rgb: lc.fg } }, fill: { fgColor: { rgb: lc.bg } }, border: thinBorder, alignment: { horizontal: 'center' } };
        });

        XLSX.utils.book_append_sheet(wb, ws1, 'Resumen_Calidad_SINSA');

        // HOJA 2: Detalle_por_RMS
        const headers = [
            'Marca', 'RMS', 'Modelo', 'Descripción del Producto', 'Categoría',
            'G. Parcial', 'G. Total', 'Total Fallas', '% G. Total s/Fallas',
            'Unid. Compradas', '% Falla', '% G. Total s/Compra', 'Semáforo', 'OTs de Respaldo'
        ];
        const aoa = [headers];

        state.groupedDisplay.forEach(g => {
            const m = getRowMetrics(g);
            const pctTotSobreFallas = g.totalFallas > 0 ? g.total / g.totalFallas : 0;
            const otList = g.ots.map(o => o.ot).filter(Boolean).join(', ');
            aoa.push([
                g.marca,
                g.rmsDisplay,
                g.modelo || '',
                g.descripcion,
                g.categoria,
                g.parcial,
                g.total,
                g.totalFallas,
                pctTotSobreFallas,
                m.hasQty ? m.qty : '',
                m.pctFalla != null ? m.pctFalla / 100 : '',
                m.pctTotal != null ? m.pctTotal / 100 : '',
                m.sem.label,
                otList
            ]);
        });

        const ws2 = XLSX.utils.aoa_to_sheet(aoa);
        ws2['!cols'] = [
            { wch: 16 }, { wch: 13 }, { wch: 18 }, { wch: 42 }, { wch: 22 },
            { wch: 11 }, { wch: 11 }, { wch: 12 }, { wch: 16 },
            { wch: 15 }, { wch: 11 }, { wch: 16 }, { wch: 14 }, { wch: 30 }
        ];
        ws2['!autofilter'] = { ref: `A1:N${aoa.length}` };

        for (let c = 0; c < headers.length; c++) {
            const addr = XLSX.utils.encode_cell({ r: 0, c });
            if (ws2[addr]) ws2[addr].s = greenHeader;
        }
        for (let r = 1; r < aoa.length; r++) {
            const rowData = state.groupedDisplay[r - 1];
            const m = getRowMetrics(rowData);
            for (let c = 0; c < headers.length; c++) {
                const addr = XLSX.utils.encode_cell({ r, c });
                const cell = ws2[addr];
                if (!cell) continue;
                cell.s = {
                    font: { name: 'Calibri', sz: 10 },
                    border: thinBorder,
                    alignment: {
                        horizontal: (c === 3 || c === 13) ? 'left' : 'center',
                        vertical: 'center',
                        wrapText: (c === 3 || c === 13)
                    }
                };
                if (c === 8 || c === 10 || c === 11) {
                    if (typeof cell.v === 'number') cell.z = '0.00%';
                }
                if (c === 12) {
                    cell.s.fill = { fgColor: { rgb: m.sem.excelBg } };
                    cell.s.font = { bold: true, color: { rgb: m.sem.excelFg }, name: 'Calibri', sz: 10 };
                }
            }
        }

        XLSX.utils.book_append_sheet(wb, ws2, 'Detalle_por_RMS');

        const stamp = new Date().toISOString().slice(0, 10);
        XLSX.writeFile(wb, `SINSA_Calidad_Garantias_${stamp}.xlsx`);
        showToast('Archivo Excel descargado correctamente.');
    }

    // Eventos UI
    function bindEvents() {
        // Multi-marca dropdown
        const marcaBtn = document.getElementById('marca-btn');
        const marcaPanel = document.getElementById('marca-panel');
        const marcaArrow = document.getElementById('marca-arrow');
        const marcaWrap = document.getElementById('marca-dropdown-wrap');

        if (marcaBtn && marcaPanel) {
            marcaBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const isHidden = marcaPanel.classList.toggle('hidden');
                if (marcaArrow) marcaArrow.style.transform = isHidden ? '' : 'rotate(180deg)';
                if (!isHidden) document.getElementById('marca-search')?.focus();
            });
            document.addEventListener('click', (e) => {
                if (marcaWrap && !marcaWrap.contains(e.target)) {
                    marcaPanel.classList.add('hidden');
                    if (marcaArrow) marcaArrow.style.transform = '';
                }
            });
        }

        document.getElementById('marca-search')?.addEventListener('input', (e) => {
            renderBrandCheckboxes(e.target.value);
        });

        document.getElementById('btn-marcas-todas')?.addEventListener('click', () => {
            state.selectedBrands.clear();
            renderBrandCheckboxes(document.getElementById('marca-search')?.value || '');
            updateBrandLabelAndChips();
            state.page = 1;
            applyFiltersAndRender();
        });

        document.getElementById('btn-marcas-limpiar')?.addEventListener('click', () => {
            state.selectedBrands.clear();
            renderBrandCheckboxes(document.getElementById('marca-search')?.value || '');
            updateBrandLabelAndChips();
            state.page = 1;
            applyFiltersAndRender();
        });

        // Guardar / Cargar "Mis Marcas"
        document.getElementById('btn-save-preset')?.addEventListener('click', () => {
            const arr = Array.from(state.selectedBrands);
            try {
                localStorage.setItem(LS_KEYS.MIS_MARCAS, JSON.stringify(arr));
                showToast(arr.length
                    ? `Guardaste ${arr.length} marca(s) en "Mis Marcas".`
                    : '"Mis Marcas" restablecido a Todas las Marcas.');
            } catch (e) {
                showToast('No se pudo guardar en el navegador.', true);
            }
        });

        document.getElementById('btn-load-preset')?.addEventListener('click', () => {
            const saved = getSavedBrands();
            if (saved.length === 0) {
                showToast('Aún no tienes marcas guardadas. Marca tus líneas y pulsa "Guardar Mis Marcas".', true);
                return;
            }
            state.selectedBrands = new Set(saved);
            renderBrandCheckboxes(document.getElementById('marca-search')?.value || '');
            updateBrandLabelAndChips();
            state.page = 1;
            applyFiltersAndRender();
            showToast(`Cargadas ${saved.length} marca(s) de "Mis Marcas".`);
        });

        // Filtros simples
        document.getElementById('filter-categoria')?.addEventListener('change', (e) => {
            state.categoria = e.target.value;
            state.page = 1;
            applyFiltersAndRender();
        });
        document.getElementById('filter-tipo')?.addEventListener('change', (e) => {
            state.tipo = e.target.value;
            state.page = 1;
            applyFiltersAndRender();
        });
        document.getElementById('filter-unidad')?.addEventListener('change', (e) => {
            state.unidad = e.target.value;
            state.page = 1;
            applyFiltersAndRender();
        });

        // Período manual
        ['desde-mes', 'desde-anio', 'hasta-mes', 'hasta-anio'].forEach(id => {
            document.getElementById(id)?.addEventListener('change', () => {
                const dY = Number(document.getElementById('desde-anio').value);
                const dM = Number(document.getElementById('desde-mes').value);
                const hY = Number(document.getElementById('hasta-anio').value);
                const hM = Number(document.getElementById('hasta-mes').value);
                state.desdeYM = ymValue(dY, dM);
                state.hastaYM = ymValue(hY, hM);
                document.querySelectorAll('[data-quick]').forEach(btn => btn.classList.remove('active'));
                state.page = 1;
                applyFiltersAndRender();
            });
        });

        // Botones rápidos de período
        document.querySelectorAll('[data-quick]').forEach(btn => {
            btn.addEventListener('click', () => applyQuickRange(btn.dataset.quick));
        });

        // Buscador tabla y filas por página
        document.getElementById('table-search')?.addEventListener('input', (e) => {
            state.search = e.target.value;
            state.page = 1;
            updateTableDisplay();
        });
        document.getElementById('page-size')?.addEventListener('change', (e) => {
            state.pageSize = e.target.value === 'ALL' ? 'ALL' : Number(e.target.value);
            state.page = 1;
            renderTableBody();
        });

        // Ordenamiento en encabezados
        document.querySelectorAll('th.sortable').forEach(th => {
            th.addEventListener('click', () => {
                const col = th.dataset.sort;
                if (state.sortCol === col) {
                    state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
                } else {
                    state.sortCol = col;
                    state.sortDir = (col === 'marca' || col === 'rms') ? 'asc' : 'desc';
                }
                updateTableDisplay();
            });
        });

        // Acciones simulador
        document.getElementById('btn-only-simulated')?.addEventListener('click', (e) => {
            state.onlySimulated = !state.onlySimulated;
            e.currentTarget.classList.toggle('active', state.onlySimulated);
            state.page = 1;
            updateTableDisplay();
        });

        document.getElementById('btn-clear-sim')?.addEventListener('click', () => {
            state.simQuantities = {};
            state.pastedRmsSet.clear();
            state.onlySimulated = false;
            document.getElementById('btn-only-simulated')?.classList.remove('active');
            saveSimStorage();
            state.page = 1;
            applyFiltersAndRender();
            showToast('Simulación limpiada.');
        });

        document.getElementById('btn-export-excel')?.addEventListener('click', exportarExcelCompradores);

        // Modal pegar desde Excel
        const pasteModal = document.getElementById('paste-modal');
        document.getElementById('btn-open-paste-modal')?.addEventListener('click', () => {
            document.getElementById('paste-preview')?.classList.add('hidden');
            pasteModal?.classList.remove('hidden');
            document.getElementById('paste-textarea')?.focus();
        });
        document.getElementById('btn-paste-cancel')?.addEventListener('click', () => pasteModal?.classList.add('hidden'));
        pasteModal?.addEventListener('click', (e) => { if (e.target === pasteModal) pasteModal.classList.add('hidden'); });
        document.getElementById('btn-paste-analyze')?.addEventListener('click', previewPastedList);
        document.getElementById('btn-paste-apply')?.addEventListener('click', applyPastedList);
        document.getElementById('paste-include-zero')?.addEventListener('change', () => applyFiltersAndRender());

        // Modal OTs
        const otModal = document.getElementById('ot-modal');
        document.getElementById('btn-ot-close')?.addEventListener('click', () => otModal?.classList.add('hidden'));
        otModal?.addEventListener('click', (e) => { if (e.target === otModal) otModal.classList.add('hidden'); });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                pasteModal?.classList.add('hidden');
                otModal?.classList.add('hidden');
            }
        });
    }

    function boot() {
        loadLocalStorage();
        initData();
        bindEvents();
        applyFiltersAndRender();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();

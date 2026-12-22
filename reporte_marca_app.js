// reporte_marca_app.js -- Módulo Gerencial y de Auditoría de Garantías por Marca
// SILVA INTERNACIONAL S.A.

(function() {
    let allRecords = [];
    let currentMainView = 'matriz'; // 'matriz' | 'detalle'

    // Lista maestra de marcas ordenadas
    let allBrandsSorted = [];

    // Estado Matriz Gerencial
    let matrizDesdeAnio = 2025;
    let matrizDesdeMes = 1;
    let matrizHastaAnio = 2026;
    let matrizHastaMes = 5;
    let matrizDesglose = 'categoria';
    let matrizSelectedBrands = new Set(); // vacío = todas las marcas
    let matrizTipoGarantia = 'ALL'; // 'ALL' | 'TOTAL' | 'PARCIAL' | 'OTRAS'

    let chartCasos = null;
    let chartTiempos = null;

    // Estado Auditoría Detallada
    let detalleSelectedBrands = new Set(['HISENSE']); // vacío = todas las marcas
    let detalleTipoGarantia = 'ALL'; // 'ALL' | 'TOTAL' | 'PARCIAL' | 'OTRAS'
    let filteredDetalleRecords = [];
    let currentPage = 1;
    let pageSize = 25;

    let matrizPickerCtrl = null;
    let detallePickerCtrl = null;

    function matchesTipoGarantia(record, tipoFiltro) {
        if (!tipoFiltro || tipoFiltro === 'ALL') return true;
        const tg = (record.tipo_garantia || '').toUpperCase();
        if (tipoFiltro === 'TOTAL') return tg.includes('TOTAL');
        if (tipoFiltro === 'PARCIAL') return tg.includes('PARCIAL');
        if (tipoFiltro === 'OTRAS') return !tg.includes('TOTAL') && !tg.includes('PARCIAL');
        return true;
    }

    function matchesBrandSet(record, brandSet) {
        if (!brandSet || brandSet.size === 0 || (allBrandsSorted.length > 0 && brandSet.size === allBrandsSorted.length)) {
            return true;
        }
        return brandSet.has((record.marca || '').trim().toUpperCase());
    }

    function getTipoGarantiaLabel(tipoFiltro) {
        if (tipoFiltro === 'TOTAL') return 'Solo Garantía Total';
        if (tipoFiltro === 'PARCIAL') return 'Solo Garantía Parcial';
        if (tipoFiltro === 'OTRAS') return 'Otros Estados';
        return 'Todas las Garantías';
    }

    function formatBrandSummaryLabel(brandSet) {
        if (!brandSet || brandSet.size === 0 || (allBrandsSorted.length > 0 && brandSet.size === allBrandsSorted.length)) {
            return `Todas las Marcas (${allBrandsSorted.length})`;
        }
        const arr = Array.from(brandSet).sort();
        if (arr.length === 1) return arr[0];
        if (arr.length <= 2) return arr.join(', ');
        return `${arr.length} marcas seleccionadas`;
    }

    function formatBrandMetaLabel(brandSet) {
        if (!brandSet || brandSet.size === 0 || (allBrandsSorted.length > 0 && brandSet.size === allBrandsSorted.length)) {
            return 'Todas las Marcas (Consolidado)';
        }
        const arr = Array.from(brandSet).sort();
        if (arr.length <= 5) return arr.join(', ');
        return `${arr.slice(0, 5).join(', ')} (+${arr.length - 5} más)`;
    }

    function sanitizeFilenamePart(str) {
        return String(str || '').toUpperCase().replace(/[^A-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'MARCAS';
    }

    function buildBrandFilenameToken(brandSet) {
        if (!brandSet || brandSet.size === 0 || (allBrandsSorted.length > 0 && brandSet.size === allBrandsSorted.length)) {
            return 'TodasLasMarcas';
        }
        const arr = Array.from(brandSet).sort();
        if (arr.length <= 3) return arr.map(sanitizeFilenamePart).join('_');
        return `${arr.length}_Marcas`;
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    const MESES_NOMBRES = {
        1: 'ENERO', 2: 'FEBRERO', 3: 'MARZO', 4: 'ABRIL',
        5: 'MAYO', 6: 'JUNIO', 7: 'JULIO', 8: 'AGOSTO',
        9: 'SEPTIEMBRE', 10: 'OCTUBRE', 11: 'NOVIEMBRE', 12: 'DICIEMBRE'
    };

    const MESES_ABR = {
        1: 'Ene', 2: 'Feb', 3: 'Mar', 4: 'Abr',
        5: 'May', 6: 'Jun', 7: 'Jul', 8: 'Ago',
        9: 'Sep', 10: 'Oct', 11: 'Nov', 12: 'Dic'
    };

    // Helper: Formato oficial de fecha español Nicaragua (DD/MM/AAAA [HH:mm])
    function formatFechaNica(val, incluirHora = false) {
        if (!val || val === '--' || val === 'N/A' || val === 'None') return '--';
        const s = String(val).trim();
        const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2}))?/);
        if (m) {
            const y = m[1];
            const mo = m[2].padStart(2, '0');
            const d = m[3].padStart(2, '0');
            if (incluirHora && m[4] !== undefined) {
                const h = m[4].padStart(2, '0');
                const mi = m[5].padStart(2, '0');
                return `${d}/${mo}/${y} ${h}:${mi}`;
            }
            return `${d}/${mo}/${y}`;
        }
        return s;
    }

    function init() {
        if (!window.REPORTES_DATA) {
            console.warn("window.REPORTES_DATA no disponible aún. Reintentando...");
            setTimeout(init, 150);
            return;
        }

        allRecords = window.REPORTES_DATA || [];
        console.log(`Cargados ${allRecords.length} registros en Reportes y Análisis Gerencial.`);

        // Header total
        const headerTotal = document.getElementById('header-total-registros');
        if (headerTotal) {
            headerTotal.textContent = allRecords.length.toLocaleString();
        }

        // Poblar Selectores de Marcas
        poblarSelectoresMarcas();

        // Listeners Matriz
        const mDesglose = document.getElementById('matriz-desglose');
        if (mDesglose) mDesglose.addEventListener('change', (e) => { matrizDesglose = e.target.value; calcularMatriz(); });

        const mTipo = document.getElementById('matriz-filtro-tipo');
        if (mTipo) mTipo.addEventListener('change', (e) => { matrizTipoGarantia = e.target.value; calcularMatriz(); });

        const mDMes = document.getElementById('matriz-desde-mes');
        const mDAnio = document.getElementById('matriz-desde-anio');
        const mHMes = document.getElementById('matriz-hasta-mes');
        const mHAnio = document.getElementById('matriz-hasta-anio');

        if (mDMes) mDMes.addEventListener('change', (e) => { deseleccionarBotonesRapidosMatriz(); matrizDesdeMes = parseInt(e.target.value); calcularMatriz(); });
        if (mDAnio) mDAnio.addEventListener('change', (e) => { deseleccionarBotonesRapidosMatriz(); matrizDesdeAnio = parseInt(e.target.value); calcularMatriz(); });
        if (mHMes) mHMes.addEventListener('change', (e) => { deseleccionarBotonesRapidosMatriz(); matrizHastaMes = parseInt(e.target.value); calcularMatriz(); });
        if (mHAnio) mHAnio.addEventListener('change', (e) => { deseleccionarBotonesRapidosMatriz(); matrizHastaAnio = parseInt(e.target.value); calcularMatriz(); });

        // Listeners Detalle
        const fTipo = document.getElementById('filtro-tipo-garantia');
        if (fTipo) fTipo.addEventListener('change', (e) => {
            detalleTipoGarantia = e.target.value;
            actualizarEstadoVisualKPIs();
            currentPage = 1;
            aplicarFiltrosDetalle();
        });

        const fDMes = document.getElementById('filtro-desde-mes');
        const fDAnio = document.getElementById('filtro-desde-anio');
        const fHMes = document.getElementById('filtro-hasta-mes');
        const fHAnio = document.getElementById('filtro-hasta-anio');

        if (fDMes) fDMes.addEventListener('change', () => { deseleccionarBotonesRapidosDetalle(); currentPage = 1; aplicarFiltrosDetalle(); });
        if (fDAnio) fDAnio.addEventListener('change', () => { deseleccionarBotonesRapidosDetalle(); currentPage = 1; aplicarFiltrosDetalle(); });
        if (fHMes) fHMes.addEventListener('change', () => { deseleccionarBotonesRapidosDetalle(); currentPage = 1; aplicarFiltrosDetalle(); });
        if (fHAnio) fHAnio.addEventListener('change', () => { deseleccionarBotonesRapidosDetalle(); currentPage = 1; aplicarFiltrosDetalle(); });

        const buscador = document.getElementById('buscador-general');
        const btnClear = document.getElementById('btn-clear-search');
        if (buscador) {
            buscador.addEventListener('input', () => {
                if (btnClear) {
                    if (buscador.value.trim().length > 0) btnClear.classList.remove('hidden');
                    else btnClear.classList.add('hidden');
                }
                currentPage = 1;
                aplicarFiltrosDetalle();
            });
        }

        // Ejecutar cálculos iniciales
        calcularMatriz();
        aplicarFiltrosDetalle();
    }

    // =========================================================================
    // CONMUTACIÓN DE VISTAS (MATRIZ VS DETALLE)
    // =========================================================================
    window.switchMainView = function(viewName) {
        currentMainView = viewName;
        const viewMatriz = document.getElementById('view-matriz-gerencial');
        const viewDetalle = document.getElementById('view-auditoria-detallada');
        const tabMatriz = document.getElementById('tab-btn-matriz');
        const tabDetalle = document.getElementById('tab-btn-detalle');

        if (viewName === 'matriz') {
            if (viewMatriz) viewMatriz.classList.remove('hidden');
            if (viewDetalle) viewDetalle.classList.add('hidden');

            if (tabMatriz) {
                tabMatriz.className = "flex items-center gap-2 px-5 py-2.5 rounded-xl font-black text-xs tracking-wide transition-all cursor-pointer shadow-md bg-blue-600 text-white";
            }
            if (tabDetalle) {
                tabDetalle.className = "flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs tracking-wide transition-all cursor-pointer text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white";
            }
            setTimeout(refreshReporteCharts, 100);
        } else {
            if (viewMatriz) viewMatriz.classList.add('hidden');
            if (viewDetalle) viewDetalle.classList.remove('hidden');

            if (tabDetalle) {
                tabDetalle.className = "flex items-center gap-2 px-5 py-2.5 rounded-xl font-black text-xs tracking-wide transition-all cursor-pointer shadow-md bg-blue-600 text-white";
            }
            if (tabMatriz) {
                tabMatriz.className = "flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs tracking-wide transition-all cursor-pointer text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white";
            }
        }
    };

    // =========================================================================
    // SELECTORES MULTI-MARCA REUTILIZABLES (MATRIZ & DETALLE)
    // =========================================================================
    function setupMultiBrandPicker(cfg) {
        const wrap = document.getElementById(cfg.wrapId);
        const btn = document.getElementById(cfg.btnId);
        const label = document.getElementById(cfg.labelId);
        const arrow = document.getElementById(cfg.arrowId);
        const panel = document.getElementById(cfg.panelId);
        const search = document.getElementById(cfg.searchId);
        const btnAll = document.getElementById(cfg.btnAllId);
        const btnClear = document.getElementById(cfg.btnClearId);
        const selCount = document.getElementById(cfg.selCountId);
        const list = document.getElementById(cfg.listId);
        const chips = document.getElementById(cfg.chipsId);
        const brandSet = cfg.brandSet;

        if (!btn || !panel || !list) return null;

        function renderChips() {
            if (!chips) return;
            const n = brandSet.size;
            if (n === 0 || n === allBrandsSorted.length) {
                chips.innerHTML = '';
                chips.classList.add('hidden');
                return;
            }
            chips.classList.remove('hidden');
            const arr = Array.from(brandSet).sort();
            chips.innerHTML = '';

            const prefix = document.createElement('span');
            prefix.className = 'text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1';
            prefix.textContent = 'Marcas activas:';
            chips.appendChild(prefix);

            if (arr.length <= 10) {
                arr.forEach(m => {
                    const chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/50 dark:hover:text-rose-300 transition-colors cursor-pointer';
                    chip.title = `Quitar ${m}`;
                    chip.innerHTML = `<span>${escapeHtml(m)}</span><span class="font-black">×</span>`;
                    chip.addEventListener('click', () => {
                        brandSet.delete(m);
                        syncUI();
                        cfg.onChange();
                    });
                    chips.appendChild(chip);
                });
            } else {
                const summary = document.createElement('span');
                summary.className = 'inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800';
                summary.textContent = `${arr.length} marcas seleccionadas`;
                chips.appendChild(summary);
            }

            if (arr.length > 1) {
                const clearBtn = document.createElement('button');
                clearBtn.type = 'button';
                clearBtn.className = 'text-[11px] font-bold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 underline ml-1 cursor-pointer';
                clearBtn.textContent = 'Ver todas';
                clearBtn.addEventListener('click', () => {
                    brandSet.clear();
                    syncUI();
                    cfg.onChange();
                });
                chips.appendChild(clearBtn);
            }
        }

        function syncUI() {
            if (label) label.textContent = formatBrandSummaryLabel(brandSet);
            if (selCount) {
                if (brandSet.size === 0 || brandSet.size === allBrandsSorted.length) {
                    selCount.textContent = 'Todas';
                } else {
                    selCount.textContent = `${brandSet.size} sel.`;
                }
            }
            list.querySelectorAll('input[type="checkbox"]').forEach(cb => {
                cb.checked = brandSet.has(cb.dataset.brand);
            });
            renderChips();
        }

        // Poblar checkboxes
        list.innerHTML = '';
        allBrandsSorted.forEach(m => {
            const lbl = document.createElement('label');
            lbl.className = 'flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 transition-colors';
            lbl.dataset.brandLower = m.toLowerCase();

            const left = document.createElement('span');
            left.className = 'flex items-center gap-2 min-w-0';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.dataset.brand = m;
            cb.checked = brandSet.has(m);
            cb.className = 'rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500 cursor-pointer';
            cb.addEventListener('change', () => {
                if (cb.checked) brandSet.add(m);
                else brandSet.delete(m);
                syncUI();
                cfg.onChange();
            });

            const txt = document.createElement('span');
            txt.className = 'truncate';
            txt.textContent = m;

            left.appendChild(cb);
            left.appendChild(txt);

            const countSpan = document.createElement('span');
            countSpan.className = 'text-[10px] font-mono text-slate-400 shrink-0';
            countSpan.textContent = cfg.brandCounts[m] || 0;

            lbl.appendChild(left);
            lbl.appendChild(countSpan);
            list.appendChild(lbl);
        });

        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isHidden = panel.classList.contains('hidden');
            // Cerrar otros paneles abiertos
            document.querySelectorAll('#matriz-marca-panel, #detalle-marca-panel').forEach(p => p.classList.add('hidden'));
            document.querySelectorAll('#matriz-marca-arrow, #detalle-marca-arrow').forEach(a => a.classList.remove('rotate-180'));
            if (isHidden) {
                panel.classList.remove('hidden');
                if (arrow) arrow.classList.add('rotate-180');
                if (search) setTimeout(() => search.focus(), 50);
            }
        });

        panel.addEventListener('click', (e) => e.stopPropagation());

        document.addEventListener('click', (e) => {
            if (wrap && !wrap.contains(e.target)) {
                panel.classList.add('hidden');
                if (arrow) arrow.classList.remove('rotate-180');
            }
        });

        if (search) {
            search.addEventListener('input', () => {
                const q = search.value.trim().toLowerCase();
                list.querySelectorAll('label').forEach(lbl => {
                    const match = !q || lbl.dataset.brandLower.includes(q);
                    lbl.classList.toggle('hidden', !match);
                });
            });
        }

        if (btnAll) {
            btnAll.addEventListener('click', () => {
                allBrandsSorted.forEach(m => brandSet.add(m));
                syncUI();
                cfg.onChange();
            });
        }

        if (btnClear) {
            btnClear.addEventListener('click', () => {
                brandSet.clear();
                syncUI();
                cfg.onChange();
            });
        }

        syncUI();
        return { syncUI };
    }

    function poblarSelectoresMarcas() {
        const brandCounts = {};
        allRecords.forEach(r => {
            if (r.marca && r.marca !== 'DESCONOCIDA') {
                const m = r.marca.trim().toUpperCase();
                brandCounts[m] = (brandCounts[m] || 0) + 1;
            }
        });
        allBrandsSorted = Object.keys(brandCounts).sort();

        // Asegurar que la selección inicial de detalle exista en los datos
        if (detalleSelectedBrands.size === 1 && detalleSelectedBrands.has('HISENSE') && !brandCounts['HISENSE']) {
            detalleSelectedBrands.clear();
        }

        matrizPickerCtrl = setupMultiBrandPicker({
            wrapId: 'matriz-marca-dropdown-wrap',
            btnId: 'matriz-marca-btn',
            labelId: 'matriz-marca-label',
            arrowId: 'matriz-marca-arrow',
            panelId: 'matriz-marca-panel',
            searchId: 'matriz-marca-search',
            btnAllId: 'btn-matriz-marcas-todas',
            btnClearId: 'btn-matriz-marcas-limpiar',
            selCountId: 'matriz-marca-sel-count',
            listId: 'matriz-marca-checkboxes',
            chipsId: 'matriz-marca-chips',
            brandSet: matrizSelectedBrands,
            brandCounts,
            onChange: () => calcularMatriz()
        });

        detallePickerCtrl = setupMultiBrandPicker({
            wrapId: 'detalle-marca-dropdown-wrap',
            btnId: 'detalle-marca-btn',
            labelId: 'detalle-marca-label',
            arrowId: 'detalle-marca-arrow',
            panelId: 'detalle-marca-panel',
            searchId: 'detalle-marca-search',
            btnAllId: 'btn-detalle-marcas-todas',
            btnClearId: 'btn-detalle-marcas-limpiar',
            selCountId: 'detalle-marca-sel-count',
            listId: 'detalle-marca-checkboxes',
            chipsId: 'detalle-marca-chips',
            brandSet: detalleSelectedBrands,
            brandCounts,
            onChange: () => { currentPage = 1; aplicarFiltrosDetalle(); }
        });

        const labelMatriz = document.getElementById('matriz-marca-count');
        if (labelMatriz) labelMatriz.textContent = `${allBrandsSorted.length} marcas`;

        const labelDetalle = document.getElementById('marca-count-label');
        if (labelDetalle) labelDetalle.textContent = `${allBrandsSorted.length} marcas registradas`;
    }

    // =========================================================================
    // LÓGICA DE MATRIZ GERENCIAL Y TIEMPOS DE RESPUESTA
    // =========================================================================
    function deseleccionarBotonesRapidosMatriz() {
        document.querySelectorAll('#view-matriz-gerencial .btn-periodo').forEach(b => b.classList.remove('active'));
    }

    window.setMatrizRangoRapido = function(dAnio, dMes, hAnio, hMes, btnElement) {
        deseleccionarBotonesRapidosMatriz();
        if (btnElement) btnElement.classList.add('active');

        matrizDesdeAnio = dAnio;
        matrizDesdeMes = dMes;
        matrizHastaAnio = hAnio;
        matrizHastaMes = hMes;

        const elDMes = document.getElementById('matriz-desde-mes');
        const elDAnio = document.getElementById('matriz-desde-anio');
        const elHMes = document.getElementById('matriz-hasta-mes');
        const elHAnio = document.getElementById('matriz-hasta-anio');

        if (elDMes) elDMes.value = String(dMes);
        if (elDAnio) elDAnio.value = String(dAnio);
        if (elHMes) elHMes.value = String(hMes);
        if (elHAnio) elHAnio.value = String(hAnio);

        calcularMatriz();
    };

    function calcularMatriz() {
        const startVal = matrizDesdeAnio * 100 + matrizDesdeMes;
        const endVal = matrizHastaAnio * 100 + matrizHastaMes;

        const records = allRecords.filter(r => {
            const anio = parseInt(r.anio) || 2026;
            const mesNum = parseInt(r.mesNum) || 1;
            const val = anio * 100 + mesNum;
            if (val < startVal || val > endVal) return false;

            if (!matchesBrandSet(r, matrizSelectedBrands)) return false;
            if (!matchesTipoGarantia(r, matrizTipoGarantia)) return false;
            return true;
        });

        // Agrupar por Mes
        const mesesEnRango = [];
        let curY = matrizDesdeAnio;
        let curM = matrizDesdeMes;
        while (curY * 100 + curM <= endVal) {
            mesesEnRango.push({
                key: `${curY}-${String(curM).padStart(2, '0')}`,
                anio: curY,
                mesNum: curM,
                label: `${MESES_ABR[curM]} ${curY}`,
                fullLabel: `${MESES_NOMBRES[curM]} ${curY}`
            });
            curM++;
            if (curM > 12) {
                curM = 1;
                curY++;
            }
        }

        // Determinar categorías activas según desglose
        const catCountsGlobal = {};
        records.forEach(r => {
            let catKey = '';
            if (matrizDesglose === 'categoria') {
                catKey = r.categoria || 'Otras Categorías';
            } else if (matrizDesglose === 'marca') {
                catKey = (r.marca || 'SIN MARCA').toUpperCase();
            } else {
                catKey = r.tipo_garantia || 'SIN ESPECIFICAR';
            }
            catCountsGlobal[catKey] = (catCountsGlobal[catKey] || 0) + 1;
        });

        const categoriasOrdenadas = Object.keys(catCountsGlobal).sort((a, b) => (a === 'Otras Categorías' ? 1 : (b === 'Otras Categorías' ? -1 : catCountsGlobal[b] - catCountsGlobal[a])));

        const mesesData = {};
        mesesEnRango.forEach(m => {
            mesesData[m.key] = {
                meta: m,
                total: 0,
                categorias: {},
                diagDias: [],
                cierreDias: []
            };
            categoriasOrdenadas.forEach(c => {
                mesesData[m.key].categorias[c] = 0;
            });
        });

        let totalGeneralCasos = 0;
        const allDiagDias = [];
        const allCierreDias = [];

        records.forEach(r => {
            const anio = parseInt(r.anio) || 2026;
            const mesNum = parseInt(r.mesNum) || 1;
            const key = `${anio}-${String(mesNum).padStart(2, '0')}`;
            if (!mesesData[key]) return;

            let catKey = '';
            if (matrizDesglose === 'categoria') catKey = r.categoria || 'Otras Categorías';
            else if (matrizDesglose === 'marca') catKey = (r.marca || 'SIN MARCA').toUpperCase();
            else catKey = r.tipo_garantia || 'SIN ESPECIFICAR';

            mesesData[key].total++;
            mesesData[key].categorias[catKey] = (mesesData[key].categorias[catKey] || 0) + 1;
            totalGeneralCasos++;

            if (r.dias_diagnostico !== null && r.dias_diagnostico !== undefined && !isNaN(r.dias_diagnostico)) {
                mesesData[key].diagDias.push(parseFloat(r.dias_diagnostico));
                allDiagDias.push(parseFloat(r.dias_diagnostico));
            }
            if (r.dias_cierre !== null && r.dias_cierre !== undefined && !isNaN(r.dias_cierre)) {
                mesesData[key].cierreDias.push(parseFloat(r.dias_cierre));
                allCierreDias.push(parseFloat(r.dias_cierre));
            }
        });

        // Actualizar KPIs de la Matriz
        const elTotal = document.getElementById('matriz-kpi-total');
        if (elTotal) elTotal.textContent = totalGeneralCasos.toLocaleString();

        const elDiag = document.getElementById('matriz-kpi-diag');
        if (elDiag) {
            if (allDiagDias.length > 0) {
                const avg = allDiagDias.reduce((a, b) => a + b, 0) / allDiagDias.length;
                const hrs = Math.round(avg * 24);
                elDiag.textContent = `${avg.toFixed(1)} días`;
                const sub = document.getElementById('matriz-kpi-diag-sub');
                if (sub) sub.textContent = `~${hrs} hrs promedio (${allDiagDias.length.toLocaleString()} casos evaluados)`;
            } else {
                elDiag.textContent = 'N/D';
            }
        }

        const elCierre = document.getElementById('matriz-kpi-cierre');
        if (elCierre) {
            if (allCierreDias.length > 0) {
                const avg = allCierreDias.reduce((a, b) => a + b, 0) / allCierreDias.length;
                elCierre.textContent = `${avg.toFixed(1)} días`;
                const sub = document.getElementById('matriz-kpi-cierre-sub');
                if (sub) sub.textContent = `Ciclo Completo (${allCierreDias.length.toLocaleString()} casos finalizados)`;
            } else {
                elCierre.textContent = 'N/D';
            }
        }

        const elCatP = document.getElementById('matriz-kpi-cat-principal');
        const elCatSub = document.getElementById('matriz-kpi-cat-sub');
        if (elCatP && categoriasOrdenadas.length > 0) {
            const topCat = categoriasOrdenadas[0];
            const topCount = catCountsGlobal[topCat] || 0;
            const pct = totalGeneralCasos > 0 ? ((topCount / totalGeneralCasos) * 100).toFixed(1) : '0';
            elCatP.textContent = topCat;
            if (elCatSub) elCatSub.textContent = `${topCount.toLocaleString()} casos (${pct}% del total)`;
        } else if (elCatP) {
            elCatP.textContent = '--';
            if (elCatSub) elCatSub.textContent = '0% del total';
        }

        const mesesLabel = document.getElementById('matriz-total-meses-label');
        if (mesesLabel) mesesLabel.textContent = `${mesesEnRango.length} meses`;

        // Renderizar Tabla Matriz
        renderTablaMatriz(mesesEnRango, categoriasOrdenadas, mesesData, catCountsGlobal, totalGeneralCasos, allDiagDias, allCierreDias);

        // Renderizar Gráficos
        renderGraficosMatriz(mesesEnRango, categoriasOrdenadas, mesesData);
    }

    function renderTablaMatriz(mesesEnRango, categorias, mesesData, catCountsGlobal, totalCasos, allDiagDias, allCierreDias) {
        const thead = document.getElementById('matriz-thead');
        const tbody = document.getElementById('matriz-tbody');
        const tfoot = document.getElementById('matriz-tfoot');

        if (!thead || !tbody || !tfoot) return;

        // Thead: Data centrada excepto el título del mes
        let headHtml = '<tr><th class="w-40 text-left px-4">Mes / Período</th>';
        categorias.forEach(cat => {
            headHtml += `<th class="text-center px-3">${cat}</th>`;
        });
        headHtml += '<th class="text-center px-4 bg-blue-50/70 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 font-extrabold">Total Casos</th>';
        headHtml += '<th class="text-center px-3 text-emerald-700 dark:text-emerald-400">Diag. Prom (Días)</th>';
        headHtml += '<th class="text-center px-3 text-purple-700 dark:text-purple-400">Cierre Prom (Días)</th></tr>';
        thead.innerHTML = headHtml;

        // Tbody: Data centrada, ajustada y limpia
        let bodyHtml = '';
        mesesEnRango.forEach(m => {
            const rowData = mesesData[m.key];
            const avgD = rowData.diagDias.length > 0 ? (rowData.diagDias.reduce((a, b) => a + b, 0) / rowData.diagDias.length).toFixed(1) : '-';
            const avgC = rowData.cierreDias.length > 0 ? (rowData.cierreDias.reduce((a, b) => a + b, 0) / rowData.cierreDias.length).toFixed(1) : '-';

            bodyHtml += `<tr class="table-row-item">
                <td class="font-bold text-slate-900 dark:text-white whitespace-nowrap px-4 flex items-center gap-2">
                    <span class="w-2 h-2 rounded-full bg-blue-500"></span>
                    <span>${m.fullLabel}</span>
                </td>`;

            categorias.forEach(cat => {
                const count = rowData.categorias[cat] || 0;
                const cellClass = count > 0 ? 'text-slate-900 dark:text-slate-100 font-semibold' : 'text-slate-400 dark:text-slate-600';
                bodyHtml += `<td class="text-center px-3 ${cellClass}">${count > 0 ? count.toLocaleString() : '-'}</td>`;
            });

            bodyHtml += `<td class="text-center px-4 font-black text-blue-600 dark:text-blue-400 bg-blue-50/40 dark:bg-blue-950/20">${rowData.total.toLocaleString()}</td>
                <td class="text-center px-3 font-semibold text-emerald-600 dark:text-emerald-400">${avgD !== '-' ? avgD + ' d' : '-'}</td>
                <td class="text-center px-3 font-semibold text-purple-600 dark:text-purple-400">${avgC !== '-' ? avgC + ' d' : '-'}</td>
            </tr>`;
        });
        tbody.innerHTML = bodyHtml;

        // Tfoot: Totales centrados
        const avgGlobalDiag = allDiagDias.length > 0 ? (allDiagDias.reduce((a, b) => a + b, 0) / allDiagDias.length).toFixed(1) + ' d' : '-';
        const avgGlobalCierre = allCierreDias.length > 0 ? (allCierreDias.reduce((a, b) => a + b, 0) / allCierreDias.length).toFixed(1) + ' d' : '-';

        let footHtml = `<tr class="bg-slate-100 dark:bg-slate-900 border-t-2 border-slate-300 dark:border-slate-700 font-black">
            <td class="text-left px-4 text-slate-900 dark:text-white uppercase tracking-wider text-xs">TOTALES / PROMEDIOS</td>`;
        categorias.forEach(cat => {
            const cTotal = catCountsGlobal[cat] || 0;
            footHtml += `<td class="text-center px-3 text-slate-900 dark:text-white font-bold">${cTotal.toLocaleString()}</td>`;
        });
        footHtml += `<td class="text-center px-4 text-blue-700 dark:text-blue-300 text-sm font-black">${totalCasos.toLocaleString()}</td>
            <td class="text-center px-3 text-emerald-700 dark:text-emerald-400 text-sm font-black">${avgGlobalDiag}</td>
            <td class="text-center px-3 text-purple-700 dark:text-purple-400 text-sm font-black">${avgGlobalCierre}</td>
        </tr>`;
        tfoot.innerHTML = footHtml;
    }

    // =========================================================================
    // RENDERIZADO DE GRÁFICOS (CHART.JS)
    // =========================================================================
    function getThemeColors() {
        const isDark = document.documentElement.classList.contains('dark');
        return {
            textColor: isDark ? '#94a3b8' : '#64748b',
            gridColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)',
            tooltipBg: isDark ? '#1e293b' : '#ffffff',
            tooltipText: isDark ? '#f8fafc' : '#0f172a'
        };
    }

    function renderGraficosMatriz(mesesEnRango, categorias, mesesData) {
        if (typeof Chart === 'undefined') return;

        const labels = mesesEnRango.map(m => m.label);
        const theme = getThemeColors();

        // 1. Gráfico de Casos Mensuales
        const ctxCasos = document.getElementById('chart-casos-mensual');
        if (ctxCasos) {
            if (chartCasos) chartCasos.destroy();

            const palette = [
                { bg: 'rgba(37, 99, 235, 0.8)', border: '#2563eb' },
                { bg: 'rgba(16, 185, 129, 0.8)', border: '#10b981' },
                { bg: 'rgba(168, 85, 247, 0.8)', border: '#a855f7' },
                { bg: 'rgba(245, 158, 11, 0.8)', border: '#f59e0b' },
                { bg: 'rgba(14, 165, 233, 0.8)', border: '#0ea5e9' },
                { bg: 'rgba(236, 72, 153, 0.8)', border: '#ec4899' },
                { bg: 'rgba(100, 116, 139, 0.8)', border: '#64748b' }
            ];

            const datasets = categorias.slice(0, 6).map((cat, idx) => {
                const color = palette[idx % palette.length];
                return {
                    label: cat,
                    data: mesesEnRango.map(m => mesesData[m.key].categorias[cat] || 0),
                    backgroundColor: color.bg,
                    borderColor: color.border,
                    borderWidth: 1,
                    borderRadius: 4
                };
            });

            chartCasos = new Chart(ctxCasos, {
                type: 'bar',
                data: { labels, datasets },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        x: {
                            stacked: true,
                            grid: { color: theme.gridColor },
                            ticks: { color: theme.textColor, font: { family: 'Inter', size: 10 } }
                        },
                        y: {
                            stacked: true,
                            grid: { color: theme.gridColor },
                            ticks: { color: theme.textColor, font: { family: 'Inter', size: 10 } }
                        }
                    },
                    plugins: {
                        legend: {
                            position: 'top',
                            labels: { color: theme.textColor, font: { family: 'Inter', size: 10, weight: 600 } }
                        }
                    }
                }
            });
        }

        // 2. Gráfico de Tiempos de Respuesta
        const ctxTiempos = document.getElementById('chart-tiempos-respuesta');
        if (ctxTiempos) {
            if (chartTiempos) chartTiempos.destroy();

            const diagData = mesesEnRango.map(m => {
                const arr = mesesData[m.key].diagDias;
                return arr.length > 0 ? parseFloat((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null;
            });

            const cierreData = mesesEnRango.map(m => {
                const arr = mesesData[m.key].cierreDias;
                return arr.length > 0 ? parseFloat((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null;
            });

            chartTiempos = new Chart(ctxTiempos, {
                type: 'line',
                data: {
                    labels,
                    datasets: [
                        {
                            label: 'Diag. Promedio (Días)',
                            data: diagData,
                            borderColor: '#10b981',
                            backgroundColor: 'rgba(16, 185, 129, 0.12)',
                            tension: 0.3,
                            borderWidth: 2.5,
                            pointRadius: 4,
                            pointHoverRadius: 6,
                            fill: true
                        },
                        {
                            label: 'Cierre Promedio (Días)',
                            data: cierreData,
                            borderColor: '#8b5cf6',
                            backgroundColor: 'rgba(139, 92, 246, 0.08)',
                            tension: 0.3,
                            borderWidth: 2.5,
                            pointRadius: 4,
                            pointHoverRadius: 6,
                            fill: true
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        x: {
                            grid: { color: theme.gridColor },
                            ticks: { color: theme.textColor, font: { family: 'Inter', size: 10 } }
                        },
                        y: {
                            grid: { color: theme.gridColor },
                            ticks: { 
                                color: theme.textColor, 
                                font: { family: 'Inter', size: 10 },
                                callback: val => val + ' d'
                            }
                        }
                    },
                    plugins: {
                        legend: {
                            position: 'top',
                            labels: { color: theme.textColor, font: { family: 'Inter', size: 10, weight: 600 } }
                        }
                    }
                }
            });
        }
    }

    window.refreshReporteCharts = function() {
        if (currentMainView === 'matriz') {
            calcularMatriz();
        }
    };

    // =========================================================================
    // LÓGICA DE AUDITORÍA DETALLADA (TABLA DE OTs)
    // =========================================================================
    function deseleccionarBotonesRapidosDetalle() {
        document.querySelectorAll('#view-auditoria-detallada .btn-periodo').forEach(b => b.classList.remove('active'));
    }

    window.setRangoRapido = function(dAnio, dMes, hAnio, hMes, btnElement) {
        deseleccionarBotonesRapidosDetalle();
        if (btnElement) btnElement.classList.add('active');

        const elDMes = document.getElementById('filtro-desde-mes');
        const elDAnio = document.getElementById('filtro-desde-anio');
        const elHMes = document.getElementById('filtro-hasta-mes');
        const elHAnio = document.getElementById('filtro-hasta-anio');

        if (elDMes) elDMes.value = String(dMes);
        if (elDAnio) elDAnio.value = String(dAnio);
        if (elHMes) elHMes.value = String(hMes);
        if (elHAnio) elHAnio.value = String(hAnio);

        currentPage = 1;
        aplicarFiltrosDetalle();
    };

    window.limpiarBuscador = function() {
        const input = document.getElementById('buscador-general');
        if (input) {
            input.value = '';
            document.getElementById('btn-clear-search')?.classList.add('hidden');
            currentPage = 1;
            aplicarFiltrosDetalle();
        }
    };

    function actualizarEstadoVisualKPIs() {
        const cardAll = document.getElementById('kpi-card-all');
        const cardTotal = document.getElementById('kpi-card-total');
        const cardParcial = document.getElementById('kpi-card-parcial');
        if (cardAll) cardAll.classList.toggle('ring-2', detalleTipoGarantia === 'ALL');
        if (cardAll) cardAll.classList.toggle('ring-blue-500/40', detalleTipoGarantia === 'ALL');
        if (cardTotal) cardTotal.classList.toggle('ring-2', detalleTipoGarantia === 'TOTAL');
        if (cardTotal) cardTotal.classList.toggle('ring-emerald-500/50', detalleTipoGarantia === 'TOTAL');
        if (cardParcial) cardParcial.classList.toggle('ring-2', detalleTipoGarantia === 'PARCIAL');
        if (cardParcial) cardParcial.classList.toggle('ring-purple-500/50', detalleTipoGarantia === 'PARCIAL');
    }

    window.toggleFiltroTipoGarantia = function(tipo) {
        if (detalleTipoGarantia === tipo && tipo !== 'ALL') {
            detalleTipoGarantia = 'ALL';
        } else {
            detalleTipoGarantia = tipo;
        }
        const sel = document.getElementById('filtro-tipo-garantia');
        if (sel) sel.value = detalleTipoGarantia;
        actualizarEstadoVisualKPIs();
        currentPage = 1;
        aplicarFiltrosDetalle();
    };

    function aplicarFiltrosDetalle() {
        const dMes = parseInt(document.getElementById('filtro-desde-mes')?.value || 1);
        const dAnio = parseInt(document.getElementById('filtro-desde-anio')?.value || 2026);
        const hMes = parseInt(document.getElementById('filtro-hasta-mes')?.value || 12);
        const hAnio = parseInt(document.getElementById('filtro-hasta-anio')?.value || 2026);
        const query = (document.getElementById('buscador-general')?.value || '').trim().toUpperCase();

        const startVal = dAnio * 100 + dMes;
        const endVal = hAnio * 100 + hMes;

        const baseByBrandAndDate = allRecords.filter(r => {
            if (!matchesBrandSet(r, detalleSelectedBrands)) return false;

            const anio = parseInt(r.anio) || 2026;
            const mesNum = parseInt(r.mesNum) || 1;
            const rVal = anio * 100 + mesNum;
            if (rVal < startVal || rVal > endVal) return false;

            if (query.length > 0) {
                const isSinOrdenQuery = (query.includes('SIN ORDEN') || query.includes('PENDIENTE') || query === 'SIN');
                const match = (r.ot && r.ot.toUpperCase().includes(query)) ||
                              (r.marca && r.marca.toUpperCase().includes(query)) ||
                              (r.tipo_garantia && r.tipo_garantia.toUpperCase().includes(query)) ||
                              (r.no_caso_marca && r.no_caso_marca.toUpperCase().includes(query)) ||
                              (isSinOrdenQuery && !r.no_caso_marca) ||
                              (r.cliente && r.cliente.toUpperCase().includes(query)) ||
                              (r.descripcion && r.descripcion.toUpperCase().includes(query)) ||
                              (r.modelo && r.modelo.toUpperCase().includes(query)) ||
                              (r.rms && r.rms.toUpperCase().includes(query)) ||
                              (r.serie && r.serie.toUpperCase().includes(query)) ||
                              (r.categoria && r.categoria.toUpperCase().includes(query));
                if (!match) return false;
            }
            return true;
        });

        filteredDetalleRecords = baseByBrandAndDate.filter(r => matchesTipoGarantia(r, detalleTipoGarantia));

        // Agrupar ordenadamente por Marca (ASC) y dentro de cada marca por Fecha (DESC)
        filteredDetalleRecords.sort((a, b) => {
            const mA = (a.marca || '').toUpperCase();
            const mB = (b.marca || '').toUpperCase();
            if (mA !== mB) return mA.localeCompare(mB);
            return String(b.fecha || '').localeCompare(String(a.fecha || ''));
        });

        // Actualizar KPIs Detalle (sobre la base de marca/período para poder alternar fácilmente)
        actualizarKPIsDetalle(baseByBrandAndDate);
        actualizarEstadoVisualKPIs();

        // Renderizar Tabla Detalle
        renderTablaDetalle();
    }

    function actualizarKPIsDetalle(baseRecords) {
        const totalBase = baseRecords.length;
        let garTotalCount = 0;
        let garParcialCount = 0;
        let conCasoCount = 0;

        baseRecords.forEach(r => {
            const tg = (r.tipo_garantia || '').toUpperCase();
            if (tg.includes('TOTAL')) {
                garTotalCount++;
            } else if (tg.includes('PARCIAL')) {
                garParcialCount++;
            }
        });

        filteredDetalleRecords.forEach(r => {
            if (r.no_caso_marca && r.no_caso_marca.trim() !== '') {
                conCasoCount++;
            }
        });

        const elTot = document.getElementById('kpi-total');
        if (elTot) elTot.textContent = totalBase.toLocaleString();

        const elGarTot = document.getElementById('kpi-total-gar');
        const elGarTotPct = document.getElementById('kpi-total-gar-pct');
        if (elGarTot) elGarTot.textContent = garTotalCount.toLocaleString();
        if (elGarTotPct) elGarTotPct.textContent = totalBase > 0 ? `${((garTotalCount / totalBase) * 100).toFixed(1)}% · clic para filtrar` : '0% del total';

        const elGarParc = document.getElementById('kpi-parcial-gar');
        const elGarParcPct = document.getElementById('kpi-parcial-gar-pct');
        if (elGarParc) elGarParc.textContent = garParcialCount.toLocaleString();
        if (elGarParcPct) elGarParcPct.textContent = totalBase > 0 ? `${((garParcialCount / totalBase) * 100).toFixed(1)}% · clic para filtrar` : '0% del total';

        const elCaso = document.getElementById('kpi-con-caso');
        const elCasoPct = document.getElementById('kpi-con-caso-pct');
        const elCasoTitle = document.getElementById('kpi-con-caso-title');

        if (elCaso) elCaso.textContent = conCasoCount.toLocaleString();
        if (elCasoPct) {
            const filteredCount = filteredDetalleRecords.length;
            const sinCaso = filteredCount - conCasoCount;
            const singleBrand = (detalleSelectedBrands.size === 1) ? Array.from(detalleSelectedBrands)[0] : null;
            if (singleBrand === 'HISENSE') {
                if (elCasoTitle) elCasoTitle.textContent = 'Órdenes Portal Hisense';
                elCasoPct.textContent = `${conCasoCount.toLocaleString()} con portal · ${sinCaso.toLocaleString()} pendientes`;
            } else if (singleBrand === 'LG') {
                if (elCasoTitle) elCasoTitle.textContent = 'Órdenes Portal LG (RNN)';
                elCasoPct.textContent = `${conCasoCount.toLocaleString()} con portal · ${sinCaso.toLocaleString()} pendientes`;
            } else if (detalleSelectedBrands.size === 0 || detalleSelectedBrands.size === allBrandsSorted.length) {
                if (elCasoTitle) elCasoTitle.textContent = 'Control Órdenes Marca';
                elCasoPct.textContent = `${conCasoCount.toLocaleString()} con portal de ${filteredCount.toLocaleString()} visibles`;
            } else if (singleBrand) {
                if (elCasoTitle) elCasoTitle.textContent = 'Control OT Interna';
                elCasoPct.textContent = `${filteredCount.toLocaleString()} órdenes visibles de ${singleBrand}`;
            } else {
                if (elCasoTitle) elCasoTitle.textContent = 'Control Multi-Marca';
                elCasoPct.textContent = `${detalleSelectedBrands.size} marcas · ${filteredCount.toLocaleString()} OTs visibles`;
            }
        }
    }

    function renderTablaDetalle() {
        const tbody = document.getElementById('tabla-cuerpo');
        if (!tbody) return;

        const total = filteredDetalleRecords.length;
        const totalPages = Math.ceil(total / pageSize) || 1;
        if (currentPage > totalPages) currentPage = totalPages;

        const startIdx = (currentPage - 1) * pageSize;
        const endIdx = Math.min(startIdx + pageSize, total);
        const pageItems = filteredDetalleRecords.slice(startIdx, endIdx);

        // Indicadores paginador
        const elShowingStart = document.getElementById('table-showing-start');
        const elShowingEnd = document.getElementById('table-showing-end');
        const elShowingTotal = document.getElementById('table-showing-total');
        const elPagInfo = document.getElementById('paginador-info');
        const btnPrev = document.getElementById('btn-pag-prev');
        const btnNext = document.getElementById('btn-pag-next');

        if (elShowingStart) elShowingStart.textContent = total > 0 ? (startIdx + 1).toLocaleString() : '0';
        if (elShowingEnd) elShowingEnd.textContent = endIdx.toLocaleString();
        if (elShowingTotal) elShowingTotal.textContent = total.toLocaleString();
        if (elPagInfo) elPagInfo.textContent = `Página ${currentPage.toLocaleString()} de ${totalPages.toLocaleString()}`;

        if (btnPrev) btnPrev.disabled = (currentPage <= 1);
        if (btnNext) btnNext.disabled = (currentPage >= totalPages);

        if (pageItems.length === 0) {
            tbody.innerHTML = `<tr><td colspan="13" class="text-center py-12 text-slate-400 dark:text-slate-500 font-medium">No se encontraron casos de garantía con los filtros seleccionados.</td></tr>`;
            return;
        }

        let html = '';
        pageItems.forEach(r => {
            let noCasoBadge = '';
            if (r.no_caso_marca && r.no_caso_marca.trim() !== '') {
                noCasoBadge = `<div class="flex items-center justify-center gap-1.5">
                    <span class="badge badge-has-case font-mono font-bold">${escapeHtml(r.no_caso_marca)}</span>
                    <button onclick="copiarAlPortapapeles('${escapeHtml(r.no_caso_marca)}', 'No. Caso')" class="copy-btn text-slate-400 hover:text-blue-600" title="Copiar No. de Caso">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg>
                    </button>
                </div>`;
            } else {
                const marcaU = (r.marca || '').toUpperCase();
                if (marcaU.includes('HISENSE') || marcaU.includes('LG')) {
                    const label = marcaU.includes('HISENSE') ? 'Sin orden Hisense' : 'Sin RNN LG';
                    noCasoBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 cursor-help" title="Pendiente de corrección: el usuario no registró el número de orden de portal">${label}</span>`;
                } else {
                    noCasoBadge = '<span class="text-slate-400 text-xs italic">--</span>';
                }
            }

            const tgU = (r.tipo_garantia || '').toUpperCase();
            let tipoBadge = '';
            if (tgU.includes('TOTAL')) {
                tipoBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">${escapeHtml(r.tipo_garantia)}</span>`;
            } else if (tgU.includes('PARCIAL')) {
                tipoBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800 whitespace-nowrap">${escapeHtml(r.tipo_garantia)}</span>`;
            } else {
                tipoBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">${escapeHtml(r.tipo_garantia || '--')}</span>`;
            }

            const diagTag = (r.dias_diagnostico !== null && r.dias_diagnostico !== undefined && !isNaN(r.dias_diagnostico)) ? `<span class="text-emerald-600 dark:text-emerald-400 font-bold">${r.dias_diagnostico} d</span>` : '<span class="text-slate-400">-</span>';
            const cierreTag = (r.dias_cierre !== null && r.dias_cierre !== undefined && !isNaN(r.dias_cierre)) ? `<span class="text-purple-600 dark:text-purple-400 font-bold">${r.dias_cierre} d</span>` : '<span class="text-slate-400">-</span>';

            // Formato de fecha español Nicaragua (DD/MM/AAAA [HH:mm])
            const fechaNica = formatFechaNica(r.fecha, true);

            html += `<tr class="table-row-item text-xs">
                <td class="text-center">
                    <div class="flex items-center justify-center gap-1.5">
                        ${r.link ? `<a href="${r.link}" target="_blank" class="font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1">${escapeHtml(r.ot)}<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg></a>` : `<span class="font-bold text-slate-800 dark:text-slate-200">${escapeHtml(r.ot)}</span>`}
                        <button onclick="copiarAlPortapapeles('${escapeHtml(r.ot)}', 'No. OT')" class="copy-btn text-slate-400 hover:text-blue-600" title="Copiar No. OT">
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg>
                        </button>
                    </div>
                </td>
                <td class="text-center"><span class="px-2 py-0.5 rounded font-bold text-[11px] text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 whitespace-nowrap">${escapeHtml(r.marca || '--')}</span></td>
                <td class="text-center">${noCasoBadge}</td>
                <td class="text-center text-slate-700 dark:text-slate-300 whitespace-nowrap font-medium font-mono">${fechaNica}</td>
                <td class="text-left font-medium text-slate-900 dark:text-slate-100 whitespace-normal break-words leading-relaxed">${escapeHtml(r.cliente || '--')}</td>
                <td class="text-center font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">${r.rms ? escapeHtml(r.rms) : '<span class="text-slate-400 italic">--</span>'}</td>
                <td class="text-left text-slate-700 dark:text-slate-300 whitespace-normal break-words leading-relaxed">${escapeHtml(r.descripcion || '--')}</td>
                <td class="text-center font-bold text-slate-900 dark:text-white font-mono text-xs">${escapeHtml(r.modelo || '--')}</td>
                <td class="text-center">${r.serie ? `<span class="serie-chip">${escapeHtml(r.serie)}</span>` : '<span class="text-slate-400 text-xs italic">S/N</span>'}</td>
                <td class="text-center"><span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">${escapeHtml(r.categoria || 'General')}</span></td>
                <td class="text-center">${tipoBadge}</td>
                <td class="text-center">${diagTag}</td>
                <td class="text-center">${cierreTag}</td>
            </tr>`;
        });

        tbody.innerHTML = html;
    }

    window.cambiarPagina = function(delta) {
        currentPage += delta;
        renderTablaDetalle();
    };

    window.cambiarTamanoPagina = function(tam) {
        pageSize = parseInt(tam) || 25;
        currentPage = 1;
        renderTablaDetalle();
    };

    window.copiarAlPortapapeles = function(texto, label) {
        if (!texto) return;
        navigator.clipboard.writeText(texto).then(() => {
            const toast = document.getElementById('toast-copy');
            const msg = document.getElementById('toast-msg');
            if (toast && msg) {
                msg.textContent = `${label} "${texto}" copiado`;
                toast.style.display = 'flex';
                setTimeout(() => { toast.style.display = 'none'; }, 2000);
            }
        }).catch(err => {
            console.error('Error al copiar:', err);
        });
    };

    // =========================================================================
    // ESTILOS Y HELPERS EJECUTIVOS PARA EXCEL (XLSX-JS-STYLE)
    // =========================================================================
    const EXCEL_STYLES = {
        borderThin: {
            top: { style: "thin", color: { rgb: "CBD5E1" } },
            bottom: { style: "thin", color: { rgb: "CBD5E1" } },
            left: { style: "thin", color: { rgb: "CBD5E1" } },
            right: { style: "thin", color: { rgb: "CBD5E1" } }
        },
        borderData: {
            top: { style: "thin", color: { rgb: "E2E8F0" } },
            bottom: { style: "thin", color: { rgb: "E2E8F0" } },
            left: { style: "thin", color: { rgb: "E2E8F0" } },
            right: { style: "thin", color: { rgb: "E2E8F0" } }
        },
        borderTotal: {
            top: { style: "thin", color: { rgb: "475569" } },
            bottom: { style: "double", color: { rgb: "0F2942" } },
            left: { style: "thin", color: { rgb: "CBD5E1" } },
            right: { style: "thin", color: { rgb: "CBD5E1" } }
        }
    };

    function applyBannerStyles(ws, totalCols, companyTitle, reportTitle, metaText) {
        // Row 0: Company Banner
        const cellA1 = ws['A1'];
        if (cellA1) {
            cellA1.v = companyTitle;
            cellA1.s = {
                font: { name: "Calibri", sz: 14, bold: true, color: { rgb: "FFFFFF" } },
                fill: { fgColor: { rgb: "0F2942" } },
                alignment: { horizontal: "center", vertical: "center" }
            };
        }
        for (let c = 1; c < totalCols; c++) {
            const ref = XLSX.utils.encode_cell({ r: 0, c });
            if (!ws[ref]) ws[ref] = { t: "s", v: "" };
            ws[ref].s = { fill: { fgColor: { rgb: "0F2942" } } };
        }

        // Row 1: Report Subtitle
        const cellA2 = ws['A2'];
        if (cellA2) {
            cellA2.v = reportTitle;
            cellA2.s = {
                font: { name: "Calibri", sz: 11, bold: true, color: { rgb: "1E3A8A" } },
                fill: { fgColor: { rgb: "F1F5F9" } },
                alignment: { horizontal: "center", vertical: "center" }
            };
        }
        for (let c = 1; c < totalCols; c++) {
            const ref = XLSX.utils.encode_cell({ r: 1, c });
            if (!ws[ref]) ws[ref] = { t: "s", v: "" };
            ws[ref].s = { fill: { fgColor: { rgb: "F1F5F9" } } };
        }

        // Row 2: Metadata badge
        const cellA3 = ws['A3'];
        if (cellA3) {
            cellA3.v = metaText;
            cellA3.s = {
                font: { name: "Calibri", sz: 9.5, italic: true, color: { rgb: "475569" } },
                fill: { fgColor: { rgb: "F1F5F9" } },
                alignment: { horizontal: "center", vertical: "center" }
            };
        }
        for (let c = 1; c < totalCols; c++) {
            const ref = XLSX.utils.encode_cell({ r: 2, c });
            if (!ws[ref]) ws[ref] = { t: "s", v: "" };
            ws[ref].s = { fill: { fgColor: { rgb: "F1F5F9" } } };
        }

        ws['!merges'] = ws['!merges'] || [];
        ws['!merges'].push(
            { s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } },
            { s: { r: 1, c: 0 }, e: { r: 1, c: totalCols - 1 } },
            { s: { r: 2, c: 0 }, e: { r: 2, c: totalCols - 1 } }
        );
    }

    // =========================================================================
    // EXPORTACIÓN A EXCEL: MATRIZ GERENCIAL + DETALLE EN 2 HOJAS
    // =========================================================================
    window.exportarMatrizExcel = function() {
        if (typeof XLSX === 'undefined') {
            alert('La librería SheetJS aún se está cargando. Por favor intente en unos segundos.');
            return;
        }

        const startVal = matrizDesdeAnio * 100 + matrizDesdeMes;
        const endVal = matrizHastaAnio * 100 + matrizHastaMes;

        const records = allRecords.filter(r => {
            const anio = parseInt(r.anio) || 2026;
            const mesNum = parseInt(r.mesNum) || 1;
            const val = anio * 100 + mesNum;
            if (val < startVal || val > endVal) return false;
            if (!matchesBrandSet(r, matrizSelectedBrands)) return false;
            if (!matchesTipoGarantia(r, matrizTipoGarantia)) return false;
            return true;
        });

        if (records.length === 0) {
            alert('No hay casos para exportar con los filtros seleccionados.');
            return;
        }

        // Agrupar ordenadamente por Marca y luego Fecha descendente para la hoja de detalle
        records.sort((a, b) => {
            const mA = (a.marca || '').toUpperCase();
            const mB = (b.marca || '').toUpperCase();
            if (mA !== mB) return mA.localeCompare(mB);
            return String(b.fecha || '').localeCompare(String(a.fecha || ''));
        });

        // 1. Datos para Hoja 1: Resumen Gerencial
        const mesesEnRango = [];
        let curY = matrizDesdeAnio;
        let curM = matrizDesdeMes;
        while (curY * 100 + curM <= endVal) {
            mesesEnRango.push({
                key: `${curY}-${String(curM).padStart(2, '0')}`,
                anio: curY,
                mesNum: curM,
                label: `${MESES_NOMBRES[curM]} ${curY}`
            });
            curM++;
            if (curM > 12) { curM = 1; curY++; }
        }

        const catCountsGlobal = {};
        records.forEach(r => {
            let catKey = '';
            if (matrizDesglose === 'categoria') catKey = r.categoria || 'Otras Categorías';
            else if (matrizDesglose === 'marca') catKey = (r.marca || 'SIN MARCA').toUpperCase();
            else catKey = r.tipo_garantia || 'SIN ESPECIFICAR';
            catCountsGlobal[catKey] = (catCountsGlobal[catKey] || 0) + 1;
        });
        const categorias = Object.keys(catCountsGlobal).sort((a, b) => (a === 'Otras Categorías' ? 1 : (b === 'Otras Categorías' ? -1 : catCountsGlobal[b] - catCountsGlobal[a])));

        const mesesData = {};
        mesesEnRango.forEach(m => {
            mesesData[m.key] = { meta: m, total: 0, categorias: {}, diagDias: [], cierreDias: [] };
            categorias.forEach(c => { mesesData[m.key].categorias[c] = 0; });
        });

        const allDiagDias = [];
        const allCierreDias = [];

        records.forEach(r => {
            const anio = parseInt(r.anio) || 2026;
            const mesNum = parseInt(r.mesNum) || 1;
            const key = `${anio}-${String(mesNum).padStart(2, '0')}`;
            if (!mesesData[key]) return;

            let catKey = '';
            if (matrizDesglose === 'categoria') catKey = r.categoria || 'Otras Categorías';
            else if (matrizDesglose === 'marca') catKey = (r.marca || 'SIN MARCA').toUpperCase();
            else catKey = r.tipo_garantia || 'SIN ESPECIFICAR';

            mesesData[key].total++;
            mesesData[key].categorias[catKey] = (mesesData[key].categorias[catKey] || 0) + 1;

            if (r.dias_diagnostico !== null && r.dias_diagnostico !== undefined && !isNaN(r.dias_diagnostico)) {
                mesesData[key].diagDias.push(parseFloat(r.dias_diagnostico));
                allDiagDias.push(parseFloat(r.dias_diagnostico));
            }
            if (r.dias_cierre !== null && r.dias_cierre !== undefined && !isNaN(r.dias_cierre)) {
                mesesData[key].cierreDias.push(parseFloat(r.dias_cierre));
                allCierreDias.push(parseFloat(r.dias_cierre));
            }
        });

        // Construir filas para Hoja 1
        const rowsHoja1 = [
            ["SILVA INTERNACIONAL S.A."],
            ["INFORME GERENCIAL DE CASOS DE GARANTÍA Y TIEMPOS DE RESPUESTA"],
            [`Período: ${MESES_NOMBRES[matrizDesdeMes]} ${matrizDesdeAnio} a ${MESES_NOMBRES[matrizHastaMes]} ${matrizHastaAnio}   |   Marcas: ${formatBrandMetaLabel(matrizSelectedBrands)}   |   Tipo: ${getTipoGarantiaLabel(matrizTipoGarantia)}   |   Total Casos: ${records.length.toLocaleString()}`],
            [] // Espaciado
        ];

        const headersH1 = ["Mes / Período", ...categorias, "Total Casos", "Tiempo Diag. Prom (Días)", "Tiempo Cierre Prom (Días)"];
        rowsHoja1.push(headersH1);

        mesesEnRango.forEach(m => {
            const d = mesesData[m.key];
            const avgD = d.diagDias.length > 0 ? parseFloat((d.diagDias.reduce((a, b) => a + b, 0) / d.diagDias.length).toFixed(1)) : null;
            const avgC = d.cierreDias.length > 0 ? parseFloat((d.cierreDias.reduce((a, b) => a + b, 0) / d.cierreDias.length).toFixed(1)) : null;

            const row = [m.label];
            categorias.forEach(cat => {
                row.push(d.categorias[cat] || 0);
            });
            row.push(d.total);
            row.push(avgD !== null ? avgD : "-");
            row.push(avgC !== null ? avgC : "-");
            rowsHoja1.push(row);
        });

        // Fila de Totales Hoja 1
        const avgGlobalDiag = allDiagDias.length > 0 ? parseFloat((allDiagDias.reduce((a, b) => a + b, 0) / allDiagDias.length).toFixed(1)) : null;
        const avgGlobalCierre = allCierreDias.length > 0 ? parseFloat((allCierreDias.reduce((a, b) => a + b, 0) / allCierreDias.length).toFixed(1)) : null;

        const rowTotal = ["TOTALES / PROMEDIOS"];
        categorias.forEach(cat => {
            rowTotal.push(catCountsGlobal[cat] || 0);
        });
        rowTotal.push(records.length);
        rowTotal.push(avgGlobalDiag !== null ? avgGlobalDiag : "-");
        rowTotal.push(avgGlobalCierre !== null ? avgGlobalCierre : "-");
        rowsHoja1.push(rowTotal);

        const ws1 = XLSX.utils.aoa_to_sheet(rowsHoja1);

        // Estilar Hoja 1
        try {
            applyBannerStyles(ws1, headersH1.length, "SILVA INTERNACIONAL S.A.", "INFORME GERENCIAL DE CASOS DE GARANTÍA Y TIEMPOS DE RESPUESTA", rowsHoja1[2][0]);

            // Header row (Index 4)
            for (let c = 0; c < headersH1.length; c++) {
                const ref = XLSX.utils.encode_cell({ r: 4, c });
                if (ws1[ref]) {
                    let fillRgb = "0F2942";
                    if (c === headersH1.length - 3) fillRgb = "1E3A8A";
                    else if (c === headersH1.length - 2) fillRgb = "065F46";
                    else if (c === headersH1.length - 1) fillRgb = "5B21B6";

                    ws1[ref].s = {
                        font: { name: "Calibri", sz: 10, bold: true, color: { rgb: "FFFFFF" } },
                        fill: { fgColor: { rgb: fillRgb } },
                        alignment: { horizontal: "center", vertical: "center", wrapText: true },
                        border: EXCEL_STYLES.borderThin
                    };
                }
            }

            // Data rows (Index 5 to rowsHoja1.length - 2)
            const rowHeights1 = [{ hpt: 26 }, { hpt: 20 }, { hpt: 18 }, { hpt: 8 }, { hpt: 28 }];
            for (let r = 5; r < rowsHoja1.length - 1; r++) {
                rowHeights1.push({ hpt: 20 });
                const isOdd = (r % 2 === 1);
                const bgRow = isOdd ? "F8FAFC" : "FFFFFF";

                for (let c = 0; c < headersH1.length; c++) {
                    const ref = XLSX.utils.encode_cell({ r, c });
                    if (ws1[ref]) {
                        let align = "center";
                        let fontBold = false;
                        let fontColor = "0F172A";
                        let cellBg = bgRow;

                        if (c === 0) {
                            align = "left";
                            fontBold = true;
                            fontColor = "1E293B";
                        } else if (c === headersH1.length - 3) {
                            fontBold = true;
                            fontColor = "1D4ED8";
                            cellBg = isOdd ? "EFF6FF" : "F0F7FF";
                        } else if (c === headersH1.length - 2) {
                            fontBold = (ws1[ref].v !== "-");
                            fontColor = "047857";
                            cellBg = isOdd ? "ECFDF5" : "F0FDF4";
                        } else if (c === headersH1.length - 1) {
                            fontBold = (ws1[ref].v !== "-");
                            fontColor = "7C3AED";
                            cellBg = isOdd ? "F5F3FF" : "FAF5FF";
                        }

                        ws1[ref].s = {
                            font: { name: "Calibri", sz: 10, bold: fontBold, color: { rgb: fontColor } },
                            fill: { fgColor: { rgb: cellBg } },
                            alignment: { horizontal: align, vertical: "center" },
                            border: EXCEL_STYLES.borderData
                        };
                        if (typeof ws1[ref].v === 'number') {
                            ws1[ref].z = (c >= headersH1.length - 2) ? "0.0" : "#,##0";
                        }
                    }
                }
            }

            // Totales row (Last row)
            const lastRowIdx = rowsHoja1.length - 1;
            rowHeights1.push({ hpt: 24 });
            for (let c = 0; c < headersH1.length; c++) {
                const ref = XLSX.utils.encode_cell({ r: lastRowIdx, c });
                if (ws1[ref]) {
                    let fontColor = "0F172A";
                    let fillRgb = "E2E8F0";
                    if (c === headersH1.length - 3) fontColor = "1E3A8A";
                    else if (c === headersH1.length - 2) fontColor = "065F46";
                    else if (c === headersH1.length - 1) fontColor = "5B21B6";

                    ws1[ref].s = {
                        font: { name: "Calibri", sz: 10.5, bold: true, color: { rgb: fontColor } },
                        fill: { fgColor: { rgb: fillRgb } },
                        alignment: { horizontal: c === 0 ? "left" : "center", vertical: "center" },
                        border: EXCEL_STYLES.borderTotal
                    };
                    if (typeof ws1[ref].v === 'number') {
                        ws1[ref].z = (c >= headersH1.length - 2) ? "0.0" : "#,##0";
                    }
                }
            }

            ws1['!rows'] = rowHeights1;
            const colWidths1 = [{ wch: 22 }];
            for (let c = 1; c < headersH1.length - 3; c++) colWidths1.push({ wch: 18 });
            colWidths1.push({ wch: 16 }); // Total Casos
            colWidths1.push({ wch: 22 }); // Diag Prom
            colWidths1.push({ wch: 22 }); // Cierre Prom
            ws1['!cols'] = colWidths1;
        } catch (e) {
            console.warn("Estilos de Hoja 1 omitidos:", e);
        }

        // 2. Datos para Hoja 2: Detalle de Casos (15 columnas A-O: RMS Col F junto a Descripción Col G, Modelo Col H, fechas DD/MM/AAAA)
        const rowsHoja2 = [
            ["SILVA INTERNACIONAL S.A."],
            ["AUDITORÍA DETALLADA DE CASOS DE GARANTÍA POR MARCA"],
            [`Período: ${MESES_NOMBRES[matrizDesdeMes]} ${matrizDesdeAnio} a ${MESES_NOMBRES[matrizHastaMes]} ${matrizHastaAnio}   |   Marcas: ${formatBrandMetaLabel(matrizSelectedBrands)}   |   Tipo: ${getTipoGarantiaLabel(matrizTipoGarantia)}   |   Total Casos: ${records.length.toLocaleString()}   |   DD/MM/AAAA`],
            [] // Espaciado
        ];

        const headersH2 = [
            "No. OT", "Marca", "No. Orden Marca", "Fecha Ingreso",
            "Cliente", "RMS", "Descripción del Producto", "Modelo", "Serie del Equipo",
            "Categoría", "Tipo de Garantía", "Fecha Diagnóstico", "Días Diagnóstico",
            "Fecha Cierre", "Días Cierre"
        ];
        rowsHoja2.push(headersH2);

        records.forEach(r => {
            rowsHoja2.push([
                r.ot || "",
                r.marca || "",
                r.no_caso_marca || "", // Si no tiene portal, va en blanco "" para control de auditoría
                formatFechaNica(r.fecha, true),
                r.cliente || "",
                r.rms || "",
                r.descripcion || "",
                r.modelo || "",
                r.serie || "",
                r.categoria || "",
                r.tipo_garantia || "",
                formatFechaNica(r.fecha_diagnostico, false),
                r.dias_diagnostico !== null && r.dias_diagnostico !== undefined && !isNaN(r.dias_diagnostico) ? parseFloat(r.dias_diagnostico) : "-",
                formatFechaNica(r.fecha_cierre, false),
                r.dias_cierre !== null && r.dias_cierre !== undefined && !isNaN(r.dias_cierre) ? parseFloat(r.dias_cierre) : "-"
            ]);
        });

        const ws2 = XLSX.utils.aoa_to_sheet(rowsHoja2);

        // Estilar Hoja 2
        try {
            applyBannerStyles(ws2, headersH2.length, "SILVA INTERNACIONAL S.A.", "AUDITORÍA DETALLADA DE CASOS DE GARANTÍA POR MARCA", rowsHoja2[2][0]);

            // Header row (Index 4)
            for (let c = 0; c < headersH2.length; c++) {
                const ref = XLSX.utils.encode_cell({ r: 4, c });
                if (ws2[ref]) {
                    ws2[ref].s = {
                        font: { name: "Calibri", sz: 10, bold: true, color: { rgb: "FFFFFF" } },
                        fill: { fgColor: { rgb: "0F2942" } },
                        alignment: { horizontal: "center", vertical: "center", wrapText: true },
                        border: EXCEL_STYLES.borderThin
                    };
                }
            }

            // Data rows (Index 5 to rowsHoja2.length - 1)
            const rowHeights2 = [{ hpt: 26 }, { hpt: 20 }, { hpt: 18 }, { hpt: 8 }, { hpt: 26 }];
            for (let r = 5; r < rowsHoja2.length; r++) {
                rowHeights2.push({ hpt: 20 });
                const isOdd = (r % 2 === 1);
                const bgRow = isOdd ? "F8FAFC" : "FFFFFF";

                for (let c = 0; c < headersH2.length; c++) {
                    const ref = XLSX.utils.encode_cell({ r, c });
                    if (ws2[ref]) {
                        let align = "center";
                        let fontBold = false;
                        let fontColor = "0F172A";
                        let cellBg = bgRow;

                        if (c === 0) { fontBold = true; fontColor = "0F172A"; }
                        else if (c === 1) { fontBold = true; fontColor = "1E3A8A"; }
                        else if (c === 2) { fontColor = "334155"; }
                        else if (c === 4 || c === 6) { align = "left"; }
                        else if (c === 5) { fontColor = "334155"; }
                        else if (c === 7) { fontBold = true; fontColor = "0F172A"; }
                        else if (c === 12) {
                            fontBold = (ws2[ref].v !== "-");
                            fontColor = "047857";
                            cellBg = isOdd ? "ECFDF5" : "F0FDF4";
                        }
                        else if (c === 14) {
                            fontBold = (ws2[ref].v !== "-");
                            fontColor = "7C3AED";
                            cellBg = isOdd ? "F5F3FF" : "FAF5FF";
                        }

                        ws2[ref].s = {
                            font: { name: "Calibri", sz: 10, bold: fontBold, color: { rgb: fontColor } },
                            fill: { fgColor: { rgb: cellBg } },
                            alignment: { horizontal: align, vertical: "center", wrapText: (c === 4 || c === 6) },
                            border: EXCEL_STYLES.borderData
                        };
                        if (typeof ws2[ref].v === 'number') {
                            ws2[ref].z = (c === 12 || c === 14) ? "0.0" : "#,##0";
                        }
                    }
                }
            }

            ws2['!rows'] = rowHeights2;
            ws2['!cols'] = [
                { wch: 12 }, // No. OT
                { wch: 16 }, // Marca
                { wch: 22 }, // No. Orden Marca
                { wch: 20 }, // Fecha Ingreso
                { wch: 32 }, // Cliente
                { wch: 15 }, // RMS (Col F)
                { wch: 44 }, // Descripcion (Col G)
                { wch: 24 }, // Modelo (Col H)
                { wch: 20 }, // Serie
                { wch: 24 }, // Categoria
                { wch: 22 }, // Tipo Garantia
                { wch: 18 }, // Fecha Diag
                { wch: 16 }, // Dias Diag
                { wch: 18 }, // Fecha Cierre
                { wch: 16 }  // Dias Cierre
            ];

            ws2['!autofilter'] = { ref: `A5:O${rowsHoja2.length}` };
        } catch (e) {
            console.warn("Estilos de Hoja 2 omitidos:", e);
        }

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws1, "Resumen Gerencial");
        XLSX.utils.book_append_sheet(wb, ws2, "Detalle de Casos");

        const marcaName = buildBrandFilenameToken(matrizSelectedBrands);
        const tipoToken = matrizTipoGarantia !== 'ALL' ? `_Garantia_${matrizTipoGarantia}` : '';
        const filename = `SILVA_Reporte_Gerencial_${marcaName}${tipoToken}_${matrizDesdeAnio}_${matrizHastaAnio}.xlsx`;
        XLSX.writeFile(wb, filename);
    };

    // =========================================================================
    // EXPORTACIÓN A EXCEL DIRECTA DESDE PESTAÑA AUDITORÍA DETALLADA
    // =========================================================================
    window.exportarExcel = function() {
        if (typeof XLSX === 'undefined') {
            alert('La librería SheetJS aún se está cargando. Por favor intente en unos segundos.');
            return;
        }

        if (filteredDetalleRecords.length === 0) {
            alert('No hay casos para exportar con los filtros seleccionados.');
            return;
        }

        const dMes = parseInt(document.getElementById('filtro-desde-mes')?.value || 1);
        const dAnio = parseInt(document.getElementById('filtro-desde-anio')?.value || 2026);
        const hMes = parseInt(document.getElementById('filtro-hasta-mes')?.value || 12);
        const hAnio = parseInt(document.getElementById('filtro-hasta-anio')?.value || 2026);

        const marcasMeta = formatBrandMetaLabel(detalleSelectedBrands);
        const tipoMeta = getTipoGarantiaLabel(detalleTipoGarantia);

        const rows = [
            ["SILVA INTERNACIONAL S.A."],
            ["AUDITORÍA DETALLADA DE CASOS DE GARANTÍA POR MARCA"],
            [`Período: ${MESES_NOMBRES[dMes]} ${dAnio} a ${MESES_NOMBRES[hMes]} ${hAnio}   |   Marcas: ${marcasMeta}   |   Tipo: ${tipoMeta}   |   Total Casos: ${filteredDetalleRecords.length.toLocaleString()}   |   DD/MM/AAAA`],
            [] // Espaciado
        ];

        const headers = [
            "No. OT", "Marca", "No. Orden Marca", "Fecha Ingreso",
            "Cliente", "RMS", "Descripción del Producto", "Modelo", "Serie del Equipo",
            "Categoría", "Tipo de Garantía", "Fecha Diagnóstico", "Días Diagnóstico",
            "Fecha Cierre", "Días Cierre"
        ];
        rows.push(headers);

        filteredDetalleRecords.forEach(r => {
            rows.push([
                r.ot || "",
                r.marca || "",
                r.no_caso_marca || "", // En blanco si no se registró en portal
                formatFechaNica(r.fecha, true),
                r.cliente || "",
                r.rms || "",
                r.descripcion || "",
                r.modelo || "",
                r.serie || "",
                r.categoria || "",
                r.tipo_garantia || "",
                formatFechaNica(r.fecha_diagnostico, false),
                r.dias_diagnostico !== null && r.dias_diagnostico !== undefined && !isNaN(r.dias_diagnostico) ? parseFloat(r.dias_diagnostico) : "-",
                formatFechaNica(r.fecha_cierre, false),
                r.dias_cierre !== null && r.dias_cierre !== undefined && !isNaN(r.dias_cierre) ? parseFloat(r.dias_cierre) : "-"
            ]);
        });

        const ws = XLSX.utils.aoa_to_sheet(rows);

        try {
            applyBannerStyles(ws, headers.length, "SILVA INTERNACIONAL S.A.", "AUDITORÍA DETALLADA DE CASOS DE GARANTÍA POR MARCA", rows[2][0]);

            // Header row (Index 4)
            for (let c = 0; c < headers.length; c++) {
                const ref = XLSX.utils.encode_cell({ r: 4, c });
                if (ws[ref]) {
                    ws[ref].s = {
                        font: { name: "Calibri", sz: 10, bold: true, color: { rgb: "FFFFFF" } },
                        fill: { fgColor: { rgb: "0F2942" } },
                        alignment: { horizontal: "center", vertical: "center", wrapText: true },
                        border: EXCEL_STYLES.borderThin
                    };
                }
            }

            // Data rows (Index 5 to rows.length - 1)
            const rowHeights = [{ hpt: 26 }, { hpt: 20 }, { hpt: 18 }, { hpt: 8 }, { hpt: 26 }];
            for (let r = 5; r < rows.length; r++) {
                rowHeights.push({ hpt: 20 });
                const isOdd = (r % 2 === 1);
                const bgRow = isOdd ? "F8FAFC" : "FFFFFF";

                for (let c = 0; c < headers.length; c++) {
                    const ref = XLSX.utils.encode_cell({ r, c });
                    if (ws[ref]) {
                        let align = "center";
                        let fontBold = false;
                        let fontColor = "0F172A";
                        let cellBg = bgRow;

                        if (c === 0) { fontBold = true; fontColor = "0F172A"; }
                        else if (c === 1) { fontBold = true; fontColor = "1E3A8A"; }
                        else if (c === 2) { fontColor = "334155"; }
                        else if (c === 4 || c === 6) { align = "left"; }
                        else if (c === 5) { fontColor = "334155"; }
                        else if (c === 7) { fontBold = true; fontColor = "0F172A"; }
                        else if (c === 12) {
                            fontBold = (ws[ref].v !== "-");
                            fontColor = "047857";
                            cellBg = isOdd ? "ECFDF5" : "F0FDF4";
                        }
                        else if (c === 14) {
                            fontBold = (ws[ref].v !== "-");
                            fontColor = "7C3AED";
                            cellBg = isOdd ? "F5F3FF" : "FAF5FF";
                        }

                        ws[ref].s = {
                            font: { name: "Calibri", sz: 10, bold: fontBold, color: { rgb: fontColor } },
                            fill: { fgColor: { rgb: cellBg } },
                            alignment: { horizontal: align, vertical: "center", wrapText: (c === 4 || c === 6) },
                            border: EXCEL_STYLES.borderData
                        };
                        if (typeof ws[ref].v === 'number') {
                            ws[ref].z = (c === 12 || c === 14) ? "0.0" : "#,##0";
                        }
                    }
                }
            }

            ws['!rows'] = rowHeights;
            ws['!cols'] = [
                { wch: 12 }, // No. OT
                { wch: 16 }, // Marca
                { wch: 22 }, // No. Orden Marca
                { wch: 20 }, // Fecha Ingreso
                { wch: 32 }, // Cliente
                { wch: 15 }, // RMS (Col F)
                { wch: 44 }, // Descripcion (Col G)
                { wch: 24 }, // Modelo (Col H)
                { wch: 20 }, // Serie
                { wch: 24 }, // Categoria
                { wch: 22 }, // Tipo Garantia
                { wch: 18 }, // Fecha Diag
                { wch: 16 }, // Dias Diag
                { wch: 18 }, // Fecha Cierre
                { wch: 16 }  // Dias Cierre
            ];

            ws['!autofilter'] = { ref: `A5:O${rows.length}` };
        } catch (e) {
            console.warn("Estilos de exportación omitidos:", e);
        }

        // Hoja 2: Resumen agrupado por marca seleccionada
        const brandStatsMap = {};
        filteredDetalleRecords.forEach(r => {
            const m = (r.marca || 'SIN MARCA').toUpperCase();
            if (!brandStatsMap[m]) {
                brandStatsMap[m] = { total: 0, garTotal: 0, garParcial: 0, otras: 0, conPortal: 0, diagDias: [], cierreDias: [] };
            }
            const st = brandStatsMap[m];
            st.total++;
            const tg = (r.tipo_garantia || '').toUpperCase();
            if (tg.includes('TOTAL')) st.garTotal++;
            else if (tg.includes('PARCIAL')) st.garParcial++;
            else st.otras++;
            if (r.no_caso_marca && r.no_caso_marca.trim() !== '') st.conPortal++;
            if (r.dias_diagnostico !== null && r.dias_diagnostico !== undefined && !isNaN(r.dias_diagnostico)) st.diagDias.push(parseFloat(r.dias_diagnostico));
            if (r.dias_cierre !== null && r.dias_cierre !== undefined && !isNaN(r.dias_cierre)) st.cierreDias.push(parseFloat(r.dias_cierre));
        });

        const resumenRows = [
            ["SILVA INTERNACIONAL S.A."],
            ["RESUMEN DE GARANTÍAS AGRUPADO POR MARCA"],
            [`Período: ${MESES_NOMBRES[dMes]} ${dAnio} a ${MESES_NOMBRES[hMes]} ${hAnio}   |   Marcas: ${marcasMeta}   |   Tipo: ${tipoMeta}`],
            [],
            ["Marca", "Total Casos", "Garantía Total", "Garantía Parcial", "Otros Estados", "Con Orden Portal", "Diag. Prom (Días)", "Cierre Prom (Días)"]
        ];

        let tAll = 0, tGT = 0, tGP = 0, tOt = 0, tCP = 0;
        const tDiag = [], tCierre = [];
        Object.keys(brandStatsMap).sort().forEach(m => {
            const st = brandStatsMap[m];
            const avgD = st.diagDias.length > 0 ? parseFloat((st.diagDias.reduce((a, b) => a + b, 0) / st.diagDias.length).toFixed(1)) : "-";
            const avgC = st.cierreDias.length > 0 ? parseFloat((st.cierreDias.reduce((a, b) => a + b, 0) / st.cierreDias.length).toFixed(1)) : "-";
            resumenRows.push([m, st.total, st.garTotal, st.garParcial, st.otras, st.conPortal, avgD, avgC]);
            tAll += st.total; tGT += st.garTotal; tGP += st.garParcial; tOt += st.otras; tCP += st.conPortal;
            tDiag.push(...st.diagDias); tCierre.push(...st.cierreDias);
        });
        resumenRows.push([
            "TOTAL GENERAL",
            tAll, tGT, tGP, tOt, tCP,
            tDiag.length > 0 ? parseFloat((tDiag.reduce((a, b) => a + b, 0) / tDiag.length).toFixed(1)) : "-",
            tCierre.length > 0 ? parseFloat((tCierre.reduce((a, b) => a + b, 0) / tCierre.length).toFixed(1)) : "-"
        ]);

        const wsResumen = XLSX.utils.aoa_to_sheet(resumenRows);
        try {
            applyBannerStyles(wsResumen, 8, "SILVA INTERNACIONAL S.A.", "RESUMEN DE GARANTÍAS AGRUPADO POR MARCA", resumenRows[2][0]);
            for (let c = 0; c < 8; c++) {
                const ref = XLSX.utils.encode_cell({ r: 4, c });
                if (wsResumen[ref]) {
                    wsResumen[ref].s = {
                        font: { name: "Calibri", sz: 10, bold: true, color: { rgb: "FFFFFF" } },
                        fill: { fgColor: { rgb: "0F2942" } },
                        alignment: { horizontal: "center", vertical: "center", wrapText: true },
                        border: EXCEL_STYLES.borderThin
                    };
                }
            }
            const rHeights = [{ hpt: 26 }, { hpt: 20 }, { hpt: 18 }, { hpt: 8 }, { hpt: 26 }];
            for (let r = 5; r < resumenRows.length - 1; r++) {
                rHeights.push({ hpt: 20 });
                const bg = (r % 2 === 1) ? "F8FAFC" : "FFFFFF";
                for (let c = 0; c < 8; c++) {
                    const ref = XLSX.utils.encode_cell({ r, c });
                    if (wsResumen[ref]) {
                        wsResumen[ref].s = {
                            font: { name: "Calibri", sz: 10, bold: (c === 0 || c === 1 || c === 2), color: { rgb: c === 2 ? "047857" : (c === 1 ? "1D4ED8" : "0F172A") } },
                            fill: { fgColor: { rgb: bg } },
                            alignment: { horizontal: c === 0 ? "left" : "center", vertical: "center" },
                            border: EXCEL_STYLES.borderData
                        };
                        if (typeof wsResumen[ref].v === 'number') {
                            wsResumen[ref].z = (c >= 6) ? "0.0" : "#,##0";
                        }
                    }
                }
            }
            const lastR = resumenRows.length - 1;
            rHeights.push({ hpt: 24 });
            for (let c = 0; c < 8; c++) {
                const ref = XLSX.utils.encode_cell({ r: lastR, c });
                if (wsResumen[ref]) {
                    wsResumen[ref].s = {
                        font: { name: "Calibri", sz: 10.5, bold: true, color: { rgb: c === 2 ? "065F46" : "0F172A" } },
                        fill: { fgColor: { rgb: "E2E8F0" } },
                        alignment: { horizontal: c === 0 ? "left" : "center", vertical: "center" },
                        border: EXCEL_STYLES.borderTotal
                    };
                    if (typeof wsResumen[ref].v === 'number') {
                        wsResumen[ref].z = (c >= 6) ? "0.0" : "#,##0";
                    }
                }
            }
            wsResumen['!rows'] = rHeights;
            wsResumen['!cols'] = [{ wch: 24 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 15 }, { wch: 18 }, { wch: 18 }, { wch: 18 }];
        } catch (e) {
            console.warn("Estilos de Resumen_Por_Marca omitidos:", e);
        }

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Auditoria_Garantias");
        XLSX.utils.book_append_sheet(wb, wsResumen, "Resumen_Por_Marca");

        const marcaName = buildBrandFilenameToken(detalleSelectedBrands);
        const tipoToken = detalleTipoGarantia !== 'ALL' ? `_Garantia_${detalleTipoGarantia}` : '';
        const filename = `SILVA_Auditoria${tipoToken}_${marcaName}.xlsx`;
        XLSX.writeFile(wb, filename);
    };

    function startApp() {
        if (window.REPORTES_DATA && window.REPORTES_DATA.length > 0) {
            init();
        } else {
            console.log("Esperando REPORTES_DATA...");
            let attempts = 0;
            const timer = setInterval(() => {
                attempts++;
                if (window.REPORTES_DATA && window.REPORTES_DATA.length > 0) {
                    clearInterval(timer);
                    init();
                } else if (attempts > 50) {
                    clearInterval(timer);
                    console.warn("Timeout esperando REPORTES_DATA");
                    init();
                }
            }, 100);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startApp);
    } else {
        startApp();
    }
})();

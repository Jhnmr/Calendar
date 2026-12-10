/**
 * Editor simple de fechas
 *
 * El calendario calcula los meses y las festividades con la astronomía y la
 * ubicación del visitante (js/location-calendar.js). Este editor permite
 * corregir a mano una fecha calculada que esté mal.
 *
 * Cada corrección se guarda como "mover N días" respecto a lo calculado, por año
 * bíblico, así sirve para cualquier ubicación:
 *   - Mover el inicio de un mes ajusta el fin del mes anterior.
 *   - Mover Aviv (mes 1) o Tishri (mes 7) recalcula las festividades de ese mes.
 *   - También se puede mover una festividad sola.
 *
 * Dónde se guardan:
 *   - Publicadas (las ven todos): js/date-corrections.js
 *   - Borrador (solo este navegador): localStorage, hasta publicarlas.
 * El editor descarga un date-corrections.js nuevo que se sube a js/ en GitHub.
 *
 * Acceso: abrir la página con ?editor=1. Se sale con ?editor=0 o con el botón
 * "Salir del modo editor".
 *
 * Debe cargarse DESPUÉS de location-calendar.js y date-corrections.js, y ANTES
 * de calendar-ui.js.
 */
(function () {
    'use strict';

    const DRAFTS_KEY = 'calendar_date_corrections_draft';
    const EDITOR_FLAG_KEY = 'calendar_editor_enabled';
    const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
    const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

    if (typeof CalendarData === 'undefined') {
        console.error('[Editor de fechas] CalendarData no está cargado.');
        return;
    }

    // ---------- utilidades de fechas (en UTC para evitar saltos de zona horaria) ----------
    function toUTC(iso) {
        const [y, m, d] = iso.split('-').map(Number);
        return Date.UTC(y, m - 1, d);
    }
    function addDays(iso, n) {
        return new Date(toUTC(iso) + n * 86400000).toISOString().substring(0, 10);
    }
    function diffDays(a, b) {
        return Math.round((toUTC(b) - toUTC(a)) / 86400000);
    }
    function weekdayOf(iso) {
        return new Date(toUTC(iso)).getUTCDay();
    }
    function formatDate(iso) {
        if (!iso) return '';
        return new Date(toUTC(iso)).toLocaleDateString('es', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
    }

    // ---------- fechas calculadas (antes de cualquier corrección) ----------
    const computed = {
        months: CalendarData.months.map(m => ({
            order: m.month_order, name: m.name, start_date: m.start_date, end_date: m.end_date
        })),
        festivals: CalendarData.festivals.map(f => ({
            id: f.id, name: f.name, start_date: f.start_date, end_date: f.end_date
        }))
    };
    const yearKey = String(
        (CalendarData.location && CalendarData.location.gregorianYear) ||
        Number(String(CalendarData.year.start_date).slice(0, 4))
    );

    // ---------- correcciones publicadas y borradores ----------
    function emptyCorrection() {
        return { months: {}, festivals: {} };
    }
    function clean(corr) {
        const out = emptyCorrection();
        ['months', 'festivals'].forEach(kind => {
            Object.keys((corr && corr[kind]) || {}).sort((a, b) => a - b).forEach(k => {
                const n = Math.round(Number(corr[kind][k]));
                if (n) out[kind][k] = n;
            });
        });
        return out;
    }
    function isEmpty(corr) {
        return !Object.keys(corr.months).length && !Object.keys(corr.festivals).length;
    }
    function same(a, b) {
        return JSON.stringify(clean(a)) === JSON.stringify(clean(b));
    }

    const published = window.CALENDAR_DATE_CORRECTIONS || {};

    function loadDrafts() {
        try {
            return JSON.parse(localStorage.getItem(DRAFTS_KEY) || '{}') || {};
        } catch (e) {
            return {};
        }
    }
    function saveDrafts(drafts) {
        Object.keys(drafts).forEach(y => {
            if (same(drafts[y], published[y] || emptyCorrection())) delete drafts[y];
        });
        if (Object.keys(drafts).length) localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
        else localStorage.removeItem(DRAFTS_KEY);
    }
    function hasUnpublishedDrafts() {
        const drafts = loadDrafts();
        return Object.keys(drafts).some(y => !same(drafts[y], published[y] || emptyCorrection()));
    }
    function effectiveCorrection() {
        const drafts = loadDrafts();
        return clean(drafts[yearKey] || published[yearKey] || emptyCorrection());
    }

    /** Fechas resultantes de aplicar una corrección a lo calculado. */
    function corrected(corr) {
        const starts = computed.months.map(m => addDays(m.start_date, corr.months[m.order] || 0));
        const months = computed.months.map((m, i) => {
            const start = starts[i];
            const end = i < starts.length - 1 ? addDays(starts[i + 1], -1) : m.end_date;
            return {
                order: m.order,
                start_date: start,
                end_date: end,
                days_count: diffDays(start, end) + 1,
                start_weekday: weekdayOf(start)
            };
        });

        // Festividades según los meses (si se movió Aviv o Tishri, se recalculan)
        let baseFestivals = {};
        const movedFeastMonth = corr.months[1] || corr.months[7];
        if (movedFeastMonth && window.BiblicalEngine && BiblicalEngine.festivalsFromMonthStarts && months.length >= 7) {
            baseFestivals = BiblicalEngine.festivalsFromMonthStarts(months[0].start_date, months[6].start_date);
        }
        const festivals = {};
        computed.festivals.forEach(f => {
            const base = baseFestivals[f.id] || { start_date: f.start_date, end_date: f.end_date };
            const n = corr.festivals[f.id] || 0;
            festivals[f.id] = {
                base_start: base.start_date,
                start_date: addDays(base.start_date, n),
                end_date: base.end_date ? addDays(base.end_date, n) : null
            };
        });
        return { months, festivals };
    }

    function applyCorrection(corr) {
        const r = corrected(corr);
        CalendarData.months.forEach(m => {
            const c = r.months.find(x => x.order === m.month_order);
            if (!c) return;
            m.start_date = c.start_date;
            m.end_date = c.end_date;
            m.days_count = c.days_count;
            m.start_weekday = c.start_weekday;
        });
        CalendarData.festivals.forEach(f => {
            const c = r.festivals[f.id];
            if (!c) return;
            f.start_date = c.start_date;
            f.end_date = c.end_date;
        });
        if (r.months.length) {
            CalendarData.year.start_date = r.months[0].start_date;
            CalendarData.year.end_date = r.months[r.months.length - 1].end_date;
        }
    }

    // Aplicar las correcciones antes de que se dibuje el calendario
    const activeCorrection = effectiveCorrection();
    if (!isEmpty(activeCorrection)) applyCorrection(activeCorrection);

    // ---------- modo editor ----------
    const params = new URLSearchParams(window.location.search);
    if (params.get('editor') === '1') localStorage.setItem(EDITOR_FLAG_KEY, '1');
    if (params.get('editor') === '0') localStorage.removeItem(EDITOR_FLAG_KEY);
    const editorEnabled = localStorage.getItem(EDITOR_FLAG_KEY) === '1';

    // Para pruebas o uso desde la consola
    window.DateEditor = { computed, corrected, applyCorrection, buildCorrectionsFile, yearKey };

    document.addEventListener('DOMContentLoaded', function () {
        if (hasUnpublishedDrafts()) showDraftBanner();
        if (editorEnabled) setupEditorUI();
    });

    function showDraftBanner() {
        const main = document.querySelector('main');
        if (!main) return;
        const div = document.createElement('div');
        div.className = 'alert alert-warning d-flex justify-content-between align-items-center flex-wrap gap-2 py-2';
        div.id = 'dateEditorBanner';
        div.innerHTML =
            '<span><i class="fas fa-pen-to-square me-1"></i> Este navegador muestra correcciones de fechas que aún no se han publicado.</span>' +
            '<span class="d-flex gap-2">' +
            (editorEnabled ? '<button type="button" class="btn btn-sm btn-outline-dark" id="dateEditorBannerOpen">Revisar cambios</button>' : '') +
            '<button type="button" class="btn btn-sm btn-outline-secondary" id="dateEditorBannerDiscard">Descartar</button></span>';
        main.prepend(div);
        const open = document.getElementById('dateEditorBannerOpen');
        if (open) open.addEventListener('click', openEditor);
        document.getElementById('dateEditorBannerDiscard').addEventListener('click', function () {
            localStorage.removeItem(DRAFTS_KEY);
            window.location.reload();
        });
    }

    // ---------- interfaz ----------
    let editing = emptyCorrection();

    function setupEditorUI() {
        const nav = document.querySelector('#navbarMain .navbar-nav');
        if (nav) {
            const li = document.createElement('li');
            li.className = 'nav-item';
            li.innerHTML = '<a class="nav-link" href="#" id="navDateEditor"><i class="fas fa-pen-to-square me-1"></i> Editar fechas</a>';
            nav.appendChild(li);
            li.querySelector('a').addEventListener('click', function (e) {
                e.preventDefault();
                openEditor();
            });
        }
        document.body.insertAdjacentHTML('beforeend', modalHTML());
        const modalEl = document.getElementById('dateEditorModal');
        modalEl.querySelector('#dateEditorSave').addEventListener('click', onSave);
        modalEl.querySelector('#dateEditorDiscard').addEventListener('click', onDiscard);
        modalEl.querySelector('#dateEditorDownload').addEventListener('click', onDownload);
        modalEl.querySelector('#dateEditorExit').addEventListener('click', function () {
            localStorage.removeItem(EDITOR_FLAG_KEY);
            const url = new URL(window.location.href);
            url.searchParams.delete('editor');
            window.location.href = url.toString();
        });
        modalEl.addEventListener('change', onInput);
        modalEl.addEventListener('input', onInput);
        modalEl.addEventListener('click', function (e) {
            const btn = e.target.closest('[data-reset]');
            if (!btn) return;
            const [kind, key] = btn.dataset.reset.split(':');
            delete editing[kind][key];
            refresh(null);
        });
    }

    function modalHTML() {
        const loc = CalendarData.location;
        const where = loc ? escapeHTML(loc.label || loc.timeZone || '') : 'los datos fijos';
        return `
<div class="modal fade" id="dateEditorModal" tabindex="-1" aria-labelledby="dateEditorTitle">
  <div class="modal-dialog modal-xl modal-dialog-scrollable">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="dateEditorTitle"><i class="fas fa-pen-to-square me-1"></i> Editar fechas · ${escapeHTML(CalendarData.year.name || yearKey)}</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
      </div>
      <div class="modal-body">
        <p class="small text-muted mb-3">
          Las fechas se calculan solas para <strong>${where}</strong>. Si una está mal, cámbiala aquí.
          Se guarda como "mover N días", así la corrección sirve para cualquier ubicación.
          Si mueves Aviv o Tishri, sus festividades se recalculan solas.
          <strong>Guardar</strong> la aplica solo en este navegador. Para que la vean todos, pulsa
          <strong>Descargar date-corrections.js</strong> y sube ese archivo a la carpeta <code>js/</code> del repositorio en GitHub.
        </p>
        <div id="dateEditorWarnings"></div>
        <h6 class="mt-2">Meses</h6>
        <div class="table-responsive">
          <table class="table table-sm align-middle" id="dateEditorMonths">
            <thead><tr><th>Mes</th><th>Calculado</th><th>Inicio</th><th>Fin</th><th>Días</th><th>Empieza</th><th>Cambio</th><th></th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
        <h6 class="mt-3">Festividades</h6>
        <div class="table-responsive">
          <table class="table table-sm align-middle" id="dateEditorFestivals">
            <thead><tr><th>Festividad</th><th>Según los meses</th><th>Inicio</th><th>Fin</th><th>Empieza</th><th>Cambio</th><th></th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>
      <div class="modal-footer flex-wrap gap-2">
        <div class="me-auto d-flex flex-wrap gap-2">
          <button type="button" class="btn btn-outline-danger btn-sm" id="dateEditorDiscard">Descartar cambios sin publicar</button>
          <button type="button" class="btn btn-link btn-sm" id="dateEditorExit">Salir del modo editor</button>
        </div>
        <button type="button" class="btn btn-outline-primary" id="dateEditorDownload"><i class="fas fa-download me-1"></i> Descargar date-corrections.js</button>
        <button type="button" class="btn btn-primary" id="dateEditorSave"><i class="fas fa-save me-1"></i> Guardar</button>
      </div>
    </div>
  </div>
</div>`;
    }

    function escapeHTML(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function shiftLabel(n) {
        if (!n) return '';
        return (n > 0 ? '+' : '−') + Math.abs(n) + (Math.abs(n) === 1 ? ' día' : ' días');
    }

    function openEditor() {
        const modalEl = document.getElementById('dateEditorModal');
        if (!modalEl) return;
        editing = effectiveCorrection();
        modalEl.querySelector('#dateEditorMonths tbody').innerHTML = computed.months.map(m => `
<tr data-kind="months" data-key="${m.order}">
  <td>${m.order}. ${escapeHTML(m.name)}</td>
  <td class="text-muted">${formatDate(m.start_date)}</td>
  <td><input type="date" class="form-control form-control-sm" required></td>
  <td data-out="end"></td><td data-out="days"></td><td data-out="weekday"></td><td data-out="shift"></td>
  <td><button type="button" class="btn btn-sm btn-link p-0" data-reset="months:${m.order}">Restaurar</button></td>
</tr>`).join('');
        modalEl.querySelector('#dateEditorFestivals tbody').innerHTML = computed.festivals.map(f => `
<tr data-kind="festivals" data-key="${f.id}">
  <td>${escapeHTML(f.name)}</td>
  <td class="text-muted" data-out="base"></td>
  <td><input type="date" class="form-control form-control-sm" required></td>
  <td data-out="end"></td><td data-out="weekday"></td><td data-out="shift"></td>
  <td><button type="button" class="btn btn-sm btn-link p-0" data-reset="festivals:${f.id}">Restaurar</button></td>
</tr>`).join('');
        refresh(null);
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }

    function onInput(e) {
        const input = e.target;
        if (!input.matches('input[type="date"]') || !ISO_RE.test(input.value)) return;
        const row = input.closest('tr[data-kind]');
        const kind = row.dataset.kind;
        const key = row.dataset.key;
        const base = kind === 'months'
            ? computed.months.find(m => String(m.order) === key).start_date
            : corrected(editing).festivals[key].base_start;
        const n = diffDays(base, input.value);
        if (n) editing[kind][key] = n;
        else delete editing[kind][key];
        refresh(input);
    }

    // Vuelve a pintar todas las filas (menos el campo que se está escribiendo)
    function refresh(activeInput) {
        const modalEl = document.getElementById('dateEditorModal');
        const r = corrected(editing);
        modalEl.querySelectorAll('tr[data-kind="months"]').forEach(row => {
            const m = r.months.find(x => String(x.order) === row.dataset.key);
            const input = row.querySelector('input');
            if (input !== activeInput) input.value = m.start_date;
            row.querySelector('[data-out="end"]').textContent = formatDate(m.end_date);
            row.querySelector('[data-out="days"]').textContent = m.days_count;
            row.querySelector('[data-out="weekday"]').textContent = WEEKDAYS[m.start_weekday];
            row.querySelector('[data-out="shift"]').textContent = shiftLabel(editing.months[row.dataset.key]);
            row.classList.toggle('table-warning', !!editing.months[row.dataset.key]);
        });
        modalEl.querySelectorAll('tr[data-kind="festivals"]').forEach(row => {
            const f = r.festivals[row.dataset.key];
            const input = row.querySelector('input');
            if (input !== activeInput) input.value = f.start_date;
            row.querySelector('[data-out="base"]').textContent = formatDate(f.base_start);
            row.querySelector('[data-out="end"]').textContent = f.end_date ? formatDate(f.end_date) : '(un día)';
            row.querySelector('[data-out="weekday"]').textContent = WEEKDAYS[weekdayOf(f.start_date)];
            row.querySelector('[data-out="shift"]').textContent = shiftLabel(editing.festivals[row.dataset.key]);
            row.classList.toggle('table-warning', !!editing.festivals[row.dataset.key]);
        });
        const { errors, warnings } = validate(r);
        document.getElementById('dateEditorWarnings').innerHTML =
            (errors.length ? `<div class="alert alert-danger small py-2"><ul class="mb-0">${errors.map(p => `<li>${escapeHTML(p)}</li>`).join('')}</ul></div>` : '') +
            (warnings.length ? `<div class="alert alert-warning small py-2"><ul class="mb-0">${warnings.map(p => `<li>${escapeHTML(p)}</li>`).join('')}</ul></div>` : '');
        modalEl.querySelector('#dateEditorSave').disabled = errors.length > 0;
        modalEl.querySelector('#dateEditorDownload').disabled = errors.length > 0;
        return errors;
    }

    function validate(r) {
        const errors = [];
        const warnings = [];
        r.months.forEach((m, i) => {
            const name = `${m.order}. ${computed.months[i].name}`;
            if (m.days_count < 1) errors.push(`${name}: empieza después del mes siguiente.`);
            else if (m.days_count !== 29 && m.days_count !== 30) warnings.push(`${name}: queda con ${m.days_count} días (lo normal son 29 o 30).`);
        });
        return { errors, warnings };
    }

    function onSave() {
        if (refresh(null).length) return;
        const drafts = loadDrafts();
        drafts[yearKey] = clean(editing);
        saveDrafts(drafts);
        window.location.reload();
    }

    function onDiscard() {
        const drafts = loadDrafts();
        delete drafts[yearKey];
        saveDrafts(drafts);
        window.location.reload();
    }

    /** Texto de js/date-corrections.js con lo publicado más los borradores. */
    function buildCorrectionsFile(all) {
        const years = {};
        Object.keys(all).sort().forEach(y => {
            const c = clean(all[y]);
            if (!isEmpty(c)) years[y] = c;
        });
        const header = [
            '/**',
            ' * Correcciones manuales publicadas de las fechas calculadas.',
            ' * Generado por el editor de fechas (?editor=1) el ' + new Date().toISOString().substring(0, 10) + '.',
            ' *',
            ' * Por año bíblico (año gregoriano en que empieza Aviv), cuántos días mover:',
            ' *   months:    { "<número de mes>": días }   mueve el inicio de ese mes',
            ' *   festivals: { "<id de festividad>": días } mueve esa festividad',
            ' */'
        ].join('\n');
        return `${header}\nwindow.CALENDAR_DATE_CORRECTIONS = ${JSON.stringify(years, null, 4)};\n`;
    }

    function download(filename, text, type) {
        const blob = new Blob([text], { type });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function onDownload() {
        if (refresh(null).length) return;
        const all = Object.assign({}, published, loadDrafts());
        all[yearKey] = clean(editing);
        download('date-corrections.js', buildCorrectionsFile(all), 'text/javascript');
    }
})();

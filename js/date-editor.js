/**
 * Editor simple de fechas
 *
 * Permite corregir las fechas de los meses y de las festividades desde la página,
 * sin tocar el código. Los cambios se guardan en este navegador (localStorage) y se
 * aplican antes de que se dibuje el calendario.
 *
 * Para que los cambios los vean TODOS los visitantes, el editor descarga un
 * js/calendar-data.js actualizado que se sube al repositorio (GitHub).
 *
 * Acceso: abrir la página con ?editor=1 (por ejemplo https://.../index.html?editor=1).
 * El modo editor queda recordado en ese navegador hasta que se pulse "Salir del modo editor".
 *
 * Debe cargarse DESPUÉS de calendar-data.js y ANTES de calendar-ui.js.
 */
(function () {
    'use strict';

    const OVERRIDES_KEY = 'calendar_date_overrides';
    const EDITOR_FLAG_KEY = 'calendar_editor_enabled';
    const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

    if (typeof CalendarData === 'undefined') {
        console.error('[Editor de fechas] CalendarData no está cargado.');
        return;
    }

    // Copia de las fechas originales del archivo, antes de aplicar cambios
    const original = {
        year: { start_date: CalendarData.year.start_date, end_date: CalendarData.year.end_date },
        months: CalendarData.months.map(m => ({ id: m.id, start_date: m.start_date, end_date: m.end_date, days_count: m.days_count, start_weekday: m.start_weekday, new_moon_date: m.new_moon_date })),
        festivals: CalendarData.festivals.map(f => ({ id: f.id, start_date: f.start_date, end_date: f.end_date }))
    };

    // ---------- utilidades de fechas (todo en UTC para evitar saltos de zona horaria) ----------
    function toUTC(iso) {
        const [y, m, d] = iso.split('-').map(Number);
        return Date.UTC(y, m - 1, d);
    }
    function daysBetweenInclusive(a, b) {
        return Math.round((toUTC(b) - toUTC(a)) / 86400000) + 1;
    }
    function weekdayOf(iso) {
        return new Date(toUTC(iso)).getUTCDay();
    }
    function addDays(iso, n) {
        return new Date(toUTC(iso) + n * 86400000).toISOString().substring(0, 10);
    }
    const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

    // ---------- guardar / leer cambios ----------
    function loadOverrides() {
        try {
            const raw = JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}');
            return { months: raw.months || {}, festivals: raw.festivals || {} };
        } catch (e) {
            return { months: {}, festivals: {} };
        }
    }
    function saveOverrides(ov) {
        localStorage.setItem(OVERRIDES_KEY, JSON.stringify(ov));
    }
    function hasOverrides(ov) {
        return Object.keys(ov.months).length > 0 || Object.keys(ov.festivals).length > 0;
    }

    // Recalcula los campos derivados de un mes a partir de sus fechas
    function deriveMonthFields(month) {
        month.days_count = daysBetweenInclusive(month.start_date, month.end_date);
        month.start_weekday = weekdayOf(month.start_date);
        month.new_moon_date = month.end_date + ' 12:00:00';
    }

    function applyOverrides(ov) {
        CalendarData.months.forEach(m => {
            const o = ov.months[m.id];
            if (!o) return;
            if (ISO_RE.test(o.start_date || '')) m.start_date = o.start_date;
            if (ISO_RE.test(o.end_date || '')) m.end_date = o.end_date;
            deriveMonthFields(m);
        });
        CalendarData.festivals.forEach(f => {
            const o = ov.festivals[f.id];
            if (!o) return;
            if (ISO_RE.test(o.start_date || '')) f.start_date = o.start_date;
            if (o.end_date === null || ISO_RE.test(o.end_date || '')) f.end_date = o.end_date;
        });
        if (CalendarData.months.length) {
            CalendarData.year.start_date = CalendarData.months[0].start_date;
            CalendarData.year.end_date = CalendarData.months[CalendarData.months.length - 1].end_date;
        }
    }

    // Aplicar los cambios guardados en cuanto se carga el script (antes del dibujo)
    const savedOverrides = loadOverrides();
    if (hasOverrides(savedOverrides)) applyOverrides(savedOverrides);

    // ---------- modo editor ----------
    const params = new URLSearchParams(window.location.search);
    if (params.get('editor') === '1') localStorage.setItem(EDITOR_FLAG_KEY, '1');
    if (params.get('editor') === '0') localStorage.removeItem(EDITOR_FLAG_KEY);
    const editorEnabled = localStorage.getItem(EDITOR_FLAG_KEY) === '1';

    // Exponer para pruebas o uso desde la consola
    window.DateEditor = { loadOverrides, applyOverrides, original, buildUpdatedDataFile };

    document.addEventListener('DOMContentLoaded', function () {
        if (hasOverrides(savedOverrides)) showLocalChangesBanner();
        if (editorEnabled) setupEditorUI();
    });

    function showLocalChangesBanner() {
        const main = document.querySelector('main');
        if (!main) return;
        const div = document.createElement('div');
        div.className = 'alert alert-warning d-flex justify-content-between align-items-center flex-wrap gap-2 py-2';
        div.id = 'dateEditorBanner';
        div.innerHTML =
            '<span><i class="fas fa-pen-to-square me-1"></i> Este navegador muestra fechas corregidas que aún no se han publicado.</span>' +
            '<span class="d-flex gap-2">' +
            (editorEnabled ? '<button type="button" class="btn btn-sm btn-outline-dark" id="dateEditorBannerOpen">Revisar cambios</button>' : '') +
            '<button type="button" class="btn btn-sm btn-outline-secondary" id="dateEditorBannerDiscard">Descartar</button></span>';
        main.prepend(div);
        document.getElementById('dateEditorBannerDiscard').addEventListener('click', onResetAll);
        const btn = document.getElementById('dateEditorBannerOpen');
        if (btn) btn.addEventListener('click', openEditor);
    }

    function setupEditorUI() {
        // Botón en la barra de navegación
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
        modalEl.querySelector('#dateEditorResetAll').addEventListener('click', onResetAll);
        modalEl.querySelector('#dateEditorDownload').addEventListener('click', onDownloadDataFile);
        modalEl.querySelector('#dateEditorExportJson').addEventListener('click', onExportJson);
        modalEl.querySelector('#dateEditorImportJson').addEventListener('change', onImportJson);
        modalEl.querySelector('#dateEditorExit').addEventListener('click', function () {
            localStorage.removeItem(EDITOR_FLAG_KEY);
            window.location.href = window.location.pathname;
        });
        modalEl.addEventListener('input', onInput);
        modalEl.addEventListener('click', function (e) {
            const btn = e.target.closest('[data-reset]');
            if (!btn) return;
            const [kind, id] = btn.dataset.reset.split(':');
            const orig = original[kind].find(x => String(x.id) === id);
            const row = modalEl.querySelector(`tr[data-kind="${kind}"][data-id="${id}"]`);
            row.querySelector('[data-field="start_date"]').value = orig.start_date || '';
            row.querySelector('[data-field="end_date"]').value = orig.end_date || '';
            refreshRows();
        });
    }

    function modalHTML() {
        return `
<div class="modal fade" id="dateEditorModal" tabindex="-1" aria-labelledby="dateEditorTitle">
  <div class="modal-dialog modal-xl modal-dialog-scrollable">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="dateEditorTitle"><i class="fas fa-pen-to-square me-1"></i> Editar fechas</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
      </div>
      <div class="modal-body">
        <p class="small text-muted mb-3">
          Corrige las fechas y pulsa <strong>Guardar</strong> para verlas en este navegador.
          Para que las vean todos los visitantes, pulsa <strong>Descargar calendar-data.js</strong>
          y sube ese archivo a la carpeta <code>js/</code> del repositorio en GitHub.
          Los días del mes, el día de la semana de inicio y la luna nueva se recalculan solos.
          Los textos de las descripciones (por ejemplo "1 de abril") no cambian: revísalos aparte.
        </p>
        <div id="dateEditorWarnings"></div>
        <h6 class="mt-2">Meses</h6>
        <div class="table-responsive">
          <table class="table table-sm align-middle" id="dateEditorMonths">
            <thead><tr><th>Mes</th><th>Inicio</th><th>Fin</th><th>Días</th><th>Empieza</th><th></th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
        <h6 class="mt-3">Festividades</h6>
        <div class="table-responsive">
          <table class="table table-sm align-middle" id="dateEditorFestivals">
            <thead><tr><th>Festividad</th><th>Inicio</th><th>Fin <span class="fw-normal text-muted">(vacío = un solo día)</span></th><th>Días</th><th>Empieza</th><th></th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>
      <div class="modal-footer flex-wrap gap-2">
        <div class="me-auto d-flex flex-wrap gap-2">
          <button type="button" class="btn btn-outline-danger btn-sm" id="dateEditorResetAll">Restaurar todo</button>
          <button type="button" class="btn btn-outline-secondary btn-sm" id="dateEditorExportJson">Exportar cambios (JSON)</button>
          <label class="btn btn-outline-secondary btn-sm mb-0">Importar cambios
            <input type="file" accept="application/json,.json" id="dateEditorImportJson" hidden>
          </label>
          <button type="button" class="btn btn-link btn-sm" id="dateEditorExit">Salir del modo editor</button>
        </div>
        <button type="button" class="btn btn-outline-primary" id="dateEditorDownload"><i class="fas fa-download me-1"></i> Descargar calendar-data.js</button>
        <button type="button" class="btn btn-primary" id="dateEditorSave"><i class="fas fa-save me-1"></i> Guardar</button>
      </div>
    </div>
  </div>
</div>`;
    }

    function escapeHTML(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function rowHTML(kind, item, label) {
        return `<tr data-kind="${kind}" data-id="${item.id}">
  <td>${escapeHTML(label)}</td>
  <td><input type="date" class="form-control form-control-sm" data-field="start_date" value="${item.start_date || ''}" required></td>
  <td><input type="date" class="form-control form-control-sm" data-field="end_date" value="${item.end_date || ''}"${kind === 'months' ? ' required' : ''}></td>
  <td data-out="days"></td>
  <td data-out="weekday"></td>
  <td><button type="button" class="btn btn-sm btn-link p-0" data-reset="${kind}:${item.id}" title="Volver a la fecha original">Restaurar</button></td>
</tr>`;
    }

    function openEditor() {
        const modalEl = document.getElementById('dateEditorModal');
        if (!modalEl) return;
        modalEl.querySelector('#dateEditorMonths tbody').innerHTML =
            CalendarData.months.map(m => rowHTML('months', m, `${m.month_order}. ${m.name}`)).join('');
        modalEl.querySelector('#dateEditorFestivals tbody').innerHTML =
            CalendarData.festivals.map(f => rowHTML('festivals', f, f.name)).join('');
        refreshRows();
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }

    function onInput(e) {
        if (e.target.matches('input[type="date"]')) refreshRows();
    }

    // Lee el formulario y devuelve { months: {...}, festivals: {...} } solo con lo que difiere del original
    function readForm() {
        const modalEl = document.getElementById('dateEditorModal');
        const result = { months: {}, festivals: {}, rows: [] };
        modalEl.querySelectorAll('tr[data-kind]').forEach(row => {
            const kind = row.dataset.kind;
            const id = row.dataset.id;
            const start = row.querySelector('[data-field="start_date"]').value;
            const endRaw = row.querySelector('[data-field="end_date"]').value;
            const end = endRaw || (kind === 'months' ? '' : null);
            const orig = original[kind].find(x => String(x.id) === id);
            const changed = start !== (orig.start_date || '') || end !== (kind === 'months' ? orig.end_date : orig.end_date || null);
            result.rows.push({ row, kind, id, start, end, changed });
            if (changed) result[kind][id] = { start_date: start, end_date: end };
        });
        return result;
    }

    function validate(form) {
        const problems = [];
        form.rows.forEach(r => {
            const label = r.row.cells[0].textContent;
            if (!ISO_RE.test(r.start)) problems.push(`${label}: falta la fecha de inicio.`);
            if (r.kind === 'months' && !ISO_RE.test(r.end || '')) problems.push(`${label}: falta la fecha de fin.`);
            if (ISO_RE.test(r.start) && r.end && ISO_RE.test(r.end) && toUTC(r.end) < toUTC(r.start)) {
                problems.push(`${label}: la fecha de fin es anterior a la de inicio.`);
            }
        });
        // Los meses deben ir seguidos, sin huecos ni días repetidos
        const months = form.rows.filter(r => r.kind === 'months');
        for (let i = 1; i < months.length; i++) {
            const prev = months[i - 1];
            const cur = months[i];
            if (ISO_RE.test(prev.end || '') && ISO_RE.test(cur.start) && addDays(prev.end, 1) !== cur.start) {
                problems.push(`${cur.row.cells[0].textContent}: debería empezar el día siguiente al fin del mes anterior (${addDays(prev.end, 1)}).`);
            }
        }
        return problems;
    }

    function refreshRows() {
        const form = readForm();
        form.rows.forEach(r => {
            r.row.classList.toggle('table-warning', r.changed);
            const endForCount = r.end || r.start;
            const ok = ISO_RE.test(r.start) && ISO_RE.test(endForCount || '') && toUTC(endForCount) >= toUTC(r.start);
            r.row.querySelector('[data-out="days"]').textContent = ok ? daysBetweenInclusive(r.start, endForCount) : '–';
            r.row.querySelector('[data-out="weekday"]').textContent = ISO_RE.test(r.start) ? WEEKDAYS[weekdayOf(r.start)] : '–';
        });
        const problems = validate(form);
        document.getElementById('dateEditorWarnings').innerHTML = problems.length
            ? `<div class="alert alert-danger small py-2"><ul class="mb-0">${problems.map(p => `<li>${escapeHTML(p)}</li>`).join('')}</ul></div>`
            : '';
        return { form, problems };
    }

    function onSave() {
        const { form, problems } = refreshRows();
        if (problems.length) return;
        const ov = { months: form.months, festivals: form.festivals };
        if (hasOverrides(ov)) saveOverrides(ov);
        else localStorage.removeItem(OVERRIDES_KEY);
        window.location.reload();
    }

    function onResetAll() {
        localStorage.removeItem(OVERRIDES_KEY);
        window.location.reload();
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

    function onExportJson() {
        const { form } = refreshRows();
        download('cambios-fechas.json', JSON.stringify({ months: form.months, festivals: form.festivals }, null, 2), 'application/json');
    }

    function onImportJson(e) {
        const file = e.target.files[0];
        if (!file) return;
        file.text().then(text => {
            const ov = JSON.parse(text);
            saveOverrides({ months: ov.months || {}, festivals: ov.festivals || {} });
            window.location.reload();
        }).catch(() => {
            document.getElementById('dateEditorWarnings').innerHTML =
                '<div class="alert alert-danger small py-2">El archivo no es un JSON de cambios válido.</div>';
        });
    }

    /**
     * Toma el texto de calendar-data.js y reemplaza SOLO las fechas corregidas
     * (y los campos derivados de esos meses). Lo demás queda igual, aunque la
     * página muestre fechas calculadas para otra ubicación o año.
     * Devuelve { text, skipped } donde skipped son ids que no existen en el archivo
     * (por ejemplo un mes 13 calculado que no está en los datos base).
     */
    function buildUpdatedDataFile(source, overrides) {
        const skipped = [];
        function literalOf(v) {
            return v === null || v === undefined ? 'null' : typeof v === 'number' ? String(v) : JSON.stringify(v);
        }
        function replaceInSection(text, sectionStart, sectionEnd, entries, kind) {
            const s = text.indexOf(sectionStart);
            const e = text.indexOf(sectionEnd, s);
            if (s < 0 || e < 0) throw new Error('No se encontró la sección ' + sectionStart);
            let section = text.slice(s, e);
            entries.forEach(([id, values]) => {
                const m = new RegExp(`\\n\\s*id:\\s*${Number(id)},`).exec(section);
                if (!m) { skipped.push(`${kind} ${id}`); return; }
                const objStart = m.index;
                const next = section.slice(objStart + m[0].length).search(/\n\s*id:\s*\d+,/);
                const objEnd = next < 0 ? section.length : objStart + m[0].length + next;
                let obj = section.slice(objStart, objEnd);
                Object.keys(values).forEach(field => {
                    const re = new RegExp(`(\\n\\s*${field}:\\s*)("[^"\\n]*"|null|-?\\d+)`);
                    obj = obj.replace(re, (all, pre) => pre + literalOf(values[field]));
                });
                section = section.slice(0, objStart) + obj + section.slice(objEnd);
            });
            return text.slice(0, s) + section + text.slice(e);
        }

        const monthEntries = Object.keys(overrides.months).map(id => {
            const v = { start_date: overrides.months[id].start_date, end_date: overrides.months[id].end_date };
            deriveMonthFields(v);
            return [id, v];
        });
        const festivalEntries = Object.keys(overrides.festivals).map(id => [id, {
            start_date: overrides.festivals[id].start_date,
            end_date: overrides.festivals[id].end_date
        }]);

        let out = source;
        out = replaceInSection(out, 'CalendarData.months = [', 'CalendarData.festivals = [', monthEntries, 'mes');
        out = replaceInSection(out, 'CalendarData.festivals = [', 'CalendarData.astronomical_events = [', festivalEntries, 'festividad');

        // Inicio y fin del año: solo si se corrigió el primer o el último mes del archivo
        const monthIds = [...out.slice(out.indexOf('CalendarData.months = ['), out.indexOf('CalendarData.festivals = ['))
            .matchAll(/\n\s*id:\s*(\d+),/g)].map(x => x[1]);
        const first = overrides.months[monthIds[0]];
        const last = overrides.months[monthIds[monthIds.length - 1]];
        if (first) out = out.replace(/(CalendarData\.year = \{[\s\S]*?start_date:\s*)"[^"]*"/, (x, p) => p + JSON.stringify(first.start_date));
        if (last) out = out.replace(/(CalendarData\.year = \{[\s\S]*?end_date:\s*)"[^"]*"/, (x, p) => p + JSON.stringify(last.end_date));

        // Mantener correcto el comentario del día de la semana en los meses
        out = out.replace(/(start_weekday:\s*(\d),?\s*\/\/\s*)\d=\S+/g, (x, pre, d) => `${pre}${d}=${WEEKDAYS[Number(d)]}`);
        return { text: out, skipped };
    }

    function onDownloadDataFile() {
        const { form, problems } = refreshRows();
        if (problems.length) return;
        // Usa lo que está en pantalla aunque no se haya pulsado Guardar
        const overrides = { months: form.months, festivals: form.festivals };
        fetch('js/calendar-data.js', { cache: 'no-store' })
            .then(r => {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.text();
            })
            .then(text => {
                const result = buildUpdatedDataFile(text, overrides);
                download('calendar-data.js', result.text, 'text/javascript');
                document.getElementById('dateEditorWarnings').innerHTML = result.skipped.length
                    ? `<div class="alert alert-warning small py-2">Estos cambios no están en los datos base y no se incluyeron en el archivo: ${escapeHTML(result.skipped.join(', '))}.</div>`
                    : '';
            })
            .catch(err => {
                console.error('[Editor de fechas]', err);
                document.getElementById('dateEditorWarnings').innerHTML =
                    '<div class="alert alert-danger small py-2">No se pudo leer js/calendar-data.js (¿la página se abrió como archivo local?). ' +
                    'Usa "Exportar cambios (JSON)" o abre la página desde el sitio publicado.</div>';
            });
    }
})();

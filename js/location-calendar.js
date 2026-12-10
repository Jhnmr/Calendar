/**
 * Calendario según el atardecer local
 *
 * Al cargar la página recalcula los meses y festividades de CalendarData con
 * BiblicalEngine para la ubicación del usuario (atardecer local) y el año
 * bíblico elegido. Si el navegador no da la ubicación, usa Jerusalén.
 *
 * - La ubicación se guarda en localStorage ('calendar_location').
 * - El año se elige con ?year=AAAA o se guarda en 'calendar_year'.
 * - Debe cargarse después de calendar-data.js y antes de calendar-ui.js.
 */
(function () {
    'use strict';

    if (typeof BiblicalEngine === 'undefined' || typeof Astronomy === 'undefined') {
        console.warn('[Calendario local] Motor astronómico no disponible; se usan los datos fijos.');
        return;
    }

    const LS_LOCATION = 'calendar_location';
    const LS_YEAR = 'calendar_year';

    // Metadatos de los meses (nombres, imágenes, citas) tal como vienen en calendar-data.js
    const baseMonths = CalendarData.months.map(m => Object.assign({}, m));
    const baseEvents = CalendarData.astronomical_events.map(e => Object.assign({}, e));

    function browserTimeZone() {
        try {
            return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        } catch (e) {
            return 'UTC';
        }
    }

    function readLocation() {
        try {
            const saved = JSON.parse(localStorage.getItem(LS_LOCATION) || 'null');
            if (saved && typeof saved.latitude === 'number' && typeof saved.longitude === 'number') {
                // La zona horaria siempre es la del dispositivo: las fechas se muestran en su reloj
                saved.timeZone = browserTimeZone();
                return saved;
            }
        } catch (e) { /* ignorar */ }
        return null;
    }

    function saveLocation(loc) {
        localStorage.setItem(LS_LOCATION, JSON.stringify(loc));
    }

    function chosenYear(loc) {
        const params = new URLSearchParams(window.location.search);
        const fromUrl = Number(params.get('year'));
        if (fromUrl > 1900 && fromUrl < 2200) return fromUrl;
        const saved = Number(localStorage.getItem(LS_YEAR));
        if (saved > 1900 && saved < 2200) return saved;
        const todayLocal = BiblicalEngine.localParts(new Date(), loc.timeZone).date;
        return BiblicalEngine.yearForDate(todayLocal, loc);
    }

    function monthMeta(order, total) {
        if (order <= 12) return baseMonths.find(m => m.month_order === order) || baseMonths[order - 1];
        // Mes 13 (año embolismal): segundo Adar
        const adar = baseMonths.find(m => m.month_order === 12) || baseMonths[baseMonths.length - 1];
        return Object.assign({}, adar, {
            name: 'Adar II',
            transliteration: adar.transliteration,
            featured_location: adar.featured_location
        });
    }

    function apply(loc, gregorianYear) {
        const r = BiblicalEngine.computeYear(gregorianYear, loc);

        CalendarData.year = Object.assign({}, CalendarData.year, r.year);

        CalendarData.months = r.months.map(m => Object.assign({}, monthMeta(m.month_order, r.months.length), m, {
            id: m.month_order
        }));

        CalendarData.festivals.forEach(f => {
            const calc = r.festivals[f.id];
            if (calc) {
                f.start_date = calc.start_date;
                f.end_date = calc.end_date;
            }
        });

        const names = ['Equinoccio de Primavera', 'Solsticio de Verano', 'Equinoccio de Otoño',
                       'Solsticio de Invierno', 'Equinoccio de Primavera'];
        CalendarData.astronomical_events = r.seasons.map((s, i) => Object.assign({}, baseEvents[i] || {}, {
            id: i + 1,
            name: (baseEvents[i] && baseEvents[i].name) || names[i],
            event_date: `${s.date} ${s.time}`
        }));

        // Las horas (luna nueva, equinoccios) se muestran en la zona del observador
        if (loc.source === 'geolocation') {
            const localLabel = { es: 'Hora local', en: 'Local time', tl: 'Lokal na oras', he: 'שעון מקומי' };
            Object.keys(localLabel).forEach(l => {
                if (CalendarData.translations[l]) CalendarData.translations[l].jerusalem_time = localLabel[l];
            });
        }

        CalendarData.location = {
            label: loc.label || loc.timeZone,
            latitude: loc.latitude,
            longitude: loc.longitude,
            timeZone: loc.timeZone,
            source: loc.source,
            gregorianYear: gregorianYear,
            checks: r.checks
        };
        return r;
    }

    let location = readLocation();
    const usingSaved = !!location;
    if (!location) location = Object.assign({}, BiblicalEngine.JERUSALEM);

    let year;
    try {
        year = chosenYear(location);
        apply(location, year);
    } catch (e) {
        console.error('[Calendario local] Error al calcular; se usan los datos fijos.', e);
        return;
    }

    // ---------- barra de ubicación y año ----------

    const TEXT = {
        es: { computed: 'Fechas calculadas para', jerusalem: 'Jerusalén', mine: 'tu ubicación',
              useMine: 'Usar mi ubicación', useJer: 'Usar Jerusalén', year: 'Año',
              locating: 'Buscando tu ubicación…', denied: 'No se pudo obtener tu ubicación; se usa Jerusalén.',
              rule: 'El mes empieza en el primer atardecer después de la luna nueva.' },
        en: { computed: 'Dates computed for', jerusalem: 'Jerusalem', mine: 'your location',
              useMine: 'Use my location', useJer: 'Use Jerusalem', year: 'Year',
              locating: 'Finding your location…', denied: 'Could not get your location; using Jerusalem.',
              rule: 'Each month begins at the first sunset after the new moon.' },
        tl: { computed: 'Mga petsang kinalkula para sa', jerusalem: 'Jerusalem', mine: 'iyong lokasyon',
              useMine: 'Gamitin ang aking lokasyon', useJer: 'Gamitin ang Jerusalem', year: 'Taon',
              locating: 'Hinahanap ang iyong lokasyon…', denied: 'Hindi makuha ang lokasyon; Jerusalem ang ginagamit.',
              rule: 'Nagsisimula ang buwan sa unang paglubog ng araw pagkatapos ng bagong buwan.' },
        he: { computed: 'תאריכים מחושבים עבור', jerusalem: 'ירושלים', mine: 'המיקום שלך',
              useMine: 'השתמש במיקום שלי', useJer: 'השתמש בירושלים', year: 'שנה',
              locating: 'מאתר את מיקומך…', denied: 'לא ניתן לקבל מיקום; משתמשים בירושלים.',
              rule: 'החודש מתחיל בשקיעה הראשונה אחרי המולד.' }
    };

    function lang() {
        const l = localStorage.getItem('calendar_language');
        return TEXT[l] ? l : 'es';
    }

    function placeLabel(t) {
        if (location.source === 'geolocation') {
            return `${t.mine} (${location.timeZone.replace(/_/g, ' ')}, ${location.latitude.toFixed(2)}°, ${location.longitude.toFixed(2)}°)`;
        }
        return t.jerusalem;
    }

    function renderBar(statusText) {
        const t = TEXT[lang()];
        let bar = document.getElementById('locationCalendarBar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'locationCalendarBar';
            bar.className = 'location-calendar-bar';
            const main = document.querySelector('main') || document.body;
            main.insertBefore(bar, main.firstChild);
        }
        const yearOptions = [];
        for (let y = year - 3; y <= year + 3; y++) {
            yearOptions.push(`<option value="${y}" ${y === year ? 'selected' : ''}>${y}-${y + 1}</option>`);
        }
        const isGeo = location.source === 'geolocation';
        bar.innerHTML = `
            <div class="alert alert-light border d-flex flex-wrap align-items-center gap-2 py-2 mb-2 small">
                <i class="fas fa-location-dot"></i>
                <span><strong>${t.computed}:</strong> ${placeLabel(t)}</span>
                <span class="text-muted d-none d-md-inline">· ${t.rule}</span>
                <span class="ms-auto d-flex align-items-center gap-2">
                    <label for="locationYearSelect" class="mb-0">${t.year}</label>
                    <select id="locationYearSelect" class="form-select form-select-sm" style="width:auto">${yearOptions.join('')}</select>
                    <button type="button" id="locationToggleBtn" class="btn btn-sm btn-outline-secondary">
                        ${isGeo ? t.useJer : t.useMine}
                    </button>
                </span>
                ${statusText ? `<span class="w-100 text-muted">${statusText}</span>` : ''}
            </div>`;

        bar.querySelector('#locationYearSelect').addEventListener('change', function () {
            localStorage.setItem(LS_YEAR, this.value);
            reloadWithoutYearParam();
        });
        bar.querySelector('#locationToggleBtn').addEventListener('click', function () {
            if (isGeo) {
                saveLocation(Object.assign({}, BiblicalEngine.JERUSALEM, { source: 'manual' }));
                window.location.reload();
            } else {
                requestGeolocation(true);
            }
        });
    }

    function reloadWithoutYearParam() {
        const url = new URL(window.location.href);
        url.searchParams.delete('year');
        window.location.href = url.toString();
    }

    function requestGeolocation(userAsked) {
        if (!navigator.geolocation) {
            if (userAsked) renderBar(TEXT[lang()].denied);
            return;
        }
        if (userAsked) renderBar(TEXT[lang()].locating);
        navigator.geolocation.getCurrentPosition(function (pos) {
            const loc = {
                latitude: Math.round(pos.coords.latitude * 100) / 100,
                longitude: Math.round(pos.coords.longitude * 100) / 100,
                elevation: 0,
                timeZone: browserTimeZone(),
                source: 'geolocation'
            };
            const prev = readLocation();
            const changed = !prev || prev.source !== 'geolocation' ||
                Math.abs(prev.latitude - loc.latitude) > 0.05 ||
                Math.abs(prev.longitude - loc.longitude) > 0.05;
            saveLocation(loc);
            if (changed) window.location.reload();
        }, function () {
            if (!usingSaved) {
                // Recordar la elección para no volver a preguntar en cada visita
                saveLocation(Object.assign({}, BiblicalEngine.JERUSALEM, { source: 'denied' }));
            }
            if (userAsked) renderBar(TEXT[lang()].denied);
        }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 7 * 24 * 3600 * 1000 });
    }

    document.addEventListener('DOMContentLoaded', function () {
        // Abrir en el mes que contiene la fecha de hoy (si está en el año mostrado)
        try {
            const todayIso = CalendarData.utils.toISO(new Date());
            const current = CalendarData.months.find(m => todayIso >= m.start_date && todayIso <= m.end_date);
            if (current && typeof currentMonthId !== 'undefined') currentMonthId = current.id;
        } catch (e) { /* ignorar */ }
        renderBar();
        document.querySelectorAll('[data-lang]').forEach(el => {
            el.addEventListener('click', () => setTimeout(() => renderBar(), 0));
        });
        // Automático: la primera vez (sin ubicación guardada) pedimos la ubicación
        if (!usingSaved) requestGeolocation(false);
    });
})();

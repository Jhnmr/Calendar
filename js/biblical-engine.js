/**
 * Motor del Calendario Bíblico
 *
 * Calcula meses y festividades a partir de la astronomía, para la ubicación
 * del usuario, siguiendo las reglas de "The Biblical Calendar Book"
 * (Don Esposito) y las notas de la Hebraic Roots Bible:
 *
 *  - El día comienza al ponerse el sol (Lev 23:32).
 *  - El mes comienza en el primer atardecer local DESPUÉS de la conjunción
 *    (luna nueva astronómica), no por avistamiento de la luna creciente (cap. 4).
 *    El día 1 del mes es el día gregoriano siguiente a ese atardecer.
 *  - Aviv 1 no puede caer antes del día del equinoccio de primavera; si el mes
 *    lunar empezaría antes, se añade un mes 13 al año anterior (cap. 2 y adenda).
 *  - Sukkot (15 del mes 7) debe caer después del equinoccio de otoño.
 *  - Pascua el 14 de Aviv (los símbolos al atardecer anterior, al comenzar el 14).
 *  - Panes sin Levadura del 15 al 21 de Aviv.
 *  - Primicias: el domingo después del sábado semanal dentro de Panes sin
 *    Levadura; Shavuot: día 50 contando Primicias como día 1 (cap. 8).
 *  - Trompetas 1/7, Expiación 10/7, Sukkot 15-21/7, Último Gran Día 22/7.
 *
 * Requiere la librería Astronomy Engine (lib/astronomy/astronomy.browser.min.js).
 * Todas las fechas se devuelven como cadenas 'YYYY-MM-DD' en la zona horaria
 * del observador.
 */
(function (root) {
    'use strict';

    const Astro = (typeof module !== 'undefined' && module.exports)
        ? require('astronomy-engine')
        : root.Astronomy;

    const BiblicalEngine = {};

    BiblicalEngine.JERUSALEM = {
        latitude: 31.778,
        longitude: 35.235,
        elevation: 754,
        timeZone: 'Asia/Jerusalem',
        label: 'Jerusalén',
        source: 'default'
    };

    // ---------- utilidades de fecha (sin depender de la zona del navegador) ----------

    /** Fecha local 'YYYY-MM-DD' y hora 'HH:MM:SS' de un instante en una zona horaria. */
    function localParts(date, timeZone) {
        const fmt = new Intl.DateTimeFormat('en-CA', {
            timeZone: timeZone,
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
            hourCycle: 'h23'
        });
        const p = {};
        fmt.formatToParts(date).forEach(part => { p[part.type] = part.value; });
        return {
            date: `${p.year}-${p.month}-${p.day}`,
            time: `${p.hour}:${p.minute}:${p.second}`
        };
    }

    /** Suma días a una fecha 'YYYY-MM-DD' (aritmética de calendario, sin zonas). */
    function addDays(iso, days) {
        const [y, m, d] = iso.split('-').map(Number);
        const t = new Date(Date.UTC(y, m - 1, d + days));
        return t.toISOString().slice(0, 10);
    }

    /** Día de la semana (0 = domingo) de una fecha 'YYYY-MM-DD'. */
    function weekday(iso) {
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    }

    /** Días entre dos fechas 'YYYY-MM-DD' (b - a). */
    function diffDays(a, b) {
        const [y1, m1, d1] = a.split('-').map(Number);
        const [y2, m2, d2] = b.split('-').map(Number);
        return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
    }

    BiblicalEngine.addDays = addDays;
    BiblicalEngine.weekday = weekday;
    BiblicalEngine.diffDays = diffDays;
    BiblicalEngine.localParts = localParts;

    // ---------- astronomía ----------

    function makeObserver(loc) {
        return new Astro.Observer(loc.latitude, loc.longitude, loc.elevation || 0);
    }

    /**
     * Inicio del mes que sigue a una conjunción: día 1 = día siguiente al
     * primer atardecer local posterior a la conjunción.
     */
    function monthStartAfter(conjunction, loc) {
        const sunset = Astro.SearchRiseSet(Astro.Body.Sun, makeObserver(loc), -1, conjunction, 2);
        // Si no hay atardecer (latitudes polares) se usa la medianoche local.
        const sunsetDate = sunset ? sunset.date : conjunction.date;
        const sunsetLocal = localParts(sunsetDate, loc.timeZone).date;
        return {
            start: addDays(sunsetLocal, 1),
            conjunction: conjunction.date,
            sunset: sunsetDate
        };
    }

    /** Lista de conjunciones (lunas nuevas) entre dos instantes. */
    function conjunctionsBetween(fromDate, toDate) {
        const list = [];
        let t = Astro.MakeTime(fromDate);
        const end = toDate.getTime();
        while (true) {
            const nm = Astro.SearchMoonPhase(0, t, 40);
            if (!nm || nm.date.getTime() > end) break;
            list.push(nm);
            t = nm.AddDays(1);
        }
        return list;
    }

    function equinoxes(year, loc) {
        const s = Astro.Seasons(year);
        const fmt = t => {
            const p = localParts(t.date, loc.timeZone);
            return { instant: t.date, date: p.date, time: p.time };
        };
        return {
            march: fmt(s.mar_equinox),
            june: fmt(s.jun_solstice),
            september: fmt(s.sep_equinox),
            december: fmt(s.dec_solstice)
        };
    }

    BiblicalEngine.seasons = equinoxes;

    /**
     * Fecha de Aviv 1 para el año gregoriano dado: el primer inicio de mes que
     * no cae antes del día del equinoccio de primavera.
     */
    BiblicalEngine.avivStart = function (gregorianYear, loc) {
        const eq = equinoxes(gregorianYear, loc).march;
        const conj = conjunctionsBetween(
            new Date(Date.UTC(gregorianYear, 1, 15)),
            new Date(Date.UTC(gregorianYear, 4, 15))
        );
        for (const c of conj) {
            const m = monthStartAfter(c, loc);
            if (m.start >= eq.date) return m;
        }
        throw new Error('No se encontró Aviv para ' + gregorianYear);
    };

    /**
     * Fechas de las festividades a partir del inicio de Aviv (mes 1) y de Tishri (mes 7).
     * La usa también el editor de fechas cuando se corrige el inicio de un mes.
     */
    BiblicalEngine.festivalsFromMonthStarts = function (a1, t1) {
        const ulbStart = addDays(a1, 14);              // 15 Aviv
        const ulbEnd = addDays(a1, 20);                // 21 Aviv
        // Primicias: el domingo (día siguiente al sábado semanal) dentro de Panes
        // sin Levadura. Si el 15 de Aviv ya es domingo, es ese mismo día (igual que
        // js/biblical-validator.js), así siempre cae dentro de la fiesta.
        let firstfruits = ulbStart;
        while (weekday(firstfruits) !== 0) firstfruits = addDays(firstfruits, 1);
        const shavuot = addDays(firstfruits, 49);
        return {
            1: { start_date: addDays(a1, 12), end_date: null },          // Pascua: atardecer del 13 → 14 Aviv
            2: { start_date: ulbStart, end_date: ulbEnd },
            3: { start_date: firstfruits, end_date: null },
            4: { start_date: shavuot, end_date: null },
            5: { start_date: t1, end_date: null },
            6: { start_date: addDays(t1, 9), end_date: null },
            7: { start_date: addDays(t1, 14), end_date: addDays(t1, 20) },
            8: { start_date: addDays(t1, 21), end_date: null }
        };
    };

    /**
     * Calcula el año bíblico que comienza en la primavera del año gregoriano dado.
     * @param {number} gregorianYear - Año gregoriano en que cae Aviv 1
     * @param {Object} loc - { latitude, longitude, elevation, timeZone }
     */
    BiblicalEngine.computeYear = function (gregorianYear, loc) {
        loc = loc || BiblicalEngine.JERUSALEM;
        const aviv = BiblicalEngine.avivStart(gregorianYear, loc);
        const nextAviv = BiblicalEngine.avivStart(gregorianYear + 1, loc);

        // Todas las conjunciones desde la que inicia Aviv hasta la del Aviv siguiente
        const conj = conjunctionsBetween(
            new Date(aviv.conjunction.getTime() - 3600000),
            new Date(nextAviv.conjunction.getTime() + 3600000)
        );
        const starts = conj.map(c => monthStartAfter(c, loc));

        const months = [];
        for (let i = 0; i < starts.length - 1; i++) {
            const start = starts[i].start;
            const next = starts[i + 1].start;
            const endConj = localParts(starts[i + 1].conjunction, loc.timeZone);
            months.push({
                month_order: i + 1,
                start_date: start,
                end_date: addDays(next, -1),
                days_count: diffDays(start, next),
                start_weekday: weekday(start),
                // Conjunción que cierra este mes (hora local del observador)
                new_moon_date: `${endConj.date} ${endConj.time}`
            });
        }

        const festivals = BiblicalEngine.festivalsFromMonthStarts(months[0].start_date, months[6].start_date);
        const a1 = months[0].start_date;
        const firstfruits = festivals[3].start_date;
        const shavuot = festivals[4].start_date;
        const ulbStart = festivals[2].start_date;
        const ulbEnd = festivals[2].end_date;

        const seasonsThis = equinoxes(gregorianYear, loc);
        const seasonsNext = equinoxes(gregorianYear + 1, loc);

        const checks = {
            avivAfterEquinox: a1 >= seasonsThis.march.date,
            sukkotAfterEquinox: festivals[7].start_date > seasonsThis.september.date,
            firstfruitsSunday: weekday(firstfruits) === 0,
            shavuotSunday: weekday(shavuot) === 0,
            firstfruitsInUnleavened: firstfruits >= ulbStart && firstfruits <= ulbEnd
        };

        return {
            gregorianYear: gregorianYear,
            location: loc,
            year: {
                name: `${gregorianYear}-${gregorianYear + 1}`,
                start_date: a1,
                end_date: months[months.length - 1].end_date
            },
            months: months,
            festivals: festivals,
            seasons: [seasonsThis.march, seasonsThis.june, seasonsThis.september,
                      seasonsThis.december, seasonsNext.march],
            checks: checks
        };
    };

    /** Año gregoriano del Aviv que contiene (o precede) una fecha 'YYYY-MM-DD'. */
    BiblicalEngine.yearForDate = function (iso, loc) {
        const y = Number(iso.slice(0, 4));
        const aviv = BiblicalEngine.avivStart(y, loc);
        return iso >= aviv.start ? y : y - 1;
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = BiblicalEngine;
    } else {
        root.BiblicalEngine = BiblicalEngine;
    }
})(typeof window !== 'undefined' ? window : globalThis);

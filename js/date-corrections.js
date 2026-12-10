/**
 * Correcciones manuales publicadas de las fechas calculadas.
 *
 * El calendario calcula los meses y las festividades con la astronomía
 * (js/biblical-engine.js). Si una fecha calculada está mal, aquí se guarda
 * cuántos días moverla, por año bíblico (el año gregoriano en que empieza Aviv).
 * Como se guarda un desplazamiento en días y no una fecha fija, la corrección
 * funciona igual para cualquier ubicación.
 *
 *   months:    { "<número de mes>": días }   mueve el inicio de ese mes
 *   festivals: { "<id de festividad>": días } mueve esa festividad
 *
 * Este archivo lo genera el editor de fechas (abrir la página con ?editor=1 y
 * pulsar "Descargar date-corrections.js"). Ejemplo:
 *
 *   window.CALENDAR_DATE_CORRECTIONS = {
 *       "2027": { "months": { "7": 1 }, "festivals": {} }
 *   };
 */
window.CALENDAR_DATE_CORRECTIONS = {};

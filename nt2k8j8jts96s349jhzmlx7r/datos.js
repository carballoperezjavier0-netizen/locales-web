'use strict';
/*
 * datos.js: guarda el estado de Logica en IndexedDB ('locales-web').
 * Decisión: UN solo registro con el estado entero (más las copias automáticas en otro almacén): cada cambio se escribe en
 * una sola transacción atómica, así nunca queda a medias entre tablas si se cierra la app; el volumen (cientos de clientes)
 * es pequeño. Si crece mucho, repartir por tabla en onupgradeneeded sin borrar nada.
 */
window.Datos = (function () {
    const NOMBRE = 'locales-web', VERSION_BD = 1, FORMATO_COPIA = 'locales-web-copia';
    let bd = null;
    let estado = null;
    let cola = Promise.resolve();

    const req = r => new Promise((ok, mal) => { r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
    const fin = tx => new Promise((ok, mal) => { tx.oncomplete = () => ok(); tx.onerror = () => mal(tx.error); tx.onabort = () => mal(tx.error); });

    /** Abre la base y carga el estado (o crea el inicial). */
    async function iniciar() {
        bd = await new Promise((ok, mal) => {
            const r = indexedDB.open(NOMBRE, VERSION_BD);
            r.onupgradeneeded = () => {
                const d = r.result;
                if (!d.objectStoreNames.contains('estado')) d.createObjectStore('estado');
                if (!d.objectStoreNames.contains('copias')) d.createObjectStore('copias', { keyPath: 'nombre' });
            };
            r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
        });
        const guardado = await req(bd.transaction('estado').objectStore('estado').get('actual'));
        estado = guardado || Logica.estadoInicial();
        if (!guardado) await escribir(estado);
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        return estado;
    }

    function escribir(e) {
        // Las escrituras van en cola: la última siempre gana y ninguna se pisa.
        cola = cola.then(() => { const tx = bd.transaction('estado', 'readwrite'); tx.objectStore('estado').put(e, 'actual'); return fin(tx); });
        return cola;
    }

    /** Sustituye el estado y lo escribe. */
    async function guardar(nuevo) { estado = nuevo; await escribir(nuevo); return nuevo; }

    const pad = n => String(n).padStart(2, '0');
    function marcaTiempo(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()); }

    /** Copia automática del estado actual (se quedan las 5 últimas). */
    async function copiaAutomatica() {
        const tx = bd.transaction('copias', 'readwrite'), st = tx.objectStore('copias');
        const ahora = new Date();
        let nombre = 'copia_' + marcaTiempo(ahora) + pad(ahora.getSeconds());
        st.put({ nombre, fecha: ahora.getTime(), estado });
        const todas = await req(st.getAllKeys());
        todas.sort().reverse().slice(5).forEach(k => st.delete(k));
        await fin(tx);
        return nombre;
    }
    async function copiasAutomaticas() { return (await req(bd.transaction('copias').objectStore('copias').getAllKeys())).sort().reverse(); }

    /** Copia de seguridad como archivo .json (nombre y texto). */
    function copiaJson() {
        const ahora = new Date();
        return {
            nombre: 'locales_copia_' + marcaTiempo(ahora) + '.json',
            texto: JSON.stringify({ app: FORMATO_COPIA, formato: 1, fecha: ahora.toISOString(), estado }),
        };
    }

    /** Lee el texto de una copia: devuelve el estado o lanza un error si no es una copia de Locales web. */
    function leerCopia(texto) {
        let o;
        try { o = JSON.parse(String(texto).replace(/^﻿/, '')); } catch (e) { throw new Error('no es una copia de Locales web'); }
        const e = o && o.app === FORMATO_COPIA && o.estado;
        const tablas = ['locales', 'visitas', 'especiales', 'rutas', 'recordatorios', 'opciones'];
        if (!e || !tablas.every(t => Array.isArray(e[t])) || typeof e.ajustes !== 'object' || typeof e.sec !== 'object') {
            throw new Error('no es una copia de Locales web');
        }
        return e;
    }

    /** Restaura: copia automática del estado actual y después lo sustituye. */
    async function restaurar(e) { await copiaAutomatica(); return guardar(e); }

    return { iniciar, guardar, copiaAutomatica, copiasAutomaticas, copiaJson, leerCopia, restaurar, get estado() { return estado; } };
})();

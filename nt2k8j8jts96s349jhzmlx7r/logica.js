/*
 * logica.js: reglas puras de la app Locales portadas de Kotlin (APK 3.7), sin DOM ni IndexedDB.
 * Cada función lleva en un comentario el nombre del original (Archivo.kt: función). Un cambio en la APK que toque el
 * paquete, el reporte o los estados se repite aquí; la prueba dorada (pruebas/logica.test.js) lo detecta.
 *
 * Convenciones del estado en memoria (mismos campos que Local, Visita, Especial, VisitaRuta y Recordatorio):
 *  - fechas de día como texto ISO 'yyyy-MM-dd'; instantes (fechaCreacion, creada, creado, hecho) en ms;
 *  - Visita.senales = [[variable, [señal, …]], …] y Visita.precios = [[producto|formato, precio], …] (orden de inserción,
 *    como los LinkedHashMap de Kotlin); Visita.co2 = [texto, …]; puntuacion y pasa pueden ser null;
 *  - estado = { locales, visitas, especiales, rutas, recordatorios, opciones, ajustes: {clave: valor}, sec: {tabla: último id} }.
 *    sec imita AUTOINCREMENT de SQLite (un id nunca se reutiliza).
 * Las funciones que cambian el estado devuelven uno nuevo (copia) y no tocan el recibido.
 */
(function (raiz, fabrica) {
    const L = fabrica();
    if (typeof module === 'object' && module.exports) module.exports = L;
    else raiz.Logica = L;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // ---------------------------------------------------------------- Texto como en Kotlin/Java

    // Char.isWhitespace de Kotlin (JVM) = Character.isWhitespace || Character.isSpaceChar. No incluye U+FEFF ni U+0085.
    const BLANCO_KT = '\\t\\n\\x0B\\f\\r\\x1C-\\x1F \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';
    const RE_TRIM_KT = new RegExp('^[' + BLANCO_KT + ']+|[' + BLANCO_KT + ']+$', 'g');
    const RE_BLANCO_KT = new RegExp('^[' + BLANCO_KT + ']*$');
    // \s de Java sin UNICODE_CHARACTER_CLASS: solo ASCII.
    const S_JAVA = ' \\t\\n\\x0B\\f\\r';

    /** String.trim() de Kotlin. */
    function trimKt(s) { return String(s).replace(RE_TRIM_KT, ''); }
    /** String.isBlank() de Kotlin. */
    function esBlanco(s) { return RE_BLANCO_KT.test(s); }
    /** ifBlank { otro } */
    function siBlanco(s, otro) { return esBlanco(s) ? otro : s; }
    /** String.trim() de Java (quita caracteres <= ' '). */
    function trimJava(s) { return String(s).replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, ''); }

    function mayusChar(c) { const u = c.toUpperCase(); return u.length === 1 ? u : c; }
    function minusChar(c) { const u = c.toLowerCase(); return u.length === 1 ? u : c; }
    function charIgual(a, b) {
        if (a === b) return true;
        const ua = mayusChar(a), ub = mayusChar(b);
        return ua === ub || minusChar(ua) === minusChar(ub);
    }
    /** equals(otro, ignoreCase = true) de Kotlin (carácter a carácter, como regionMatches). */
    function igualSinMayus(a, b) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!charIgual(a[i], b[i])) return false;
        return true;
    }
    /** contains(q, ignoreCase = true) de Kotlin. */
    function contieneSinMayus(s, q) {
        for (let i = 0; i + q.length <= s.length; i++) if (igualSinMayus(s.substr(i, q.length), q)) return true;
        return false;
    }
    /** Comparación de texto de SQLite con COLLATE NOCASE (solo pliega A-Z). */
    function nocase(s) { return String(s).replace(/[A-Z]/g, c => c.toLowerCase()); }
    function igualNocase(a, b) { return nocase(a) === nocase(b); }
    /** UPPER() de SQLite (solo a-z). */
    function upperSql(s) { return String(s).replace(/[a-z]/g, c => c.toUpperCase()); }

    /** String.toIntOrNull() de Kotlin (dígitos ASCII; desborde de Int = null).
     *  shortcut: Kotlin acepta también dígitos Unicode (３); el teclado del iPhone da ASCII, ampliar si hiciera falta. */
    function toIntOrNullKt(s) {
        if (!/^[+-]?[0-9]+$/.test(s)) return null;
        const n = Number(s);
        return n > 2147483647 || n < -2147483648 ? null : (n === 0 ? 0 : n);
    }

    /** Double.parseDouble / String.toDoubleOrNull (decimal, NaN, Infinity, sufijo f/d). null = no es número.
     *  shortcut: los hexadecimales de Java (0x1p3) se tratan como no número; nadie los escribe. */
    function parseDoubleJava(s) {
        const t = trimJava(s);
        let m = /^([+-]?)(NaN|Infinity)$/.exec(t);
        if (m) return m[2] === 'NaN' ? NaN : (m[1] === '-' ? -Infinity : Infinity);
        m = /^([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)[fFdD]?$/.exec(t);
        return m ? Number(m[1]) : null;
    }

    /** Dígitos y exponente de la representación decimal más corta de |x| (x finito y ≠ 0). */
    function digitos(x) {
        const [m, e] = Math.abs(x).toExponential().split('e');
        return { d: m.replace('.', ''), e: Number(e) };
    }

    /** Double.toString de Java (String.valueOf(double)). */
    function dobleJava(x) {
        if (Number.isNaN(x)) return 'NaN';
        if (x === Infinity) return 'Infinity';
        if (x === -Infinity) return '-Infinity';
        if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
        const { d, e } = digitos(x);
        const a = Math.abs(x);
        let s;
        if (a >= 1e-3 && a < 1e7) {
            if (e >= 0) s = d.slice(0, e + 1).padEnd(e + 1, '0') + '.' + (d.slice(e + 1) || '0');
            else s = '0.' + '0'.repeat(-e - 1) + d;
        } else {
            s = d[0] + '.' + (d.slice(1) || '0') + 'E' + e;
        }
        return (x < 0 ? '-' : '') + s;
    }

    /** String.format(Locale.US, "%.<dec>f", x) de Java: HALF_UP sobre los dígitos decimales cortos (0.145 → 0.15). */
    function formatoJava(x, dec) {
        if (Number.isNaN(x)) return 'NaN';
        if (!Number.isFinite(x)) return x > 0 ? 'Infinity' : '-Infinity';
        const neg = x < 0 || Object.is(x, -0);
        let cuerpo;
        if (x === 0) {
            cuerpo = '0' + (dec > 0 ? '.' + '0'.repeat(dec) : '');
        } else {
            const { d, e } = digitos(x);
            let todo = d, punto = e + 1;
            if (punto <= 0) { todo = '0'.repeat(1 - punto) + todo; punto = 1; }
            if (todo.length < punto + dec) todo = todo.padEnd(punto + dec, '0');
            const sube = todo.length > punto + dec && todo[punto + dec] >= '5';
            let n = BigInt(todo.slice(0, punto + dec)) + (sube ? 1n : 0n);
            let t = n.toString().padStart(dec + 1, '0');
            cuerpo = dec > 0 ? t.slice(0, t.length - dec) + '.' + t.slice(t.length - dec) : t;
        }
        return (neg ? '-' : '') + cuerpo;
    }

    /** String.toByteArray(Charsets.UTF_8): UTF-8 sin BOM; un sustituto suelto se vuelve '?' como en Java. */
    function utf8(texto) {
        const b = [];
        for (let i = 0; i < texto.length; i++) {
            let c = texto.charCodeAt(i);
            if (c >= 0xD800 && c <= 0xDBFF && i + 1 < texto.length) {
                const d = texto.charCodeAt(i + 1);
                if (d >= 0xDC00 && d <= 0xDFFF) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); i++; }
            }
            if (c >= 0xD800 && c <= 0xDFFF) b.push(0x3F);
            else if (c < 0x80) b.push(c);
            else if (c < 0x800) b.push(0xC0 | (c >> 6), 0x80 | (c & 63));
            else if (c < 0x10000) b.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
            else b.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        }
        return Uint8Array.from(b);
    }

    /** lines() de Kotlin. */
    function lineas(s) { return String(s).split(/\r\n|\n|\r/); }

    /** Normalizer NFD + quitar \p{M}. */
    function sinMarcas(s) { return String(s).normalize('NFD').replace(/\p{M}/gu, ''); }

    // ---------------------------------------------------------------- Fechas (hora local del teléfono)

    function pad(n, k) { return String(n).padStart(k, '0'); }
    function isoDeDate(d) { return pad(d.getFullYear(), 4) + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
    /** LocalDate.now() */
    function hoyIso(ahora) { return isoDeDate(ahora instanceof Date ? ahora : new Date(ahora === undefined ? Date.now() : ahora)); }
    /** Long.aFecha(): ms → día local. */
    function msAFecha(ms) { return isoDeDate(new Date(ms)); }
    /** FMT_FECHA.format(fecha): 'yyyy-MM-dd' → 'dd/MM/yyyy'. */
    function fechaTexto(iso) { const [y, m, d] = iso.split('-'); return d + '/' + m + '/' + y; }
    function utc(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
    function isoUtc(d) { return pad(d.getUTCFullYear(), 4) + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2); }
    /** plusDays / minusDays */
    function sumarDias(iso, n) { const d = utc(iso); d.setUTCDate(d.getUTCDate() + n); return isoUtc(d); }
    /** dayOfWeek.value: 1 = lunes … 7 = domingo. */
    function diaSemana(iso) { const w = utc(iso).getUTCDay(); return w === 0 ? 7 : w; }
    /** LocalDate.lunes() */
    function lunes(iso) { return sumarDias(iso, 1 - diaSemana(iso)); }
    const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    /** LocalDate.nombreDia() */
    function nombreDia(iso) { return DIAS[diaSemana(iso) - 1]; }
    /** EspecialesScreen: semana inicial (sábado y domingo → la siguiente). */
    function lunesEspeciales(hoy) { return diaSemana(hoy) >= 6 ? sumarDias(lunes(hoy), 7) : lunes(hoy); }
    /** LocalDate.parse estricto (yyyy-MM-dd y día existente); null si no vale. */
    function fechaValida(s) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
        return isoUtc(utc(s)) === s ? s : null;
    }

    // ---------------------------------------------------------------- Catalogo.kt

    const FORMATOS_INICIALES = [
        ['Cerveza dispensada', 'Vaso'], ['Cerveza dispensada', 'Jarra'], ['Malta 1500', 'Unidad'],
        ['Malta pomo 500', 'Unidad'], ['Malta pomo 330', 'Unidad'], ['Cerveza 1500', 'Unidad'],
        ['Cerveza pomo 500', 'Unidad'], ['Cervez pomo 330 ml', 'Unidad'], ['Cerveza lata 330', 'Unidad'],
        ['Cerveza 8.6', 'Unidad'], ['Agua Yelo', 'Unidad'], ['Energizante', 'Unidad'], ['Refresco Lata', 'Unidad'],
        ['Crema Arisbel', 'Botella'], ['Back in Box Vodka Tabarish', 'Trago'], ['Back in Box Ron Lupe', 'Trago'],
        ['Back in Box Wiskey Old Partner', 'Trago'],
    ].map(([producto, formato]) => ({ producto, formato }));

    function variable(nombre, peso, buenas, malas, eliminatoria) { return { nombre, peso, buenas, malas, eliminatoria: !!eliminatoria }; }
    const VARIABLES_INICIALES = [
        variable('Voluntad y habilidades del emprendedor', 0.20,
            ['Habla de metas y crecimiento', 'Abierto a nuevas ideas'], ['Se queja sin soluciones', 'Rechaza cambios rápido']),
        variable('Respaldo energético', 0.20,
            ['Tiene respaldo energético real', 'Mantiene el frío sin cortes'], ['Sin corriente se pierde producto', 'No hay respaldo energético'], true),
        variable('Potencial de volumen', 0.20,
            ['Personal rápido y organizado', 'Buen espacio para servir volumen'], ['Lentitud para atender', 'Espacio reducido para operar']),
        variable('Ubicación estratégica y afluencia de clientes', 0.10,
            ['Ubicado en zona transitada', 'Fácil de ver desde la calle', 'Movimiento estable todo el día', 'Picos fuertes en horarios clave'],
            ['Calle muerta o escondida', 'Difícil acceso o poco visible', 'Gente pasa pero no entra', 'Afluencia muy variable o baja']),
        variable('Influencia del dueño', 0.10,
            ['El dueño es reconocido', 'El dueño tiene relaciones activas'], ['El dueño no es conocido', 'No tiene conexión real']),
        variable('Competencia cercana', 0.10,
            ['Poca o ninguna competencia', 'Competencia cara o de mala calidad'], ['Múltiples puntos fuertes cerca', 'Competencia con precios muy bajos']),
        variable('Capacidad de personas sentadas', 0.05,
            ['La gente permanece consumiendo', 'Buen espacio de estancia'], ['Solo para llevar', 'Espacio incómodo o insuficiente']),
        variable('Orden y limpieza', 0.05,
            ['Limpieza consistente', 'Buena organización del personal'], ['Suciedad visible', 'Mal olor o desorden']),
    ];

    /** Catalogo.RECORDATORIOS_AUTO: [prefijo del estado, proceso ('' = cualquiera), texto]. */
    const RECORDATORIOS_AUTO = [
        ['3', 'Documentos', 'Pide los documentos que faltan para el contrato.'],
        ['3', 'Firma Cliente', '¿Llevas el contrato para que lo firme? Si ya firmó, cambia el proceso.'],
        ['3', 'Firma Dueño', '¿Ya lo firmó el dueño? Si ya está, cambia el proceso.'],
        ['1.5', '', 'Instalación próxima: confirma el día y que el local esté listo (corriente y espacio).'],
    ];

    /** Catalogo() sin paquete. */
    function catalogoInicial() {
        return {
            estados: [], procesos: [], municipios: [], tiposNegocio: [],
            variables: VARIABLES_INICIALES, umbral: 0.8, formatos: FORMATOS_INICIALES, competencia: [],
        };
    }

    /** prefijo: "3.5_REVISITA" → "3.5" */
    function prefijo(estado) { const t = trimKt(estado); const i = t.indexOf('_'); return trimKt(i < 0 ? t : t.slice(0, i)); }

    function buscarEstado(cat, estado) { const t = trimKt(estado); return cat.estados.find(e => igualSinMayus(e.nombre, t)); }
    /** Catalogo.puedePedir */
    function puedePedir(cat, estado) { const e = buscarEstado(cat, estado); return e ? e.puedePedir : ['1', '1.5', '2'].includes(prefijo(estado)); }
    /** Catalogo.llevaProceso (= permiteProceso con Catalogo.actual) */
    /** Catalogo.obligatorios y CAMPOS_OBLIGATORIOS / faltan (Catalogo.kt, 10/12/2026) */
    const CAMPOS_OBLIGATORIOS = { tipo: 'Tipo de negocio', contacto: 'Nombre del contacto', telefono: 'Teléfono', direccion: 'Dirección', municipio: 'Municipio', nombreFiscal: 'Nombre fiscal' };
    function obligatorios(cat, estado) { const e = buscarEstado(cat, estado); return e && e.obligatorios ? e.obligatorios : []; }
    function faltan(l, cat) { const p = obligatorios(cat, l.estado); return Object.keys(CAMPOS_OBLIGATORIOS).filter(k => p.includes(k) && esBlanco(l[k])); }
    function llevaProceso(cat, estado) { const e = buscarEstado(cat, estado); return e ? e.llevaProceso : trimKt(estado).startsWith('3'); }
    /** Catalogo.estadosProspeccion */
    function estadosProspeccion(pasa, todos) {
        const orden = pasa ? ['3', '3.5', '4', '6', '7'] : ['3.5', '4', '6', '7'];
        return orden.map(p => todos.find(t => prefijo(t) === p)).filter(x => x !== undefined);
    }
    /** Catalogo.estadosComercial */
    function estadosComercial(todos, actual, proceso) { return todos.filter(t => t === actual || (prefijo(t) !== '1.5' && !esperaSinProceso(t, actual, proceso || ''))); }
    /** 21/12/2026 (Modelo.kt): «2_CONTRATADO EN ESPERA» solo con el proceso legal completado (o si ya lo está). */
    function procesoCompletado(p) { return trimKt(p).toLowerCase() === 'completado'; }
    function esperaSinProceso(estado, actual, proceso) { return prefijo(estado) === '2' && prefijo(actual) !== '2' && !procesoCompletado(proceso); }
    const AVISO_ESPERA = 'Contratado en espera solo con el proceso legal Completado';
    /** 21/12/2026 (Modelo.kt): fue y estaba cerrado = visita hecha; no visitado = no pudo ir. */
    const MOTIVOS_CERRADO = ['Cerrado', 'No estaba el dueño', 'Cerrado definitivamente'];
    const CERRADO_DEFINITIVO = 'Cerrado definitivamente';
    const MOTIVOS_NO_FUE = ['No dio tiempo', 'Otro'];
    function estadoCerrado(motivo, actual, todos) {
        const a = prefijo(actual);
        if (!MOTIVOS_CERRADO.includes(motivo) || ['1', '1.5', '5', '9'].includes(a)) return '';
        const p = motivo === CERRADO_DEFINITIVO ? '7' : (a === '8' || a === '') ? '3.5' : null;
        if (p === null) return '';
        return todos.find(t => prefijo(t) === p) || '';
    }
    /** Catalogo.estadoPropuesto */
    function estadoPropuesto(pasa, todos) { const t = todos.find(x => prefijo(x) === (pasa ? '3' : '3.5')); return t === undefined ? '' : t; }
    /** FormatoVenta.clave / .texto */
    function claveFormato(f) { return f.producto + '|' + f.formato; }
    function textoFormato(f) { return esBlanco(f.formato) ? f.producto : f.producto + ' · ' + f.formato; }

    function aMapa(x) { return x instanceof Map ? x : new Map(x || []); }

    /** Puntuacion.nota */
    function nota(v, marcadas) {
        const m = new Set(marcadas || []);
        const n = Math.max(v.buenas.length, v.malas.length, 1);
        const b = v.buenas.filter(s => m.has(s)).length;
        const ma = v.malas.filter(s => m.has(s)).length;
        return Math.min(1, Math.max(0, (b - ma + n) / (2 * n)));
    }
    /** Puntuacion.total (mismo orden de operaciones que sumOf: el double sale igual). */
    function total(variables, marcadas) {
        const mm = aMapa(marcadas);
        let pesos = 0;
        for (const v of variables) pesos += v.peso;
        if (pesos <= 0) return 0;
        let suma = 0;
        for (const v of variables) suma += v.peso * nota(v, mm.get(v.nombre));
        return suma / pesos;
    }
    /** Puntuacion.eliminada (null si ninguna) */
    function eliminada(variables, marcadas) {
        const mm = aMapa(marcadas);
        const v = variables.find(v => v.eliminatoria && v.malas.length > 0 && v.malas.every(s => new Set(mm.get(v.nombre) || []).has(s)));
        return v === undefined ? null : v;
    }
    /** Puntuacion.pasa */
    function pasa(variables, marcadas, umbral) { return eliminada(variables, marcadas) === null && total(variables, marcadas) >= umbral - 1e-9; }

    // ---------------------------------------------------------------- Modelo.kt

    const CLASE_VENTAS = 'Ventas';
    const CLASE_PROSPECCION = 'Prospección';

    const LOCAL_VACIO = Object.freeze({
        id: 0, codigo: '', nombre: '', tipo: '', contacto: '', telefono: '', municipio: '', direccion: '', latitud: '', longitud: '',
        estado: '', proceso: '', observaciones: '', fechaCreacion: 0, fechaModificacion: 0, vendedor: '', equipos: '', rutaVentas: '',
        diaVentas: '', ordenVentas: '', ultimaVisita: '', deHerramienta: false, cambiadoApp: false, equiposApp: '', favorito: false,
        nombreFiscal: '', listoInspeccion: false, listoApp: '', vipEstado: '', vipMotivo: '', vipTitular: '', vipCi: '', vipCorreo: '', vipApp: '',
    });
    /** Local(...) con los valores por defecto de Kotlin. */
    function nuevoLocal(campos) { return Object.assign({}, LOCAL_VACIO, campos); }
    /** Visita(...) con los valores por defecto. */
    function nuevaVisita(campos) {
        return Object.assign({
            id: 0, creada: 0, fecha: '', rutaId: '', codigo: '', tipoVisita: '', clase: CLASE_VENTAS, hecha: true, motivoNo: '',
            estado: '', proceso: '', observaciones: '', puntuacion: null, pasa: null, llenos: '', vacios: '', co2: [], lotes: [], cajas: '', competencia: [], senales: [],
            precios: [], enviada: false,
        }, campos);
    }

    /** Local.listo() */
    function listo(l) { return l.listoApp !== '' ? l.listoApp === '1' : l.listoInspeccion; }
    /** Local.coincide(busqueda) */
    function coincide(l, busqueda) {
        const q = trimKt(busqueda);
        if (q === '') return true;
        return [l.codigo, l.nombre, l.tipo, l.contacto, l.telefono, l.municipio, l.direccion, l.estado, l.proceso, l.rutaVentas]
            .some(x => contieneSinMayus(x, q));
    }
    /** Local.contactoCompleto() */
    function contactoCompleto(l) { return [l.contacto, l.telefono].filter(x => !esBlanco(x)).join(' '); }
    /** Local.esVentas() con el catálogo vigente */
    function esVentas(l, cat) { return puedePedir(cat, l.estado); }
    /** Local.clase() */
    function clase(l, cat) { return esVentas(l, cat) ? CLASE_VENTAS : CLASE_PROSPECCION; }
    /** permiteProceso(estado) con el catálogo vigente */
    function permiteProceso(cat, estado) { return llevaProceso(cat, estado); }

    /** Local.vipActivo() */
    function vipActivo(l) { return l.vipApp !== '' ? l.vipApp === '1' : l.vipEstado !== ''; }
    /** Local.vipBloqueado() */
    function vipBloqueado(l) { const e = l.vipEstado.toUpperCase(); return e === 'ENVIADO' || e === 'APROBADO'; }
    /** Local.vipTexto() */
    function vipTexto(l) {
        if (l.vipApp === '1') return 'VIP: pendiente de enviar';
        if (l.vipApp === '0') return l.vipEstado === '' ? '' : 'VIP: se quitará al enviar';
        switch (l.vipEstado.toUpperCase()) {
            case 'SOLICITADO': return 'VIP: en la oficina';
            case 'ENVIADO': return 'VIP: enviado a CCSA';
            case 'APROBADO': return 'VIP ✓ aprobado';
            case 'RECHAZADO': return 'VIP ✗ rechazado' + (!esBlanco(l.vipMotivo) ? ': ' + l.vipMotivo : '');
            default: return '';
        }
    }
    const RE_CORREO = new RegExp('^[^@' + S_JAVA + ']+@[^@' + S_JAVA + ']+\\.[^@' + S_JAVA + '.]+$');
    /** vipError: mensaje o null */
    function vipError(titular, ci, correo, telefono) {
        if (esBlanco(titular)) return 'Escribe el nombre del titular';
        const c = trimKt(ci);
        if (c.length !== 11 || !/^[0-9]*$/.test(c)) return 'El carnet de identidad lleva 11 dígitos';
        if (!RE_CORREO.test(trimKt(correo))) return 'El correo no es válido';
        if (esBlanco(telefono)) return 'El VIP necesita el teléfono de la ficha';
        return null;
    }
    /** Local.conVipDelTelefono(viejo) */
    function conVipDelTelefono(n, viejo) {
        if (viejo && viejo.vipApp !== '') return Object.assign({}, n, { vipTitular: viejo.vipTitular, vipCi: viejo.vipCi, vipCorreo: viejo.vipCorreo, vipApp: viejo.vipApp });
        return Object.assign({}, n, { vipApp: '' });
    }
    /** Local.vipTrasEnvio() */
    function vipTrasEnvio(l) {
        if (l.vipApp === '1') return Object.assign({}, l, { vipEstado: 'SOLICITADO', vipMotivo: '', vipApp: '' });
        if (l.vipApp === '0') return vipBloqueado(l) ? Object.assign({}, l, { vipApp: '' }) : Object.assign({}, l, { vipEstado: '', vipMotivo: '', vipApp: '' });
        return l;
    }

    // normalizar (Modelo.kt, privada)
    function normalizarTexto(s) { return trimKt(sinMarcas(s).toLowerCase()).replace(new RegExp('[' + S_JAVA + ']+', 'g'), ' '); }
    /** recordatoriosAuto(l): textos automáticos según estado y proceso. */
    function recordatoriosAuto(l) {
        const e = prefijo(l.estado), p = normalizarTexto(l.proceso);
        return RECORDATORIOS_AUTO.filter(([pe, pp]) => pe === e && (pp === '' || normalizarTexto(pp) === p)).map(r => r[2]);
    }
    /** equiposAGuardar(escrito, maestro) */
    function equiposAGuardar(escrito, maestro) {
        const e = toIntOrNullKt(trimKt(escrito));
        if (e === null) return '';
        return e === toIntOrNullKt(trimKt(maestro)) ? '' : String(e);
    }
    /** franja: 3 → 1, 2 → 2, 1.5 → 3, 1 → 4, otro → 0 */
    function franja(estado) { return ({ '3': 1, '2': 2, '1.5': 3, '1': 4 })[prefijo(estado)] || 0; }
    /** estadoDelPaquete(paquete, telefono) */
    function estadoDelPaquete(paquete, telefono) {
        if (['5', '9'].includes(prefijo(telefono))) return false;
        if (['1', '1.5'].includes(prefijo(paquete))) return true;
        return franja(telefono) > 0 && franja(telefono) < franja(paquete);
    }

    /** clienteTrasPaquete(n, viejo): lo que Db.aplicarPaquete escribe para un cliente del paquete. */
    function clienteTrasPaquete(n, viejo) {
        if (!viejo) return Object.assign(conVipDelTelefono(n, null), { deHerramienta: true, cambiadoApp: false });
        if (viejo.cambiadoApp) {
            const del = estadoDelPaquete(n.estado, viejo.estado);
            const r = Object.assign({}, viejo, {
                estado: del ? n.estado : viejo.estado,
                proceso: del ? n.proceso : viejo.proceso,
                nombreFiscal: siBlanco(viejo.nombreFiscal, n.nombreFiscal),
                listoInspeccion: n.listoInspeccion,
                vendedor: n.vendedor, equipos: n.equipos, rutaVentas: n.rutaVentas, diaVentas: n.diaVentas,
                ordenVentas: n.ordenVentas, ultimaVisita: siBlanco(n.ultimaVisita, viejo.ultimaVisita), deHerramienta: true,
                vipEstado: n.vipEstado, vipMotivo: n.vipMotivo,
            });
            const v = conVipDelTelefono(n, viejo);
            return Object.assign(r, { vipTitular: v.vipTitular, vipCi: v.vipCi, vipCorreo: v.vipCorreo, vipApp: v.vipApp });
        }
        return conVipDelTelefono(Object.assign({}, n, {
            id: viejo.id,
            telefono: siBlanco(n.telefono, esBlanco(n.contacto) ? viejo.telefono : ''),
            latitud: siBlanco(n.latitud, viejo.latitud),
            longitud: siBlanco(n.longitud, viejo.longitud),
            deHerramienta: true,
            cambiadoApp: false,
        }), viejo);
    }

    // ---------------------------------------------------------------- Importar.kt

    const PUNTO_JAVA = '[^\\n\\r\\u0085\\u2028\\u2029]';
    // $ de Java: fin del texto o antes del último salto de línea.
    const FIN_JAVA = '(?=(?:\\r\\n|[\\n\\r\\u0085\\u2028\\u2029])?$)';
    const RE_TELEFONO = new RegExp('^(' + PUNTO_JAVA + '*?)[' + S_JAVA + ',]*(\\+?[0-9][0-9' + S_JAVA + '\\-().]{4,}[0-9])' + FIN_JAVA);
    /** Importar.separarContacto: "Juan Pérez +53 5 1234567" → ["Juan Pérez", "+53 5 1234567"] */
    function separarContacto(s) {
        const t = trimKt(s);
        const m = RE_TELEFONO.exec(t);
        return m ? [trimKt(m[1]), trimKt(m[2])] : [t, ''];
    }
    /** Importar.clave: sin tildes, minúsculas, solo [a-z0-9.] (nombres repetidos, opciones). */
    function clave(s) { return sinMarcas(s).toLowerCase().replace(/[^a-z0-9.]/gu, ''); }

    // ---------------------------------------------------------------- org.json de Android (JSONTokener / JSONObject)

    const NULO = Object.freeze({ toString: () => 'null' }); // JSONObject.NULL
    class NumJ { constructor(k, v) { this.k = k; this.v = v; } } // k: 'int' | 'long' | 'double'

    function errorJson(msg, pos) { return new Error('JSON: ' + msg + ' (posición ' + pos + ')'); }

    function parseLongJava(s, base) {
        const m = /^([+-]?)([0-9a-zA-Z]+)$/.exec(s);
        if (!m) return null;
        let v = 0n;
        for (const c of m[2]) {
            const d = parseInt(c, 36);
            if (d >= base) return null;
            v = v * BigInt(base) + BigInt(d);
        }
        if (m[1] === '-') v = -v;
        return v > 9223372036854775807n || v < -9223372036854775808n ? null : v;
    }

    /** JSONTokener de Android, con sus tolerancias (comentarios, comillas simples, literales sin comillas, '=', ';'). */
    function jsonValor(texto) {
        const s = texto;
        let pos = 0;
        function saltarLinea() { for (; pos < s.length; pos++) { const c = s[pos]; if (c === '\r' || c === '\n') { pos++; break; } } }
        function limpio() {
            while (pos < s.length) {
                const c = s[pos++];
                if (c === '\t' || c === ' ' || c === '\n' || c === '\r') continue;
                if (c === '/') {
                    if (pos === s.length) return c;
                    const p = s[pos];
                    if (p === '*') { pos++; const f = s.indexOf('*/', pos); if (f < 0) throw errorJson('Unterminated comment', pos); pos = f + 2; continue; }
                    if (p === '/') { pos++; saltarLinea(); continue; }
                    return c;
                }
                if (c === '#') { saltarLinea(); continue; }
                return c;
            }
            return null;
        }
        function cadena(q) {
            let r = '';
            let ini = pos;
            while (pos < s.length) {
                const c = s[pos++];
                if (c === q) return r + s.slice(ini, pos - 1);
                if (c === '\\') {
                    r += s.slice(ini, pos - 1);
                    if (pos === s.length) throw errorJson('Unterminated escape sequence', pos);
                    const e = s[pos++];
                    if (e === 'u') {
                        if (pos + 4 > s.length) throw errorJson('Unterminated escape sequence', pos);
                        const h = s.slice(pos, pos + 4);
                        if (!/^[0-9a-fA-F]{4}$/.test(h)) throw errorJson('Invalid escape sequence: ' + h, pos);
                        r += String.fromCharCode(parseInt(h, 16)); pos += 4;
                    } else r += ({ t: '\t', b: '\b', n: '\n', r: '\r', f: '\f' })[e] || e;
                    ini = pos;
                }
            }
            throw errorJson('Unterminated string', pos);
        }
        function literal() {
            const ini = pos;
            while (pos < s.length && '{}[]/\\:,=;# \t\f\r\n'.indexOf(s[pos]) < 0) pos++;
            const lit = s.slice(ini, pos);
            if (lit === '') throw errorJson('Expected literal value', pos);
            const lo = lit.toLowerCase();
            if (lo === 'null') return NULO;
            if (lo === 'true') return true;
            if (lo === 'false') return false;
            if (lit.indexOf('.') < 0) {
                let base = 10, num = lit;
                if (num.startsWith('0x') || num.startsWith('0X')) { num = num.slice(2); base = 16; }
                else if (num.startsWith('0') && num.length > 1) { num = num.slice(1); base = 8; }
                const v = parseLongJava(num, base);
                if (v !== null) return v <= 2147483647n && v >= -2147483648n ? new NumJ('int', Number(v)) : new NumJ('long', v);
            }
            const d = parseDoubleJava(lit);
            if (d !== null) return new NumJ('double', d);
            return lit;
        }
        function objeto() {
            const r = new Map();
            const p = limpio();
            if (p === '}') return r;
            if (p !== null) pos--;
            for (;;) {
                const nombre = valor();
                if (typeof nombre !== 'string') throw errorJson('Names must be strings', pos);
                const sep = limpio();
                if (sep !== ':' && sep !== '=') throw errorJson("Expected ':' after " + nombre, pos);
                if (pos < s.length && s[pos] === '>') pos++;
                const v = valor();
                if (v instanceof NumJ && v.k === 'double' && !Number.isFinite(v.v)) throw errorJson('Forbidden numeric value: ' + v.v, pos);
                r.set(nombre, v);
                const c = limpio();
                if (c === '}') return r;
                if (c !== ';' && c !== ',') throw errorJson('Unterminated object', pos);
            }
        }
        function arreglo() {
            const r = [];
            let separador = false;
            for (;;) {
                const c = limpio();
                if (c === null) throw errorJson('Unterminated array', pos);
                if (c === ']') { if (separador) r.push(undefined); return r; }
                if (c === ',' || c === ';') { r.push(undefined); separador = true; continue; }
                pos--;
                r.push(valor());
                const d = limpio();
                if (d === ']') return r;
                if (d !== ',' && d !== ';') throw errorJson('Unterminated array', pos);
                separador = true;
            }
        }
        function valor() {
            const c = limpio();
            if (c === null) throw errorJson('End of input', pos);
            if (c === '{') return objeto();
            if (c === '[') return arreglo();
            if (c === '"' || c === "'") return cadena(c);
            pos--;
            return literal();
        }
        return valor();
    }
    /** new JSONObject(texto) */
    function jsonObjeto(texto) {
        const v = jsonValor(texto);
        if (!(v instanceof Map)) throw new Error('JSON: el contenido no es un objeto');
        return v;
    }

    function citarJson(s) {
        let r = '"';
        for (const c of s) {
            if (c === '"' || c === '\\' || c === '/') r += '\\' + c;
            else if (c === '\t') r += '\\t'; else if (c === '\b') r += '\\b'; else if (c === '\n') r += '\\n';
            else if (c === '\r') r += '\\r'; else if (c === '\f') r += '\\f';
            else if (c <= '\x1F' || c === ' ' || c === ' ') r += '\\u' + pad(c.charCodeAt(0).toString(16), 4);
            else r += c;
        }
        return r + '"';
    }
    // JSONObject.toString / JSONArray.toString (solo se usa si el paquete trae un objeto donde se espera texto).
    function aTextoJson(v) {
        if (v === undefined || v === NULO) return 'null';
        if (typeof v === 'string') return citarJson(v);
        if (typeof v === 'boolean') return String(v);
        if (v instanceof NumJ) {
            if (v.k !== 'double') return v.v.toString();
            if (Object.is(v.v, -0)) return '-0';
            return Number.isInteger(v.v) && Math.abs(v.v) < 9.2e18 ? BigInt(v.v).toString() : dobleJava(v.v);
        }
        if (Array.isArray(v)) return '[' + v.map(aTextoJson).join(',') + ']';
        return '{' + [...v].map(([k, x]) => citarJson(k) + ':' + aTextoJson(x)).join(',') + '}';
    }
    // JSON.toString(value) de Android: null → null.
    function textoDe(v) {
        if (v === undefined) return null;
        if (typeof v === 'string') return v;
        if (v === NULO) return 'null';
        if (typeof v === 'boolean') return String(v);
        if (v instanceof NumJ) return v.k === 'double' ? dobleJava(v.v) : v.v.toString();
        return aTextoJson(v);
    }
    function esNuloJ(o, k) { const v = o.get(k); return v === undefined || v === NULO; }
    // Paquete.texto (privada): '' si falta o es null; si no, optString con trim de Kotlin.
    function textoJ(o, k) { if (esNuloJ(o, k)) return ''; const t = textoDe(o.get(k)); return trimKt(t === null ? '' : t); }
    function optIntJ(o, k, def) {
        const v = o.get(k);
        if (v instanceof NumJ) {
            if (v.k === 'int') return v.v;
            if (v.k === 'long') return Number(BigInt.asIntN(32, v.v));
            return dobleAInt(v.v);
        }
        if (typeof v === 'string') { const d = parseDoubleJava(v); return d === null ? def : dobleAInt(d); }
        return def;
    }
    function dobleAInt(d) { if (Number.isNaN(d)) return 0; if (d >= 2147483647) return 2147483647; if (d <= -2147483648) return -2147483648; return Math.trunc(d) || 0; }
    function optDoubleJ(o, k, def) {
        const v = o.get(k);
        if (v instanceof NumJ) return Number(v.v);
        if (typeof v === 'string') { const d = parseDoubleJava(v); return d === null ? def : d; }
        return def;
    }
    function optBooleanJ(o, k) {
        const v = o.get(k);
        if (typeof v === 'boolean') return v;
        if (typeof v === 'string') { const l = v.toLowerCase(); if (l === 'true') return true; }
        return false;
    }
    function arrJ(o, k) { const v = o.get(k); return Array.isArray(v) ? v : null; }
    function objetosJ(a) { return a ? a.filter(x => x instanceof Map) : []; }
    function textosJ(a) {
        if (!a) return [];
        return a.map(x => { const t = textoDe(x); return trimKt(t === null ? '' : t); }).filter(t => t !== '');
    }

    // ---------------------------------------------------------------- Paquete.kt

    const FORMATO = 1;

    // Paquete.catalogo (privada)
    function catalogoDeObjeto(o) {
        const estados = objetosJ(arrJ(o, 'estados')).map(e => ({ nombre: textoJ(e, 'nombre'), puedePedir: optBooleanJ(e, 'puedePedir'), llevaProceso: optBooleanJ(e, 'llevaProceso'),
            obligatorios: textosJ(arrJ(e, 'obligatorios')).filter(k => Object.prototype.hasOwnProperty.call(CAMPOS_OBLIGATORIOS, k)) }))
            .filter(e => e.nombre !== '');
        const variables = objetosJ(arrJ(o, 'variables')).map(v => variable(textoJ(v, 'nombre'), optDoubleJ(v, 'peso', 0), textosJ(arrJ(v, 'buenas')), textosJ(arrJ(v, 'malas')), optBooleanJ(v, 'eliminatoria')))
            .filter(v => v.nombre !== '' && v.peso > 0);
        const listaFormatos = k => objetosJ(arrJ(o, k)).map(f => ({ producto: textoJ(f, 'producto'), formato: textoJ(f, 'formato') })).filter(f => f.producto !== '');
        const formatos = listaFormatos('formatos');
        let umbral = optDoubleJ(o, 'umbral', 0.8);
        if (!(!Number.isNaN(umbral) && umbral > 0 && umbral <= 1)) umbral = 0.8;
        return {
            estados,
            procesos: textosJ(arrJ(o, 'procesos')),
            municipios: textosJ(arrJ(o, 'municipios')),
            tiposNegocio: textosJ(arrJ(o, 'tiposNegocio')),
            variables: variables.length ? variables : VARIABLES_INICIALES,
            umbral,
            formatos: formatos.length ? formatos : FORMATOS_INICIALES,
            competencia: listaFormatos('competencia'),
        };
    }

    /** Paquete.leer(texto) → { formato, organizacion, comercial, fecha, semana, catalogo, clientes, rutas, ids: [[provisional, id]], org, codigoComercial } */
    function leerPaquete(texto) {
        let t = String(texto);
        if (t.startsWith('﻿')) t = t.slice(1);
        const o = jsonObjeto(trimKt(t));
        const formato = optIntJ(o, 'formato', 0);
        if (!(formato >= 1 && formato <= FORMATO)) throw new Error('Este archivo no es un paquete de la herramienta (o es de una versión más nueva).');
        const clientes = [];
        for (const c of objetosJ(arrJ(o, 'clientes'))) {
            const id = textoJ(c, 'id');
            if (id === '') continue;
            const [contacto, telefono] = separarContacto(textoJ(c, 'contacto'));
            clientes.push(nuevoLocal({
                codigo: id, nombre: textoJ(c, 'nombre'), tipo: textoJ(c, 'tipo'), contacto, telefono,
                municipio: textoJ(c, 'municipio'), direccion: textoJ(c, 'direccion'), latitud: textoJ(c, 'lat'), longitud: textoJ(c, 'lon'),
                estado: textoJ(c, 'estado'), proceso: textoJ(c, 'proceso'), observaciones: textoJ(c, 'observaciones'),
                vendedor: textoJ(c, 'vendedor'), equipos: textoJ(c, 'equipos'), nombreFiscal: textoJ(c, 'nombreFiscal'),
                listoInspeccion: optBooleanJ(c, 'listoInspeccion'), vipEstado: textoJ(c, 'vip').toUpperCase(), vipMotivo: textoJ(c, 'vipMotivo'),
                vipTitular: textoJ(c, 'vipTitular'), vipCi: textoJ(c, 'vipCI'), vipCorreo: textoJ(c, 'vipCorreo'),
                rutaVentas: textoJ(c, 'ruta'), diaVentas: textoJ(c, 'dia'), ordenVentas: textoJ(c, 'orden'), ultimaVisita: textoJ(c, 'ultimaVisita'),
                deHerramienta: true,
            }));
        }
        const rutas = [];
        for (const r of objetosJ(arrJ(o, 'rutas'))) {
            const f = fechaValida(textoJ(r, 'fecha'));
            if (f === null) continue;
            rutas.push({
                rutaId: textoJ(r, 'id'), tipoRuta: textoJ(r, 'tipo'), fecha: f, orden: optIntJ(r, 'orden', 0),
                codigo: textoJ(r, 'cliente'), nombre: textoJ(r, 'nombre'), tipoVisita: textoJ(r, 'visita'), motivo: textoJ(r, 'motivo'),
            });
        }
        const ids = objetosJ(arrJ(o, 'ids')).map(x => [textoJ(x, 'provisional'), textoJ(x, 'id')]).filter(p => p[0] !== '' && p[1] !== '');
        return {
            formato, organizacion: textoJ(o, 'organizacion'), comercial: textoJ(o, 'comercial'), fecha: textoJ(o, 'fecha'),
            semana: textoJ(o, 'semana'), catalogo: catalogoDeObjeto(o), clientes, rutas, ids, org: textoJ(o, 'org'),
            codigoComercial: textoJ(o, 'codigoComercial'),
            liga: o.get('liga') instanceof Map ? aTextoJson(o.get('liga')) : '',
        };
    }
    /**
     * Liga de clientes del último paquete (Liga.leer), o null si no trae. La calcula la herramienta (Mod_Metricas.MtLigaJson):
     * aquí solo se le pone el nombre del cliente. id: el del cliente en el teléfono (null si ya no está).
     */
    function ligaDe(e) {
        const t = ajuste(e, A.LIGA);
        if (esBlanco(t)) return null;
        const g = JSON.parse(t);
        const filas = xs => (xs || []).map(x => {
            const l = localPorCodigo(e, x.id);
            return Object.assign({}, x, { codigo: x.id, id: l ? l.id : null, nombre: l ? l.nombre : '' });
        });
        return { desde: g.desde, hasta: g.hasta, semanas: g.semanas || [], toneles: filas(g.toneles), general: filas(g.general), fichas: fichasDe(g.fichas) };
    }
    /** Fichas de desempeño de los clientes (Fichas.leer, r165): vienen calculadas en la liga; null si el paquete es anterior. */
    function fichasDe(o) {
        if (!o || !(o.clientes || []).length) return null;
        const series = x => ['sTon', 'sPet', 'sPor', 'sTot'].map(k => (x || {})[k] || []);
        return { semanas: o.semanas || [], dias: o.dias || [], objetivo: o.objetivo === undefined ? 2 : o.objetivo, mediana: series(o.mediana),
            clientes: new Map(o.clientes.map(c => [c.id, { datos: c, largo: c.largo || [], series: series(c), texto: c.texto || null }])) };
    }
    /** Fichas.Cliente.debeTener: { n, hasta } con los toneles que debe tener el cliente según el último paquete, o null */
    function debeTener(e, codigo) {
        const g = ligaDe(e), c = g && g.fichas && g.fichas.clientes.get(codigo);
        if (!c) return null;
        const d = c.datos, n = d.piso ? Number(d.piso) : d.comprados ? Number(d.comprados) - Number(d.devueltos || 0) : -1;
        return n >= 0 ? { n, hasta: g.hasta } : null;
    }
    /** Fichas.textoViejo: más de 14 días desde los datos (hasta: dd/mm/aaaa; hoy: aaaa-mm-dd) */
    function textoViejo(hasta, hoy) { return hasta.length === 10 && sumarDias(hasta.slice(6) + '-' + hasta.slice(3, 5) + '-' + hasta.slice(0, 2), 14) < hoy; }
    /** Fichas.aMedias */
    function fichaAMedias(f, c, serie, j) { return serie === 0 ? c.largo.includes(j) : (f.dias[j] === undefined ? 7 : f.dias[j]) < 7; }
    /** Fichas.escala: [tope, paso] */
    function escalaFicha(max) {
        if (max <= 0) return [1, 0.5];
        const p = Math.pow(10, Math.floor(Math.log10(max / 4))), paso = [1, 2, 5, 10].find(x => max / 4 <= x * p + 1e-9) * p;
        return [Math.ceil(max / paso - 1e-9) * paso, paso];
    }
    /** ¿Consume 2 toneles al día o más? (bloque de arriba de la liga general) */
    function ligaArriba(x) { return Number(x.toneles.replace(',', '.')) >= 2; }
    /** Paquete.catalogoDeJson (null si vacío) */
    function catalogoDeJson(texto) { return esBlanco(texto || '') ? null : catalogoDeObjeto(jsonObjeto(texto)); }
    /** Paquete.catalogoAJson (mismas claves; el texto no tiene por qué ser igual al de Android: solo se guarda aquí). */
    function catalogoAJson(c) {
        return JSON.stringify({
            estados: c.estados, procesos: c.procesos, municipios: c.municipios, tiposNegocio: c.tiposNegocio, umbral: c.umbral,
            variables: c.variables, formatos: c.formatos, competencia: c.competencia,
        });
    }

    // ---------------------------------------------------------------- Reporte.kt

    const COLUMNAS = [
        'Fila', 'Fecha', 'Comercial', 'IDRuta', 'ID_Cliente', 'Nombre', 'TipoVisita', 'Clase', 'Hecha', 'Motivo',
        'Estado', 'Proceso', 'Observaciones', 'Puntuacion', 'Pasa', 'Llenos', 'Vacios', 'Producto', 'Formato', 'Precio',
        'Variable', 'Senal', 'Tipo de Negocio', 'Contacto', 'Municipio', 'Direccion', 'lat', 'lon',
        'PresionCO2', 'Equipos', 'NombreFiscal', 'ListoInspeccion', 'Creado', 'VIP', 'VIPTitular', 'VIPCI', 'VIPCorreo', 'Lotes', 'Competencia', 'CajasCerveza',
    ];

    const RE_SALTO_CAMPO = new RegExp('[' + S_JAVA + ']*[\\r\\n]+[' + S_JAVA + ']*', 'g');
    /** Reporte.campo: sin saltos de línea y entre comillas si lleva ';' o comillas. */
    function campo(s) {
        const t = trimKt(String(s).replace(RE_SALTO_CAMPO, ' '));
        return t.includes(';') || t.includes('"') ? '"' + t.split('"').join('""') + '"' : t;
    }
    function filaCsv(valores) { return COLUMNAS.map(c => campo(valores[c] === undefined ? '' : valores[c])).join(';') + '\n'; }

    // Reporte.vip (privada)
    function columnasVip(l, conVip) {
        const v = !conVip ? '' : l.vipApp === '1' ? 'Sí' : l.vipApp === '0' ? 'No' : l.vipEstado !== '' ? 'Sí' : '';
        return v === 'Sí' ? { VIP: v, VIPTitular: l.vipTitular, VIPCI: l.vipCi, VIPCorreo: l.vipCorreo } : { VIP: v };
    }

    /** Reporte.reporte(comercial, visitas, clientes, nombres, catalogo, conVip). nombres: Map código → nombre. */
    function reporte(comercial, visitas, clientes, nombres, catalogo, conVip) {
        if (conVip === undefined) conVip = true;
        const nm = aMapa(nombres);
        let out = COLUMNAS.join(';') + '\n';
        for (const l of clientes) {
            out += filaCsv(Object.assign({
                Fila: 'CLIENTE', Comercial: comercial, ID_Cliente: l.codigo, Nombre: l.nombre, Estado: l.estado, Proceso: l.proceso,
                Observaciones: l.observaciones, 'Tipo de Negocio': l.tipo, Contacto: contactoCompleto(l), Municipio: l.municipio,
                Direccion: l.direccion, lat: l.latitud.split(',').join('.'), lon: l.longitud.split(',').join('.'),
                Equipos: l.deHerramienta ? l.equiposApp : siBlanco(l.equiposApp, l.equipos),
                NombreFiscal: l.nombreFiscal,
                ListoInspeccion: l.listoApp === '1' ? 'Sí' : l.listoApp === '0' ? 'No' : '',
                Creado: l.fechaCreacion > 0 ? fechaTexto(msAFecha(l.fechaCreacion)) : '',
            }, columnasVip(l, conVip)));
        }
        for (const v of visitas) {
            const base = { Fecha: fechaTexto(v.fecha), Comercial: comercial, IDRuta: v.rutaId, ID_Cliente: v.codigo, Nombre: nm.has(v.codigo) ? nm.get(v.codigo) : '' };
            out += filaCsv(Object.assign({}, base, {
                Fila: 'VISITA', TipoVisita: v.tipoVisita, Clase: v.clase, Hecha: v.hecha ? 'Sí' : 'No', Motivo: v.motivoNo,
                Estado: v.estado, Proceso: v.proceso, Observaciones: v.observaciones,
                Puntuacion: v.puntuacion === null || v.puntuacion === undefined ? '' : formatoJava(v.puntuacion, 2),
                Pasa: v.pasa === true ? 'Sí' : v.pasa === false ? 'No' : '',
                Llenos: v.llenos, Vacios: v.vacios, PresionCO2: (v.co2 || []).join('/'), Lotes: (v.lotes || []).join('/'), CajasCerveza: v.cajas || '',
            }));
            if (!v.hecha) continue;
            const precios = aMapa(v.precios);
            for (const f of catalogo.formatos) {
                const p = trimKt(precios.has(claveFormato(f)) ? precios.get(claveFormato(f)) : '').split(',').join('.');
                if (p !== '') out += filaCsv(Object.assign({}, base, { Fila: 'PRECIO', Producto: f.producto, Formato: f.formato, Precio: p }));
            }
            // Precios de formatos que ya no están en el catálogo.
            for (const [k, p] of precios) {
                if (catalogo.formatos.some(f => claveFormato(f) === k) || esBlanco(p)) continue;
                const i = k.indexOf('|');
                out += filaCsv(Object.assign({}, base, {
                    Fila: 'PRECIO', Producto: i < 0 ? k : k.slice(0, i), Formato: i < 0 ? '' : k.slice(i + 1), Precio: trimKt(p).split(',').join('.'),
                }));
            }
            for (const [k, p] of v.competencia || []) {
                const i = k.indexOf('|');
                out += filaCsv(Object.assign({}, base, { Fila: 'PRECIO', Producto: k.slice(0, i), Formato: k.slice(i + 1), Precio: p, Competencia: 'Sí' }));
            }
            for (const [variable, marcadas] of aMapa(v.senales)) {
                const def = catalogo.variables.find(x => x.nombre === variable);
                for (const s of marcadas) {
                    const signo = def && def.malas.includes(s) ? '-' : '+';
                    out += filaCsv(Object.assign({}, base, { Fila: 'SENAL', Variable: variable, Senal: signo + ' ' + s }));
                }
            }
        }
        return out;
    }

    /** Reporte.especiales(comercial, lista, nuevos): nuevos = locales del teléfono (en el orden de db.locales()). */
    function especialesCsv(comercial, lista, nuevos) {
        const codigos = new Set(lista.map(e => e.codigo));
        let out = reporte(comercial, [], nuevos.filter(l => !l.deHerramienta && codigos.has(l.codigo)), new Map(), catalogoInicial(), false);
        for (const e of lista) {
            out += filaCsv({ Fila: 'ESPECIAL', Fecha: fechaTexto(e.fecha), Comercial: comercial, ID_Cliente: e.codigo, Nombre: e.nombre, Motivo: e.motivo });
        }
        return out;
    }

    /** Reporte.nombreArchivo(prefijo, comercial, fecha) */
    function nombreArchivo(pref, comercial, fecha) {
        let c = sinMarcas(trimKt(comercial)).toUpperCase().replace(/[^A-Z0-9]/gu, '_');
        if (c === '') c = 'COMERCIAL';
        return pref + '_' + c + '_' + fecha + '.csv';
    }

    // ---------------------------------------------------------------- Db.kt sobre el estado en memoria

    const A = {
        COMERCIAL: 'comercial', ORGANIZACION: 'organizacion', ORG: 'org', CODIGO_COMERCIAL: 'codigo_comercial',
        SEMANA: 'semana', FECHA_PAQUETE: 'fecha_paquete', CATALOGO: 'catalogo', LIGA: 'liga', FILTRO_FAVORITOS: 'filtro_favoritos', PROV_MAX: 'prov_max:',
    };
    const ESTADOS = ['1_INSTALADO', '1.5_LISTO PARA INSTALAR', '2_CONTRATADO EN ESPERA', '3_EN PROCESO', '3.5_REVISITA',
        '4_SEGUNDA FASE', '5_EQUIPO RETIRADO', '6_NO INTERESADO', '7_NO_CUMPLE', '8_NO_VISITADO', '9_BAJA'];
    const PROCESOS = ['Documentos', 'Abogado', 'Firma Cliente', 'Firma Dueño', 'Completado'];
    // Columnas que escribe Db.valores (no: id, fechas, favorito).
    const VALORES = Object.keys(LOCAL_VACIO).filter(k => !['id', 'fechaCreacion', 'fechaModificacion', 'favorito'].includes(k));

    function clonar(e) { return JSON.parse(JSON.stringify(e)); }
    function nuevoId(e, tabla) { e.sec[tabla] = (e.sec[tabla] || 0) + 1; return e.sec[tabla]; }
    function ajuste(e, k) { const v = e.ajustes[k]; return v === undefined ? '' : v; }
    function aplicarValores(dest, l) { for (const k of VALORES) dest[k] = l[k]; }
    function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

    /** Db.onCreate: base vacía con las opciones iniciales. */
    function estadoInicial() {
        const e = { locales: [], visitas: [], especiales: [], rutas: [], recordatorios: [], opciones: [], ajustes: {}, sec: {} };
        ESTADOS.forEach((v, i) => e.opciones.push({ id: nuevoId(e, 'opciones'), campo: 'estado', valor: v, orden: i }));
        PROCESOS.forEach((v, i) => e.opciones.push({ id: nuevoId(e, 'opciones'), campo: 'proceso', valor: v, orden: i }));
        return e;
    }

    /** Db.locales(): ORDER BY fecha_creacion DESC, id DESC */
    function locales(e) { return e.locales.slice().sort((a, b) => cmp(b.fechaCreacion, a.fechaCreacion) || cmp(b.id, a.id)); }
    /** Db.localPorCodigo (COLLATE NOCASE) */
    function localPorCodigo(e, codigo) { return e.locales.find(l => igualNocase(l.codigo, codigo)) || null; }
    /** Db.codigoUsadoPor: nombre del local que ya usa ese ID, o null */
    function codigoUsadoPor(e, codigo, exceptoId) { const l = e.locales.find(x => igualNocase(x.codigo, codigo) && x.id !== exceptoId); return l ? l.nombre : null; }
    /** Db.cambiadosApp(): cambiado_app = 1 ORDER BY fecha_creacion, id */
    function cambiadosApp(e) { return e.locales.filter(l => l.cambiadoApp).sort((a, b) => cmp(a.fechaCreacion, b.fechaCreacion) || cmp(a.id, b.id)); }
    /** Db.opciones(campo): valores ORDER BY orden, id */
    function opciones(e, campoOp) { return e.opciones.filter(o => o.campo === campoOp).sort((a, b) => cmp(a.orden, b.orden) || cmp(a.id, b.id)).map(o => o.valor); }
    /** Db.cargarCatalogo(): catálogo del último paquete o el inicial. */
    function catalogoDe(e) { try { return catalogoDeJson(ajuste(e, A.CATALOGO)) || catalogoInicial(); } catch (x) { return catalogoInicial(); } }

    /** Db.guardar(l): inserta (id 0) o actualiza; devuelve { estado, id }. */
    function guardarLocal(estado, l, ahora) {
        const e = clonar(estado);
        if (!l.id) {
            if (localPorCodigo(e, l.codigo)) throw new Error('UNIQUE: ya existe el código ' + l.codigo);
            const n = nuevoLocal({});
            aplicarValores(n, l);
            n.id = nuevoId(e, 'locales');
            n.fechaCreacion = l.fechaCreacion > 0 ? l.fechaCreacion : ahora;
            n.fechaModificacion = ahora;
            e.locales.push(n);
            return { estado: e, id: n.id };
        }
        const d = e.locales.find(x => x.id === l.id);
        if (d) {
            if (e.locales.some(x => x.id !== l.id && igualNocase(x.codigo, l.codigo))) throw new Error('UNIQUE: ya existe el código ' + l.codigo);
            aplicarValores(d, l);
            d.fechaModificacion = ahora;
        }
        return { estado: e, id: l.id };
    }
    /** Db.borrar(id): también sus recordatorios. */
    function borrarLocal(estado, id) {
        const e = clonar(estado);
        const l = e.locales.find(x => x.id === id);
        if (l) e.recordatorios = e.recordatorios.filter(r => r.codigo !== l.codigo);
        e.locales = e.locales.filter(x => x.id !== id);
        return e;
    }
    /** Db.ponerFavorito */
    function ponerFavorito(estado, id, si) { const e = clonar(estado); const l = e.locales.find(x => x.id === id); if (l) l.favorito = !!si; return e; }

    /** Db.prefijoProvisional: "HAB-C01-" o "G" */
    function prefijoProvisional(e) {
        const limpio = t => [...t.toUpperCase()].filter(c => c.length === 1 && /[\p{L}\p{Nd}]/u.test(c)).join('');
        const o = limpio(ajuste(e, A.ORG)), c = limpio(ajuste(e, A.CODIGO_COMERCIAL));
        return o !== '' && c !== '' ? o + '-' + c + '-' : 'G';
    }
    /** Db.codigoProvisional(n, prefijo): HAB-C01-007 o G7 */
    function codigoProvisional(n, pref) { return pref === 'G' ? 'G' + n : pref + String(n).padStart(3, '0'); }
    /** Db.siguienteNumeroProvisional: mayor usado (o prov_max) + 1 */
    function siguienteNumeroProvisional(e, pref) {
        if (pref === undefined) pref = prefijoProvisional(e);
        let max = toIntOrNullKt(ajuste(e, A.PROV_MAX + pref));
        if (max === null) max = 0;
        for (const l of e.locales) {
            const cod = l.codigo.toUpperCase();
            if (!cod.startsWith(pref)) continue;
            const n = toIntOrNullKt(cod.slice(pref.length));
            if (n !== null && n > max) max = n;
        }
        return max + 1;
    }
    /** Db.siguienteCodigo */
    function siguienteCodigo(e) { const p = prefijoProvisional(e); return codigoProvisional(siguienteNumeroProvisional(e, p), p); }

    /** Db.marcarEnviados(ids): lo escrito pasa a vigente (equipos, casilla, VIP). */
    function marcarEnviados(estado, ids) {
        const e = clonar(estado);
        for (const id of ids) {
            const l = e.locales.find(x => x.id === id);
            if (!l) continue;
            l.cambiadoApp = false;
            if (l.equiposApp !== '') l.equipos = l.equiposApp;
            l.equiposApp = '';
            if (l.listoApp === '1') l.listoInspeccion = true; else if (l.listoApp === '0') l.listoInspeccion = false;
            l.listoApp = '';
            if (l.vipApp !== '') { const n = vipTrasEnvio(l); l.vipEstado = n.vipEstado; l.vipMotivo = n.vipMotivo; l.vipApp = n.vipApp; }
        }
        return e;
    }
    /** Db.marcarVisitasEnviadas */
    function marcarVisitasEnviadas(estado, ids) { const e = clonar(estado); const s = new Set(ids); e.visitas.forEach(v => { if (s.has(v.id)) v.enviada = true; }); return e; }
    /** Db.marcarEspecialesEnviadas */
    function marcarEspecialesEnviadas(estado, ids) { const e = clonar(estado); const s = new Set(ids); e.especiales.forEach(v => { if (s.has(v.id)) v.enviada = true; }); return e; }

    /** EnviosScreen.DialogoPaquete: lo que se muestra antes de cargar y lo que se quita por defecto. */
    function resumenPaquete(e, p) {
        const ls = locales(e);
        const enPaquete = new Set(p.clientes.map(c => c.codigo.toUpperCase()));
        const renombrados = new Set(p.ids.map(x => x[0].toUpperCase()));
        const hay = new Set(ls.map(l => l.codigo.toUpperCase()));
        const existentes = new Set(hay);
        p.ids.filter(x => hay.has(x[0].toUpperCase())).forEach(x => existentes.add(x[1].toUpperCase()));
        const ausentes = ls.filter(l => l.deHerramienta && !enPaquete.has(l.codigo.toUpperCase()) && !renombrados.has(l.codigo.toUpperCase()));
        const propios = ls.filter(l => !l.deHerramienta && !renombrados.has(l.codigo.toUpperCase()) && !enPaquete.has(l.codigo.toUpperCase()));
        const nuevos = p.clientes.filter(c => !existentes.has(c.codigo.toUpperCase())).length;
        const comercial = ajuste(e, A.COMERCIAL);
        return {
            nuevos, actualizan: p.clientes.length - nuevos,
            cambianId: ls.filter(l => renombrados.has(l.codigo.toUpperCase())).length,
            conCambios: ls.filter(l => l.cambiadoApp && l.deHerramienta && enPaquete.has(l.codigo.toUpperCase())).length,
            ausentes: ausentes.map(l => l.codigo), propios: propios.map(l => l.codigo),
            distinto: !esBlanco(comercial) && !esBlanco(p.comercial) && !igualSinMayus(comercial, p.comercial),
        };
    }

    /** Db.aplicarPaquete(p, quitar) → { estado, resumen: { nuevos, actualizados, conservados, quitados, renombrados, rutas } } */
    function aplicarPaquete(estado, p, quitar, ahora) {
        const e = clonar(estado);
        const q = new Set(quitar || []);
        let nuevos = 0, actualizados = 0, conservados = 0, renombrados = 0;
        const delPaquete = new Set(p.clientes.map(c => c.codigo.toUpperCase()));
        const pre = prefijoProvisional(e);
        let maxPaquete = null;
        for (const [prov] of p.ids) {
            const u = prov.toUpperCase();
            if (!u.startsWith(pre)) continue;
            const n = toIntOrNullKt(u.slice(pre.length));
            if (n !== null && (maxPaquete === null || n > maxPaquete)) maxPaquete = n;
        }
        if (maxPaquete === null) maxPaquete = 0;
        const guardado = toIntOrNullKt(ajuste(e, A.PROV_MAX + pre));
        if (maxPaquete > (guardado === null ? 0 : guardado)) e.ajustes[A.PROV_MAX + pre] = String(maxPaquete);
        for (const [provisional, oficial] of p.ids) {
            const ya = e.locales.some(l => igualNocase(l.codigo, oficial));
            if (ya || !delPaquete.has(oficial.toUpperCase())) continue;
            const ls = e.locales.filter(l => igualNocase(l.codigo, provisional));
            ls.forEach(l => { l.codigo = oficial; });
            if (ls.length > 0) renombrados++;
            // visitas, especiales y recordatorios no tienen COLLATE NOCASE: igualdad exacta.
            for (const t of ['visitas', 'especiales', 'recordatorios']) e[t].forEach(x => { if (x.codigo === provisional) x.codigo = oficial; });
        }
        for (const n of p.clientes) {
            const viejo = e.locales.find(l => igualNocase(l.codigo, n.codigo));
            const l = clienteTrasPaquete(n, viejo);
            if (!viejo) {
                const x = nuevoLocal({});
                aplicarValores(x, l);
                x.id = nuevoId(e, 'locales');
                x.fechaCreacion = ahora;
                x.fechaModificacion = ahora;
                e.locales.push(x);
                nuevos++;
            } else if (viejo.cambiadoApp) {
                aplicarValores(viejo, l);
                conservados++;
            } else {
                aplicarValores(viejo, l);
                viejo.fechaModificacion = ahora;
                actualizados++;
            }
        }
        for (const c of q) e.locales = e.locales.filter(l => !igualNocase(l.codigo, c));
        const reemplazar = (campoOp, valores) => {
            e.opciones = e.opciones.filter(o => o.campo !== campoOp);
            valores.forEach((v, i) => e.opciones.push({ id: nuevoId(e, 'opciones'), campo: campoOp, valor: v, orden: i }));
        };
        if (p.catalogo.estados.length) reemplazar('estado', p.catalogo.estados.map(x => x.nombre));
        if (p.catalogo.procesos.length) reemplazar('proceso', p.catalogo.procesos);
        e.rutas = p.rutas.map(r => Object.assign({ id: nuevoId(e, 'rutas') }, r));
        if (!esBlanco(p.comercial)) e.ajustes[A.COMERCIAL] = p.comercial;
        e.ajustes[A.ORGANIZACION] = p.organizacion;
        e.ajustes[A.ORG] = p.org;
        e.ajustes[A.CODIGO_COMERCIAL] = p.codigoComercial;
        e.ajustes[A.SEMANA] = p.semana;
        e.ajustes[A.FECHA_PAQUETE] = p.fecha;
        e.ajustes[A.CATALOGO] = catalogoAJson(p.catalogo);
        e.ajustes[A.LIGA] = p.liga;   // un paquete sin liga la borra: no se enseñan datos viejos
        return { estado: e, resumen: { nuevos, actualizados, conservados, quitados: q.size, renombrados, rutas: p.rutas.length } };
    }

    /** Db.rutas(): ORDER BY fecha, ruta_id, orden */
    function rutas(e) { return e.rutas.slice().sort((a, b) => cmp(a.fecha, b.fecha) || cmp(a.rutaId, b.rutaId) || cmp(a.orden, b.orden)); }

    /** Db.visitas(soloSinEnviar, desde): ORDER BY fecha, creada, id */
    function visitas(e, opc) {
        const o = opc || {};
        return e.visitas.filter(v => fechaValida(v.fecha) !== null && (!o.soloSinEnviar || !v.enviada) && (!o.desde || v.fecha >= o.desde))
            .sort((a, b) => cmp(a.fecha, b.fecha) || cmp(a.creada, b.creada) || cmp(a.id, b.id));
    }
    /** Db.visita(fecha, codigo, rutaId): la última registrada o null */
    function visitaDe(e, fecha, codigo, rutaId) {
        const vs = e.visitas.filter(v => v.fecha === fecha && v.codigo === codigo && v.rutaId === rutaId).sort((a, b) => b.id - a.id);
        return vs.length ? vs[0] : null;
    }
    /** Db.ultimosPrecios(codigo): pares [clave, precio] de la última visita con precios */
    function ultimosPrecios(e, codigo) {
        const vs = e.visitas.filter(v => v.codigo === codigo && v.precios.length > 0).sort((a, b) => cmp(b.fecha, a.fecha) || cmp(b.id, a.id));
        return vs.length ? vs[0].precios : [];
    }
    /** Lo que queda de una visita tras guardarla y leerla de SQLite (Db.guardarVisita + Cursor.aVisita). */
    function normalizarVisita(v) {
        const co2 = lineas((v.co2 || []).map(trimKt).filter(x => x !== '').join('\n')).map(trimKt).filter(x => x !== '');
        const senales = new Map();
        const ls = lineas([...aMapa(v.senales)].flatMap(([k, s]) => [...s].map(x => k + '\t' + x)).join('\n')).filter(x => x.includes('\t'));
        for (const x of ls) {
            const i = x.indexOf('\t'), k = x.slice(0, i), s = x.slice(i + 1);
            if (!senales.has(k)) senales.set(k, []);
            if (!senales.get(k).includes(s)) senales.get(k).push(s);
        }
        const precios = new Map();
        const lp = lineas([...aMapa(v.precios)].filter(([, p]) => !esBlanco(p)).map(([k, p]) => k + '\t' + p).join('\n')).filter(x => x.includes('\t'));
        for (const x of lp) { const i = x.indexOf('\t'); precios.set(x.slice(0, i), x.slice(i + 1)); }
        return Object.assign(nuevaVisita({}), v, { co2, senales: [...senales], precios: [...precios] });
    }
    /** Db.guardarVisita(v): inserta (id 0, creada = ahora) o actualiza; devuelve { estado, id }. */
    function guardarVisita(estado, v, ahora) {
        const e = clonar(estado);
        const n = normalizarVisita(v);
        if (!v.id) {
            n.id = nuevoId(e, 'visitas');
            n.creada = ahora;
            e.visitas.push(n);
        } else {
            const i = e.visitas.findIndex(x => x.id === v.id);
            if (i >= 0) { n.creada = e.visitas[i].creada; e.visitas[i] = n; }
        }
        return { estado: e, id: n.id };
    }
    /** Db.borrarVisita */
    function borrarVisita(estado, id) { const e = clonar(estado); e.visitas = e.visitas.filter(v => v.id !== id); return e; }

    /** Db.especiales(desde, hasta): ORDER BY fecha, id */
    function especiales(e, desde, hasta) {
        return e.especiales.filter(x => fechaValida(x.fecha) !== null && x.fecha >= desde && x.fecha <= hasta).sort((a, b) => cmp(a.fecha, b.fecha) || cmp(a.id, b.id));
    }
    /** Db.guardarEspecial */
    function guardarEspecial(estado, esp) {
        const e = clonar(estado);
        const n = { id: esp.id || 0, fecha: esp.fecha, codigo: esp.codigo, nombre: esp.nombre || '', motivo: esp.motivo || '', enviada: !!esp.enviada };
        if (!n.id) { n.id = nuevoId(e, 'especiales'); e.especiales.push(n); }
        else { const i = e.especiales.findIndex(x => x.id === n.id); if (i >= 0) e.especiales[i] = n; }
        return { estado: e, id: n.id };
    }
    /** Db.borrarEspecial */
    function borrarEspecial(estado, id) { const e = clonar(estado); e.especiales = e.especiales.filter(x => x.id !== id); return e; }

    /** Db.recordatorios(codigo): activos primero, luego hechos; por creado, id (UPPER de SQLite). */
    function recordatoriosDe(e, codigo) {
        return e.recordatorios.filter(r => upperSql(r.codigo) === upperSql(codigo))
            .sort((a, b) => cmp(a.hecho > 0 ? 1 : 0, b.hecho > 0 ? 1 : 0) || cmp(a.creado, b.creado) || cmp(a.id, b.id));
    }
    /** Db.activosPorCodigo(): Map UPPER(codigo) → nº sin hacer */
    function activosPorCodigo(e) {
        const m = new Map();
        e.recordatorios.filter(r => r.hecho === 0).forEach(r => { const k = upperSql(r.codigo); m.set(k, (m.get(k) || 0) + 1); });
        return m;
    }
    /** Db.guardarRecordatorio (texto vacío: no hace nada) */
    function guardarRecordatorio(estado, codigo, texto, ahora) {
        const t = trimKt(texto);
        if (t === '') return estado;
        const e = clonar(estado);
        e.recordatorios.push({ id: nuevoId(e, 'recordatorios'), codigo, texto: t, creado: ahora, hecho: 0 });
        return e;
    }
    /** Db.marcarRecordatorio */
    function marcarRecordatorio(estado, id, hecho, ahora) { const e = clonar(estado); const r = e.recordatorios.find(x => x.id === id); if (r) r.hecho = hecho ? ahora : 0; return e; }
    /** Db.borrarRecordatorio */
    function borrarRecordatorio(estado, id) { const e = clonar(estado); e.recordatorios = e.recordatorios.filter(x => x.id !== id); return e; }

    // ---------------------------------------------------------------- Envíos (EnviosScreen / EspecialesScreen)

    /**
     * Archivo del reporte. modo: 'normal' (visitas sin enviar + clientes cambiados), 'reenviar' (visitas desde hoy − 7,
     * sin clientes) o 'completo' (todo; no marca ni pregunta). Devuelve { nombre, texto, listo, preguntar, visitaIds, clienteIds }.
     * Tras «Sí, se envió»: confirmarEnvio(estado, envio).
     */
    function envioReporte(e, modo, hoy) {
        const comercial = ajuste(e, A.COMERCIAL);
        const ls = locales(e);
        const vs = modo === 'completo' ? visitas(e) : modo === 'reenviar' ? visitas(e, { desde: sumarDias(hoy, -7) }) : visitas(e, { soloSinEnviar: true });
        const cs = modo === 'completo' ? ls : modo === 'reenviar' ? [] : cambiadosApp(e);
        let nombre = nombreArchivo('reporte', comercial, hoy);
        if (modo === 'completo') nombre = nombre.replace(/\.csv$/, '') + '_completo.csv';
        const nombres = new Map(ls.map(l => [l.codigo, l.nombre]));
        return {
            nombre,
            texto: reporte(comercial, vs, cs, nombres, catalogoDe(e)),
            listo: !esBlanco(comercial) && (vs.length > 0 || cs.length > 0),
            preguntar: modo !== 'completo',
            visitaIds: modo === 'completo' ? [] : vs.map(v => v.id),
            clienteIds: modo === 'completo' ? [] : cs.map(l => l.id),
            nVisitas: vs.length, nClientes: cs.length,
        };
    }
    /** «Sí, se envió» del reporte: marcarVisitasEnviadas + marcarEnviados. */
    function confirmarEnvio(estado, envio) { return marcarEnviados(marcarVisitasEnviadas(estado, envio.visitaIds), envio.clienteIds); }
    /** Envío de especiales de la semana de [lunesIso] (lunes a viernes, enviadas o no). Tras «Sí»: marcarEspecialesEnviadas(estado, ids). */
    function envioEspeciales(e, lunesIso) {
        const comercial = ajuste(e, A.COMERCIAL);
        const semana = especiales(e, lunesIso, sumarDias(lunesIso, 4));
        return {
            nombre: nombreArchivo('visitas_especiales', comercial, lunesIso),
            texto: especialesCsv(comercial, semana, locales(e)),
            ids: semana.map(x => x.id),
            yaEnviadas: semana.filter(x => x.enviada).length,
        };
    }

    // ---------------------------------------------------------------- Pantallas: reglas que deciden lo que se guarda

    /** VisitaScreen: clase de la visita (la guardada o la del cliente). */
    function claseVisita(local, anterior, cat) { return anterior && !esBlanco(anterior.clase) ? anterior.clase : clase(local, cat); }
    /** VisitaScreen: seguimiento (prospección sin checklist, regla del 01/12/2026). */
    function esSeguimiento(claseV, local, anterior) {
        if (claseV !== CLASE_PROSPECCION) return false;
        if (anterior && anterior.hecha) return anterior.puntuacion === null || anterior.puntuacion === undefined;
        const f = franja(local.estado);
        return f >= 1 && f <= 3;
    }
    /** Modelo.OtroPrecio.aMedias; otro = { producto, formato, precio } */
    function otroAMedias(o) { return esBlanco(o.producto) !== esBlanco(o.precio) || (esBlanco(o.producto) && !esBlanco(o.formato)); }
    /** Modelo.competenciaLimpia: pares [clave, precio] de la lista y los escritos a mano → pares sin vacíos */
    function competenciaLimpia(lista, otros) {
        const t = s => trimKt(s.replace(/[|\s]+/g, ' '));
        const r = new Map();
        for (const [k, p] of [...lista, ...otros.filter(o => !esBlanco(o.producto)).map(o => [t(o.producto) + '|' + t(o.formato), o.precio])]) {
            const v = trimKt(p).split(',').join('.');
            if (v !== '') r.set(k, v);
        }
        return [...r];
    }
    /** Modelo.lotesLimpios: pares [lote, cantidad] escritos → 'LOTE=cantidad' */
    function lotesLimpios(escritos) {
        const r = new Map();
        for (const [lote, cant] of escritos) {
            let l = String(lote).toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (/^[0-9]{5}$/.test(l)) l = 'L' + l;
            if (l === '') continue;
            const antes = r.get(l) || '';
            r.set(l, antes === '' || cant === '' ? antes + cant : String(Number(antes) + Number(cant)));
        }
        return [...r].map(([l, c]) => l + '=' + c);
    }
    /** Modelo.avisoLotes: texto si los lotes no cuadran con los llenos, o null */
    function avisoLotes(lotes, llenos) {
        const n = Number(trimKt(llenos)) || 0;
        const suma = lotes.reduce((s, x) => s + (Number(x.slice(x.indexOf('=') + 1)) || 0), 0);
        if (!lotes.length) return n > 0 ? 'Hay ' + n + ' toneles llenos y ningún lote apuntado.' : null;
        return suma !== n ? 'Los lotes suman ' + suma + ' toneles y hay ' + n + ' llenos.' : null;
    }
    /** Modelo.avisoToneles: texto si llenos + vacíos no son los que debe tener, o null */
    function avisoToneles(debe, llenos, vacios) {
        if (debe === null || debe === undefined || (esBlanco(llenos) && esBlanco(vacios))) return null;
        const hay = (Number(trimKt(llenos)) || 0) + (Number(trimKt(vacios)) || 0);
        if (hay === debe) return null;
        return 'Llenos y vacíos suman ' + hay + ' y debe tener ' + debe + ' (' + (hay < debe ? debe - hay + ' de menos' : hay - debe + ' de más') + ').';
    }
    /**
     * VisitaScreen.guardar. d = { local, anterior, fecha, rutaId, tipoVisita, cat, estados, procesos, hecha, motivoNo, marcadas,
     * precios, competencia, otros, llenos, vacios, debe, co2, lotes, lotesVistos, cajas, obs, estado, estadoTocado, proceso }.
     * Devuelve { error }, { avisoLotes } (los toneles o los lotes no cuadran: volver a llamar con lotesVistos para guardar así) o { visita, local } (local = null si no se hizo: el cliente no cambia). Guardar la visita no marca el
     * cliente como cambiado.
     */
    function visitaAGuardar(d) {
        const cat = d.cat;
        const cl = claseVisita(d.local, d.anterior, cat);
        const seg = esSeguimiento(cl, d.local, d.anterior);
        const marcadas = aMapa(d.marcadas);
        const puntos = total(cat.variables, marcadas);
        const pasaV = pasa(cat.variables, marcadas, cat.umbral);
        // 21/12/2026: modo 'visitado' | 'cerrado' | 'nofue' (sin modo, el de antes con hecha)
        const modo = d.modo || (d.hecha ? 'visitado' : MOTIVOS_CERRADO.includes(d.motivoNo) ? 'cerrado' : 'nofue');
        if (modo !== 'visitado') {
            const motivos = modo === 'cerrado' ? MOTIVOS_CERRADO : MOTIVOS_NO_FUE;
            if (!motivos.includes(d.motivoNo)) return { error: modo === 'cerrado' ? 'Elige cómo estaba cerrado' : 'Elige por qué no pudiste ir' };
        }
        if (modo === 'cerrado') {
            const o = trimKt(d.obs);
            const est = estadoCerrado(d.motivoNo, d.local.estado, d.estados);
            const obsC = d.motivoNo === CERRADO_DEFINITIVO && !o.toLowerCase().includes(CERRADO_DEFINITIVO.toLowerCase())
                ? CERRADO_DEFINITIVO + (esBlanco(o) ? '' : ': ' + o) : o;
            const visita = nuevaVisita({
                id: d.anterior ? d.anterior.id : 0, fecha: d.fecha, rutaId: d.rutaId, codigo: d.local.codigo, tipoVisita: d.tipoVisita,
                clase: cl, hecha: true, motivoNo: d.motivoNo, estado: est, proceso: '', observaciones: obsC, enviada: false,
            });
            const local = Object.assign({}, d.local, {
                estado: siBlanco(est, d.local.estado), proceso: esBlanco(est) ? d.local.proceso : '',
                observaciones: siBlanco(obsC, d.local.observaciones), ultimaVisita: fechaTexto(d.fecha),
            });
            return { visita, local };
        }
        d = Object.assign({}, d, { hecha: modo === 'visitado' });
        const prosp = cl === CLASE_PROSPECCION && !seg;
        const estadoFinal = prosp && !d.estadoTocado ? estadoPropuesto(pasaV, d.estados) : d.estado;
        const est = d.hecha ? estadoFinal : '';
        if (d.hecha && cl === CLASE_PROSPECCION && esBlanco(est)) return { error: 'Elige el estado del cliente' };
        if (d.hecha && prosp && prefijo(est) === '3' && !pasaV) return { error: 'Con esta puntuación no puede pasar a en proceso' };
        const pro = d.hecha && !esBlanco(est) && permiteProceso(cat, est) ? siBlanco(d.proceso, d.procesos.length ? d.procesos[0] : '') : '';
        if (d.hecha && esperaSinProceso(est, d.local.estado, d.proceso)) return { error: AVISO_ESPERA };
        const ventas = d.hecha && cl === CLASE_VENTAS;
        if (ventas && (d.otros || []).some(otroAMedias)) return { error: 'Completa la marca y el precio de la competencia, o quita esa línea' };
        if (ventas && !d.lotesVistos) {
            const a = [avisoToneles(d.debe, d.llenos, d.vacios), avisoLotes(lotesLimpios(d.lotes || []), d.llenos)].filter(Boolean).join('\n');
            if (a) return { avisoLotes: a };
        }
        const obs = trimKt(d.obs);
        const visita = nuevaVisita({
            id: d.anterior ? d.anterior.id : 0, fecha: d.fecha, rutaId: d.rutaId, codigo: d.local.codigo, tipoVisita: d.tipoVisita,
            clase: cl, hecha: d.hecha, motivoNo: d.hecha ? '' : d.motivoNo, estado: est, proceso: pro, observaciones: obs,
            puntuacion: d.hecha && prosp ? puntos : null, pasa: d.hecha && prosp ? pasaV : null,
            llenos: ventas ? trimKt(d.llenos) : '', vacios: ventas ? trimKt(d.vacios) : '',
            co2: ventas ? (d.co2 || []).map(x => trimKt(x).split(',').join('.')).filter(x => x !== '') : [],
            competencia: ventas ? competenciaLimpia(d.competencia || [], d.otros || []) : [],
            lotes: ventas ? lotesLimpios(d.lotes || []) : [],
            cajas: d.hecha && cl === CLASE_PROSPECCION ? d.cajas || '' : '',
            senales: d.hecha && prosp ? [...marcadas].filter(([, s]) => [...s].length > 0).map(([k, s]) => [k, [...s]]) : [],
            precios: ventas ? [...aMapa(d.precios)].filter(([, p]) => !esBlanco(p)) : [],
            enviada: false,
        });
        const local = d.hecha ? Object.assign({}, d.local, {
            estado: siBlanco(est, d.local.estado),
            proceso: !esBlanco(est) ? pro : d.local.proceso,
            observaciones: siBlanco(obs, d.local.observaciones),
            ultimaVisita: fechaTexto(d.fecha),
        }) : null;
        return { visita, local };
    }

    /** FormScreen: lo que muestra la ficha al abrirla (lo pendiente o lo del maestro; VIP y casilla como '1'/'0'). */
    function fichaOriginal(delBd) {
        return Object.assign({}, delBd, {
            equiposApp: siBlanco(delBd.equiposApp, delBd.equipos), listoApp: listo(delBd) ? '1' : '0', vipApp: vipActivo(delBd) ? '1' : '0',
        });
    }
    /** FormScreen.validarCoordenadas: mensaje o null */
    function validarCoordenadas(lat, lon) {
        if (lat === '' && lon === '') return null;
        if (lat === '' || lon === '') return 'Completa latitud y longitud';
        const la = parseDoubleJava(lat);
        if (la === null) return 'La latitud no es un número válido';
        const lo = parseDoubleJava(lon);
        if (lo === null) return 'La longitud no es un número válido';
        if (!(la >= -90 && la <= 90)) return 'La latitud debe estar entre -90 y 90';
        if (!(lo >= -180 && lo <= 180)) return 'La longitud debe estar entre -180 y 180';
        return null;
    }
    /** FormScreen: otros locales con el mismo nombre (Importar.clave). */
    function repetidos(e, l, original) {
        const k = clave(l.nombre);
        return k === '' ? [] : e.locales.filter(x => x.id !== original.id && clave(x.nombre) === k);
    }
    /**
     * FormScreen.guardar. d = { estado (base), l (lo editado), delBd, original, cat, estados, prosp ({ puntos, pasa, marcadas } o null),
     * aunqueRepetido, hoy }. Devuelve { error } / { avisoRepetido: true } / { local, visita } (visita = prospección del cliente nuevo o null).
     */
    function fichaAGuardar(d) {
        const l = d.l, delBd = d.delBd, original = d.original, cat = d.cat;
        const editando = original.id !== 0;
        const codigo = trimKt(l.codigo).toUpperCase();
        const lat = trimKt(l.latitud).split(',').join('.');
        const lon = trimKt(l.longitud).split(',').join('.');
        let error = null;
        if (codigo.length < 2) error = 'Escribe el ID';
        else { const u = codigoUsadoPor(d.estado, codigo, l.id); if (u !== null) error = 'El ID ' + codigo + ' ya lo tiene «' + u + '»'; }
        if (cat.estados.length && permiteProceso(cat, l.estado) && esBlanco(l.proceso)) return { error: 'El estado ' + l.estado + ' lleva paso de contratación: elige el Proceso' };
        if (esperaSinProceso(l.estado, original.estado, l.proceso)) return { error: AVISO_ESPERA };
        const falta = faltan(l, cat);
        if (error || esBlanco(l.nombre) || validarCoordenadas(lat, lon) || falta.length) {
            return { error: falta.length ? 'Faltan: ' + falta.map(k => CAMPOS_OBLIGATORIOS[k]).join(', ') : 'Revisa los campos marcados en rojo', faltan: falta, errorCodigo: error, errorNombre: esBlanco(l.nombre) ? 'Escribe el nombre del local' : null, errorUbicacion: validarCoordenadas(lat, lon) };
        }
        const vipOn = l.vipApp === '1';
        const vipIgual = vipOn === vipActivo(delBd) &&
            (!vipOn || (trimKt(l.vipTitular) === delBd.vipTitular && trimKt(l.vipCi) === delBd.vipCi && trimKt(l.vipCorreo) === delBd.vipCorreo));
        const vipApp = vipIgual ? delBd.vipApp : vipOn ? '1' : delBd.vipEstado === '' ? '' : '0';
        if (vipApp === '1') { const ev = vipError(l.vipTitular, l.vipCi, l.vipCorreo, l.telefono); if (ev) return { error: 'VIP: ' + ev }; }
        const estadosNuevo = d.prosp ? estadosProspeccion(d.prosp.pasa, d.estados) : d.estados.filter(x => prefijo(x) !== '3');
        if (!editando && !esBlanco(l.estado) && !estadosNuevo.includes(l.estado)) {
            return { error: d.prosp ? l.estado + ' no es posible con la puntuación de la prospección: elige otro estado' : 'Para poner ' + l.estado + ' haz primero la prospección (en Estado)' };
        }
        const cambioNombre = !editando || clave(l.nombre) !== clave(original.nombre);
        if (repetidos(d.estado, l, original).length && cambioNombre && !d.aunqueRepetido) return { avisoRepetido: true };
        const g = Object.assign({}, l, {
            codigo, nombre: trimKt(l.nombre), tipo: trimKt(l.tipo), contacto: trimKt(l.contacto), telefono: trimKt(l.telefono),
            municipio: trimKt(l.municipio), direccion: trimKt(l.direccion), latitud: lat, longitud: lon,
            proceso: permiteProceso(cat, l.estado) ? l.proceso : '', observaciones: trimKt(l.observaciones), cambiadoApp: true,
            equiposApp: equiposAGuardar(l.equiposApp, original.equipos), nombreFiscal: trimKt(l.nombreFiscal),
            listoApp: (l.listoApp === '1') === original.listoInspeccion ? '' : l.listoApp,
            vipTitular: trimKt(l.vipTitular), vipCi: trimKt(l.vipCi), vipCorreo: trimKt(l.vipCorreo), vipApp,
            ultimaVisita: !editando && d.prosp ? fechaTexto(d.hoy) : l.ultimaVisita,
        });
        const visita = !editando && d.prosp ? nuevaVisita({
            fecha: d.hoy, codigo, tipoVisita: 'Fuera de ruta', clase: CLASE_PROSPECCION, hecha: true, estado: g.estado, proceso: g.proceso,
            observaciones: g.observaciones, puntuacion: d.prosp.puntos, pasa: d.prosp.pasa, cajas: d.prosp.cajas || '',
            senales: [...aMapa(d.prosp.marcadas)].filter(([, s]) => [...s].length > 0).map(([k, s]) => [k, [...s]]),
        }) : null;
        return { local: g, visita };
    }

    return {
        // texto y números como Kotlin/Java
        ligaDe, ligaArriba, debeTener, avisoToneles, fichaAMedias, textoViejo, escalaFicha, trimKt, esBlanco, toIntOrNullKt, parseDoubleJava, dobleJava, formatoJava, utf8, igualSinMayus, igualNocase,
        // fechas
        hoyIso, msAFecha, fechaTexto, sumarDias, diaSemana, lunes, nombreDia, lunesEspeciales, fechaValida, DIAS,
        // catálogo y puntuación
        FORMATOS_INICIALES, VARIABLES_INICIALES, RECORDATORIOS_AUTO, ESTADOS, PROCESOS, catalogoInicial, prefijo, puedePedir,
        llevaProceso, CAMPOS_OBLIGATORIOS, obligatorios, faltan, estadosProspeccion, estadosComercial, estadoPropuesto, procesoCompletado, esperaSinProceso, AVISO_ESPERA,
        MOTIVOS_CERRADO, CERRADO_DEFINITIVO, MOTIVOS_NO_FUE, estadoCerrado, claveFormato, textoFormato, nota, total, eliminada, pasa,
        // modelo
        CLASE_VENTAS, CLASE_PROSPECCION, nuevoLocal, nuevaVisita, listo, coincide, contactoCompleto, esVentas, clase, permiteProceso,
        vipActivo, vipBloqueado, vipTexto, vipError, conVipDelTelefono, vipTrasEnvio, recordatoriosAuto, equiposAGuardar, franja,
        estadoDelPaquete, clienteTrasPaquete, separarContacto, clave,
        // paquete y reporte
        FORMATO, leerPaquete, catalogoDeJson, catalogoAJson, COLUMNAS, campo, reporte, especialesCsv, nombreArchivo,
        // base en memoria
        A, estadoInicial, locales, localPorCodigo, codigoUsadoPor, cambiadosApp, opciones, catalogoDe, guardarLocal, borrarLocal,
        ponerFavorito, prefijoProvisional, codigoProvisional, siguienteNumeroProvisional, siguienteCodigo, marcarEnviados,
        marcarVisitasEnviadas, marcarEspecialesEnviadas, resumenPaquete, aplicarPaquete, rutas, visitas, visitaDe, ultimosPrecios,
        normalizarVisita, guardarVisita, borrarVisita, especiales, guardarEspecial, borrarEspecial, recordatoriosDe, activosPorCodigo,
        guardarRecordatorio, marcarRecordatorio, borrarRecordatorio,
        // envíos
        envioReporte, confirmarEnvio, envioEspeciales,
        // pantallas
        claseVisita, esSeguimiento, visitaAGuardar, fichaOriginal, validarCoordenadas, repetidos, fichaAGuardar,
    };
});

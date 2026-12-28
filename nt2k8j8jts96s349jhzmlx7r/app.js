'use strict';
/* Locales web: pantallas (equivalen a RutaScreen, ListaScreen, FormScreen, VisitaScreen, EspecialesScreen, EnviosScreen,
 * Recordatorios y MapaScreen de la APK). Toda la regla vive en logica.js; aquí solo se pinta y se guarda. */
const VERSION = 'w9';
const Lg = window.Logica, D = window.Datos;
let E = null; // estado vigente (Logica); cada cambio pasa por mut()

// ---------------------------------------------------------------- utilidades

const $ = s => document.querySelector(s);
const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ahora = () => Date.now();
const hoy = () => Lg.hoyIso();
const fmt2 = x => Number(x).toFixed(2).replace('.', ',');
const ddmm = iso => Lg.fechaTexto(iso).slice(0, 5);
const mayus1 = s => s.charAt(0).toUpperCase() + s.slice(1);
const dosPuntos = (a, b) => [a, b].filter(x => !Lg.esBlanco(x)).join(': ');
const unir = (xs, sep) => xs.filter(x => x !== '' && x !== null && x !== undefined && !Lg.esBlanco(String(x))).join(sep);
const FMT_FH = ms => { const d = new Date(ms); const p = n => String(n).padStart(2, '0'); return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };

async function mut(fn) { E = await D.guardar(fn(E)); return E; }
const cat = () => Lg.catalogoDe(E);
const estadosOp = () => Lg.opciones(E, 'estado');
const procesosOp = () => Lg.opciones(E, 'proceso');
const comercial = () => E.ajustes[Lg.A.COMERCIAL] || '';
const localDe = codigo => Lg.localPorCodigo(E, codigo);

let tAviso = 0;
function aviso(t) { const a = $('#aviso'); a.textContent = t; a.classList.add('ver'); clearTimeout(tAviso); tAviso = setTimeout(() => a.classList.remove('ver'), 3500); }
function modal(html) { $('#caja').innerHTML = html; $('#modal').classList.add('ver'); }
function cerrarModal() { $('#modal').classList.remove('ver'); $('#caja').innerHTML = ''; }
const dialogo = (titulo, cuerpo, botones, fila) => modal('<h2>' + esc(titulo) + '</h2><div>' + cuerpo + '</div><div class="botones' + (fila ? ' fila-b' : '') + '">' + botones + '</div>');
const btn = (a, txt, extra) => '<button class="texto' + (extra && extra.peligro ? ' peligro' : '') + '" data-a="' + a + '"' + (extra && extra.dis ? ' disabled' : '') + (extra && extra.d ? ' ' + extra.d : '') + '>' + esc(txt) + '</button>';

/** Coordenadas válidas de un local o null. */
function punto(l) {
  const la = l.latitud.replace(',', '.').trim(), lo = l.longitud.replace(',', '.').trim();
  if (la === '' || lo === '' || Lg.validarCoordenadas(la, lo)) return null;
  return [Number(la), Number(lo)];
}
const urlLlegar = p => 'https://maps.apple.com/?daddr=' + p[0] + ',' + p[1];

// Archivos: se generan antes del toque y share() sale directo del gesto (Safari lo exige).
const puedeCompartir = f => !!(navigator.canShare && navigator.canShare({ files: [f] }));
function descargar(f) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const archivoCsv = (nombre, texto) => new File([texto], nombre, { type: 'text/csv' });

// ---------------------------------------------------------------- estado de las pantallas

let cur = {};                 // { bind(clave, valor, el), tras(clave) } de la pantalla activa
let FL = { busqueda: '', clase: null, estado: null, municipio: null, favoritos: false, agrupar: 0, fecha: 'todos' }; // EstadoLista
let diaSel = null;            // Ruta: día elegido
let FF = null;                // Ficha en edición
let VS = null;                // Visita en edición
let ES = null;                // Especiales: { lunes, dia, ... }
let mapaObj = null;
let navCount = 0;
let rutaActual = '';

const PALETA = ['#2E7D32', '#7CB342', '#1565C0', '#EF6C00', '#F9A825', '#6A1B9A', '#C62828', '#6D4C41', '#546E7A', '#00838F', '#AD1457', '#283593'];
const colorEstado = (estado, estados) => { const i = estados.indexOf(estado); return i < 0 ? '#9E9E9E' : PALETA[i % PALETA.length]; };

// ---------------------------------------------------------------- enrutado

function ir(hash) { location.hash = hash; }
function volver(porDefecto) { if (navCount > 0) history.back(); else ir(porDefecto || '#ruta'); }
window.addEventListener('hashchange', () => { navCount++; render(); });

function cabecera(titulo, sub, acciones, atras) {
  return (atras ? '<button class="icono" data-a="atras" aria-label="Volver">←</button>' : '') +
    '<div class="tit"><h1>' + esc(titulo) + '</h1>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>' + (acciones || '');
}
function pestanas(act) {
  const t = [['ruta', '▦', 'Ruta'], ['clientes', '☰', 'Clientes'], ['especiales', '★', 'Especiales'], ['envios', '➤', 'Envíos']];
  return t.map(([h, i, n]) => '<a href="#' + h + '" class="' + (act === h ? 'act' : '') + '"><b>' + i + '</b>' + n + '</a>').join('');
}

function render() {
  const partes = location.hash.slice(1).split('/').map(decodeURIComponent);
  const r = partes[0] || (Lg.rutas(E).length ? 'ruta' : 'clientes');
  const clave = location.hash;
  const main = $('#cuerpo');
  const scroll = clave === rutaActual ? main.scrollTop : 0;
  rutaActual = clave;
  if (mapaObj) { mapaObj.remove(); mapaObj = null; }
  if (r !== 'ficha') FF = null;
  if (r !== 'visita') VS = null;
  cur = {};
  let p;
  try {
    p = r === 'ruta' ? pRuta() : r === 'clientes' ? pClientes() : r === 'especiales' ? pEspeciales() : r === 'envios' ? pEnvios()
      : r === 'ficha' ? pFicha(partes[1]) : r === 'visita' ? pVisita(partes) : r === 'mapa' ? pMapa(partes) : r === 'liga' ? pLiga() : r === 'desempeno' ? pDesempeno(partes[1]) : pRuta();
  } catch (e) { console.error(e); p = { cab: cabecera('Locales'), cuerpo: '<div class="vacio">Algo falló al abrir esta pantalla: ' + esc(e.message) + '</div>', nav: 'ruta' }; }
  $('#cab').innerHTML = p.cab;
  main.innerHTML = p.cuerpo;
  main.className = p.mapa ? 'sin-relleno' : '';
  $('#nav').innerHTML = p.nav ? pestanas(p.nav) : '';
  $('#nav').style.display = p.nav ? '' : 'none';
  main.scrollTop = scroll;
  if (p.despues) p.despues();
}

// ---------------------------------------------------------------- Ruta (RutaScreen)

function resultadoRuta(hechas, v) {
  const m = hechas.filter(x => x.fecha === v.fecha && Lg.igualNocase(x.codigo, v.codigo) && x.rutaId === v.rutaId);
  return m.length ? m[m.length - 1] : null;
}
function pRuta() {
  const h = hoy(), rutas = Lg.rutas(E);
  const locs = new Map(E.locales.map(l => [l.codigo.toUpperCase(), l]));
  const hechas = Lg.visitas(E, { desde: Lg.sumarDias(h, -14) });
  const notas = Lg.activosPorCodigo(E);
  const dias = [...new Set(rutas.map(r => r.fecha))].sort();
  if (!dias.includes(diaSel)) diaSel = dias.includes(h) ? h : (dias.find(d => d > h) || dias[dias.length - 1] || null);
  const semana = E.ajustes[Lg.A.SEMANA] || '';
  const tit = 'Ruta' + (comercial() ? ' · ' + comercial() : '');
  const delDia = rutas.filter(r => r.fecha === diaSel);
  const acc = diaSel && delDia.length ? '<button class="icono" data-a="mapaRuta" aria-label="Ver la ruta en el mapa">Mapa</button>' : '';
  if (!rutas.length) {
    return { cab: cabecera(tit, semana && 'Semana ' + semana), nav: 'ruta',
      cuerpo: '<div class="vacio">Todavía no hay rutas.\nCarga el paquete de la semana que te manda la coordinadora.</div><div style="text-align:center"><button class="lleno" data-a="irEnvios">Ir a Envíos</button></div>' };
  }
  const chips = dias.map(d => '<button class="chip' + (d === diaSel ? ' sel' : '') + '" data-a="dia" data-d="' + d + '">' +
    (d === h ? 'Hoy ' : Lg.nombreDia(d).slice(0, 3) + ' ') + ddmm(d) + ' (' + rutas.filter(r => r.fecha === d).length + ')</button>').join('');
  const nHechas = delDia.filter(v => resultadoRuta(hechas, v)).length;
  const tarjetas = delDia.map(v => {
    const l = locs.get(v.codigo.toUpperCase()), r = resultadoRuta(hechas, v);
    const campana = (notas.get(v.codigo.toUpperCase()) || 0) + (l ? Lg.recordatoriosAuto(l).length : 0);
    const marca = !r ? '<span class="pend">Pendiente</span>' : r.hecha ? '<span class="ok">✓ Visitado</span>' : '<span class="no">✗ No visitado</span>';
    const p = l && punto(l);
    return '<div class="tarjeta pulsable' + (r ? ' hecha' : '') + '" data-a="abrirVisita" data-c="' + esc(v.codigo) + '" data-r="' + esc(v.rutaId) + '" data-f="' + v.fecha + '" data-t="' + esc(v.tipoVisita) + '">' +
      '<div class="fila"><div class="num">' + v.orden + '</div><div class="col">' +
      '<div class="t">' + esc(v.codigo + ' · ' + (l ? l.nombre : v.nombre)) + '</div>' +
      '<div class="s">' + esc(unir([dosPuntos(v.tipoVisita, v.motivo), l ? l.municipio : ''], ' · ')) + '</div>' +
      (l && l.direccion ? '<div class="m">' + esc(l.direccion) + '</div>' : '') +
      '<div>' + marca + (l ? ' <span class="estado">' + esc(l.estado) + '</span>' : '') + (campana > 0 ? ' 🔔 ' + campana : '') + '</div></div>' +
      (p ? '<a class="boton texto" href="' + urlLlegar(p) + '" aria-label="Cómo llegar a ' + esc(l.nombre) + '">Ir</a>' : '<button class="texto" data-a="sinUbic">Ir</button>') +
      '</div></div>';
  }).join('');
  return { cab: cabecera(tit, semana && 'Semana ' + semana, acc), nav: 'ruta',
    cuerpo: '<div class="chips">' + chips + '</div><div><b>' + nHechas + ' de ' + delDia.length + ' visitas registradas</b></div>' +
      '<div class="barra-prog"><i style="width:' + (delDia.length ? Math.round(100 * nHechas / delDia.length) : 0) + '%"></i></div>' + tarjetas };
}

// ---------------------------------------------------------------- Clientes (ListaScreen)

function filtrarClientes(todos, sinEstado) {
  const h = hoy(), c = cat();
  const incluye = l => {
    const d = Lg.msAFecha(l.fechaCreacion);
    return FL.fecha === 'todos' || (FL.fecha === 'hoy' && d === h) || (FL.fecha === 'semana' && d >= Lg.sumarDias(h, -6)) || (FL.fecha === 'mes' && d.slice(0, 7) === h.slice(0, 7));
  };
  return todos.filter(l => incluye(l) && (sinEstado || FL.estado === null || l.estado === FL.estado) && (FL.municipio === null || l.municipio === FL.municipio) &&
    (FL.clase === null || Lg.clase(l, c) === FL.clase) && (!FL.favoritos || l.favorito) && Lg.coincide(l, FL.busqueda));
}
function agrupar(lista, modo, estados) {
  const g = new Map();
  const dia = ms => Lg.msAFecha(ms);
  for (const l of lista) {
    const k = modo === 0 ? l.estado : modo === 1 ? l.municipio : dia(l.fechaCreacion);
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(l);
  }
  const por = (a, b) => a.nombre.toLowerCase() < b.nombre.toLowerCase() ? -1 : 1;
  let arr = [...g];
  if (modo === 0) arr.sort((a, b) => { const i = estados.indexOf(a[0]), j = estados.indexOf(b[0]); return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j); });
  else if (modo === 1) arr.sort((a, b) => a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1);
  else arr.sort((a, b) => a[0] < b[0] ? 1 : -1);
  const h = hoy();
  return arr.map(([k, l]) => {
    if (modo === 2) {
      const pre = k === h ? 'Hoy · ' : k === Lg.sumarDias(h, -1) ? 'Ayer · ' : '';
      return [pre + mayus1(new Date(k + 'T12:00:00').toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })), l];
    }
    return [k === '' ? (modo === 0 ? '(sin estado)' : '(sin municipio)') : k, l.sort(por)];
  });
}
function tarjetaLocal(l, c) {
  const etapa = unir([l.estado, l.proceso], '  •  ');
  const ruta = l.rutaVentas ? 'Ruta ' + l.rutaVentas + (l.diaVentas ? ' · ' + l.diaVentas : '') + (l.ordenVentas ? ' · nº ' + l.ordenVentas : '') : '';
  const pie = unir([Lg.clase(l, c), l.vipEstado.toUpperCase() === 'APROBADO' ? 'VIP' : '', ruta, l.cambiadoApp ? 'sin enviar' : ''], ' · ');
  return '<div class="tarjeta pulsable" data-a="abrirFicha" data-id="' + l.id + '"><div class="fila"><div class="col">' +
    '<div class="t">' + esc(l.codigo + ' · ' + l.nombre) + '</div>' +
    (unir([l.tipo, l.municipio], ' · ') ? '<div class="s">' + esc(unir([l.tipo, l.municipio], ' · ')) + '</div>' : '') +
    (etapa ? '<div class="estado">' + esc(etapa) + '</div>' : '') + '<div class="m">' + esc(pie) + '</div></div>' +
    '<button class="icono" data-a="fav" data-id="' + l.id + '" aria-label="' + (l.favorito ? 'Quitar de favoritos' : 'Marcar favorito') + '" style="color:' + (l.favorito ? 'var(--p)' : '#b9c4c1') + '">★</button></div></div>';
}
function pintarLista() {
  const cont = $('#lista'); if (!cont) return;
  const todos = Lg.locales(E), c = cat(), estados = estadosOp();
  const vis = filtrarClientes(todos);
  if (!vis.length) {
    cont.innerHTML = '<div class="vacio">' + (todos.length ? 'No hay clientes con estos filtros.' : 'Aún no hay clientes.\nCarga el paquete de la herramienta en «Envíos» o toca «Nuevo».') + '</div>';
    return;
  }
  cont.innerHTML = agrupar(vis, FL.agrupar, estados).map(([t, l]) => '<h3 class="estado">' + esc(t) + ' (' + l.length + ')</h3>' + l.map(x => tarjetaLocal(x, c)).join('')).join('');
}
function pClientes() {
  const todos = Lg.locales(E), estados = estadosOp();
  const municipios = [...new Set(todos.map(l => l.municipio).filter(m => m !== ''))].sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);
  const porEstado = new Map();
  filtrarClientes(todos, true).forEach(l => porEstado.set(l.estado, (porEstado.get(l.estado) || 0) + 1));
  const opE = [['*', 'Todos los estados']].concat(estados.map(e => [e, e + ' (' + (porEstado.get(e) || 0) + ')']),
    [...porEstado.keys()].filter(e => !estados.includes(e)).map(e => [e, (e || '(sin estado)') + ' (' + porEstado.get(e) + ')']));
  const sel = (b, op, val) => '<select class="chip' + (b.act ? ' sel' : '') + '" data-b="' + b.k + '" data-re="1" aria-label="' + b.et + '">' +
    op.map(([v, t]) => '<option value="' + esc(v) + '"' + (v === val ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>';
  const ch = (txt, act, a, d) => '<button class="chip' + (act ? ' sel' : '') + '" data-a="' + a + '"' + (d !== undefined ? ' data-v="' + d + '"' : '') + '>' + esc(txt) + '</button>';
  const cuerpo = '<input class="busca" type="search" id="q" data-b="q" placeholder="Buscar por ID, nombre, municipio…" value="' + esc(FL.busqueda) + '" aria-label="Buscar">' +
    '<div class="chips">' + ch('★ Favoritos', FL.favoritos, 'filtroFav') + ch('Todos', FL.clase === null, 'filtroClase', '') +
    ch('Ventas', FL.clase === Lg.CLASE_VENTAS, 'filtroClase', 'Ventas') + ch('Prospección', FL.clase === Lg.CLASE_PROSPECCION, 'filtroClase', 'Prospección') +
    sel({ k: 'estado', et: 'Estado', act: FL.estado !== null }, opE, FL.estado === null ? '*' : FL.estado) +
    sel({ k: 'municipio', et: 'Municipio', act: FL.municipio !== null }, [['*', 'Municipio: todos']].concat(municipios.map(m => [m, m])), FL.municipio === null ? '*' : FL.municipio) +
    sel({ k: 'agrupar', et: 'Agrupar', act: false }, [['0', 'Por estado'], ['1', 'Por municipio'], ['2', 'Por fecha']], String(FL.agrupar)) + '</div>' +
    '<div class="chips">' + [['todos', 'Cualquier fecha'], ['hoy', 'Creados hoy'], ['semana', 'Últimos 7 días'], ['mes', 'Este mes']].map(([v, t]) => ch(t, FL.fecha === v, 'filtroFecha', v)).join('') + '</div>' +
    '<div id="lista"></div><button class="fab" data-a="nuevoCliente">+ Nuevo</button>';
  cur.bind = (k, v) => {
    if (k === 'q') FL.busqueda = v;
    else if (k === 'estado') FL.estado = v === '*' ? null : v;
    else if (k === 'municipio') FL.municipio = v === '*' ? null : v;
    else if (k === 'agrupar') FL.agrupar = Number(v);
  };
  cur.tras = pintarLista;
  return { cab: cabecera('Clientes (' + todos.length + ')', comercial(), '<button data-a="liga">Liga</button><button class="icono" data-a="mapaClientes" aria-label="Ver mapa">Mapa</button>'), cuerpo, nav: 'clientes', despues: pintarLista };
}

// ---------------------------------------------------------------- Liga de clientes (LigaScreen.kt)

const LIGA_CAT = ['Platino', 'Oro', 'Plata', 'Bronce', 'Latón', 'Crítico'];
const LG = { cual: 'toneles', cat: null, y: 0, sel: {}, datos: false };   // datos: pestaña «Datos y gráficas» de la ficha; cat: 0-5, -1 sin medir, null todas; y: dónde iba la lista; sel: semana tocada por gráfica
const nomCat = i => i < 0 ? 'Sin medir' : LIGA_CAT[i];
const pastilla = (i, t) => '<span class="lg lg' + (i < 0 ? 'n' : i) + '">' + esc(t) + '</span>';
function pLiga() {
  const g = Lg.ligaDe(E), gen = LG.cual === 'general';
  const cab = sub => cabecera('Liga de clientes', sub, '', true);
  if (!g) return { cab: cab(comercial()), cuerpo: '<div class="vacio">Todavía no hay liga.\nViene en el paquete de la herramienta: carga uno nuevo en «Envíos».</div>' };
  const todas = gen ? g.general : g.toneles, vis = todas.filter(x => LG.cat === null || x.cat === LG.cat);
  let h = '<div class="seg"><button data-a="ligaCual" data-v="toneles"' + (gen ? '' : ' class="sel"') + '>Toneles</button><button data-a="ligaCual" data-v="general"' + (gen ? ' class="sel"' : '') + '>General</button></div>';
  if (!todas.length) return { cab: cab(comercial()), cuerpo: h + '<div class="vacio">No tienes clientes en esta liga.</div>' };
  h += '<div class="chips">' + [0, 1, 2, 3, 4, 5, -1].map(i => [i, todas.filter(x => x.cat === i).length]).filter(([i, n]) => n || LG.cat === i)
    .map(([i, n]) => '<button class="chip' + (LG.cat === i ? ' sel' : '') + '" data-a="ligaCat" data-v="' + i + '" aria-pressed="' + (LG.cat === i) + '">' + pastilla(i, nomCat(i)) + '&nbsp;' + n + '</button>').join('') + '</div>';
  vis.forEach((x, i) => {
    if (gen && LG.cat === null && i && x.pos && Lg.ligaArriba(vis[i - 1]) && !Lg.ligaArriba(x)) h += '<div class="liga-corte">Menos de 2 toneles al día</div>';
    const ton = x.instalado || x.toneles ? 'toneles al día: ' + (x.toneles || 'sin medir') : 'no instalado';
    const dato = !x.valor ? 'Sin medir' : gen ? x.valor + ' HL al día · ' + ton : x.valor + ' toneles al día';
    h += '<div class="tarjeta' + (g.fichas && g.fichas.clientes.has(x.codigo) ? ' pulsable" data-a="desempeno" data-c="' + esc(x.codigo) : x.id === null ? '' : ' pulsable" data-a="abrirFicha" data-id="' + x.id) + '"><div class="fila"><b class="liga-pos">' + (x.pos || '—') + '</b><div class="col">' +
      '<div class="t">' + esc(x.nombre || x.codigo) + '</div><div class="s">' + esc(dato) + '</div></div>' + pastilla(x.cat, nomCat(x.cat)) + '</div>' +
      (g.semanas.length ? '<div class="liga-sem">' + g.semanas.map((s, j) => '<div><small>' + esc(s) + '</small>' + (x.sem[j] ? pastilla(x.semCat[j], x.sem[j]) : '—') + '</div>').join('') + '</div>' : '') + '</div>';
  });
  h += '<p class="suave liga-nota">' + (gen
    ? 'Todo lo comprado, en hectolitros (HL) al día: toneles, pomos y portafolio. Primero van los que consumen 2 toneles al día o más (Oro como mínimo); el resto llega como mucho a Plata.'
    : 'Consumo de toneles al día. Platino desde 5, Oro desde 2, Plata desde 1,5, Bronce desde 1, Latón desde 0,5; por debajo, Crítico.') +
    ' Sin medir: aún sin dos recogidas de vacíos. Abajo de cada cliente, sus últimas semanas terminadas (día del lunes).' + (g.fichas ? ' Toca un cliente para ver su ficha de desempeño.' : '') + '</p>';
  return { cab: cab(unir([comercial(), 'del ' + g.desde + ' al ' + g.hasta], ' · ')), cuerpo: h, despues: () => { if (LG.y) { $('#cuerpo').scrollTop = LG.y; LG.y = 0; } } };
}

// Ficha de desempeño del cliente (FichaDesempeno.kt): viene calculada en el paquete; aquí solo se pinta.
function pDesempeno(codigo) {
  const g = Lg.ligaDe(E), f = g && g.fichas, c = f && f.clientes.get(codigo), gen = LG.cual === 'general';
  if (!c) return { cab: cabecera('Ficha de desempeño', '', '', true), cuerpo: '<div class="vacio">El último paquete no trae la ficha de este cliente.</div>' };
  const x = (gen ? g.general : g.toneles).find(y => y.codigo === codigo), l = Lg.localPorCodigo(E, codigo), d = c.datos;
  const corta = s => s.length === 10 ? s.slice(0, 6) + s.slice(8) : s;
  const datos = [['Consumo medio', d.medio, 'toneles al día'], ['Consumo actual', d.actual, 'última foto'], ['Comprados', d.comprados, d.devueltos + ' devueltos'], ['Piso real', d.piso, 'toneles'],
    ['Cobertura', d.cobertura, 'días'], ['Último pedido', corta(d.ultimo), d.dias === '' ? 'ninguno' : 'hace ' + d.dias + ' días'], ['PET', d.pet, 'HL'], ['Portafolio', d.por, 'HL'], ['Total', d.total, 'HL con toneles']];
  const cab = cabecera((l && l.nombre) || codigo, codigo + ' · datos hasta el ' + g.hasta, l ? '<button data-a="abrirFicha" data-id="' + l.id + '">Datos</button>' : '', true);
  const seg = !c.texto ? '' : '<div class="seg">' + ['Explicación', 'Datos y gráficas'].map((t, i) => '<button class="' + (LG.datos === !!i ? 'sel' : '') + '" data-a="desPestana" data-v="' + i + '">' + t + '</button>').join('') + '</div>';
  if (c.texto && !LG.datos) return { cab, cuerpo: seg + (Lg.textoViejo(g.hasta, hoy()) ? '<p>La explicación es de los datos hasta el ' + esc(g.hasta) + ' y ya no está al día. Carga el paquete nuevo en Envíos.</p>'
    : '<div class="tarjeta explica"><h2 class="ex-' + esc(c.texto.color) + '">' + esc(c.texto.titular) + '</h2>' + c.texto.bloques.map(t => '<p>' + esc(t) + '</p>').join('') + '</div>') };
  const h = seg + (x ? '<p class="des-liga">' + pastilla(x.cat, nomCat(x.cat)) + ' ' + (x.pos ? x.pos + '.º en tu liga ' + (gen ? 'general' : 'de toneles') + ' · ' + esc(x.valor) + (gen ? ' HL' : ' toneles') + ' al día' : 'Aún sin posición en la liga') + '</p>' : '') +
    '<div class="tarjeta"><div class="des-datos">' + datos.map(([t, v, s]) => '<div><small>' + t + '</small><b>' + esc(v || '—') + '</b><small>' + esc(s) + '</small></div>').join('') + '</div>' +
    (d.primera ? '<p class="suave liga-nota">Primera compra: semana del ' + esc(d.primera) + '</p>' : '') + '</div>' +
    '<p class="suave liga-nota">Azul: este cliente. Gris: mediana de los clientes de la organización. Toca una gráfica para ver el valor de cada semana.</p>' +
    [['Toneles: consumo', 'toneles al día'], ['PET (cerveza y malta)', 'HL al día'], ['Portafolio', 'HL al día'], ['Total comprado', 'HL al día']].map(([t, u], i) => graficaDes(t, u, f, c, i)).join('') +
    '<p class="suave liga-nota">Todo el historial, según el último paquete. Toneles: vacíos recogidos entre los días desde la entrega anterior. Lo demás: lo comprado en la semana entre sus días con datos. Punto vacío: semana con datos a medias.</p>';
  return { cab, cuerpo: h };
}
function graficaDes(titulo, unidad, f, c, serie) {
  const mio = c.series[serie], med = f.mediana[serie], n = f.semanas.length, sel = LG.sel[serie], hay = v => v !== null && v !== undefined;
  const num = (v, dec) => v.toFixed(dec).replace('.', ','), tx = v => hay(v) ? num(v, 2) : '—';
  let ult = mio.length - 1; while (ult >= 0 && !hay(mio[ult])) ult--;
  let h = '<div class="tarjeta"><b>' + titulo + ' (' + unidad + ')</b><div class="suave liga-nota">' + (sel !== undefined ? 'Semana del ' + esc(f.semanas[sel]) + ': ' + tx(mio[sel]) + ' · mediana ' + tx(med[sel])
    : ult < 0 ? 'Sin datos de este cliente' : 'Última: ' + tx(mio[ult]) + ', semana del ' + esc(f.semanas[ult])) + '</div>';
  if (!n) return h + '</div>';
  const W = 340, H = 150, L = 32, R = 10, T = 8, B = 20, [tope, paso] = Lg.escalaFicha(Math.max(0, ...mio.concat(med).filter(hay), serie ? 0 : f.objetivo));
  const X = k => n < 2 ? L + (W - L - R) / 2 : L + (W - L - R) * k / (n - 1), Y = v => T + (H - T - B) * (1 - v / tope);
  const linea = (x1, y1, x2, y2, cl) => '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" class="' + cl + '"/>';
  let s = '';
  for (let i = 0; i <= Math.round(tope / paso); i++) s += linea(L, Y(i * paso), W - R, Y(i * paso), 'eje') + '<text x="' + (L - 5) + '" y="' + (Y(i * paso) + 4) + '" text-anchor="end">' + num(i * paso, paso < 0.1 ? 2 : paso < 1 ? 1 : 0) + '</text>';
  for (let k = 0, cada = Math.max(1, Math.ceil((n - 1) / 4)); k < n; k += cada) s += '<text x="' + Math.min(X(k), W - 15) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(f.semanas[k].slice(0, 5)) + '</text>';
  if (!serie) s += linea(L, Y(f.objetivo), W - R, Y(f.objetivo), 'obj');
  if (sel !== undefined) s += linea(X(sel), T, X(sel), H - B, 'sel');
  // las semanas sin dato cortan la línea, como en el visor
  const trazo = (v, cl) => { let p = ''; v.forEach((y, k) => { if (hay(y)) p += (k && hay(v[k - 1]) ? 'L' : 'M') + X(k) + ' ' + Y(y); }); return '<path d="' + p + '" class="' + cl + '"/>'; };
  s += trazo(med, 'med') + med.map((y, k) => hay(y) ? '<circle cx="' + X(k) + '" cy="' + Y(y) + '" r="1.5" class="pmed"/>' : '').join('') + trazo(mio, 'mio') +
    mio.map((y, k) => hay(y) ? '<circle cx="' + X(k) + '" cy="' + Y(y) + '" r="' + (k === sel ? 5 : 3) + '" class="' + (Lg.fichaAMedias(f, c, serie, k) ? 'phueco' : 'pmio') + '"/>' : '').join('');
  const an = n < 2 ? W - L - R : (W - L - R) / (n - 1);
  f.semanas.forEach((_, k) => { s += '<rect x="' + (X(k) - an / 2) + '" y="0" width="' + an + '" height="' + H + '" fill="transparent" data-a="desPunto" data-s="' + serie + '" data-j="' + k + '"/>'; });
  return h + '<svg class="des-graf" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Gráfica de ' + titulo + ' por semana">' + s + '</svg></div>';
}

// ---------------------------------------------------------------- Recordatorios (Recordatorios.kt)

function recHtml(l, conAnadir, ficha) {
  const notas = Lg.recordatoriosDe(E, l.codigo), auto = Lg.recordatoriosAuto(l);
  const activas = notas.filter(n => n.hecho === 0), hechas = notas.filter(n => n.hecho !== 0);
  let h = auto.map(t => '<div class="fila" style="min-height:32px">🔔 <span>' + esc(t) + '</span></div>').join('');
  h += activas.map(n => '<div class="fila"><label class="casilla" style="flex:1"><input type="checkbox" data-a="recHecho" data-id="' + n.id + '"><span>' + esc(n.texto) + '</span></label>' +
    (ficha ? '<button class="texto peligro" data-a="recBorrar" data-id="' + n.id + '">Borrar</button>' : '') + '</div>').join('');
  if (!auto.length && !activas.length) h += '<div class="suave">Sin recordatorios</div>';
  if (conAnadir) h += '<div class="fila"><label class="campo" style="flex:1">Añadir recordatorio<input type="text" data-rn="1"></label><button class="texto" data-a="recAnadir">+ Añadir</button></div>';
  if (ficha && hechas.length) {
    h += '<button class="texto" data-a="recVerHechos">Hechos (' + hechas.length + ')</button>';
    if (recVerHechos) h += hechas.map(n => '<div class="fila"><label class="casilla" style="flex:1"><input type="checkbox" checked data-a="recDeshacer" data-id="' + n.id + '"><span class="suave">' +
      esc(n.texto) + '  · ' + Lg.fechaTexto(Lg.msAFecha(n.hecho)) + '</span></label><button class="texto peligro" data-a="recBorrar" data-id="' + n.id + '">Borrar</button></div>').join('');
  }
  return h;
}
let recVerHechos = false;
const recCont = (codigo, anadir, ficha) => '<div class="rec-cont" data-cod="' + esc(codigo) + '" data-anadir="' + (anadir ? 1 : 0) + '" data-ficha="' + (ficha ? 1 : 0) + '"></div>';
function pintarRecs() {
  document.querySelectorAll('.rec-cont').forEach(el => {
    const l = localDe(el.dataset.cod);
    const pendiente = el.querySelector('[data-rn]') ? el.querySelector('[data-rn]').value : '';
    if (l) el.innerHTML = recHtml(l, el.dataset.anadir === '1', el.dataset.ficha === '1');
    const rn = el.querySelector('[data-rn]'); if (rn) rn.value = pendiente;
  });
}

// ---------------------------------------------------------------- Lista de checklist de prospección (VisitaScreen.ChecklistProspeccion)

// Visita de prospección (y la del cliente nuevo): cuánta cerveza vende el local
const cajasHtml = S => campoHtml('Cerveza que vende (cajas por semana)', 'ck.cajas', S.cajas || '', { modo: 'numeric', ayuda: 'Cantidad estimada, de todas las marcas. Es opcional.' });

let CK = null; // objeto { marcadas, estado, tocado, proceso } que edita el checklist
function checklistHtml(S, c, estados, procesos) {
  const marc = Object.entries(S.marcadas);
  const puntos = Lg.total(c.variables, marc), elim = Lg.eliminada(c.variables, marc), pasa = Lg.pasa(c.variables, marc, c.umbral);
  const opciones = Lg.estadosProspeccion(pasa, estados), propuesto = Lg.estadoPropuesto(pasa, estados);
  const ef = S.tocado ? S.estado : propuesto;
  let h = '<h2>Checklist de prospección</h2>';
  c.variables.forEach((v, i) => {
    const m = S.marcadas[v.nombre] || [];
    h += '<div class="var"><div class="fila"><b>' + esc(v.nombre) + '</b><span class="peso">peso ' + fmt2(v.peso) + ' · nota ' + fmt2(Lg.nota(v, m)) + '</span></div>';
    v.buenas.map(s => [s, true]).concat(v.malas.map(s => [s, false])).forEach(([s, buena], j) => {
      h += '<label class="casilla ' + (buena ? 'buena' : 'mala') + '"><input type="checkbox" data-a="marca" data-i="' + i + '" data-s="' + esc(s) + '"' + (m.includes(s) ? ' checked' : '') + '><span>' + (buena ? '＋ ' : '－ ') + esc(s) + '</span></label>';
    });
    h += '</div>';
  });
  h += '<div class="tarjeta"><div class="fila"><b style="flex:1">Puntuación</b><span class="punt">' + fmt2(puntos) + '</span></div><div class="barra-prog"><i style="width:' + Math.round(100 * Math.min(1, puntos)) + '%"></i></div>' +
    '<b class="' + (pasa ? 'ok' : 'no') + '">' + (elim ? 'No pasa: ' + esc(elim.nombre.toLowerCase()) + ' (eliminatoria)' : pasa ? 'Pasa (umbral ' + fmt2(c.umbral) + '): puede pasar a en proceso' : 'No pasa (umbral ' + fmt2(c.umbral) + ')') + '</b></div>';
  h += '<h3>Estado del cliente (decides tú)</h3><div class="chips" style="flex-wrap:wrap">' + opciones.map((e, i) => '<button class="chip' + (ef === e ? ' sel' : '') + '" data-a="ckEstado" data-e="' + esc(e) + '">' + esc(e + (e === propuesto ? ' (propuesto)' : '')) + '</button>').join('') + '</div>';
  if (ef !== '' && !opciones.includes(ef)) h += '<div class="error suave">' + esc(ef) + ' ya no es posible con esta puntuación: elige otro.</div>';
  if (ef !== '' && Lg.permiteProceso(c, ef)) h += selectHtml('Proceso', 'ck.proceso', Lg.esBlanco(S.proceso) ? (procesos[0] || '') : S.proceso, procesos);
  return h;
}
function selectHtml(et, b, valor, opciones, extra) {
  const lista = valor !== '' && !opciones.includes(valor) ? [valor].concat(opciones) : opciones;
  return '<label class="campo' + (extra && extra.mal ? ' mal' : '') + '">' + esc(et) + '<select data-b="' + b + '"' + (extra && extra.re ? ' data-re="1"' : '') + (extra && extra.dis ? ' disabled' : '') + '>' +
    lista.map(o => '<option' + (o === valor ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select></label>';
}
function campoHtml(et, b, valor, o) {
  o = o || {};
  const nota = o.error || o.ayuda;
  const ent = o.multi ? '<textarea rows="' + (o.lineas || 2) + '" data-b="' + b + '">' + esc(valor) + '</textarea>'
    : '<input type="' + (o.tipo || 'text') + '"' + (o.modo ? ' inputmode="' + o.modo + '"' : '') + (o.auto ? ' autocapitalize="' + o.auto + '"' : '') + (o.lista ? ' list="' + o.lista + '"' : '') + ' data-b="' + b + '" value="' + esc(valor) + '"' + (o.id ? ' id="' + o.id + '"' : '') + '>';
  return '<label class="campo' + (o.error ? ' mal' : '') + '">' + esc(et) + ent + (nota ? '<div class="ayuda">' + esc(nota) + '</div>' : '') + '</label>';
}

// ---------------------------------------------------------------- Visita (VisitaScreen)

function pVisita(partes) {
  const [, codigo, rutaId, fecha, tipoVisita] = partes;
  const local = localDe(codigo);
  if (!local) { setTimeout(() => volver('#ruta'), 0); return { cab: cabecera('Visita'), cuerpo: '', nav: null }; }
  const c = cat(), estados = estadosOp(), procesos = procesosOp();
  if (!VS || VS.clave !== location.hash) {
    const anterior = Lg.visitaDe(E, fecha, local.codigo, rutaId);
    const clase = Lg.claseVisita(local, anterior, c);
    const seg = Lg.esSeguimiento(clase, local, anterior);
    const enLista = k => (c.competencia || []).some(f => Lg.claveFormato(f) === k);
    VS = {
      clave: location.hash, anterior, clase, seg, local0: local, codigo: local.codigo, rutaId, fecha, tipoVisita: tipoVisita || '',
      modo: !anterior ? 'visitado' : Lg.MOTIVOS_CERRADO.includes(anterior.motivoNo) ? 'cerrado' : anterior.hecha ? 'visitado' : 'nofue',
      motivoNo: anterior ? anterior.motivoNo : '',
      marcadas: anterior ? Object.fromEntries(anterior.senales.map(([k, s]) => [k, s.slice()])) : {},
      precios: anterior ? Object.fromEntries(anterior.precios) : {}, llenos: anterior ? anterior.llenos : '', vacios: anterior ? anterior.vacios : '',
      comp: Object.fromEntries((anterior && anterior.competencia || []).filter(([k]) => enLista(k))),
      otros: (anterior && anterior.competencia || []).filter(([k]) => !enLista(k)).map(([k, p]) => ({ producto: k.slice(0, k.indexOf('|')), formato: k.slice(k.indexOf('|') + 1), precio: p })),
      lotes: anterior && (anterior.lotes || []).length ? anterior.lotes.map(x => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]) : [['', '']],
      co2: anterior && anterior.co2.length ? anterior.co2.slice() : [''], cajas: anterior ? anterior.cajas || '' : '', obs: anterior ? anterior.observaciones : '',
      estado: anterior && anterior.estado !== '' ? anterior.estado : (clase === Lg.CLASE_PROSPECCION && !seg ? '' : local.estado),
      debe: Lg.debeTener(E, local.codigo), tocado: !!anterior, proceso: anterior ? anterior.proceso : local.proceso, avisado: false,
    };
  }
  const V = VS; CK = V;
  const ultimos = new Map(Lg.ultimosPrecios(E, local.codigo));
  const pro = V.clase === Lg.CLASE_PROSPECCION && !V.seg;
  const estadoFinal = pro && !V.tocado ? Lg.estadoPropuesto(Lg.pasa(c.variables, Object.entries(V.marcadas), c.umbral), estados) : V.estado;
  let h = '<div class="suave">' + esc(unir([V.tipoVisita, local.estado, local.municipio], ' · ')) + '</div>';
  h += '<div class="tarjeta" style="margin-top:8px"><b>Recordatorios</b>' + recCont(local.codigo, true, false) + '</div>';
  h += '<div class="seg">' + [['visitado', 'Visitado'], ['cerrado', 'Cerrado'], ['nofue', 'No pude ir']].map(([m, t]) =>
    '<button class="' + (V.modo === m ? 'sel' : '') + '" data-a="modo" data-v="' + m + '">' + t + '</button>').join('') + '</div>';
  const estadoProceso = lista => selectHtml('Estado', 'v.estado', estadoFinal, lista, { re: true }) +
    (estadoFinal !== '' && Lg.permiteProceso(c, estadoFinal) ? selectHtml('Proceso', 'v.proceso', V.proceso === '' ? (procesos[0] || '') : V.proceso, procesos, { re: true }) : '');
  const obs = campoHtml('Observaciones', 'v.obs', V.obs, { multi: true, lineas: 2 });
  if (V.modo !== 'visitado') {
    const cerr = V.modo === 'cerrado';
    h += '<h3>' + (cerr ? '¿Cómo estaba?' : '¿Por qué no pudiste ir?') + '</h3>' +
      (cerr ? '<div class="suave">Cuenta como visita. Cerrado o sin el dueño: revisita (si no estaba visitado). Cerrado definitivamente: no cumple.</div>' : '') +
      '<div class="chips" style="flex-wrap:wrap">' + (cerr ? Lg.MOTIVOS_CERRADO : Lg.MOTIVOS_NO_FUE).map(m => '<button class="chip' + (V.motivoNo === m ? ' sel' : '') + '" data-a="motivo" data-m="' + esc(m) + '">' + esc(m) + '</button>').join('') + '</div>' + obs;
  } else if (V.clase === Lg.CLASE_VENTAS) {
    h += '<h2>Precios en el local</h2><div class="suave">Anota el precio de venta de lo que vende. Lo que no vende, déjalo vacío.</div>';
    c.formatos.forEach((f, i) => {
      const k = Lg.claveFormato(f), u = ultimos.get(k);
      h += campoHtml(Lg.textoFormato(f), 'p.' + i, V.precios[k] || '', { modo: 'decimal', ayuda: u !== undefined && Lg.esBlanco(V.precios[k] || '') ? 'Última vez: ' + u : '' });
    });
    h += '<h2>Precios de la competencia</h2><div class="suave">Lo que vende de otras marcas y a qué precio. Lo que no vende, déjalo vacío.</div>';
    (c.competencia || []).forEach((f, i) => { h += campoHtml(Lg.textoFormato(f), 'cp.' + i, V.comp[Lg.claveFormato(f)] || '', { modo: 'decimal' }); });
    V.otros.forEach((o, i) => {
      h += campoHtml('Marca', 'ot.producto.' + i, o.producto) + '<div class="fila">' + [['formato', 'Formato'], ['precio', 'Precio']].map(([k, t]) =>
        '<div style="flex:1;min-width:0">' + campoHtml(t, 'ot.' + k + '.' + i, o[k], k === 'precio' ? { modo: 'decimal' } : {}) + '</div>').join('') +
        '<button class="icono" data-a="otroQuitar" data-i="' + i + '" aria-label="Quitar ' + esc(o.producto || 'esta línea') + '" style="margin-top:18px">✕</button></div>';
    });
    h += '<button class="texto" data-a="otroMas">+ Otro producto</button>';
    h += '<h2>Toneles en el local</h2><div class="dos">' + campoHtml('Llenos', 'v.llenos', V.llenos, { modo: 'numeric' }) + campoHtml('Vacíos', 'v.vacios', V.vacios, { modo: 'numeric' }) + '</div>';
    if (V.debe) h += '<div>Debe tener ' + V.debe.n + ' en total, llenos y vacíos (datos hasta el ' + esc(V.debe.hasta) + '; lo entregado o recogido después no está contado).</div>' +
      '<div class="error" id="avisoTon" aria-live="polite">' + esc(Lg.avisoToneles(V.debe.n, V.llenos, V.vacios) || '') + '</div>';
    h += '<h2>Lotes de los toneles llenos</h2><div class="suave">El lote viene en la etiqueta del tonel (ej. L26336). Una línea por lote, con cuántos llenos hay.</div>';
    V.lotes.forEach((x, i) => {
      h += '<div class="fila"><div style="flex:2">' + campoHtml('Lote ' + (i + 1), 'lo.' + i, x[0], { auto: 'characters' }) + '</div><div style="flex:1">' + campoHtml('Llenos', 'lc.' + i, x[1], { modo: 'numeric' }) + '</div>' +
        (V.lotes.length > 1 ? '<button class="icono" data-a="loteQuitar" data-i="' + i + '" aria-label="Quitar el lote ' + (i + 1) + '" style="margin-top:18px">✕</button>' : '') + '</div>';
    });
    h += '<button class="texto" data-a="loteMas">+ Otro lote</button>';
    h += '<h2>Presión restante de los balones de CO2</h2><div class="suave">Lo que marca el manómetro de cada balón, en bar (lleno: 80 bar). Es opcional.</div>';
    V.co2.forEach((x, i) => {
      h += '<div class="fila">' + '<div style="flex:1">' + campoHtml('Balón ' + (i + 1) + ' (bar)', 'co.' + i, x, { modo: 'decimal' }) + '</div>' +
        (V.co2.length > 1 ? '<button class="icono" data-a="co2Quitar" data-i="' + i + '" aria-label="Quitar el balón ' + (i + 1) + '" style="margin-top:18px">✕</button>' : '') + '</div>';
    });
    h += '<button class="texto" data-a="co2Mas">+ Otro balón</button>' + estadoProceso(Lg.estadosComercial(estados, local.estado, V.proceso)) + obs;
  } else if (V.seg) {
    h += '<div class="suave">Cliente en proceso: visita de seguimiento, sin checklist. Cambia el estado solo si cambió.</div>' + estadoProceso(Lg.estadosComercial(estados, local.estado, V.proceso)) + cajasHtml(V) + obs;
  } else {
    h += checklistHtml(V, c, estados, procesos) + cajasHtml(V) + obs;
  }
  h += '<button class="lleno ancho" data-a="guardarVisita">Guardar visita</button>';
  if (V.anterior) h += '<button class="texto peligro ancho" data-a="borrarVisita">Borrar esta visita</button>';
  cur.bind = (k, v, el) => {
    if (k === 'v.obs') V.obs = v;
    else if (k === 'ck.cajas') V.cajas = el.value = v.replace(/\D/g, '').slice(0, 5);
    else if (k === 'v.llenos') V.llenos = el.value = v.replace(/\D/g, '');
    else if (k === 'v.vacios') V.vacios = el.value = v.replace(/\D/g, '');
    else if (k === 'v.estado') { V.estado = v; V.tocado = true; }
    else if (k === 'v.proceso' || k === 'ck.proceso') V.proceso = v;
    else if (k.startsWith('p.')) { const f = c.formatos[Number(k.slice(2))]; el.value = v.replace(/[^0-9.,]/g, ''); V.precios[Lg.claveFormato(f)] = el.value; }
    else if (k.startsWith('cp.')) V.comp[Lg.claveFormato(c.competencia[Number(k.slice(3))])] = el.value = v.replace(/[^0-9.,]/g, '');
    else if (k.startsWith('ot.')) { const [, campo, i] = k.split('.'); if (campo === 'precio') el.value = v.replace(/[^0-9.,]/g, ''); V.otros[Number(i)][campo] = el.value; }
    else if (k.startsWith('lo.')) V.lotes[Number(k.slice(3))][0] = v;
    else if (k.startsWith('lc.')) V.lotes[Number(k.slice(3))][1] = el.value = v.replace(/\D/g, '');
    else if (k.startsWith('co.')) { el.value = v.replace(/[^0-9.,]/g, ''); V.co2[Number(k.slice(3))] = el.value; }
    if (V.debe && (k === 'v.llenos' || k === 'v.vacios')) $('#avisoTon').textContent = Lg.avisoToneles(V.debe.n, V.llenos, V.vacios) || '';
  };
  const cab = cabecera(local.nombre, local.codigo + ' · Visita de ' + (V.seg ? 'seguimiento' : V.clase.toLowerCase()) + ' · ' + Lg.fechaTexto(V.fecha), '<button class="icono" data-a="guardarVisita" aria-label="Guardar">✓</button>', true);
  return { cab, cuerpo: h, nav: null, despues: () => {
    pintarRecs();
    const l2 = local;
    if (!V.avisado) {
      V.avisado = true;
      if (!V.anterior && (Lg.recordatoriosAuto(l2).length || (Lg.activosPorCodigo(E).get(l2.codigo.toUpperCase()) || 0) > 0)) {
        dialogo('Recordatorios de ' + l2.nombre, recCont(l2.codigo, false, false), btn('entendido', 'Entendido'));
        pintarRecs();
      }
    }
  } };
}

async function guardarVisita(lotesVistos) {
  const V = VS, local = localDe(V.codigo), c = cat();
  const r = Lg.visitaAGuardar({
    local, anterior: V.anterior, fecha: V.fecha, rutaId: V.rutaId, tipoVisita: V.tipoVisita, cat: c, estados: estadosOp(), procesos: procesosOp(),
    modo: V.modo, motivoNo: V.motivoNo, marcadas: Object.entries(V.marcadas), precios: Object.entries(V.precios), llenos: V.llenos, vacios: V.vacios, debe: V.debe && V.debe.n,
    co2: V.co2, competencia: Object.entries(V.comp), otros: V.otros, lotes: V.lotes, lotesVistos, cajas: V.cajas, obs: V.obs, estado: V.estado, estadoTocado: V.tocado, proceso: V.proceso,
  });
  if (r.error) { aviso(r.error); return; }
  if (r.avisoLotes) { dialogo('Revisa los toneles', '<div class="t" style="white-space:pre-line">' + esc(r.avisoLotes) + '</div>', btn('cerrar', 'Revisar') + btn('guardarSinLotes', 'Guardar así')); return; }
  await mut(e => { let s = Lg.guardarVisita(e, r.visita, ahora()).estado; if (r.local) s = Lg.guardarLocal(s, r.local, ahora()).estado; return s; });
  const falta = r.local ? Lg.faltan(r.local, c) : [];
  aviso(falta.length ? 'Visita guardada. Faltan datos de la ficha: ' + falta.map(k => Lg.CAMPOS_OBLIGATORIOS[k]).join(', ') : 'Visita guardada');
  VS = null; volver('#ruta');
}

// ---------------------------------------------------------------- Ficha (FormScreen)

const PAR_COORD = /^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/;
const HACER_PROSP = '📋 Hacer prospección…', REPETIR_PROSP = '📋 Repetir prospección…';
const dirty = () => JSON.stringify(FF.l) !== JSON.stringify(FF.original);
const describir = o => o.codigo + ' · ' + o.nombre + (unir([o.municipio, o.estado], ', ') ? ' (' + unir([o.municipio, o.estado], ', ') + ')' : '');

function pFicha(id) {
  const c = cat(), estados = estadosOp(), procesos = procesosOp();
  if (!FF || FF.clave !== id) {
    const delBd = id === 'nuevo' ? Lg.nuevoLocal({ codigo: Lg.siguienteCodigo(E) }) : E.locales.find(l => String(l.id) === id);
    if (!delBd) { setTimeout(() => volver('#clientes'), 0); return { cab: cabecera('Cliente'), cuerpo: '', nav: null }; }
    const original = Lg.fichaOriginal(delBd);
    FF = { clave: id, delBd, original, l: Object.assign({}, original), prosp: null, abrirProsp: false, pr: null, errCodigo: null, errNombre: null, errUbic: null };
  }
  const F = FF, l = F.l, editando = F.original.id !== 0;
  if (F.abrirProsp) return pProspeccion();
  const estadosNuevo = F.prosp ? Lg.estadosProspeccion(F.prosp.pasa, estados) : estados.filter(x => Lg.prefijo(x) !== '3');
  const o = F.original;
  // Campos obligatorios del estado: asterisco siempre; rojo tras intentar guardar (F.intento)
  const oblig = Lg.obligatorios(c, l.estado), falta = F.intento ? Lg.faltan(l, c) : [];
  const et = k => Lg.CAMPOS_OBLIGATORIOS[k] + (oblig.includes(k) ? ' *' : '');
  const err = k => falta.includes(k) ? 'Obligatorio en ' + l.estado : null;
  let h = '';
  if (o.deHerramienta) {
    const ruta = o.rutaVentas === '' ? 'Sin ruta de ventas' : 'Ruta ' + o.rutaVentas + (o.diaVentas ? ' · ' + o.diaVentas : '') + (o.ordenVentas ? ' · nº ' + o.ordenVentas : '');
    h += '<div class="suave" style="white-space:pre-line">' + esc(unir(['ID ' + o.codigo + ' (de la herramienta)', Lg.clase(o, c) + ' · ' + ruta,
      unir([o.vendedor ? 'Comercial: ' + o.vendedor : '', o.ultimaVisita ? 'Última visita: ' + o.ultimaVisita : ''], ' · ')], '\n')) + '</div>';
  } else h += campoHtml('ID', 'f.codigo', l.codigo, { error: F.errCodigo, ayuda: 'ID provisional del teléfono. La herramienta le da después su ID oficial.', auto: 'characters' });
  h += campoHtml('Nombre del local', 'f.nombre', l.nombre, { error: F.errNombre }) + campoHtml(et('nombreFiscal'), 'f.nombreFiscal', l.nombreFiscal, { auto: 'words', error: err('nombreFiscal') });
  if (!o.deHerramienta) h += '<div class="suave">Escribe el nombre exactamente igual que en la app web de pedidos: así se enlazan sus pedidos con este cliente.</div>';
  h += '<div id="repetidos" class="error suave"></div>';
  h += c.tiposNegocio.length ? selectHtml(et('tipo'), 'f.tipo', l.tipo, ['', ...c.tiposNegocio], { mal: !!err('tipo') }) : campoHtml(et('tipo'), 'f.tipo', l.tipo, { error: err('tipo') });
  h += campoHtml('Equipos a instalar', 'f.equiposApp', l.equiposApp, { modo: 'numeric', ayuda: 'Para quitarlos escribe 0' });
  h += '<h3>Contacto</h3>' + campoHtml(et('contacto'), 'f.contacto', l.contacto, { auto: 'words', error: err('contacto') }) + campoHtml(et('telefono'), 'f.telefono', l.telefono, { tipo: 'tel', error: err('telefono') });
  h += '<h3>Ubicación</h3><div class="dos"><button data-a="gps" id="bGps">⌖ Mi ubicación</button></div>';
  h += '<div class="dos">' + campoHtml('Latitud', 'f.latitud', l.latitud, { modo: 'decimal', id: 'f-latitud' }) + campoHtml('Longitud', 'f.longitud', l.longitud, { modo: 'decimal', id: 'f-longitud' }) + '</div>';
  h += '<div class="suave' + (F.errUbic ? ' error' : '') + '" id="errUbic">' + esc(F.errUbic || 'Puedes pegar «latitud, longitud» de Google Maps en Latitud') + '</div>';
  h += campoHtml(et('direccion'), 'f.direccion', l.direccion, { multi: true, lineas: 2, error: err('direccion') });
  h += '<label class="campo' + (err('municipio') ? ' mal' : '') + '">' + esc(et('municipio')) + '<input type="text" list="dlMun" data-b="f.municipio" value="' + esc(l.municipio) + '">' + (err('municipio') ? '<div class="ayuda">' + esc(err('municipio')) + '</div>' : '') + '</label><datalist id="dlMun">' + c.municipios.map(m => '<option value="' + esc(m) + '">').join('') + '</datalist>';
  if (editando) h += selectHtml('Estado', 'f.estado', l.estado, Lg.estadosComercial(estados, F.original.estado, l.proceso), { re: true });
  else {
    const hacer = F.prosp ? REPETIR_PROSP : HACER_PROSP;
    h += selectHtml('Estado', 'f.estado', l.estado, ['', hacer].concat(estadosNuevo), { re: true });
    h += F.prosp ? '<div class="fila"><span class="suave" style="flex:1">Prospección: ' + fmt2(F.prosp.puntos) + ' · ' + (F.prosp.pasa ? 'pasa' : 'no pasa') + ' · ' +
      Object.values(F.prosp.marcadas).reduce((a, s) => a + s.length, 0) + ' señales. Se guarda como su primera visita.</span><button class="texto" data-a="abrirProsp">Ver</button></div>'
      : '<div class="suave">Elige «Hacer prospección» para puntuar el local: el estado se pone según la puntuación.</div>';
  }
  h += selectHtml('Proceso', 'f.proceso', l.proceso, ['', ...procesos], { dis: !Lg.permiteProceso(c, l.estado), re: true });
  if (['2', '3'].includes(Lg.prefijo(l.estado))) h += '<label class="casilla"><input type="checkbox" data-b="f.listoApp" data-re="1"' + (l.listoApp === '1' ? ' checked' : '') + '><span>Listo para inspección técnica</span></label>';
  h += campoHtml('Observaciones', 'f.observaciones', l.observaciones, { multi: true, lineas: 4 });
  h += '<h3>Cliente VIP</h3><label class="casilla"><input type="checkbox" data-b="f.vipApp" data-re="1"' + (l.vipApp === '1' ? ' checked' : '') + (Lg.vipBloqueado(F.delBd) && l.vipApp === '1' ? ' disabled' : '') + '><span>Cliente VIP (solicitud a CCSA)</span></label>';
  if (l.vipApp === '1') {
    h += campoHtml('Titular', 'f.vipTitular', l.vipTitular, { auto: 'words' }) + campoHtml('Carnet de identidad', 'f.vipCi', l.vipCi, { modo: 'numeric', ayuda: '11 dígitos' }) +
      campoHtml('Correo de la cuenta', 'f.vipCorreo', l.vipCorreo, { tipo: 'email', auto: 'none' }) +
      '<div class="suave">Hace falta también el teléfono de la ficha. El correo es el usuario del cliente en la plataforma de CCSA.</div>';
  }
  const vipLinea = Lg.vipTexto(F.delBd) || (F.delBd.vipApp === '1' ? 'VIP: pendiente de enviar' : '');
  if (vipLinea) h += '<div class="' + (F.delBd.vipEstado.toUpperCase() === 'RECHAZADO' ? 'error' : 'estado') + '">' + esc(vipLinea) + '</div>';
  if (editando) {
    h += '<h3>Recordatorios</h3>' + recCont(o.codigo, true, true) +
      '<div class="suave" style="margin-top:8px">Creado: ' + FMT_FH(o.fechaCreacion) + '   ·   Modificado: ' + FMT_FH(o.fechaModificacion) + '</div>';
  }
  h += '<button class="lleno ancho" data-a="guardarFicha">Guardar</button>';
  cur.bind = (k, v, el) => {
    const f = k.slice(2);
    if (k === 'f.codigo') { l.codigo = el.value = v.toUpperCase().replace(/ /g, ''); F.errCodigo = null; }
    else if (k === 'f.nombre') { l.nombre = v; F.errNombre = null; }
    else if (k === 'f.equiposApp') l.equiposApp = el.value = v.replace(/\D/g, '').slice(0, 3);
    else if (k === 'f.vipCi') l.vipCi = el.value = v.replace(/\D/g, '').slice(0, 11);
    else if (k === 'f.vipCorreo') l.vipCorreo = v.trim();
    else if (k === 'f.latitud') {
      const par = PAR_COORD.exec(v);
      if (par) { l.latitud = el.value = par[1]; l.longitud = par[2]; $('#f-longitud').value = par[2]; } else l.latitud = v;
      F.errUbic = null; $('#errUbic').textContent = 'Puedes pegar «latitud, longitud» de Google Maps en Latitud'; $('#errUbic').classList.remove('error');
    } else if (k === 'f.longitud') { l.longitud = v; F.errUbic = null; }
    else if (k === 'f.estado') {
      if (v === HACER_PROSP || v === REPETIR_PROSP) { F.abrirProsp = true; F.pr = F.prosp ? { marcadas: JSON.parse(JSON.stringify(F.prosp.marcadas)), estado: l.estado, tocado: true, proceso: l.proceso, cajas: F.prosp.cajas } : { marcadas: {}, estado: '', tocado: false, proceso: l.proceso }; return; }
      l.estado = v; if (!Lg.permiteProceso(c, v)) l.proceso = '';
    } else if (k === 'f.vipApp') { l.vipApp = v ? '1' : '0'; if (v && Lg.esBlanco(l.vipTitular)) l.vipTitular = Lg.trimKt(l.contacto); }
    else if (k === 'f.listoApp') l.listoApp = v ? '1' : '0';
    else l[f] = v;
  };
  cur.tras = k => {
    if (k === 'f.nombre') {
      const rep = Lg.repetidos(E, l, F.original);
      $('#repetidos').textContent = rep.length ? '⚠ Ya tienes un local con este nombre: ' + rep.map(describir).join('; ') : '';
    }
  };
  const acc = (editando ? '<button class="texto" style="color:#fff" data-a="visitaFicha">Visita</button><button class="icono" style="color:#fff" data-a="borrarFicha" aria-label="Borrar">🗑</button>' : '') + '<button class="icono" style="color:#fff" data-a="guardarFicha" aria-label="Guardar">✓</button>';
  return { cab: cabecera(editando ? o.codigo : 'Nuevo cliente', '', acc, true), cuerpo: h, nav: null, despues: () => { cur.tras('f.nombre'); pintarRecs(); } };
}

function pProspeccion() {
  const F = FF, c = cat(), estados = estadosOp(), procesos = procesosOp();
  CK = F.pr;
  const cuerpo = checklistHtml(F.pr, c, estados, procesos) + cajasHtml(F.pr) + '<button class="lleno ancho" data-a="usarProsp">Usar este resultado</button><div class="suave">El resultado se guarda cuando guardes el cliente.</div>';
  cur.bind = (k, v, el) => { if (k === 'ck.proceso') F.pr.proceso = v; else if (k === 'ck.cajas') F.pr.cajas = el.value = v.replace(/\D/g, '').slice(0, 5); };
  return { cab: cabecera(F.l.nombre || 'Nuevo cliente', 'Prospección del cliente nuevo', '<button class="icono" data-a="usarProsp" aria-label="Usar este resultado">✓</button>', true), cuerpo, nav: null };
}

async function guardarFicha(aunqueRepetido) {
  const F = FF, c = cat();
  const prosp = F.prosp ? { puntos: F.prosp.puntos, pasa: F.prosp.pasa, cajas: F.prosp.cajas, marcadas: Object.entries(F.prosp.marcadas) } : null;
  const r = Lg.fichaAGuardar({ estado: E, l: F.l, delBd: F.delBd, original: F.original, cat: c, estados: estadosOp(), prosp, aunqueRepetido: !!aunqueRepetido, hoy: hoy() });
  if (r.avisoRepetido) {
    const rep = Lg.repetidos(E, F.l, F.original);
    dialogo('¿Ya tienes este local?', '<div style="white-space:pre-line">Ya hay ' + (rep.length === 1 ? 'un local' : rep.length + ' locales') + ' con el nombre «' + esc(Lg.trimKt(F.l.nombre)) + '»:\n\n' +
      rep.map(x => '• ' + esc(describir(x))).join('\n') + '\n\n¿Guardarlo de todas formas?</div>', btn('repetidoRevisar', 'Revisar') + btn('repetidoGuardar', 'Guardar igual'), true);
    return;
  }
  if (r.error) {
    F.intento = true;
    F.errCodigo = r.errorCodigo || null; F.errNombre = r.errorNombre || null; F.errUbic = r.errorUbicacion || null;
    aviso(r.error); render(); return;
  }
  try {
    await mut(e => { const g = Lg.guardarLocal(e, r.local, ahora()).estado; return r.visita ? Lg.guardarVisita(g, r.visita, ahora()).estado : g; });
  } catch (x) { aviso('No se pudo guardar: ' + x.message); return; }
  aviso(!F.original.id && r.visita ? 'Guardado con su prospección' : 'Guardado');
  FF = null; volver('#clientes');
}

// ---------------------------------------------------------------- Especiales (EspecialesScreen)

function pEspeciales() {
  if (!ES) { const h = hoy(), d = Lg.diaSemana(h); ES = { lunes: Lg.lunesEspeciales(h), dia: d <= 5 ? d - 1 : 0, elegido: null, q: '' }; }
  const semana = Lg.especiales(E, ES.lunes, Lg.sumarDias(ES.lunes, 4));
  const fecha = Lg.sumarDias(ES.lunes, ES.dia), delDia = semana.filter(x => x.fecha === fecha);
  const chips = [0, 1, 2, 3, 4].map(i => { const f = Lg.sumarDias(ES.lunes, i); return '<button class="chip' + (i === ES.dia ? ' sel' : '') + '" data-a="espDia" data-i="' + i + '">' + Lg.DIAS[i].slice(0, 3) + ' ' + ddmm(f) + ' (' + semana.filter(x => x.fecha === f).length + ')</button>'; }).join('');
  const sinEnviar = semana.filter(x => !x.enviada).length;
  const acc = '<button class="icono" data-a="espSem" data-v="-7" aria-label="Semana anterior">‹</button><span style="font-size:14px">Semana del ' + ddmm(ES.lunes) + '</span><button class="icono" data-a="espSem" data-v="7" aria-label="Semana siguiente">›</button>';
  const lista = delDia.length ? delDia.map(e => '<div class="tarjeta"><div class="fila"><div class="col"><div class="t">' + esc(e.codigo + ' · ' + e.nombre) + '</div><div class="s">' +
    esc(unir([e.motivo, e.enviada ? 'enviada' : 'sin enviar'], ' · ')) + '</div></div><button class="icono" data-a="espQuitar" data-id="' + e.id + '" aria-label="Quitar">🗑</button></div></div>').join('')
    : '<div class="vacio">No hay visitas especiales el ' + Lg.DIAS[ES.dia].toLowerCase() + '.\nToca «Añadir» para planificar una.</div>';
  const cuerpo = '<div class="chips">' + chips + '</div><div class="fila"><b style="flex:1">' + semana.length + ' en la semana' + (sinEnviar > 0 ? ' · ' + sinEnviar + ' sin enviar' : semana.length ? ' · enviadas' : '') +
    '</b><button class="lleno" data-a="espEnviar"' + (semana.length ? '' : ' disabled') + '>Enviar semana</button></div>' + lista + '<button class="fab" data-a="espAnadir">+ Añadir</button>';
  return { cab: cabecera('Visitas especiales', '', acc), cuerpo, nav: 'especiales' };
}
function pintarEsp() {
  const cont = $('#espLista'); if (!cont) return;
  const q = ES.q, ls = Lg.locales(E).filter(l => Lg.coincide(l, q)).slice(0, 40);
  cont.innerHTML = ls.map(l => '<div class="tarjeta pulsable" data-a="espElegir" data-id="' + l.id + '"><div class="t">' + esc(l.codigo + ' · ' + l.nombre) + '</div><div class="s">' + esc(unir([l.municipio, l.estado], ' · ')) + '</div></div>').join('') || '<div class="suave">Sin resultados</div>';
}
function dialogoEspecial() {
  const fecha = Lg.sumarDias(ES.lunes, ES.dia), e = ES.elegido;
  const titulo = 'Visita especial · ' + Lg.nombreDia(fecha) + ' ' + Lg.fechaTexto(fecha);
  if (!e) { dialogo(titulo, '<input class="busca" type="search" id="espQ" placeholder="Buscar cliente…" value="' + esc(ES.q) + '"><div id="espLista"></div>', btn('cerrar', 'Cancelar')); pintarEsp(); return; }
  dialogo(titulo, '<div class="t"><b>' + esc(e.codigo + ' · ' + e.nombre) + '</b></div><button class="texto" data-a="espOtro">Elegir otro cliente</button>' +
    '<label class="campo">Motivo (cobrar, cambiar tonel…)<input type="text" id="espMotivo"></label>', btn('cerrar', 'Cancelar') + btn('espGuardar', 'Guardar'), true);
}

// ---------------------------------------------------------------- Envíos (EnviosScreen)

let PQ = null;      // paquete en confirmación
let REP = null;     // reporte en confirmación: { envio, modo, file }
let COPIA = null;   // archivo de la copia de seguridad (preparado al pintar Envíos)
let RESTAURAR = null;
let ESP_ENV = null;

function pEnvios() {
  const A = Lg.A, c = comercial(), org = E.ajustes[A.ORGANIZACION] || '', sem = E.ajustes[A.SEMANA] || '', fp = E.ajustes[A.FECHA_PAQUETE] || '';
  const locales = Lg.locales(E), pend = Lg.visitas(E, { soloSinEnviar: true }), camb = Lg.cambiadosApp(E);
  const prosp = pend.filter(v => v.clase === Lg.CLASE_PROSPECCION).length, nuevos = camb.filter(l => !l.deHerramienta).length;
  const cj = D.copiaJson(); COPIA = new File([cj.texto], cj.nombre, { type: 'application/json' });
  const sec = (t, x) => '<div class="tarjeta"><h2 style="margin-top:0">' + t + '</h2>' + x + '</div>';
  const t = x => '<p class="suave" style="white-space:pre-line">' + esc(x) + '</p>';
  const cuerpo =
    sec('Paquete de la herramienta', (fp === '' ? t('Todavía no se ha cargado ningún paquete. La coordinadora lo genera en la herramienta (Centro de rutas > Paquetes para la app) y te lo manda por WhatsApp.')
      : t(unir([org, c], ' · ') + '\nPaquete del ' + fp + (sem ? ' · semana ' + sem : '') + '\n' + locales.filter(l => l.deHerramienta).length + ' clientes de la herramienta · ' + E.rutas.length + ' visitas en las rutas')) +
      t('Cuando te llegue el paquete por WhatsApp, tócalo, elige Compartir → «Guardar en Archivos» y después elígelo aquí.') +
      '<label class="boton lleno ancho" style="position:relative;overflow:hidden;width:100%">Cargar paquete<input type="file" id="fPaquete" style="position:absolute;inset:0;opacity:0;width:100%;height:100%"></label>') +
    sec('Reporte de visitas', t(!pend.length && !camb.length ? 'No hay nada pendiente de enviar.' : pend.length + ' visitas sin enviar (' + prosp + ' de prospección, ' + (pend.length - prosp) + ' de ventas)\n' + nuevos + ' clientes nuevos y ' + (camb.length - nuevos) + ' con datos cambiados') +
      '<button class="lleno ancho" data-a="rep" data-m="normal"' + (pend.length || camb.length ? '' : ' disabled') + '>Enviar reporte</button>' +
      '<button class="texto ancho" data-a="rep" data-m="reenviar">Volver a enviar las visitas de los últimos 7 días</button>' +
      '<button class="texto ancho" data-a="rep" data-m="completo">Enviar todo (respaldo)</button>') +
    sec('Copia de seguridad', t('Guarda todo lo del teléfono (clientes, visitas y especiales) en un archivo. Sirve para cambiar de teléfono o recuperar los datos. Antes de cargar un paquete o restaurar se guarda una copia automática (las 5 últimas).') +
      '<div class="dos"><button data-a="copiaGuardar">Guardar copia</button>' + (puedeCompartir(COPIA) ? '<button data-a="copiaCompartir">Compartir copia</button>' : '') + '</div>' +
      '<label class="boton texto" style="position:relative;overflow:hidden">Restaurar una copia…<input type="file" id="fCopia" style="position:absolute;inset:0;opacity:0;width:100%;height:100%"></label>') +
    sec('Ajustes', campoHtml('Comercial (como en la herramienta)', 'comercial', c, { ayuda: 'Lo pone el paquete. Solo hace falta escribirlo si aún no tienes paquete.' }) +
      '<button class="texto" id="bNombre" data-a="guardarNombre" hidden>Guardar el nombre</button>') +
    '<p class="suave" style="text-align:center">Locales web · versión ' + VERSION + '</p>';
  cur.bind = (k, v) => { if (k === 'comercial') cur.nombre = v; };
  cur.tras = () => { $('#bNombre').hidden = Lg.trimKt(cur.nombre || '') === c; };
  return { cab: cabecera('Envíos'), cuerpo, nav: 'envios', despues: () => {
    $('#fPaquete').addEventListener('change', async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) procesarPaquete(await f.text()); });
    $('#fCopia').addEventListener('change', async ev => {
      const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
      try { RESTAURAR = D.leerCopia(await f.text()); dialogo('¿Restaurar la copia?', '<span class="error">Todo lo que hay ahora en el teléfono se sustituye por la copia. Antes se guarda una copia automática de lo actual.</span>', btn('cerrar', 'Cancelar') + btn('restaurar', 'Restaurar', { peligro: true }), true); }
      catch (e) { aviso('Ese archivo no es una copia de esta app'); }
    });
  } };
}

/** Lee el texto de un paquete y muestra el diálogo de confirmación (misma lógica que DialogoPaquete). */
function procesarPaquete(texto) {
  let p;
  try { p = Lg.leerPaquete(texto); } catch (e) { aviso('No se pudo leer el paquete: ' + e.message); return; }
  PQ = { p, res: Lg.resumenPaquete(E, p), quitarAus: true, quitarProp: false };
  pintarPaquete();
}
function pintarPaquete() {
  const { p, res, quitarAus, quitarProp } = PQ, c = comercial();
  let h = '<div style="display:flex;flex-direction:column;gap:6px">';
  h += '<div>' + esc(unir([p.organizacion, 'del ' + p.fecha, p.semana ? 'semana ' + p.semana : ''], ' · ')) + '</div>';
  if (res.distinto) h += '<div class="error">⚠ Este teléfono es de ' + esc(c) + ' y el paquete es de ' + esc(p.comercial) + '.</div>';
  h += '<div>• ' + p.clientes.length + ' clientes: ' + res.nuevos + ' nuevos en el teléfono y ' + res.actualizan + ' que se actualizan</div>';
  h += '<div>• ' + p.rutas.length + ' visitas en las rutas (sustituyen a las anteriores)</div>';
  h += '<div>• ' + p.catalogo.estados.length + ' estados, ' + p.catalogo.formatos.length + ' formatos de venta y ' + p.catalogo.variables.length + ' variables de prospección</div>';
  if (res.cambianId > 0) h += '<div>• ' + res.cambianId + ' clientes pasan al ID de la herramienta (' + esc(p.org || 'organización') + '…)</div>';
  if (res.conCambios > 0) h += '<div>• ' + res.conCambios + ' clientes con cambios tuyos sin enviar: se conservan tus datos, salvo el estado si la herramienta ya los tiene más avanzados.</div>';
  if (res.ausentes.length) h += '<label class="casilla"><input type="checkbox" data-a="pqAus"' + (quitarAus ? ' checked' : '') + '><span>Quitar ' + res.ausentes.length + ' clientes de la herramienta que ya no vienen en el paquete</span></label>';
  if (res.propios.length) {
    h += '<label class="casilla"><input type="checkbox" data-a="pqProp"' + (quitarProp ? ' checked' : '') + '><span>Quitar también ' + res.propios.length + ' locales propios sin ID de la herramienta</span></label>';
    if (quitarProp) h += '<div class="error suave">Hazlo solo si ya están en la herramienta: los que no hayas enviado se pierden (queda la copia automática).</div>';
  }
  h += '<div class="suave">Antes de cargar se guarda una copia automática.</div></div>';
  dialogo('Paquete de ' + (p.comercial || '?'), h, btn('cerrar', 'Cancelar') + btn('pqCargar', 'Cargar'), true);
}
async function cargarPaquete() {
  const { p, res, quitarAus, quitarProp } = PQ;
  try {
    await D.copiaAutomatica();
    const quitar = (quitarAus ? res.ausentes : []).concat(quitarProp ? res.propios : []);
    let r;
    await mut(e => { r = Lg.aplicarPaquete(e, p, quitar, ahora()); return r.estado; });
    aviso('Paquete cargado: ' + r.resumen.nuevos + ' nuevos, ' + (r.resumen.actualizados + r.resumen.conservados) + ' actualizados, ' + r.resumen.rutas + ' visitas en rutas');
  } catch (e) { aviso('No se pudo cargar el paquete: ' + e.message); }
  PQ = null; cerrarModal(); render();
}

function abrirReporte(modo) {
  const envio = Lg.envioReporte(E, modo, hoy());
  const file = archivoCsv(envio.nombre, envio.texto);
  REP = { envio, modo, file };
  const sinC = Lg.esBlanco(comercial());
  const txt = sinC ? 'Primero escribe tu nombre de comercial en Ajustes (o carga el paquete).'
    : modo === 'completo' ? 'Se manda un archivo con TODAS las visitas guardadas en el teléfono (' + envio.nVisitas + ') y TODOS los clientes del teléfono (' + envio.nClientes + '), tal como están aquí.\n\nEs un respaldo: lo pendiente sigue pendiente para el próximo reporte. La herramienta no repite las visitas que ya procesó.'
    : 'Se manda un archivo con ' + envio.nVisitas + ' visitas' + (envio.nClientes ? ' y ' + envio.nClientes + ' clientes nuevos o cambiados' : '') + '.\n\nLa coordinadora lo procesa en la herramienta (Procesar reportes > Reporte de la app). Las visitas que ya estaban procesadas no se repiten.';
  const titulo = modo === 'completo' ? 'Enviar todo (respaldo)' : modo === 'reenviar' ? 'Volver a enviar' : 'Enviar reporte';
  const dis = !envio.listo;
  dialogo(titulo, '<span style="white-space:pre-line">' + esc(txt) + '</span>',
    (puedeCompartir(file) ? btn('repCompartir', 'Compartir (WhatsApp…)', { dis }) : '') + btn('repGuardar', 'Guardar en el teléfono', { dis }) + btn('cerrar', 'Cancelar'));
}
function preguntarEnviado(titulo, texto, si) {
  dialogo(titulo, esc(texto), btn('cerrar', 'No') + btn(si, 'Sí, se envió'), true);
}

// ---------------------------------------------------------------- Mapa (MapaScreen)

// 13/12/2026: «Toda la semana» (#mapa/semana/<día>) dibuja juntas las rutas del paquete de lunes a domingo, un color por día.
const COLOR_DIA = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#D55E00', '#56B4E9', '#6D4C41'];
const colorDia = f => COLOR_DIA[Lg.diaSemana(f) - 1];
function rutasMapa(dia, semana) {
  const l1 = Lg.lunes(dia), l7 = Lg.sumarDias(l1, 6);
  return Lg.rutas(E).filter(r => semana ? r.fecha >= l1 && r.fecha <= l7 : r.fecha === dia);
}
function pMapa(partes) {
  const semana = partes[1] === 'semana', dia = partes[1] === 'ruta' || semana ? partes[2] : null;
  const estados = estadosOp(), todos = Lg.locales(E);
  let cuerpo, tit, sub = '';
  if (dia) {
    const dias = [...new Set(rutasMapa(dia, true).map(r => r.fecha))].sort();
    const boton = dias.length > 1 ? '<div style="margin-top:6px"><button data-a="' + (semana ? 'mapaRutaDia' : 'mapaSemana') + '" data-d="' + esc(dia) + '">' + (semana ? 'Solo el ' + Lg.nombreDia(dia).toLowerCase() : 'Toda la semana (' + dias.length + ' días)') + '</button></div>' : '';
    if (semana) {
      tit = 'Semana del ' + ddmm(Lg.lunes(dia));
      const rs = rutasMapa(dia, true);
      cuerpo = '<div class="mapa-caja"><div id="mapa"></div><div class="leyenda">' + dias.map(f => '<div><i style="background:' + colorDia(f) + '"></i>' + esc(Lg.nombreDia(f).slice(0, 3) + ' ' + ddmm(f) + ' (' + rs.filter(r => r.fecha === f).length + ')') + '</div>').join('') + boton + '</div></div>';
    } else {
      tit = 'Ruta del ' + Lg.nombreDia(dia).toLowerCase() + ' ' + ddmm(dia);
      cuerpo = '<div class="mapa-caja"><div id="mapa"></div><div class="leyenda"><i style="background:#546E7A"></i>Pendiente &nbsp;<i style="background:#2E7D32"></i>Visitado &nbsp;<i style="background:#C62828"></i>No visitado' + boton + '</div></div>';
    }
  } else {
    const vis = filtrarClientes(todos).filter(l => punto(l));
    tit = 'Mapa de clientes'; sub = vis.length + ' con ubicación';
    const cuentas = new Map(); vis.forEach(l => cuentas.set(l.estado, (cuentas.get(l.estado) || 0) + 1));
    cuerpo = '<div class="mapa-caja"><div id="mapa"></div><div class="leyenda">' + [...cuentas].map(([e, n]) => '<div><i style="background:' + colorEstado(e, estados) + '"></i>' + esc((e || '(sin estado)') + ' (' + n + ')') + '</div>').join('') + '</div></div>';
  }
  return { cab: cabecera(tit, sub, '<button class="icono" data-a="miUbic" aria-label="Mi ubicación">Mi ubicación</button>', true), cuerpo, nav: null, mapa: true, despues: () => dibujarMapa(dia, estados, todos, semana) };
}
function dibujarMapa(dia, estados, todos, semana) {
  if (typeof L === 'undefined') { $('#mapa').innerHTML = '<div class="vacio">No se pudo cargar el mapa.</div>'; return; }
  const m = mapaObj = L.map('mapa', { zoomControl: true }).setView([23.1136, -82.3666], 12);
  // En el PC (localhost) OSM devuelve «Access blocked»: se usan las teselas de D:\PEVISA\Mapa\tiles (config «teselas-local», zoom 8–16).
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) L.tileLayer('http://' + location.hostname + ':8772/{z}/{x}/{y}.jpg', { minZoom: 8, maxZoom: 16, attribution: '© OpenStreetMap' }).addTo(m);
  else L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, crossOrigin: true, attribution: '© OpenStreetMap' }).addTo(m);
  const pts = [];
  const tarjeta = (l, extra) => '<b>' + esc(l.codigo + ' · ' + l.nombre) + '</b><br>' + esc(unir([l.estado, l.proceso], ' • ')) + '<br>' + (extra || '') +
    '<button data-a="abrirFicha" data-id="' + l.id + '">Ficha</button>' + extra2(l) + '<a class="boton" style="min-height:36px;padding:0 12px;font-size:14px" href="' + urlLlegar(punto(l)) + '">Cómo llegar</a>';
  let extra2 = l => '<button data-a="abrirVisita" data-c="' + esc(l.codigo) + '" data-r="" data-f="' + hoy() + '" data-t="Fuera de ruta">Visita</button>';
  if (dia) {
    const hechas = Lg.visitas(E, { desde: Lg.sumarDias(hoy(), -14) });
    const rutas = rutasMapa(dia, semana);
    const porRuta = new Map();
    rutas.forEach(v => {
      const l = localDe(v.codigo), p = l && punto(l); if (!p) return;
      const r = resultadoRuta(hechas, v), color = semana ? colorDia(v.fecha) : !r ? '#546E7A' : r.hecha ? '#2E7D32' : '#C62828';
      const ic = L.divIcon({ className: '', html: '<div class="punto-num" style="background:' + color + '">' + v.orden + '</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
      const mk = L.marker(p, { icon: ic }).addTo(m);
      extra2 = ll => '<button data-a="abrirVisita" data-c="' + esc(v.codigo) + '" data-r="' + esc(v.rutaId) + '" data-f="' + v.fecha + '" data-t="' + esc(v.tipoVisita) + '">Visita</button>';
      const estadoV = !r ? 'pendiente' : r.hecha ? '✓ visitado' : '✗ no se pudo visitar';
      mk.bindPopup(tarjeta(l, (semana ? esc(Lg.nombreDia(v.fecha) + ' · n.º ' + v.orden + ': ' + estadoV) + '<br>' : '') + esc(dosPuntos(v.tipoVisita, v.motivo)) + '<br>'));
      const k = v.fecha + '|' + v.rutaId;
      if (!porRuta.has(k)) porRuta.set(k, []);
      porRuta.get(k).push(p); pts.push(p);
    });
    [...porRuta].forEach(([k, ps], i) => L.polyline(ps, { color: semana ? colorDia(k.split('|')[0]) : PALETA[i % PALETA.length], weight: 3, opacity: .7 }).addTo(m));
  } else {
    filtrarClientes(todos).forEach(l => {
      const p = punto(l); if (!p) return;
      L.circleMarker(p, { radius: 8, color: '#fff', weight: 2, fillColor: colorEstado(l.estado, estados), fillOpacity: 1 }).addTo(m).bindPopup(tarjeta(l));
      pts.push(p);
    });
  }
  // El contenedor termina de medirse después de pintar: se recalcula el tamaño y se encuadra.
  setTimeout(() => { if (mapaObj !== m) return; m.invalidateSize(); if (pts.length) m.fitBounds(pts, { padding: [30, 30], maxZoom: 16 }); }, 60);
}

// ---------------------------------------------------------------- acciones (clics)

const ACC = {
  atras() {
    if (FF && FF.abrirProsp) { FF.abrirProsp = false; render(); return; }
    if (VS) { dialogo('¿Salir sin guardar la visita?', '', btn('cerrar', 'Seguir') + btn('salirVisita', 'Salir'), true); return; }
    if (FF && dirty()) { dialogo('¿Salir sin guardar?', 'Se perderán los cambios que hiciste.', btn('cerrar', 'Seguir editando') + btn('salirFicha', 'Salir sin guardar'), true); return; }
    FF = null; VS = null; volver('#ruta');
  },
  cerrar() { PQ = null; REP = null; cerrarModal(); },
  entendido() { cerrarModal(); render(); },
  irEnvios() { ir('#envios'); },
  dia(d) { diaSel = d.d; render(); },
  mapaRuta() { ir('#mapa/ruta/' + diaSel); },
  mapaSemana(d) { ir('#mapa/semana/' + d.d); },
  mapaRutaDia(d) { ir('#mapa/ruta/' + d.d); },
  mapaClientes() { ir('#mapa'); },
  liga() { ir('#liga'); },
  ligaCual(d) { LG.cual = d.v; LG.cat = null; render(); $('#cuerpo').scrollTop = 0; },
  ligaCat(d) { LG.cat = LG.cat === Number(d.v) ? null : Number(d.v); render(); $('#cuerpo').scrollTop = 0; },
  desempeno(d) { LG.y = $('#cuerpo').scrollTop; LG.sel = {}; LG.datos = false; ir('#desempeno/' + encodeURIComponent(d.c)); },
  desPestana(d) { LG.datos = d.v === '1'; render(); },
  desPunto(d) { LG.sel[d.s] = Number(d.j); render(); },
  sinUbic() { aviso('Este cliente no tiene ubicación'); },
  abrirVisita(d) { ir('#visita/' + [d.c, d.r || '', d.f, d.t || ''].map(encodeURIComponent).join('/')); },
  abrirFicha(d) { ir('#ficha/' + d.id); },
  nuevoCliente() { ir('#ficha/nuevo'); },
  async fav(d) { const l = E.locales.find(x => x.id === Number(d.id)); await mut(e => Lg.ponerFavorito(e, Number(d.id), !l.favorito)); pintarLista(); },
  async filtroFav() { FL.favoritos = !FL.favoritos; await mut(e => { const x = JSON.parse(JSON.stringify(e)); x.ajustes[Lg.A.FILTRO_FAVORITOS] = FL.favoritos ? '1' : '0'; return x; }); render(); },
  filtroClase(d) { FL.clase = d.v === '' ? null : FL.clase === d.v ? null : d.v; render(); },
  filtroFecha(d) { FL.fecha = d.v; render(); },
  // visita
  modo(d) { VS.modo = d.v; render(); },
  motivo(d) { VS.motivoNo = d.m; render(); },
  otroMas() { VS.otros.push({ producto: '', formato: '', precio: '' }); render(); },
  otroQuitar(d) { VS.otros.splice(Number(d.i), 1); render(); },
  loteMas() { VS.lotes.push(['', '']); render(); },
  loteQuitar(d) { VS.lotes.splice(Number(d.i), 1); render(); },
  co2Mas() { VS.co2.push(''); render(); },
  co2Quitar(d) { VS.co2.splice(Number(d.i), 1); render(); },
  marca(d, el) {
    const S = CK, v = cat().variables[Number(d.i)], m = (S.marcadas[v.nombre] || []).slice();
    const i = m.indexOf(d.s); if (el.checked && i < 0) m.push(d.s); if (!el.checked && i >= 0) m.splice(i, 1);
    S.marcadas[v.nombre] = m; render();
  },
  ckEstado(d) { CK.estado = d.e; CK.tocado = true; render(); },
  guardarVisita() { guardarVisita(); },
  guardarSinLotes() { cerrarModal(); guardarVisita(true); },
  async borrarVisita() { await mut(e => Lg.borrarVisita(e, VS.anterior.id)); aviso('Visita borrada'); VS = null; volver('#ruta'); },
  salirVisita() { cerrarModal(); VS = null; volver('#ruta'); },
  // ficha
  guardarFicha() { guardarFicha(false); },
  repetidoGuardar() { cerrarModal(); guardarFicha(true); },
  repetidoRevisar() { cerrarModal(); },
  salirFicha() { cerrarModal(); FF = null; volver('#clientes'); },
  abrirProsp() { FF.pr = { marcadas: JSON.parse(JSON.stringify(FF.prosp.marcadas)), estado: FF.l.estado, tocado: true, proceso: FF.l.proceso, cajas: FF.prosp.cajas }; FF.abrirProsp = true; render(); },
  usarProsp() {
    const c = cat(), est = estadosOp(), S = FF.pr, marc = Object.entries(S.marcadas);
    const pasa = Lg.pasa(c.variables, marc, c.umbral), puntos = Lg.total(c.variables, marc);
    const ef = S.tocado ? S.estado : Lg.estadoPropuesto(pasa, est);
    if (ef === '') { aviso('Elige el estado del cliente'); return; }
    if (!Lg.estadosProspeccion(pasa, est).includes(ef)) { aviso(ef + ' no es posible con esta puntuación: elige otro'); return; }
    FF.prosp = { marcadas: S.marcadas, puntos, pasa, cajas: S.cajas };
    FF.l.estado = ef; FF.l.proceso = Lg.permiteProceso(c, ef) ? (Lg.esBlanco(S.proceso) ? (procesosOp()[0] || '') : S.proceso) : '';
    FF.abrirProsp = false; render();
  },
  gps(d, el) {
    if (!navigator.geolocation) { aviso('Este teléfono no da la ubicación'); return; }
    el.disabled = true; el.textContent = 'Buscando…';
    navigator.geolocation.getCurrentPosition(p => {
      FF.l.latitud = p.coords.latitude.toFixed(6); FF.l.longitud = p.coords.longitude.toFixed(6); FF.errUbic = null; render();
    }, () => { aviso('No se pudo obtener la ubicación. Intenta en un lugar abierto.'); el.disabled = false; el.textContent = '⌖ Mi ubicación'; }, { enableHighAccuracy: true, timeout: 30000 });
  },
  visitaFicha() { if (dirty()) aviso('Guarda primero los cambios'); else ir('#visita/' + [FF.original.codigo, '', hoy(), 'Fuera de ruta'].map(encodeURIComponent).join('/')); },
  borrarFicha() { dialogo('¿Borrar ' + FF.original.codigo + ' · ' + FF.original.nombre + '?', 'Esta acción no se puede deshacer.', btn('cerrar', 'Cancelar') + btn('borrarFichaSi', 'Borrar', { peligro: true }), true); },
  async borrarFichaSi() { const id = FF.original.id; cerrarModal(); await mut(e => Lg.borrarLocal(e, id)); aviso('Local borrado'); FF = null; volver('#clientes'); },
  // recordatorios
  async recHecho(d) { await mut(e => Lg.marcarRecordatorio(e, Number(d.id), true, ahora())); pintarRecs(); },
  async recDeshacer(d) { await mut(e => Lg.marcarRecordatorio(e, Number(d.id), false, ahora())); pintarRecs(); },
  async recBorrar(d) { await mut(e => Lg.borrarRecordatorio(e, Number(d.id))); pintarRecs(); },
  recVerHechos() { recVerHechos = !recVerHechos; pintarRecs(); },
  async recAnadir(d, el) {
    const cont = el.closest('.rec-cont'), inp = cont.querySelector('[data-rn]');
    if (Lg.esBlanco(inp.value)) return;
    await mut(e => Lg.guardarRecordatorio(e, cont.dataset.cod, inp.value, ahora())); inp.value = ''; pintarRecs();
  },
  // especiales
  espDia(d) { ES.dia = Number(d.i); render(); },
  espSem(d) { ES.lunes = Lg.sumarDias(ES.lunes, Number(d.v)); render(); },
  async espQuitar(d) { await mut(e => Lg.borrarEspecial(e, Number(d.id))); render(); },
  espAnadir() { ES.elegido = null; ES.q = ''; dialogoEspecial(); },
  espElegir(d) { ES.elegido = E.locales.find(l => l.id === Number(d.id)); dialogoEspecial(); },
  espOtro() { ES.elegido = null; dialogoEspecial(); },
  async espGuardar() {
    const e = ES.elegido, motivo = $('#espMotivo').value; cerrarModal();
    await mut(s => Lg.guardarEspecial(s, { fecha: Lg.sumarDias(ES.lunes, ES.dia), codigo: e.codigo, nombre: e.nombre, motivo: Lg.trimKt(motivo) }).estado); render();
  },
  espEnviar() {
    const envio = Lg.envioEspeciales(E, ES.lunes), file = archivoCsv(envio.nombre, envio.texto);
    ESP_ENV = { envio, file };
    const sem = envio.ids.length;
    dialogo('Enviar las visitas especiales', '<span style="white-space:pre-line">Se manda un archivo con las ' + sem + ' visitas especiales de la semana del ' + Lg.fechaTexto(ES.lunes) +
      (envio.yaEnviadas ? ' (' + envio.yaEnviadas + ' ya se habían enviado)' : '') + '.\n\nEn la herramienta se carga en Centro de rutas > Visitas especiales > Importar archivo de la app.</span>',
      (puedeCompartir(file) ? btn('espCompartir', 'Enviar') : '') + btn('espGuardarCsv', 'Guardar') + btn('cerrar', 'Cancelar'));
  },
  espCompartir() { compartirYPreguntar(ESP_ENV.file, 'Enviar visitas especiales', () => preguntarEnviado('¿Se mandaron las visitas especiales?', 'Si las enviaste, quedan marcadas como enviadas.', 'espSi')); },
  espGuardarCsv() { descargar(ESP_ENV.file); aviso('Guardado en el teléfono'); preguntarEnviado('¿Se mandaron las visitas especiales?', 'Si las enviaste, quedan marcadas como enviadas.', 'espSi'); },
  async espSi() { cerrarModal(); await mut(e => Lg.marcarEspecialesEnviadas(e, ESP_ENV.envio.ids)); render(); },
  // envíos
  rep(d) { abrirReporte(d.m); },
  repCompartir() { compartirYPreguntar(REP.file, 'Enviar reporte', () => REP.envio.preguntar && preguntarEnviado('¿Se mandó el reporte?', 'Si lo enviaste, se marca como enviado y no vuelve a salir como pendiente.', 'repSi')); },
  repGuardar() { descargar(REP.file); aviso('Reporte guardado en el teléfono'); if (REP.envio.preguntar) preguntarEnviado('¿Se mandó el reporte?', 'Si lo enviaste, se marca como enviado y no vuelve a salir como pendiente.', 'repSi'); else cerrarModal(); },
  async repSi() { cerrarModal(); await mut(e => Lg.confirmarEnvio(e, REP.envio)); render(); },
  pqAus(d, el) { PQ.quitarAus = el.checked; pintarPaquete(); },
  pqProp(d, el) { PQ.quitarProp = el.checked; pintarPaquete(); },
  pqCargar() { cargarPaquete(); },
  copiaGuardar() { descargar(COPIA); aviso('Copia guardada'); },
  copiaCompartir() { compartirYPreguntar(COPIA, 'Copia de seguridad de Locales', null); },
  async restaurar() { const e = RESTAURAR; RESTAURAR = null; cerrarModal(); try { await D.restaurar(e); E = D.estado; aviso('Copia restaurada'); render(); } catch (x) { aviso('No se pudo restaurar: ' + x.message); } },
  async guardarNombre() { const n = Lg.trimKt(cur.nombre); await mut(e => { const x = JSON.parse(JSON.stringify(e)); x.ajustes[Lg.A.COMERCIAL] = n; return x; }); aviso('Guardado'); render(); },
  async miUbic() {
    if (!mapaObj) return;
    navigator.geolocation.getCurrentPosition(p => { const ll = [p.coords.latitude, p.coords.longitude]; L.circleMarker(ll, { radius: 9, color: '#fff', fillColor: '#1565C0', fillOpacity: 1, weight: 3 }).addTo(mapaObj); mapaObj.setView(ll, 16); },
      () => aviso('No se pudo obtener la ubicación'), { enableHighAccuracy: true, timeout: 30000 });
  },
  actualizar() { if (esperando) esperando.postMessage('saltar'); },
  cerrarBanda() { $('#banda').innerHTML = ''; bandaOculta = true; },
};

/** share() sale directo del toque (el archivo ya está preparado); después se pregunta si se mandó. */
function compartirYPreguntar(file, titulo, despues) {
  cerrarModal();
  navigator.share({ files: [file], title: titulo }).then(() => { if (despues) despues(); }, e => { if (e.name !== 'AbortError') { aviso('No se pudo compartir: ' + e.message + '. Se descarga.'); descargar(file); if (despues) despues(); } });
}

document.addEventListener('click', ev => {
  if (ev.target.closest('a[href]')) return;
  const el = ev.target.closest('[data-a]'); if (!el) return;
  const f = ACC[el.dataset.a]; if (f) f(el.dataset, el, ev);
});
function bind(ev) {
  const el = ev.target;
  if (el.dataset && el.dataset.rn) return;
  if (el.id === 'espQ') { ES.q = el.value; pintarEsp(); return; }
  if (!el.dataset || !el.dataset.b || !cur.bind) return;
  cur.bind(el.dataset.b, el.type === 'checkbox' ? el.checked : el.value, el);
  if (el.dataset.re) render(); else if (cur.tras) cur.tras(el.dataset.b);
}
document.addEventListener('input', ev => { if (!['checkbox', 'radio'].includes(ev.target.type) && ev.target.tagName !== 'SELECT') bind(ev); });
document.addEventListener('change', ev => { if (['checkbox', 'radio'].includes(ev.target.type) || ev.target.tagName === 'SELECT') bind(ev); });
$('#modal').addEventListener('click', ev => { if (ev.target.id === 'modal' && !PQ && !REP) cerrarModal(); });

// ---------------------------------------------------------------- arranque, instalación y actualización

let esperando = null, bandaOculta = false;
function pintarBanda() {
  const instalada = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  let h = '';
  if (esperando) h = '<div class="banda nueva">Hay una versión nueva · <button data-a="actualizar">Actualizar</button></div>';
  else if (!instalada && !bandaOculta) h = '<div class="banda">Estás en Safari. Toca Compartir → «Añadir a pantalla de inicio» y abre Locales desde ese icono: así el teléfono no borra tus datos. <button data-a="cerrarBanda">Entendido</button></div>';
  $('#banda').innerHTML = h;
}
function vigilarActualizacion() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then(reg => {
    const mirar = () => { if (reg.waiting && navigator.serviceWorker.controller) { esperando = reg.waiting; pintarBanda(); } };
    mirar();
    reg.addEventListener('updatefound', () => { const n = reg.installing; if (n) n.addEventListener('statechange', () => { if (n.state === 'installed') mirar(); }); });
    reg.update().catch(() => {});
  }).catch(() => {});
  let recargado = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!recargado && esperando) { recargado = true; location.reload(); } });
}

(async function () {
  try { E = await D.iniciar(); }
  catch (e) { $('#cuerpo').innerHTML = '<div class="vacio">No se pueden guardar datos en este navegador: ' + esc(e.message) + '</div>'; return; }
  FL.favoritos = E.ajustes[Lg.A.FILTRO_FAVORITOS] === '1';
  pintarBanda();
  render();
  vigilarActualizacion();
})();

// Para pruebas: cargar un paquete sin pasar por el selector de archivos.
window.App = { procesarPaquete, estado: () => E, render };

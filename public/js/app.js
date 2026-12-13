import {
  calcularDecimo,
  calcularNeto,
  comprobarNumero,
  mayoresCompletos,
  parseBuscador,
  parseCompruebe,
  premioPorImporte,
  pad,
  PRECIO_DECIMO,
  round2,
} from './engine.js';

// ---------- Configuración ----------
const CFG = Object.assign({ apiBase: '', version: 'web' }, window.LNW_CONFIG || {});
const apiBase = () => String(settings.apiBase || CFG.apiBase || '').trim().replace(/\/$/, '');
const SORTEO_INICIO = new Date('2026-12-22T09:00:00+01:00');
const SORTEO_FIN_ESTIMADO = new Date('2026-12-22T13:30:00+01:00');
const K_TICKETS = 'lnw.v1.tickets';
const K_SETTINGS = 'lnw.v1.settings';
const K_CACHE = 'lnw.v1.lastResult';

const DEMO_2025 = {
  primero: '79432',
  segundo: '70048',
  tercero: '90693',
  cuartos: ['25508', '78477'],
  quintos: ['23112', '25412', '18669', '41716', '60649', '61366', '77715', '94273'],
  pedrea: [],
};

const $ = (s) => document.querySelector(s);
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2, useGrouping: 'always' });
const eur0 = (x) => eur.format(round2(x));
const fecha = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const hora = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });

// ---------- Almacenamiento ----------
function load(key, def) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? def;
  } catch {
    return def;
  }
}
function save(key, v) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    toast('No se pudo guardar en este dispositivo');
  }
}

let tickets = load(K_TICKETS, []);
let settings = load(K_SETTINGS, { demo: false, apiBase: '' });
let ultimo = load(K_CACHE, null); // { clave, data, t }
let editingId = null;
let refreshTimer = null;

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// ---------- Render wallet ----------
function render() {
  renderStatus();
  renderSummary();
  const w = $('#wallet');
  if (!tickets.length) {
    w.innerHTML = `
      <div class="empty">
        <div class="empty-illus">00000</div>
        <p class="big">Tu cartera está vacía</p>
        <p>Añade cada número con sus décimos o participaciones y el importe que juegas. El día del sorteo, pulsa <strong>VER PREMIOS</strong>.</p>
      </div>`;
    return;
  }
  const premios = mapaPremiosCache();
  w.innerHTML = tickets
    .map((t) => {
      const esPart = t.tipo === 'participacion';
      const qty = `${t.cantidad} ${esPart ? (t.cantidad == 1 ? 'participación' : 'participaciones') : t.cantidad == 1 ? 'décimo' : 'décimos'}`;
      const p = premios?.get(t.numero);
      const ganado = p ? premioPorImporte(p, t.importe) : 0;
      return `
      <button class="ticket ${esPart ? 'part' : ''}" data-id="${t.id}" aria-label="Número ${t.numero}, ${qty}, ${eur0(t.importe)} jugados">
        <div class="t-main">
          <div class="t-top"><span class="tag">${esPart ? 'Participación' : 'Décimo'}</span></div>
          <div class="t-num">${t.numero}</div>
          <div class="t-label">${t.etiqueta ? escapeHtml(t.etiqueta) : '&nbsp;'}</div>
        </div>
        <div class="t-stub">
          <div class="t-amount">${eur0(t.importe)}</div>
          <div class="t-qty">${qty}</div>
          ${ganado > 0 ? `<div class="t-prize">+${eur0(ganado)}</div>` : ''}
        </div>
      </button>`;
    })
    .join('');
}

function renderSummary() {
  const numeros = new Set(tickets.map((t) => t.numero)).size;
  const jugado = tickets.reduce((s, t) => s + Number(t.importe || 0), 0);
  const piezas = tickets.reduce((s, t) => s + Number(t.cantidad || 0), 0);
  $('#summary').innerHTML = `
    <div><b>${numeros}</b><span>${numeros === 1 ? 'número' : 'números'}</span></div>
    <div><b>${piezas}</b><span>décimos / partic.</span></div>
    <div><b>${eur0(jugado)}</b><span>jugado</span></div>`;
}

function fase(now = new Date()) {
  if (settings.demo) return 'demo';
  const est = ultimo?.data?.estado;
  if (est === 'terminado' && !ultimo?.data?.demo) return 'terminado';
  if (now < new Date(SORTEO_INICIO.getTime() - 30 * 60000)) return 'pendiente';
  if (now < SORTEO_FIN_ESTIMADO || est === 'en_curso') return 'en_curso';
  return 'terminado';
}

function renderStatus() {
  const f = fase();
  const el = $('#status');
  if (f === 'demo') {
    el.innerHTML = `<span class="pill demo"><span class="dot"></span>Modo prueba · sorteo 2025</span>`;
  } else if (f === 'pendiente') {
    const dias = Math.ceil((SORTEO_INICIO - new Date()) / 86400000);
    el.innerHTML = `<span class="pill"><span class="dot"></span>Sorteo el ${fecha.format(SORTEO_INICIO)} · ${dias === 1 ? 'mañana' : `faltan ${dias} días`}</span>`;
  } else if (f === 'en_curso') {
    el.innerHTML = `<span class="pill live"><span class="dot"></span>Sorteo en directo</span>`;
  } else {
    el.innerHTML = `<span class="pill done"><span class="dot"></span>Sorteo celebrado · consulta tus premios</span>`;
  }
}

function mapaPremiosCache() {
  if (!ultimo?.data?.comprobados) return null;
  if (!!ultimo.data.demo !== !!settings.demo) return null;
  return new Map(ultimo.data.comprobados.map((c) => [c.numero, c.premioDecimo]));
}

// ---------- Formulario ----------
const dlgTicket = $('#sheetTicket');
const form = $('#formTicket');

function tipoActual() {
  return form.querySelector('input[name=tipo]:checked').value;
}

function syncForm(fromTipo = false) {
  const tipo = tipoActual();
  const cant = Math.max(1, parseInt($('#fCantidad').value || '1', 10) || 1);
  if (tipo === 'decimo') {
    $('#lblCantidad').textContent = 'Nº de décimos';
    $('#fImporte').readOnly = true;
    $('#fImporte').value = String(cant * PRECIO_DECIMO);
    $('#hintImporte').textContent = 'Cada décimo juega 20 €.';
  } else {
    $('#lblCantidad').textContent = 'Nº de participaciones';
    $('#fImporte').readOnly = false;
    if (fromTipo) $('#fImporte').value = '';
    $('#hintImporte').innerHTML =
      'Pon el total que juegas al número (sin donativo). Ej.: 3 participaciones de 5 € que juegan 4 € cada una → <b>12 €</b>.';
  }
}

function abrirTicket(id = null) {
  editingId = id;
  form.reset();
  $('#formError').textContent = '';
  const t = id ? tickets.find((x) => x.id === id) : null;
  $('#ticketTitle').textContent = t ? 'Editar número' : 'Nuevo número';
  $('#btnBorrar').hidden = !t;
  if (t) {
    $('#fNumero').value = t.numero;
    form.querySelector(`input[name=tipo][value=${t.tipo}]`).checked = true;
    $('#fCantidad').value = t.cantidad;
    $('#fEtiqueta').value = t.etiqueta || '';
  } else {
    $('#fCantidad').value = 1;
  }
  syncForm();
  if (t) $('#fImporte').value = String(t.importe).replace('.', ',');
  dlgTicket.showModal();
  if (!t) setTimeout(() => $('#fNumero').focus(), 50);
}

function guardarTicket(ev) {
  ev.preventDefault();
  const num = $('#fNumero').value.trim();
  const tipo = tipoActual();
  const cantidad = parseInt($('#fCantidad').value, 10);
  const importe = Number(String($('#fImporte').value).replace(',', '.'));
  const etiqueta = $('#fEtiqueta').value.trim();
  const err = (m) => ($('#formError').textContent = m);
  if (!/^\d{1,5}$/.test(num)) return err('Escribe un número de hasta 5 cifras.');
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 999) return err('La cantidad debe estar entre 1 y 999.');
  if (!Number.isFinite(importe) || importe <= 0) return err('Indica el importe jugado (mayor que 0 €).');
  if (importe > 20 * 205 * 10) return err('Ese importe parece demasiado alto.');
  const data = { numero: pad(num), tipo, cantidad, importe: round2(importe), etiqueta };
  if (editingId) {
    tickets = tickets.map((t) => (t.id === editingId ? { ...t, ...data } : t));
    toast('Número actualizado');
  } else {
    tickets = [{ id: uid(), creado: Date.now(), ...data }, ...tickets];
    toast(`Añadido el ${data.numero}`);
  }
  save(K_TICKETS, tickets);
  dlgTicket.close();
  render();
}

// ---------- Premios ----------
const dlgPremios = $('#sheetPremios');

// En el APK las peticiones salen por HTTP nativo (CapacitorHttp): el móvil puede consultar
// directamente a SELAE, que bloquea a los servidores en la nube y no permite CORS en la web.
const esNativo = () => !!window.Capacitor?.isNativePlatform?.();
const SELAE = 'https://www.loteriasyapuestas.es/servicios';
let cacheLista = null; // { id, lista, t }

async function fetchT(url, ms = 30000) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally {
    clearTimeout(to);
  }
}

async function directoSelae(numeros) {
  let info = null;
  for (const c of ['true', 'false']) {
    try {
      const j = JSON.parse(await fetchT(`${SELAE}/buscadorSorteos?game_id=LNAC&celebrados=${c}&fechaInicioInclusiva=20261222&fechaFinInclusiva=20261222`, 15000));
      info = parseBuscador(j);
      if (info?.sorteo?.id) break;
    } catch {
      /* probar la otra variante */
    }
  }
  if (!info?.sorteo?.id) throw new Error('SELAE no disponible');
  const empezado = Date.now() >= SORTEO_INICIO.getTime() - 35 * 60000;
  let lista = null;
  if (empezado) {
    if (cacheLista && cacheLista.id === info.sorteo.id && Date.now() - cacheLista.t < 45000) lista = cacheLista.lista;
    else {
      try {
        const j = JSON.parse(await fetchT(`${SELAE}/premioDecimoWeb?idsorteo=${info.sorteo.id}`, 60000));
        lista = typeof j === 'string' ? null : parseCompruebe(j);
        if (lista && !lista.total) lista = null;
        if (lista) cacheLista = { id: info.sorteo.id, lista, t: Date.now() };
      } catch {
        lista = null;
      }
    }
  }
  const r = info.resultados;
  const estado = !empezado && !r.primero ? 'pendiente' : mayoresCompletos(r) && lista ? 'terminado' : 'en_curso';
  if (estado !== 'pendiente' && !r.primero && !lista) throw new Error('Sin datos en SELAE todavía');
  return {
    demo: false,
    sorteo: info.sorteo,
    estado,
    resultados: r,
    listaCompleta: !!lista,
    fuente: 'Loterías y Apuestas del Estado (consulta directa desde el móvil)',
    actualizado: new Date().toISOString(),
    comprobados: numeros.map((n) => comprobarNumero(n, r, lista?.mapa || null)),
  };
}

async function pedirPremios(force = false) {
  const numeros = [...new Set(tickets.map((t) => t.numero))];
  const demo = !!settings.demo;
  if (!demo && esNativo()) {
    try {
      const data = await directoSelae(numeros);
      ultimo = { data, t: Date.now() };
      save(K_CACHE, ultimo);
      return { data, offline: false };
    } catch {
      /* si falla, se usa el servidor */
    }
  }
  const qs = new URLSearchParams();
  if (demo) qs.set('demo', '1');
  if (force) qs.set('force', '1');
  try {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 25000);
    const res = await fetch(`${apiBase()}/api/comprobar?${qs}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ numeros }),
      signal: ctrl.signal,
    });
    clearTimeout(to);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    ultimo = { data, t: Date.now() };
    save(K_CACHE, ultimo);
    return { data, offline: false };
  } catch (e) {
    if (demo) {
      // Sin conexión: el modo prueba se calcula en el propio dispositivo
      const comprobados = numeros.map((n) => {
        const c = calcularDecimo(n, DEMO_2025);
        return { numero: n, premioDecimo: c.total, items: c.items, fuente: 'demo' };
      });
      const data = { demo: true, estado: 'terminado', resultados: DEMO_2025, comprobados, fuente: 'Demostración (sin conexión)' };
      return { data, offline: true };
    }
    if (ultimo?.data && !ultimo.data.demo) return { data: ultimo.data, offline: true, cacheT: ultimo.t };
    throw e;
  }
}

async function verPremios(force = false) {
  if (!tickets.length) {
    toast('Añade primero algún número');
    abrirTicket();
    return;
  }
  if (!dlgPremios.open) {
    $('#premiosBody').innerHTML = `<div class="loading"><div class="spinner"></div>Comprobando tus números…</div>`;
    dlgPremios.showModal();
  }
  try {
    const r = await pedirPremios(force);
    pintarPremios(r);
    programarRefresco(r.data);
  } catch (e) {
    $('#premiosBody').innerHTML = `
      <div class="notice"><strong>No hemos podido conectar con el servidor de resultados.</strong><br>
      Revisa tu conexión e inténtalo de nuevo en unos segundos.</div>
      <div class="actions-row"><button class="btn primary" id="btnReintentar">Reintentar</button></div>`;
    $('#btnReintentar').onclick = () => verPremios(true);
  }
  render();
}

function programarRefresco(data) {
  clearTimeout(refreshTimer);
  if (dlgPremios.open && data && !data.demo && data.estado === 'en_curso') {
    refreshTimer = setTimeout(() => verPremios(), 30000);
  }
}

function pintarPremios({ data, offline, cacheT }) {
  const body = $('#premiosBody');
  const mapa = new Map((data.comprobados || []).map((c) => [c.numero, c]));
  const filas = tickets.map((t) => {
    const c = mapa.get(t.numero) || { premioDecimo: 0, items: [] };
    const bruto = premioPorImporte(c.premioDecimo, t.importe);
    const { neto, retencion } = calcularNeto(bruto, t.importe);
    return { t, c, bruto, neto, retencion };
  });
  const jugado = filas.reduce((s, f) => s + Number(f.t.importe), 0);
  const bruto = filas.reduce((s, f) => s + f.bruto, 0);
  const neto = filas.reduce((s, f) => s + f.neto, 0);
  const retencion = filas.reduce((s, f) => s + f.retencion, 0);
  const balance = neto - jugado;
  const sinDatos = data.estado !== 'pendiente' && !data.demo && !data.resultados?.primero && !data.listaCompleta;
  const pendiente = data.estado === 'pendiente';
  const enCurso = data.estado === 'en_curso';
  const ganadores = filas.filter((f) => f.bruto > 0).sort((a, b) => b.bruto - a.bruto);
  const sinPremio = filas.filter((f) => f.bruto <= 0);

  let html = '';

  if (sinDatos) {
    html += `
      <div class="hero">
        <div class="label">Esperando resultados</div>
        <div class="amount small">Todavía no ha llegado ningún número premiado</div>
        <div class="sub">Tienes ${filas.length} ${filas.length === 1 ? 'apunte' : 'apuntes'} con ${eur0(jugado)} jugados.</div>
      </div>
      <div class="notice live">Las fuentes de resultados aún no responden. Vuelve a intentarlo en unos minutos${esNativo() ? '' : ' o usa la app de Android, que consulta directamente a Loterías y Apuestas del Estado'}.</div>`;
  } else if (pendiente) {
    const ms = Math.max(0, SORTEO_INICIO - new Date());
    const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
    html += `
      <div class="hero">
        <div class="label">Aún no hay premios</div>
        <div class="amount small">El sorteo empieza el ${fecha.format(SORTEO_INICIO)} a las ${hora.format(SORTEO_INICIO)}</div>
        <div class="sub">Tienes ${filas.length} ${filas.length === 1 ? 'apunte' : 'apuntes'} con ${eur0(jugado)} jugados.</div>
      </div>
      <div class="countdown" id="countdown">
        <div><b>${d}</b><span>días</span></div><div><b>${h}</b><span>horas</span></div>
        <div><b>${m}</b><span>min</span></div><div><b>${s}</b><span>seg</span></div>
      </div>
      <div class="notice">Ese día vuelve a pulsar <strong>VER PREMIOS</strong>: los resultados se actualizan solos mientras cantan los niños de San Ildefonso. Mientras tanto puedes activar el <strong>modo prueba</strong> en Ajustes para ver cómo funciona con el sorteo de 2025.</div>`;
  } else {
    html += `
      <div class="hero ${bruto > 0 ? 'win' : ''}">
        <div class="label">${bruto > 0 ? (enCurso ? 'Llevas ganado' : 'Has ganado') : enCurso ? 'De momento' : 'Resultado'}</div>
        <div class="amount">${bruto > 0 ? eur0(bruto) : 'Sin premio'}</div>
        <div class="sub">${bruto > 0 ? (retencion > 0 ? `Neto tras impuestos: <b>${eur0(neto)}</b>` : 'Libre de impuestos (menos de 40.000 € por décimo)') : enCurso ? 'El sorteo sigue en marcha. Ánimo.' : 'Salud, que es lo importante.'}</div>
        <div class="stats">
          <div><b>${eur0(jugado)}</b>jugado</div>
          <div><b class="${balance >= 0 ? 'pos' : 'neg'}">${balance >= 0 ? '+' : '−'}${eur0(Math.abs(balance))}</b>balance</div>
          <div><b>${ganadores.length}/${filas.length}</b>premiados</div>
        </div>
      </div>`;
    if (data.demo) {
      html += `<div class="notice"><strong>Modo prueba.</strong> Resultados calculados con los premios mayores del sorteo de 2025, sin la pedrea. Desactívalo en Ajustes para el sorteo real.</div>`;
    } else if (enCurso) {
      html += `<div class="notice live"><strong>● En directo.</strong> Resultados provisionales: se actualizan solos cada 30 segundos mientras tengas esta pantalla abierta.${!data.listaCompleta ? ' La pedrea aparecerá cuando se publique la lista.' : ''}</div>`;
    }
    if (offline) {
      html += `<div class="notice"><strong>Sin conexión.</strong> Te mostramos la última comprobación${cacheT ? ` (${hora.format(new Date(cacheT))})` : ''}.</div>`;
    }

    if (ganadores.length) {
      html += `<div class="section-title"><span>Premiados</span><span>${eur0(bruto)}</span></div><div class="res-list">`;
      html += ganadores.map(filaHtml).join('');
      html += `</div>`;
    }
    if (sinPremio.length) {
      html += `<div class="section-title"><span>Sin premio</span><span>${sinPremio.length}</span></div><div class="res-list">`;
      html += sinPremio.map(filaHtml).join('');
      html += `</div>`;
    }
  }

  html += majorsHtml(data.resultados || {});
  html += `
    <div class="actions-row">
      ${!pendiente ? '<button class="btn" id="btnCompartir">Compartir</button>' : ''}
      <button class="btn primary" id="btnVolver">Volver a mis décimos</button>
    </div>
    <p class="foot">
      ${data.fuente ? `Fuente: ${escapeHtml(data.fuente)}${data.actualizado ? ` · actualizado a las ${hora.format(new Date(data.actualizado))}` : ''}.<br>` : ''}
      Importes por décimo de 20 €; las participaciones cobran en proporción al importe jugado. Comprueba siempre con la
      ${data.sorteo?.urlListadoOficial ? `<a href="${data.sorteo.urlListadoOficial}" target="_blank" rel="noopener">lista oficial</a>` : 'lista oficial de SELAE'} antes de cobrar.
    </p>`;
  body.innerHTML = html;

  $('#btnVolver').onclick = () => dlgPremios.close();
  const share = $('#btnCompartir');
  if (share) share.onclick = () => compartir(ganadores, bruto, neto, jugado, data);
  if (pendiente) iniciarCuentaAtras();
}

function filaHtml(f) {
  const { t, c, bruto, neto, retencion } = f;
  const esPart = t.tipo === 'participacion';
  const qty = `${t.cantidad} ${esPart ? 'partic.' : t.cantidad == 1 ? 'décimo' : 'décimos'} · ${eur0(t.importe)}`;
  const chips = (c.items || []).map((i) => `<span class="chip">${escapeHtml(i.concepto)} · ${eur0(i.importe)}</span>`).join('');
  const win = bruto > 0;
  return `
    <div class="res ${win ? 'win' : 'zero'}">
      <div class="num">${t.numero}</div>
      <div class="meta">
        <div class="what">${t.etiqueta ? escapeHtml(t.etiqueta) : esPart ? 'Participación' : 'Décimo'}</div>
        <div class="why">${qty}${win ? ` · ${eur0(c.premioDecimo)} al décimo` : ''}</div>
      </div>
      <div class="won">${win ? eur0(bruto) : '0 €'}${win && retencion > 0 ? `<small>neto ${eur0(neto)}</small>` : ''}</div>
      ${win && chips ? `<div class="chips">${chips}</div>` : ''}
    </div>`;
}

function majorsHtml(r) {
  const v = (x) => (x ? x : '<span class="pending">· · · · ·</span>');
  const cuartos = [0, 1].map((i) => r.cuartos?.[i]);
  const quintos = Array.from({ length: 8 }, (_, i) => r.quintos?.[i]);
  if (!r.primero && !r.segundo) return '';
  return `
    <div class="section-title"><span>Números premiados</span></div>
    <div class="majors">
      <div class="major wide first"><span>1er premio · El Gordo · 400.000 €</span><b>${v(r.primero)}</b></div>
      <div class="major"><span>2º · 125.000 €</span><b>${v(r.segundo)}</b></div>
      <div class="major"><span>3º · 50.000 €</span><b>${v(r.tercero)}</b></div>
      ${cuartos.map((x) => `<div class="major"><span>4º · 20.000 €</span><b>${v(x)}</b></div>`).join('')}
      ${quintos.map((x) => `<div class="major"><span>5º · 6.000 €</span><b>${v(x)}</b></div>`).join('')}
      <div class="major wide"><span>Reintegro · 20 €</span><b>${r.primero ? r.primero.slice(-1) : v(null)}</b></div>
    </div>`;
}

let cdTimer = null;
function iniciarCuentaAtras() {
  clearInterval(cdTimer);
  cdTimer = setInterval(() => {
    const el = $('#countdown');
    if (!el || !dlgPremios.open) return clearInterval(cdTimer);
    const ms = Math.max(0, SORTEO_INICIO - new Date());
    const vals = [Math.floor(ms / 86400000), Math.floor((ms % 86400000) / 3600000), Math.floor((ms % 3600000) / 60000), Math.floor((ms % 60000) / 1000)];
    el.querySelectorAll('b').forEach((b, i) => (b.textContent = vals[i]));
    if (ms === 0) {
      clearInterval(cdTimer);
      verPremios(true);
    }
  }, 1000);
}

async function compartir(ganadores, bruto, neto, jugado, data) {
  const lineas = ganadores.map((f) => `· ${f.t.numero}${f.t.etiqueta ? ` (${f.t.etiqueta})` : ''}: ${eur0(f.bruto)}`);
  const texto = bruto > 0
    ? `🎄 Lotería de Navidad${data.demo ? ' (prueba 2025)' : ' 2026'}: ¡me han tocado ${eur0(bruto)}! (neto ${eur0(neto)}, jugados ${eur0(jugado)})\n${lineas.join('\n')}`
    : `🎄 Lotería de Navidad${data.demo ? ' (prueba 2025)' : ' 2026'}: esta vez no ha tocado nada. ¡Salud!`;
  try {
    if (navigator.share) await navigator.share({ title: 'Mis premios de Navidad', text: texto });
    else {
      await navigator.clipboard.writeText(texto);
      toast('Resumen copiado al portapapeles');
    }
  } catch {
    /* cancelado */
  }
}

// ---------- Ajustes ----------
const dlgAjustes = $('#sheetAjustes');
function abrirAjustes() {
  $('#chkDemo').checked = !!settings.demo;
  $('#fServidor').value = settings.apiBase || '';
  $('#fServidor').placeholder = CFG.apiBase || 'Este mismo servidor';
  $('#versionInfo').textContent = `Versión ${CFG.version}`;
  dlgAjustes.showModal();
}

function exportar() {
  const blob = new Blob([JSON.stringify({ app: 'loteria-navidad-wallet', version: 1, tickets }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'mis-decimos-navidad-2026.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}

async function importar(file) {
  try {
    const j = JSON.parse(await file.text());
    const arr = Array.isArray(j) ? j : j.tickets;
    if (!Array.isArray(arr)) throw new Error();
    const limpios = arr
      .filter((t) => /^\d{1,5}$/.test(String(t.numero)) && Number(t.importe) > 0)
      .map((t) => ({
        id: uid(),
        creado: Date.now(),
        numero: pad(t.numero),
        tipo: t.tipo === 'participacion' ? 'participacion' : 'decimo',
        cantidad: Math.max(1, parseInt(t.cantidad, 10) || 1),
        importe: round2(Number(t.importe)),
        etiqueta: String(t.etiqueta || '').slice(0, 40),
      }));
    tickets = [...limpios, ...tickets];
    save(K_TICKETS, tickets);
    render();
    toast(`Importados ${limpios.length} apuntes`);
  } catch {
    toast('El archivo no es una copia válida');
  }
}

// ---------- Utilidades ----------
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
let toastT;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2200);
}

// Cerrar hojas tocando fuera
for (const d of [dlgTicket, dlgAjustes]) {
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
}

// ---------- Eventos ----------
$('#btnAnadir').onclick = () => abrirTicket();
$('#wallet').addEventListener('click', (e) => {
  const b = e.target.closest('.ticket');
  if (b) abrirTicket(b.dataset.id);
});
form.addEventListener('submit', guardarTicket);
form.addEventListener('change', (e) => {
  if (e.target.name === 'tipo') syncForm(true);
});
$('#fCantidad').addEventListener('input', () => syncForm());
$('#fNumero').addEventListener('input', (e) => (e.target.value = e.target.value.replace(/\D/g, '').slice(0, 5)));
form.querySelectorAll('[data-step]').forEach((b) =>
  b.addEventListener('click', () => {
    const i = $('#fCantidad');
    i.value = Math.min(999, Math.max(1, (parseInt(i.value, 10) || 1) + Number(b.dataset.step)));
    syncForm();
  }),
);
$('#btnCancelar').onclick = () => dlgTicket.close();
$('#btnBorrar').onclick = () => {
  const t = tickets.find((x) => x.id === editingId);
  if (!t) return;
  if (!confirm(`¿Eliminar el ${t.numero}?`)) return;
  tickets = tickets.filter((x) => x.id !== editingId);
  save(K_TICKETS, tickets);
  dlgTicket.close();
  render();
  toast('Eliminado');
};

$('#btnPremios').onclick = () => verPremios();
$('#btnRefrescar').onclick = () => verPremios(true);
$('#btnCerrarPremios').onclick = () => dlgPremios.close();
dlgPremios.addEventListener('close', () => clearTimeout(refreshTimer));

$('#btnAjustes').onclick = abrirAjustes;
$('#btnCerrarAjustes').onclick = () => dlgAjustes.close();
$('#chkDemo').onchange = (e) => {
  settings.demo = e.target.checked;
  save(K_SETTINGS, settings);
  render();
  toast(settings.demo ? 'Modo prueba activado (sorteo 2025)' : 'Modo prueba desactivado');
};
$('#fServidor').onchange = (e) => {
  const v = e.target.value.trim();
  if (v && !/^https?:\/\/[^\s]+$/.test(v)) return toast('Escribe una URL que empiece por https://');
  settings.apiBase = v;
  save(K_SETTINGS, settings);
  toast(v ? 'Servidor guardado' : 'Servidor por defecto');
};
$('#btnExportar').onclick = exportar;
$('#fileImportar').onchange = (e) => e.target.files[0] && importar(e.target.files[0]);
$('#btnBorrarTodo').onclick = () => {
  if (!tickets.length) return toast('No hay números que borrar');
  if (!confirm('¿Borrar todos tus números? No se puede deshacer (salvo que tengas una copia).')) return;
  tickets = [];
  save(K_TICKETS, tickets);
  render();
  dlgAjustes.close();
};

// ---------- Botón "Descargar para Android" (solo en la web) ----------
(function botonApk() {
  if (esNativo()) return;
  const enAjustes = $('#btnDescargarApk');
  enAjustes.hidden = false;
  if (settings.ocultarApk) return;
  const card = $('#getApp');
  card.hidden = false;
  fetch(`${apiBase()}/api/apk`)
    .then((r) => (r.ok ? r.json() : null))
    .then((a) => {
      if (a?.version) $('#getAppSub').textContent = a.final ? `Versión ${a.version.replace(/^v/, '')} · gratis, sin anuncios` : 'Versión de prueba · gratis';
    })
    .catch(() => {});
  $('#getAppClose').addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    settings.ocultarApk = true;
    save(K_SETTINGS, settings);
    card.hidden = true;
    toast('Lo tienes también en Ajustes');
  });
})();

render();
setInterval(renderStatus, 60000);

if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Capacitor) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Feed de números premiados del Sorteo de Navidad.
// Fuente principal: servicios JSON de Loterías y Apuestas del Estado (SELAE).
//   - buscadorSorteos: datos del sorteo y premios mayores
//   - premioDecimoWeb: lista completa de números premiados con su premio total por décimo (céntimos)
// Respaldo: API pública de El País (premios mayores y consulta por número).
import { calcularDecimo, mayoresCompletos, normalizarResultados, pad, PRECIO_DECIMO } from '../public/js/engine.js';

const SELAE = 'https://www.loteriasyapuestas.es/servicios';
const ELPAIS = 'https://api.elpais.com/ws/LoteriaNavidadPremiados';

const SORTEO_FECHA = process.env.SORTEO_FECHA || '20261222'; // aaaammdd
const ID_FIJO = process.env.SELAE_ID_SORTEO || '1332409102'; // Navidad 2026
const DISABLE_ELPAIS = process.env.DISABLE_ELPAIS === '1';

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'es-ES,es;q=0.9',
  Referer: 'https://www.loteriasyapuestas.es/es/resultados/loteria-nacional/comprobar',
};

// Sorteo 2025 completo en premios mayores, para el modo demostración.
export const DEMO_2025 = {
  sorteo: { id: '1295909102', fecha: '2025-12-22 08:30:00', nombre: 'SORTEO EXTRAORDINARIO DE NAVIDAD 2025 (DEMO)' },
  resultados: {
    primero: '79432',
    segundo: '70048',
    tercero: '90693',
    cuartos: ['25508', '78477'],
    quintos: ['23112', '25412', '18669', '41716', '60649', '61366', '77715', '94273'],
    pedrea: [],
  },
};

async function getText(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

const decimoDe = (o) => (o && (o.decimo ?? o.numero ?? o.resultado)) || null;

// ---------- SELAE ----------
export function parseBuscador(json) {
  const d = Array.isArray(json) ? json[0] : json;
  if (!d || typeof d !== 'object') return null;
  const lista = (x) => (Array.isArray(x) ? x.map(decimoDe).filter(Boolean) : []);
  const resultados = normalizarResultados({
    primero: decimoDe(d.primerPremio),
    segundo: decimoDe(d.segundoPremio),
    tercero: decimoDe(Array.isArray(d.tercerosPremios) ? d.tercerosPremios[0] : d.tercerPremio),
    cuartos: lista(d.cuartosPremios),
    quintos: lista(d.quintosPremios),
    pedrea: lista(d.extraccionesDeCincoCifras),
  });
  return {
    sorteo: {
      id: d.id_sorteo,
      fecha: d.fecha_sorteo,
      nombre: d.nombre,
      estadoSelae: d.estado,
      urlListadoOficial: d.urlListadoOficial
        ? 'https://www.loteriasyapuestas.es' + encodeURI(d.urlListadoOficial)
        : null,
    },
    resultados,
  };
}

export function parseCompruebe(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.compruebe)) return null;
  const importeDecimoCent = Number(json.importePorDefecto) || PRECIO_DECIMO * 100;
  const mapa = new Map();
  for (const e of json.compruebe) {
    const n = pad(e.decimo);
    const p = Number(e.prize);
    if (!n || !Number.isFinite(p)) continue;
    // premio por décimo de 20 € en euros
    const euros = (p / importeDecimoCent) * PRECIO_DECIMO;
    mapa.set(n, (mapa.get(n) || 0) < euros ? euros : mapa.get(n));
  }
  return { mapa, total: mapa.size, drawId: json.drawIdSorteo };
}

async function selaeBuscador() {
  const urls = [
    `${SELAE}/buscadorSorteos?game_id=LNAC&celebrados=true&fechaInicioInclusiva=${SORTEO_FECHA}&fechaFinInclusiva=${SORTEO_FECHA}`,
    `${SELAE}/buscadorSorteos?game_id=LNAC&celebrados=false&fechaInicioInclusiva=${SORTEO_FECHA}&fechaFinInclusiva=${SORTEO_FECHA}`,
  ];
  let lastErr;
  for (const u of urls) {
    try {
      const j = JSON.parse(await getText(u));
      const arr = (Array.isArray(j) ? j : [j]).filter((x) => /NAVIDAD/i.test(x?.nombre || ''));
      if (arr.length) return parseBuscador(arr[0]);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Sorteo no encontrado en SELAE');
}

async function selaeCompruebe(id) {
  const txt = await getText(`${SELAE}/premioDecimoWeb?idsorteo=${id}`, 45000);
  const j = JSON.parse(txt);
  if (typeof j === 'string') throw new Error(`SELAE respondió ${j}`); // p. ej. "E019": sin datos todavía
  return parseCompruebe(j);
}

// ---------- El País ----------
function parseElPais(txt) {
  const i = txt.indexOf('=');
  return JSON.parse(i >= 0 ? txt.slice(i + 1) : txt);
}

async function elPaisResumen() {
  const j = parseElPais(await getText(`${ELPAIS}?s=1`));
  const v = (k) => (j[k] != null && Number(j[k]) >= 0 ? pad(j[k]) : null);
  const quintos = [];
  for (let k = 6; k <= 13; k++) if (v('numero' + k)) quintos.push(v('numero' + k));
  return {
    status: Number(j.status),
    resultados: normalizarResultados({
      primero: v('numero1'),
      segundo: v('numero2'),
      tercero: v('numero3'),
      cuartos: [v('numero4'), v('numero5')].filter(Boolean),
      quintos,
    }),
  };
}

const cacheElPais = new Map(); // numero -> { premio, t }
async function elPaisNumero(n) {
  const c = cacheElPais.get(n);
  if (c && Date.now() - c.t < 60000) return c.premio;
  const j = parseElPais(await getText(`${ELPAIS}?n=${Number(n)}`, 10000));
  if (j.error && Number(j.error) !== 0) throw new Error('El País error ' + j.error);
  const premio = Number(j.premio) || 0; // € por décimo de 20 €
  cacheElPais.set(n, { premio, t: Date.now() });
  return premio;
}

// ---------- Estado global ----------
const state = {
  sorteo: { id: ID_FIJO, fecha: '2026-12-22 08:30:00', nombre: 'SORTEO EXTRAORDINARIO DE NAVIDAD' },
  resultados: normalizarResultados({}),
  lista: null, // { mapa, total }
  fuente: null,
  actualizado: null,
  errores: [],
  ultimoIntento: 0,
  refrescando: null,
};

function fechaSorteoDate() {
  const f = state.sorteo.fecha || '2026-12-22 08:30:00';
  // Hora de Madrid en diciembre = UTC+1
  return new Date(f.replace(' ', 'T') + '+01:00');
}

function enDiaDeSorteo(now = new Date()) {
  const ini = fechaSorteoDate().getTime() - 30 * 60000;
  const fin = ini + 10 * 3600000;
  return now.getTime() >= ini && now.getTime() <= fin;
}

function ttl() {
  const now = Date.now();
  if (now < fechaSorteoDate().getTime() - 30 * 60000) return 6 * 3600000; // antes del sorteo
  if (enDiaDeSorteo()) return 30000; // en directo
  return 10 * 60000;
}

export function estadoSorteo() {
  const now = Date.now();
  const inicio = fechaSorteoDate().getTime();
  if (now < inicio && !state.resultados.primero) return 'pendiente';
  if (!mayoresCompletos(state.resultados)) return 'en_curso';
  if (!state.lista) return 'en_curso';
  return 'terminado';
}

async function refrescar() {
  const errores = [];
  let fuente = [];
  try {
    const b = await selaeBuscador();
    if (b) {
      state.sorteo = { ...state.sorteo, ...b.sorteo };
      if (b.resultados.primero) state.resultados = b.resultados;
      fuente.push('SELAE');
    }
  } catch (e) {
    errores.push('SELAE buscador: ' + e.message);
  }

  const empezado = Date.now() >= fechaSorteoDate().getTime() - 5 * 60000;
  if (empezado) {
    try {
      const l = await selaeCompruebe(state.sorteo.id || ID_FIJO);
      if (l && l.total > 0) {
        state.lista = l;
        if (!fuente.includes('SELAE')) fuente.push('SELAE');
      }
    } catch (e) {
      errores.push('SELAE lista: ' + e.message);
    }
    if (!DISABLE_ELPAIS && !mayoresCompletos(state.resultados)) {
      try {
        const ep = await elPaisResumen();
        const actual = state.resultados;
        // Combina: rellena lo que falte con El País
        state.resultados = normalizarResultados({
          primero: actual.primero || ep.resultados.primero,
          segundo: actual.segundo || ep.resultados.segundo,
          tercero: actual.tercero || ep.resultados.tercero,
          cuartos: actual.cuartos.length >= ep.resultados.cuartos.length ? actual.cuartos : ep.resultados.cuartos,
          quintos: actual.quintos.length >= ep.resultados.quintos.length ? actual.quintos : ep.resultados.quintos,
          pedrea: actual.pedrea,
        });
        fuente.push('El País');
      } catch (e) {
        errores.push('El País: ' + e.message);
      }
    }
  }
  state.fuente = fuente.join(' + ') || state.fuente;
  state.errores = errores;
  state.actualizado = new Date().toISOString();
}

export async function asegurarFresco(force = false) {
  const edad = Date.now() - state.ultimoIntento;
  if (!force && edad < ttl()) return;
  if (state.refrescando) return state.refrescando;
  state.ultimoIntento = Date.now();
  state.refrescando = refrescar()
    .catch((e) => state.errores.push(String(e)))
    .finally(() => (state.refrescando = null));
  // Si ya tenemos datos, no bloqueamos la respuesta más de 8 s
  const timeout = new Promise((r) => setTimeout(r, state.actualizado ? 8000 : 30000));
  return Promise.race([state.refrescando, timeout]);
}

export function resumen(demo = false) {
  if (demo) {
    return {
      demo: true,
      sorteo: DEMO_2025.sorteo,
      estado: 'terminado',
      resultados: DEMO_2025.resultados,
      listaCompleta: false,
      numPremiados: null,
      fuente: 'Demostración con los premios mayores del sorteo de 2025 (sin pedrea)',
      actualizado: null,
    };
  }
  return {
    demo: false,
    sorteo: state.sorteo,
    estado: estadoSorteo(),
    resultados: state.resultados,
    listaCompleta: !!state.lista,
    numPremiados: state.lista ? state.lista.total : null,
    fuente: state.fuente,
    actualizado: state.actualizado,
    avisos: state.errores.length ? ['Alguna fuente no respondió; se usan las demás.'] : [],
  };
}

export async function comprobar(numeros, demo = false) {
  const res = demo ? DEMO_2025.resultados : state.resultados;
  const lista = demo ? null : state.lista;
  const out = [];
  const unicos = [...new Set(numeros.map(pad).filter(Boolean))].slice(0, 500);
  for (const n of unicos) {
    const calc = calcularDecimo(n, res);
    let premio = calc.total;
    let items = calc.items;
    let fuente = demo ? 'demo' : 'cálculo con premios mayores';
    if (lista) {
      const oficial = lista.mapa.get(n);
      fuente = 'lista SELAE';
      if (oficial != null) {
        const diff = Math.round((oficial - calc.total) * 100) / 100;
        if (diff > 0) items = [...items, { concepto: diff === 100 ? 'Pedrea' : 'Pedrea / otros premios', importe: diff }];
        if (diff < 0) items = [{ concepto: 'Premio total', importe: oficial }];
        premio = oficial;
      }
    } else if (!demo && !DISABLE_ELPAIS && estadoSorteo() !== 'pendiente') {
      try {
        const ep = await elPaisNumero(n);
        if (ep > calc.total) {
          items = [...items, { concepto: ep - calc.total === 100 ? 'Pedrea' : 'Otros premios', importe: ep - calc.total }];
          premio = ep;
          fuente = 'El País';
        }
      } catch {
        /* sin respaldo */
      }
    }
    out.push({ numero: n, premioDecimo: premio, items, fuente });
  }
  return out;
}

export async function diagnostico() {
  const pruebas = {};
  const probar = async (k, u) => {
    try {
      const t = await getText(u, 10000);
      pruebas[k] = 'OK ' + t.slice(0, 160);
    } catch (e) {
      pruebas[k] = 'ERROR ' + e.message;
    }
  };
  await Promise.all([
    probar('elpais_resumen', `${ELPAIS}?s=1`),
    probar('elpais_numero', `${ELPAIS}?n=12345`),
    probar('selae_proximos', `${SELAE}/proximosv3?game_id=LNAC&num=1`),
  ]);
  return { errores: state.errores, pruebas };
}
export const _state = state; // para tests

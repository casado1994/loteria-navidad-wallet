// Motor de premios del Sorteo Extraordinario de Navidad (programa de premios 2026).
// Se usa en el servidor (Node) y en el navegador. Todos los importes son por décimo de 20 €.

export const PRECIO_DECIMO = 20;

export const PREMIOS = {
  primero: 400000,
  segundo: 125000,
  tercero: 50000,
  cuarto: 20000,
  quinto: 6000,
  pedrea: 100,
  aprox1: 2000,
  aprox2: 1250,
  aprox3: 960,
  centena: 100,
  terminacion: 100,
  reintegro: 20,
};

// Exención de IRPF por décimo (gravamen especial del 20 % sobre lo que exceda).
export const EXENTO_POR_DECIMO = 40000;
export const TIPO_GRAVAMEN = 0.2;

export function pad(n) {
  const s = String(n ?? '').replace(/\D/g, '');
  if (!s) return '';
  return s.slice(-5).padStart(5, '0');
}

export function esNumeroValido(s) {
  return /^\d{1,5}$/.test(String(s ?? '').trim());
}

const mod = (n) => ((n % 100000) + 100000) % 100000;

/**
 * Normaliza un objeto de resultados.
 * { primero, segundo, tercero, cuartos: [], quintos: [], pedrea: [] }
 */
export function normalizarResultados(r = {}) {
  const arr = (x) => (Array.isArray(x) ? x.map(pad).filter(Boolean) : []);
  return {
    primero: pad(r.primero) || null,
    segundo: pad(r.segundo) || null,
    tercero: pad(r.tercero) || null,
    cuartos: arr(r.cuartos),
    quintos: arr(r.quintos),
    pedrea: arr(r.pedrea),
  };
}

/**
 * Calcula el premio de un décimo (20 €) a partir de los números premiados conocidos.
 * Devuelve { total, items: [{ concepto, importe }] }.
 * Los premios son acumulables (p. ej. un quinto que coincide con el reintegro cobra 6.020 €).
 */
export function calcularDecimo(numero, resultados) {
  const r = normalizarResultados(resultados);
  const n = pad(numero);
  const items = [];
  const add = (concepto, importe) => items.push({ concepto, importe });
  if (!n) return { total: 0, items };

  if (r.primero === n) add('1er premio · El Gordo', PREMIOS.primero);
  if (r.segundo === n) add('2º premio', PREMIOS.segundo);
  if (r.tercero === n) add('3er premio', PREMIOS.tercero);
  r.cuartos.forEach((w) => w === n && add('4º premio', PREMIOS.cuarto));
  r.quintos.forEach((w) => w === n && add('5º premio', PREMIOS.quinto));
  if (r.pedrea.includes(n)) add('Pedrea', PREMIOS.pedrea);

  const aprox = (w, imp, label) => {
    if (!w) return;
    const v = Number(w);
    const x = Number(n);
    if (x === mod(v - 1) || x === mod(v + 1)) add(`Aproximación al ${label}`, imp);
  };
  aprox(r.primero, PREMIOS.aprox1, '1er premio');
  aprox(r.segundo, PREMIOS.aprox2, '2º premio');
  aprox(r.tercero, PREMIOS.aprox3, '3er premio');

  const centena = (w, label) => {
    if (w && w !== n && w.slice(0, 3) === n.slice(0, 3)) add(`Centena del ${label}`, PREMIOS.centena);
  };
  centena(r.primero, '1er premio');
  centena(r.segundo, '2º premio');
  centena(r.tercero, '3er premio');
  r.cuartos.forEach((w) => centena(w, '4º premio'));

  const term = (w, label) => {
    if (w && w !== n && w.slice(3) === n.slice(3)) add(`Dos últimas cifras del ${label}`, PREMIOS.terminacion);
  };
  term(r.primero, '1er premio');
  term(r.segundo, '2º premio');
  term(r.tercero, '3er premio');

  if (r.primero && r.primero !== n && r.primero[4] === n[4]) add('Reintegro', PREMIOS.reintegro);

  const total = items.reduce((s, i) => s + i.importe, 0);
  return { total, items };
}

/** Premio para un importe jugado concreto (participaciones incluidas). */
export function premioPorImporte(premioDecimo, importeJugado) {
  return (premioDecimo * Number(importeJugado || 0)) / PRECIO_DECIMO;
}

/** Retención del 20 % sobre lo que supere 40.000 € por décimo (proporcional al importe jugado). */
export function calcularNeto(bruto, importeJugado) {
  const exento = (EXENTO_POR_DECIMO * Number(importeJugado || 0)) / PRECIO_DECIMO;
  const retencion = Math.max(0, bruto - exento) * TIPO_GRAVAMEN;
  return { bruto, retencion: round2(retencion), neto: round2(bruto - retencion) };
}

export function round2(x) {
  return Math.round(x * 100) / 100;
}

/** ¿Están ya todos los premios mayores (1º–5º)? */
export function mayoresCompletos(r) {
  const x = normalizarResultados(r);
  return !!(x.primero && x.segundo && x.tercero && x.cuartos.length >= 2 && x.quintos.length >= 8);
}

// ---------- Formato de los servicios JSON de SELAE (compartido servidor / app) ----------
const decimoDe = (o) => (o && (o.decimo ?? o.numero ?? o.resultado)) || null;

export function parseBuscador(json) {
  const lista0 = Array.isArray(json) ? json : [json];
  const d = lista0.find((x) => /NAVIDAD/i.test(x?.nombre || '')) || lista0[0];
  if (!d || typeof d !== 'object') return null;
  const lista = (x) => (Array.isArray(x) ? x.map(decimoDe).filter(Boolean) : []);
  return {
    sorteo: {
      id: d.id_sorteo,
      fecha: d.fecha_sorteo,
      nombre: d.nombre,
      estadoSelae: d.estado,
      urlListadoOficial: d.urlListadoOficial ? 'https://www.loteriasyapuestas.es' + encodeURI(d.urlListadoOficial) : null,
    },
    resultados: normalizarResultados({
      primero: decimoDe(d.primerPremio),
      segundo: decimoDe(d.segundoPremio),
      tercero: decimoDe(Array.isArray(d.tercerosPremios) ? d.tercerosPremios[0] : d.tercerPremio),
      cuartos: lista(d.cuartosPremios),
      quintos: lista(d.quintosPremios),
      pedrea: lista(d.extraccionesDeCincoCifras),
    }),
  };
}

/** premioDecimoWeb → Map(numero → € por décimo de 20 €) */
export function parseCompruebe(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.compruebe)) return null;
  const importeDecimoCent = Number(json.importePorDefecto) || PRECIO_DECIMO * 100;
  const mapa = new Map();
  for (const e of json.compruebe) {
    const n = pad(e.decimo);
    const p = Number(e.prize);
    if (!n || !Number.isFinite(p)) continue;
    const euros = (p / importeDecimoCent) * PRECIO_DECIMO;
    if (!mapa.has(n) || mapa.get(n) < euros) mapa.set(n, euros);
  }
  return { mapa, total: mapa.size, drawId: json.drawIdSorteo };
}

/** Combina la lista oficial (si la hay) con el desglose calculado. */
export function comprobarNumero(numero, resultados, mapa) {
  const n = pad(numero);
  const calc = calcularDecimo(n, resultados);
  let premio = calc.total;
  let items = calc.items;
  if (mapa && mapa.has(n)) {
    const oficial = mapa.get(n);
    const diff = round2(oficial - calc.total);
    if (diff > 0) items = [...items, { concepto: diff === 100 ? 'Pedrea' : 'Pedrea / otros premios', importe: diff }];
    if (diff < 0) items = [{ concepto: 'Premio total', importe: oficial }];
    premio = oficial;
  }
  return { numero: n, premioDecimo: premio, items, fuente: mapa ? 'lista SELAE' : 'cálculo con premios mayores' };
}

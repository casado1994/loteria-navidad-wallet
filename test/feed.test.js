import test from 'node:test';
import assert from 'node:assert/strict';

// Simula las respuestas de SELAE con el formato real observado en sus servicios JSON.
const buscador = [
  {
    fecha_sorteo: '2025-12-22 08:30:00',
    id_sorteo: '1295909102',
    nombre: 'SORTEO EXTRAORDINARIO DE NAVIDAD',
    estado: 'cerrado',
    primerPremio: { decimo: '79432', prize: 40000000 },
    segundoPremio: { decimo: '70048', prize: 12500000 },
    tercerosPremios: [{ decimo: '90693', prize: 5000000 }],
    cuartosPremios: [{ decimo: '25508' }, { decimo: '78477' }],
    quintosPremios: ['23112', '25412', '18669', '41716', '60649', '61366', '77715', '94273'].map((d) => ({ decimo: d })),
    extraccionesDeCincoCifras: [],
    urlListadoOficial: '/f/loterias/documentos/Lotería Nacional/listas de premios/SM_LISTAOFICIAL.A2025.S102.pdf',
  },
];
const compruebe = {
  drawIdSorteo: '1295909102',
  importePorDefecto: 2000,
  compruebe: [
    { decimo: '079432', prize: 40000000 },
    { decimo: '012345', prize: 10000 }, // pedrea: 100 €
    { decimo: '023112', prize: 602000 },
    { decimo: '000032', prize: 12000 },
  ],
};

globalThis.fetch = async (url) => {
  const body = url.includes('buscadorSorteos') ? buscador : url.includes('premioDecimoWeb') ? compruebe : null;
  if (!body) return { ok: false, status: 404, text: async () => '' };
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
};

const { asegurarFresco, comprobar, resumen } = await import('../server/feed.js');

test('feed SELAE → estado terminado y lista completa', async () => {
  await asegurarFresco(true);
  const r = resumen();
  assert.equal(r.estado, 'terminado');
  assert.equal(r.listaCompleta, true);
  assert.equal(r.resultados.primero, '79432');
  assert.match(r.sorteo.urlListadoOficial, /^https:\/\/www\.loteriasyapuestas\.es\//);
});

test('comprobar combina lista oficial y desglose', async () => {
  const res = await comprobar(['79432', '12345', '00032', '11112', '11111', '23112']);
  const by = Object.fromEntries(res.map((x) => [x.numero, x]));
  assert.equal(by['79432'].premioDecimo, 400000);
  assert.equal(by['12345'].premioDecimo, 100);
  assert.equal(by['12345'].items.at(-1).concepto, 'Pedrea');
  assert.equal(by['00032'].premioDecimo, 120);
  assert.equal(by['11112'].premioDecimo, 20); // reintegro, aunque no venga en la lista
  assert.equal(by['11111'].premioDecimo, 0);
  assert.equal(by['23112'].premioDecimo, 6020);
});

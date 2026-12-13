import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularDecimo, calcularNeto, premioPorImporte, pad } from '../public/js/engine.js';
import { DEMO_2025, parseBuscador, parseCompruebe } from '../server/feed.js';

const R = DEMO_2025.resultados; // 1º 79432 · 2º 70048 · 3º 90693 · 4º 25508, 78477

const t = (n) => calcularDecimo(n, R).total;

test('premios mayores', () => {
  assert.equal(t('79432'), 400000);
  assert.equal(t('70048'), 125000);
  assert.equal(t('90693'), 50000);
  assert.equal(t('25508'), 20000);
  assert.equal(t('78477'), 20000);
});

test('quintos coinciden con el escrutinio oficial 2025 (6.020 € con reintegro)', () => {
  assert.equal(t('23112'), 6020);
  assert.equal(t('25412'), 6020);
  assert.equal(t('18669'), 6000);
  assert.equal(t('77715'), 6000);
});

test('aproximaciones + centena (+ reintegro cuando procede)', () => {
  // 79431: aprox 2000 + centena 100 + termina en 1 (no reintegro)
  assert.equal(t('79431'), 2100);
  // 79433: aprox 2000 + centena 100
  assert.equal(t('79433'), 2100);
  assert.equal(t('70047'), 1250 + 100);
  assert.equal(t('90694'), 960 + 100);
});

test('terminaciones y reintegro', () => {
  assert.equal(t('00032'), 120); // dos últimas del gordo (100) + reintegro (20)
  assert.equal(t('12348'), 100); // dos últimas del 2º
  assert.equal(t('12393'), 100); // dos últimas del 3º
  assert.equal(t('11112'), 20); // reintegro
  assert.equal(t('11111'), 0);
});

test('centena de los cuartos', () => {
  assert.equal(t('25500'), 100);
  assert.equal(t('78400'), 100);
});

test('vuelta de 99999 a 00000 en aproximaciones', () => {
  const r = { primero: '00000' };
  assert.equal(calcularDecimo('99999', r).items[0].concepto, 'Aproximación al 1er premio');
  assert.equal(calcularDecimo('00001', r).total, 2000 + 100);
});

test('participaciones e impuestos', () => {
  assert.equal(premioPorImporte(400000, 5), 100000);
  assert.deepEqual(calcularNeto(400000, 20), { bruto: 400000, retencion: 72000, neto: 328000 });
  assert.equal(calcularNeto(125000, 20).neto, 108000);
  assert.equal(calcularNeto(100000, 5).retencion, 18000); // exento 10.000 €
  assert.equal(calcularNeto(6000, 20).retencion, 0);
});

test('pad', () => {
  assert.equal(pad('5490'), '05490');
  assert.equal(pad('079584'), '79584');
});

test('parsers SELAE', () => {
  const b = parseBuscador([
    {
      id_sorteo: '1',
      nombre: 'SORTEO EXTRAORDINARIO DE NAVIDAD',
      primerPremio: { decimo: '79432' },
      segundoPremio: { decimo: '70048' },
      tercerosPremios: [{ decimo: '90693' }],
      cuartosPremios: [{ decimo: '25508' }, { decimo: '78477' }],
      quintosPremios: [{ decimo: '23112' }],
      extraccionesDeCincoCifras: [],
    },
  ]);
  assert.equal(b.resultados.tercero, '90693');
  assert.equal(b.resultados.cuartos.length, 2);
  const c = parseCompruebe({
    importePorDefecto: 2000,
    compruebe: [
      { decimo: '079432', prize: 40000000 },
      { decimo: '012345', prize: 10000 },
    ],
  });
  assert.equal(c.mapa.get('79432'), 400000);
  assert.equal(c.mapa.get('12345'), 100);
});

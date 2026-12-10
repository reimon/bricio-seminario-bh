import test from 'node:test';
import assert from 'node:assert/strict';
import { ANUNCIOS, ANUNCIOS_COLETA, SEMINARIO } from '../js/data.js';

test('anúncios reais têm link, preço e posição válidos', () => {
  assert.match(ANUNCIOS_COLETA, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(ANUNCIOS.length >= 200);
  const ids = new Set();
  for (const a of ANUNCIOS) {
    assert.ok(!ids.has(a.id), `id repetido ${a.id}`);
    ids.add(a.id);
    assert.match(a.url, new RegExp(`^https://www\\.quintoandar\\.com\\.br/imovel/${a.id}(/|$)`));
    assert.ok(a.aluguel > 0 && a.total >= a.aluguel, `preço inválido em ${a.id}`);
    assert.ok(['1q', '2q', '3q'].includes(a.modalidade));
    assert.ok(Math.abs(a.lat - SEMINARIO.lat) < 0.15 && Math.abs(a.lng - SEMINARIO.lng) < 0.15, `fora de BH: ${a.id}`);
    assert.ok(['rua', 'rua-sem-bairro', 'bairro'].includes(a.prec));
  }
});

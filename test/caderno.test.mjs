import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../js/caderno.js';
import { BAIRROS, IMOVEIS_CATALOGO, IMOVEIS_CATALOGO_GEO, OPCOES_MORADIA } from '../js/data.js';

const item = over => c.normalizeListing({ id: 'lst-1', title: 'Apê', rent: 2000, cond: 300, ...over });

test('contato com vários telefones gera um único WhatsApp, preferindo celular', () => {
  assert.equal(c.whatsappDigits('Diniz · (31) 3466-4704 · (31) 98837-4704'), '5531988374704');
  assert.equal(c.whatsappDigits('Secretaria · (31) 3429-5900 · (31) 7240-5524'), '553172405524');
  assert.equal(c.whatsappDigits('+55 31 99999-9999 Carlos'), '5531999999999');
  assert.equal(c.whatsappDigits('5531999999999'), '5531999999999');
  assert.equal(c.whatsappDigits('31999999999'), '5531999999999');
  assert.equal(c.whatsappDigits('falar com Carlos'), '');
});

test('todo contato do catálogo resulta no WhatsApp cadastrado', () => {
  IMOVEIS_CATALOGO.filter(i => i.whatsappRaw).forEach(i => {
    const contact = [i.responsavel, i.phone, i.whatsapp, i.email].filter(Boolean).join(' · ');
    assert.equal(c.whatsappDigits(contact), i.whatsappRaw, i.id);
  });
});

test('HTML é escapado e só links http(s) são aceitos', () => {
  assert.equal(c.esc('<img src="x">'), '&lt;img src=&quot;x&quot;&gt;');
  assert.equal(c.safeUrl('javascript:alert(1)'), '');
  assert.equal(c.safeUrl('https://a.com/x'), 'https://a.com/x');
});

test('custo de entrada indica o que falta informar', () => {
  assert.deepEqual(c.entryCost(item()), { value: 2300, missing: ['garantia', 'mudança'] });
  assert.deepEqual(c.entryCost(item({ guaranteeCost: 6000, movingCost: 800 })), { value: 9100, missing: [] });
  assert.deepEqual(c.entryCost(item({ guarantee: 'Sem garantia', movingCost: 0 })), { value: 2300, missing: [] });
  assert.equal(c.monthlyTotal(item({ rent: null })), null);
});

test('link vai e volta, com acentos, e rejeita conteúdo inválido', async () => {
  const list = [item({ notes: 'Água inclusa — ótimo 🙂', rating: 4, school: true })];
  assert.deepEqual(await c.decodeShareHash(await c.encodeShareHash(list)), list);
  assert.equal(await c.decodeShareHash('#outra-coisa'), null);
  await assert.rejects(c.decodeShareHash('#caderno=z.AAAA'));
  await assert.rejects(c.decodeShareHash('#caderno=x.AAAA'));
});

test('normalização descarta id, status e nota inválidos', () => {
  const n = item({ id: '"><script>', status: 'x', rating: 99, url: 'javascript:1' });
  assert.match(n.id, /^lst-[\w-]+$/);
  assert.equal(n.status, 'Analisando');
  assert.equal(n.rating, null);
  assert.equal(n.url, '');
});

test('mescla mantém a edição mais recente e não apaga', () => {
  const local = [item({ updatedAt: 5 }), item({ id: 'lst-2' })];
  const newer = c.mergeListings(local, [item({ title: 'Novo', updatedAt: 9 }), item({ id: 'lst-3' })]);
  assert.deepEqual([newer.added, newer.updated, newer.listings.length], [1, 1, 3]);
  assert.equal(newer.listings[0].title, 'Novo');
  assert.equal(c.mergeListings(local, [item({ title: 'Velho', updatedAt: 1 })]).listings[0].title, 'Apê');
});

test('campus não tem preço inventado e toda referência tem bairro', () => {
  const campus = IMOVEIS_CATALOGO.filter(i => i.campus);
  assert.equal(campus.length, 2);
  campus.forEach(i => assert.equal(i.rent, null));
  OPCOES_MORADIA.filter(o => o.id.startsWith('op-campus')).forEach(o => assert.equal(o.custoRef, null));
  const ids = new Set(BAIRROS.map(b => b.id));
  IMOVEIS_CATALOGO.forEach(i => assert.ok(ids.has(i.bairroId), i.id));
});

test('todas as moradias têm pino próprio, e a distância sai do centro do bairro', () => {
  assert.equal(IMOVEIS_CATALOGO_GEO.length, IMOVEIS_CATALOGO.length);
  assert.equal(new Set(IMOVEIS_CATALOGO_GEO.map(i => `${i.pinLat},${i.pinLng}`)).size, IMOVEIS_CATALOGO.length);
  IMOVEIS_CATALOGO_GEO.forEach(i => {
    const expected = i.campus ? 0 : BAIRROS.find(b => b.id === i.bairroId).straightKm;
    assert.equal(i.straightKm, expected, i.id);
  });
});

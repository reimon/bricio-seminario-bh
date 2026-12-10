// Regras do caderno de imóveis (sem DOM): validação, custos, contato e link de compartilhamento.

export const STATUS = ['Analisando', 'WhatsApp enviado', 'Visita agendada', 'Visitado - Gostei', 'Descartado'];
export const GARANTIAS = ['A confirmar', 'Caução', 'Seguro-fiança', 'Fiador', 'Título de capitalização', 'Sem garantia'];
export const MAX_LISTINGS = 200;

const HASH_KEY = 'caderno=';

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

export function safeUrl(value) {
  try {
    const u = new URL(String(value ?? '').trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

// Campo vazio é "não informado" (null), diferente de zero.
export function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export function newListingId() {
  return `lst-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Aceita registros antigos do navegador e dados vindos de um link; devolve só campos conhecidos.
export function normalizeListing(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = text(raw.title, 200);
  if (!title) return null;
  const rating = numOrNull(raw.rating);
  return {
    id: /^lst-[\w-]{1,60}$/.test(raw.id) ? raw.id : newListingId(),
    title,
    bairro: text(raw.bairro, 80),
    rent: numOrNull(raw.rent),
    cond: numOrNull(raw.cond),
    contact: text(raw.contact, 300),
    url: safeUrl(raw.url),
    notes: text(raw.notes, 2000),
    status: STATUS.includes(raw.status) ? raw.status : STATUS[0],
    estimated: raw.estimated === true,
    checkedAt: /^\d{4}-\d{2}-\d{2}$/.test(raw.checkedAt) ? raw.checkedAt : '',
    walkMin: numOrNull(raw.walkMin),
    guarantee: GARANTIAS.includes(raw.guarantee) ? raw.guarantee : GARANTIAS[0],
    guaranteeCost: numOrNull(raw.guaranteeCost),
    movingCost: numOrNull(raw.movingCost),
    rating: rating >= 1 && rating <= 5 ? Math.round(rating) : null,
    school: raw.school === true,
    health: raw.health === true,
    pediatric: raw.pediatric === true,
    updatedAt: numOrNull(raw.updatedAt) ?? 0
  };
}

export function normalizeListings(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_LISTINGS).map(normalizeListing).filter(Boolean);
}

export function monthlyTotal(it) {
  return it.rent === null ? null : it.rent + (it.cond ?? 0);
}

// Entrada = primeiro mês + garantia + mudança. "missing" lista o que ainda falta para o valor ser completo.
export function entryCost(it) {
  const month = monthlyTotal(it);
  const guarantee = it.guarantee === 'Sem garantia' ? 0 : it.guaranteeCost;
  const missing = [];
  if (month === null) missing.push('aluguel');
  if (guarantee === null) missing.push('garantia');
  if (it.movingCost === null) missing.push('mudança');
  return { value: (month ?? 0) + (guarantee ?? 0) + (it.movingCost ?? 0), missing };
}

// Um contato pode ter vários telefones: escolhe um só, preferindo celular.
export function whatsappDigits(contact) {
  const found = String(contact ?? '').match(/(?<!\d)(?:\+?55[\s-]*)?\(?\d{2}\)?[\s-]*9?[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g) || [];
  const phones = found.map(p => {
    const d = p.replace(/\D/g, '');
    return d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
  }).filter(d => d.length === 10 || d.length === 11);
  const best = phones.find(d => d.length === 11) || phones.find(d => /[6-9]/.test(d[2])) || phones[0];
  return best ? `55${best}` : '';
}

// Junta por id; em conflito vale a edição mais recente. Nunca apaga o que já existe aqui.
export function mergeListings(local, incoming) {
  const result = local.slice();
  let added = 0;
  let updated = 0;
  incoming.forEach(item => {
    const idx = result.findIndex(x => x.id === item.id);
    if (idx < 0) {
      if (result.length >= MAX_LISTINGS) return;
      result.push(item);
      added++;
    } else if (item.updatedAt > result[idx].updatedAt) {
      result[idx] = item;
      updated++;
    }
  });
  return { listings: result, added, updated };
}

function toBase64Url(bytes) {
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

async function pipe(bytes, transform) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}

// Os dados vão depois do "#", parte do endereço que o navegador não envia ao servidor.
export async function encodeShareHash(listings) {
  const bytes = new TextEncoder().encode(JSON.stringify(listings));
  if (typeof CompressionStream === 'undefined') return `#${HASH_KEY}j.${toBase64Url(bytes)}`;
  return `#${HASH_KEY}z.${toBase64Url(await pipe(bytes, new CompressionStream('gzip')))}`;
}

// null = o endereço não traz caderno; erro = link incompleto ou corrompido.
export async function decodeShareHash(hash) {
  const body = String(hash ?? '').replace(/^#/, '');
  if (!body.startsWith(HASH_KEY)) return null;
  const payload = body.slice(HASH_KEY.length);
  let bytes = fromBase64Url(payload.slice(2));
  if (payload.startsWith('z.')) bytes = await pipe(bytes, new DecompressionStream('gzip'));
  else if (!payload.startsWith('j.')) throw new Error('Formato de link desconhecido');
  const listings = normalizeListings(JSON.parse(new TextDecoder().decode(bytes)));
  if (!listings.length) throw new Error('Link sem imóveis');
  return listings;
}

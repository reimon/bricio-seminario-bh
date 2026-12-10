import {
  SEMINARIO,
  BAIRROS,
  OPCOES_MORADIA,
  IMOVEIS_CATALOGO,
  IMOVEIS_CATALOGO_GEO,
  ANUNCIOS,
  ANUNCIOS_COLETA,
  IGREJAS,
  IMOBILIARIAS,
  ESTACOES_METRO,
  CHECKLIST_VISITA
} from './data.js?v=3';
import { RealMapController } from './map.js?v=3';
import {
  STATUS,
  GARANTIAS,
  MAX_LISTINGS,
  esc,
  newListingId,
  normalizeListing,
  normalizeListings,
  monthlyTotal,
  entryCost,
  whatsappDigits,
  mergeListings,
  encodeShareHash,
  decodeShareHash
} from './caderno.js?v=3';

const STORAGE_KEY = 'bricio_seminario_bh_state_v2';

const ALL_ENTITIES = [
  { ...SEMINARIO, straightKm: 0, estRoadKm: 0, walkMin: 0, bikeMin: 0, carMin: 0 },
  ...BAIRROS,
  ...IMOVEIS_CATALOGO_GEO,
  ...ANUNCIOS,
  ...IGREJAS,
  ...IMOBILIARIAS,
  ...ESTACOES_METRO
];
const ENTITY_MAP = new Map(ALL_ENTITIES.map(e => [e.id, e]));

const DEFAULT_PERSISTED = {
  favorites: ['b-santacruz', 'b-mariavirginia'],
  compare: ['b-santacruz', 'b-mariavirginia', 'b-saopaulo'],
  listings: [],
  compareListings: [],
  checklist: {}
};

// Antes, itens do catálogo eram salvos como se fossem anúncios (e o campus, com preço inventado).
function markOldReference(it) {
  const ref = it.updatedAt === 0 && IMOVEIS_CATALOGO.find(x => x.title === it.title);
  return ref ? { ...it, estimated: true, rent: ref.rent, cond: ref.cond } : it;
}

function loadPersisted() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_PERSISTED);
    const parsed = JSON.parse(raw);
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      compare: Array.isArray(parsed.compare) ? parsed.compare.slice(0, 3) : DEFAULT_PERSISTED.compare,
      listings: normalizeListings(parsed.listings).map(markOldReference),
      compareListings: Array.isArray(parsed.compareListings) ? parsed.compareListings.slice(0, 3) : [],
      checklist: parsed.checklist && typeof parsed.checklist === 'object' ? parsed.checklist : {}
    };
  } catch {
    return structuredClone(DEFAULT_PERSISTED);
  }
}

const state = {
  tab: 'mapa',
  roomMode: '2q',       // 'quarto' | '1q' | '2q' | '3q' (foco inicial família: Brício, Tammy & Elyan)
  maxTotalBudget: 2800, // Orçamento total mensal (Aluguel + Condomínio)
  commuteMode: 'any',   // 'any' | 'walk' | 'metro' | 'car'
  selectedId: 'b-santacruz',
  routeInfo: null,
  bairroFilter: 'all',
  bairroSort: 'score',
  bairroSearch: '',
  imovelFilter: 'all',
  imovelSort: 'price',
  imovelSearch: '',
  anuncioScope: 'perfil', // 'perfil' (filtros do topo) | 'todos'
  anuncioSort: 'price',
  anuncioSearch: '',
  editingId: null,
  pendingImport: null,
  persisted: loadPersisted()
};

function savePersisted() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.persisted));
    return true;
  } catch {
    return false;
  }
}

function fmtMoney(v) {
  return 'R$ ' + Math.round(v).toLocaleString('pt-BR');
}

function fmtMoneyOr(v, fallback = 'A confirmar') {
  return v === null || v === undefined ? fallback : fmtMoney(v);
}

function fmtDate(iso) {
  return iso.split('-').reverse().join('/');
}

function todayIso() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function nearbyUrl(what, bairro) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${what} perto de ${bairro}, Belo Horizonte - MG`)}`;
}

function familyLinks(bairro) {
  return [['Escola / creche', 'escola infantil e creche'], ['Posto de saúde', 'centro de saúde'], ['Pediatra', 'pediatra']]
    .map(([label, q]) => `<a class="btn btn-xs btn-secondary" href="${esc(nearbyUrl(q, bairro))}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    .join('');
}

function fmtKm(v) {
  return Number(v).toFixed(2).replace('.', ',') + ' km';
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
}

function copyText(text, label = 'Copiado!') {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(label)).catch(() => fallbackCopy(text, label));
  } else {
    fallbackCopy(text, label);
  }
}

function fallbackCopy(text, label) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
  showToast(label);
}

function gmapsRouteUrl(item, travelMode = 'walking') {
  let origin = encodeURIComponent(`Bairro ${item.name}, Belo Horizonte - MG`);
  if (item.address) origin = encodeURIComponent(item.address);
  else if (item.type === 'anuncio') origin = encodeURIComponent(`${item.rua ? `${item.rua}, ` : ''}${item.bairro}, Belo Horizonte - MG`);
  const dest = encodeURIComponent('Rua Joviano Naves, 301 - Palmares, Belo Horizonte - MG');
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}&travelmode=${travelMode}`;
}

function wazeUrl(item) {
  if (!item.lat || !item.lng) return '#';
  return `https://waze.com/ul?ll=${item.lat},${item.lng}&navigate=yes`;
}

function roomModeLabel(mode = state.roomMode) {
  if (mode === 'quarto') return 'Quarto / República';
  if (mode === '1q') return 'Kitnet / 1Q';
  if (mode === '2q') return 'Apê 2Q';
  return 'Casa / 3+Q';
}

function getBairroCost(b, mode = state.roomMode) {
  let rentMin = b.rent1Min;
  let rentMax = b.rent1Max;
  let condEstMin = Math.round(b.condMin * 0.4);
  let condEstAvg = Math.round((b.condMin + b.condMax) * 0.35);

  if (mode === 'quarto') {
    rentMin = b.roomMin;
    rentMax = b.roomMax;
    condEstMin = 0; // repúblicas/quartos normalmente já incluem taxas
    condEstAvg = 50;
  } else if (mode === '2q') {
    rentMin = b.rent2Min;
    rentMax = b.rent2Max;
    condEstMin = b.condMin;
    condEstAvg = Math.round((b.condMin + b.condMax) * 0.5);
  } else if (mode === '3q') {
    rentMin = b.rent3Min;
    rentMax = b.rent3Max;
    condEstMin = b.condMin;
    condEstAvg = Math.round((b.condMin + b.condMax) * 0.55);
  }

  const totalMin = rentMin + condEstMin;
  // Realistic comfortable entry cost (35% into the range + typical condo) so the budget slider actively filters neighborhoods
  const totalTypical = Math.round(rentMin + (rentMax - rentMin) * 0.25) + condEstAvg;
  return { rentMin, rentMax, condEstAvg, totalMin, totalTypical };
}

function evaluateBairro(b) {
  const cost = getBairroCost(b, state.roomMode);
  const unlimited = state.maxTotalBudget >= 5500;
  const fitsBudget = unlimited || cost.totalTypical <= state.maxTotalBudget;

  let fitsCommute = true;
  if (state.commuteMode === 'walk') {
    fitsCommute = !b.crossesAnel && b.straightKm <= 1.85;
  } else if (state.commuteMode === 'metro') {
    fitsCommute = b.metroNear || b.straightKm <= 1.5;
  } else if (state.commuteMode === 'car') {
    fitsCommute = b.carMin <= 15;
  }

  let score = 100;
  score -= b.straightKm * 17;
  score -= (cost.totalTypical / 1000) * 12;
  if (b.crossesAnel) score -= state.commuteMode === 'walk' ? 38 : 8;
  if (b.metroNear) score += state.commuteMode === 'metro' ? 18 : 6;
  if (!fitsBudget) score -= 50;
  if (!fitsCommute) score -= 38;

  return {
    ...b,
    cost,
    fitsBudget,
    fitsCommute,
    fitsAll: fitsBudget && fitsCommute,
    score: Math.round(score)
  };
}

function getRankedBairros() {
  return BAIRROS.map(evaluateBairro).sort((a, b) => b.score - a.score);
}

function buildWhatsAppMessage(bairroName = '') {
  const tipo = roomModeLabel();
  const regiao = bairroName
    ? `no bairro ${bairroName} (ou vizinhos)`
    : 'nos bairros Palmares, Santa Cruz, Maria Virgínia, Ipiranga, São Paulo, União ou Cidade Nova';
  const orc = state.maxTotalBudget >= 5500 ? 'flexível' : `até ${fmtMoney(state.maxTotalBudget)} (aluguel + condomínio)`;
  return `Olá! Estou buscando ${tipo} para alugar próximo ao Seminário Presbiteriano (Rua Joviano Naves, 301 – Palmares, BH), de preferência ${regiao}, com orçamento total de ${orc}. Vocês têm opções disponíveis?`;
}

let mapCtrl = null;

// "Floresta" e "Colégio Batista" aparecem juntos na lista de bairros
const BAIRRO_BY_NAME = new Map(BAIRROS.flatMap(b => b.name.split(' / ').map(n => [n, b])));

// Anúncio real dentro dos filtros do topo: tipo de moradia, orçamento total e meio de transporte
function anuncioFits(a, ranked) {
  if (a.modalidade !== state.roomMode) return false;
  if (state.maxTotalBudget < 5500 && a.total > state.maxTotalBudget) return false;
  if (state.commuteMode === 'any') return true;
  const b = BAIRRO_BY_NAME.get(a.bairro);
  if (b) return ranked.find(r => r.id === b.id).fitsCommute;
  return state.commuteMode === 'car' && a.carMin <= 15;
}

let rankedCache = [];

function syncDecisionUI() {
  const ranked = getRankedBairros();
  rankedCache = ranked;
  const matching = ranked.filter(b => b.fitsAll);
  const matchSet = new Set(matching.map(b => b.id));

  const readout = document.getElementById('budget-readout');
  if (readout) {
    readout.textContent = state.maxTotalBudget >= 5500
      ? 'Sem limite'
      : `Até ${fmtMoney(state.maxTotalBudget)}/mês`;
  }

  const slider = document.getElementById('budget-slider');
  if (slider && Number(slider.value) !== state.maxTotalBudget) {
    slider.value = String(state.maxTotalBudget);
  }

  document.querySelectorAll('[data-budget-preset]').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.budgetPreset) === state.maxTotalBudget);
  });

  const matchCountEl = document.getElementById('match-count');
  const matchSubEl = document.getElementById('match-sub');
  const summaryBox = document.getElementById('match-summary-box');
  if (matchCountEl) matchCountEl.textContent = `${matching.length} / ${BAIRROS.length}`;
  if (matchSubEl) {
    matchSubEl.textContent = matching.length === 0
      ? 'aumente o orçamento ou mude o tipo'
      : (matching.length === 1 ? 'bairro dentro do perfil' : 'bairros dentro do perfil');
  }
  if (summaryBox) {
    summaryBox.style.background = matching.length === 0 ? 'var(--amber-soft)' : 'var(--brand-soft)';
    summaryBox.style.borderColor = matching.length === 0 ? 'var(--amber-border)' : 'var(--brand-border)';
  }

  document.querySelectorAll('[data-room-mode]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.roomMode === state.roomMode);
  });

  if (mapCtrl) {
    mapCtrl.updateBairroMarkers({
      roomMode: state.roomMode,
      matchSet,
      commuteBairros: new Set(ranked.filter(b => b.fitsCommute).map(b => b.name)),
      anuncioIds: new Set(ANUNCIOS.filter(a => anuncioFits(a, ranked)).map(a => a.id)),
      selectedId: state.selectedId,
      maxTotalBudget: state.maxTotalBudget
    });
  }

  renderTop3(ranked);
  renderOpcoesMoradia();
  renderInspector();
  if (state.tab === 'imoveis') renderImoveisTab();
  if (state.tab === 'anuncios') renderAnunciosTab();
  if (state.tab === 'bairros') renderBairrosTab();
  if (state.tab === 'imobiliarias') renderImobiliariasTab();
  if (state.tab === 'comparar') renderCompareTab();
  updateNavCounts();
}

function updateNavCounts() {
  document.getElementById('count-imoveis').textContent = IMOVEIS_CATALOGO.length;
  document.getElementById('count-anuncios').textContent = ANUNCIOS.length;
  document.getElementById('count-bairros').textContent = BAIRROS.length;
  document.getElementById('count-compare').textContent = state.persisted.compare.length + state.persisted.compareListings.length;
  document.getElementById('count-caderno').textContent = state.persisted.listings.length;
}

function selectEntity(id, { fly = false, switchToMap = false } = {}) {
  const target = ENTITY_MAP.get(id);
  if (!target) return;
  state.selectedId = id;
  if (switchToMap && state.tab !== 'mapa') {
    switchTab('mapa');
  }
  syncDecisionUI();
  if (mapCtrl && target.lat && target.lng) {
    mapCtrl.focusPoint(target, fly);
  }
}

function renderTop3(ranked) {
  const container = document.getElementById('top3-grid');
  const top3 = ranked.slice(0, 3);
  container.innerHTML = top3.map((b, idx) => {
    const church = ENTITY_MAP.get(b.nearestChurchId);
    const statusBadge = b.fitsAll
      ? '<span class="badge badge-green">Cabe no orçamento</span>'
      : `<span class="badge badge-amber">${b.fitsBudget ? 'Trajeto fora do perfil' : 'Acima do teto'}</span>`;

    return `
      <article class="card card-hover top3-card">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <span class="rank-num">#${idx + 1} Recomendado</span>
            ${statusBadge}
          </div>
          <h3 style="font-family:var(--font-serif);font-size:20px;margin:0 0 4px;line-height:1.15;">${b.name}</h3>
          <div style="font-family:var(--font-mono);font-size:12px;color:var(--ink-secondary);margin-bottom:10px;">
            ${fmtKm(b.straightKm)} reta · ~${b.walkMin} min a pé · ~${b.carMin} min carro
          </div>
          <div class="metric-grid" style="margin-bottom:10px;">
            <div class="metric-box">
              <div class="metric-label">${roomModeLabel()}</div>
              <div class="metric-val">${fmtMoney(b.cost.rentMin)}–${fmtMoney(b.cost.rentMax)}</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Total típico c/ taxas</div>
              <div class="metric-val" style="color:var(--brand);">~${fmtMoney(b.cost.totalTypical)}</div>
            </div>
          </div>
          <p style="font-size:12.5px;color:var(--ink-secondary);margin:0;">
            <strong style="color:var(--ink);">Por que vale a pena:</strong> ${b.pros}
          </p>
          <p style="font-size:12px;color:var(--ink-muted);margin:6px 0 0;">
            Igreja próxima: <strong style="color:var(--ink-secondary);">${church ? church.short : ''}</strong> · ${b.metroInfo}
          </p>
        </div>
        <div class="card-divider">
          <button class="btn btn-primary btn-sm" data-select-map="${b.id}">Ver rota</button>
          <a class="btn btn-secondary btn-sm" href="${state.roomMode === 'quarto' ? b.portals.webquarto : b.portals.olx}" target="_blank" rel="noopener noreferrer">${state.roomMode === 'quarto' ? 'WebQuarto' : 'OLX'}</a>
          <a class="btn btn-secondary btn-sm" href="${b.portals.quintoandar}" target="_blank" rel="noopener noreferrer">QuintoAndar</a>
          <a class="btn btn-secondary btn-sm" href="${b.portals.zap}" target="_blank" rel="noopener noreferrer">ZAP</a>
        </div>
      </article>
    `;
  }).join('');

  container.querySelectorAll('[data-select-map]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectEntity(btn.dataset.selectMap, { fly: true });
      document.getElementById('map-anchor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

function renderOpcoesMoradia() {
  const grid = document.getElementById('opcoes-moradia-grid');
  if (!grid) return;

  grid.innerHTML = OPCOES_MORADIA.map(op => {
    const unknown = op.custoRef === null;
    const fits = unknown || state.maxTotalBudget >= 5500 || op.custoRef <= state.maxTotalBudget;
    return `
      <article class="card card-hover entity-card" style="${fits ? '' : 'opacity:0.65;'}">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <span class="badge badge-green">${op.modalidade}</span>
            <span class="badge ${fits && !unknown ? 'badge-blue' : 'badge-slate'}">${unknown ? 'Preço a consultar' : (fits ? 'Dentro do orçamento' : 'Acima do teto')}</span>
          </div>
          <h3 style="font-family:var(--font-serif);font-size:18px;margin:0 0 4px;">${op.titulo}</h3>
          <div style="font-family:var(--font-mono);font-size:12.5px;font-weight:700;color:var(--brand);margin-bottom:6px;">
            ${op.faixaMensal}
          </div>
          <p style="font-size:12.5px;color:var(--ink-secondary);margin:0 0 6px;">${op.descricao}</p>
          <div style="font-size:12px;color:var(--ink-muted);">
            <strong style="color:var(--ink);">Destaque:</strong> ${op.destaque}
          </div>
        </div>
        <div class="card-divider">
          <a class="btn btn-primary btn-sm" href="${op.contatoHref}" target="_blank" rel="noopener noreferrer">${op.contatoLabel}</a>
          <a class="btn btn-secondary btn-sm" href="${op.portalHref}" target="_blank" rel="noopener noreferrer">${op.portalLabel}</a>
        </div>
      </article>
    `;
  }).join('');
}

function renderInspector() {
  const panel = document.getElementById('inspector-panel');
  const item = ENTITY_MAP.get(state.selectedId) || SEMINARIO;
  const isFav = state.persisted.favorites.includes(item.id);

  let badgeHtml = '';
  if (item.type === 'objetivo') badgeHtml = '<span class="badge badge-green">Objetivo Central · Seminário</span>';
  else if (item.type === 'moradia') badgeHtml = `<span class="badge badge-green">${item.modalidadeLabel} · ${item.bairro}</span>`;
  else if (item.type === 'anuncio') badgeHtml = `<span class="badge badge-red">Anúncio real · ${esc(item.bairro)}</span>`;
  else if (item.type === 'bairro') badgeHtml = item.group === 'divisa'
    ? '<span class="badge badge-green">Bairro · Divisa Direta</span>'
    : '<span class="badge badge-blue">Bairro · 5 a 15 min</span>';
  else if (item.type === 'igreja') badgeHtml = '<span class="badge badge-amber">Igreja Presbiteriana (IPB)</span>';
  else if (item.type === 'imobiliaria') badgeHtml = '<span class="badge badge-slate">Imobiliária Local</span>';
  else badgeHtml = '<span class="badge badge-blue">Metrô / Referência</span>';

  let routeHtml = '';
  if (item.id === SEMINARIO.id || item.campus) {
    routeHtml = `
      <div class="alert-box alert-box-green">
        <strong>Moradia no próprio campus:</strong> ${SEMINARIO.campusHousing}
      </div>
    `;
  } else if (item.lat) {
    const r = state.routeInfo;
    const mode = mapCtrl ? mapCtrl.routeMode : 'foot';
    const distDisplay = r ? fmtKm(r.distanceKm) : `~${fmtKm(item.estRoadKm)}`;
    const minDisplay = r ? `${r.durationMin} min` : `~${mode === 'foot' ? item.walkMin : item.carMin} min`;
    const sourceTag = r?.loading
      ? 'Calculando rota real pelas ruas...'
      : (r?.isRealStreet ? 'Rota real pelas ruas (OpenStreetMap)' : 'Estimativa a partir da distância em linha reta');
    const fromBairro = item.type === 'bairro' || item.type === 'moradia' || (item.type === 'anuncio' && item.prec === 'bairro');
    const originNote = fromBairro ? ' · saindo do centro do bairro' : (item.type === 'anuncio' ? ' · saindo da rua do anúncio' : '');

    routeHtml = `
      <div class="route-box">
        <div class="route-mode-tabs">
          <button class="route-mode-btn ${mode === 'foot' ? 'active' : ''}" data-route-mode="foot">Trajeto a pé</button>
          <button class="route-mode-btn ${mode === 'driving' ? 'active' : ''}" data-route-mode="driving">Carro / Moto</button>
        </div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
          <div>
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--brand);letter-spacing:0.04em;">Até o Seminário RDNE</div>
            <div style="font-family:var(--font-mono);font-size:18px;font-weight:700;color:var(--ink);">${distDisplay} · ${minDisplay}</div>
          </div>
          <div style="text-align:right;font-family:var(--font-mono);font-size:11.5px;color:var(--ink-secondary);">
            Linha reta: ${fmtKm(item.straightKm)}<br>Bike: ~${item.bikeMin} min
          </div>
        </div>
        <div style="font-size:11px;color:var(--ink-secondary);margin-top:4px;">${sourceTag}${originNote}</div>
      </div>
    `;
  }

  let detailsHtml = '';
  if (item.type === 'anuncio') {
    detailsHtml = `
      <div class="alert-box"><strong>Anúncio real do QuintoAndar, visto em ${fmtDate(ANUNCIOS_COLETA)}.</strong> Pode já ter sido alugado: confira no link antes de contar com ele.${item.prec === 'bairro' ? ' A rua não foi achada no mapa, então o pino fica no centro do bairro.' : ''}</div>
      <div class="metric-grid">
        <div class="metric-box">
          <div class="metric-label">Total/mês no anúncio</div>
          <div class="metric-val" style="color:var(--brand);">${fmtMoney(item.total)}</div>
          <div class="metric-sub">aluguel ${fmtMoney(item.aluguel)} + condomínio, IPTU e taxas</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Imóvel</div>
          <div class="metric-val" style="font-size:13px;">${esc(item.title)}</div>
          <div class="metric-sub">${item.vagas === null ? 'vaga não informada' : (item.vagas ? `${item.vagas} vaga${item.vagas > 1 ? 's' : ''}` : 'sem vaga')}${item.mobiliado ? ' · mobiliado' : ''}</div>
        </div>
      </div>
      <div class="info-list">
        <div class="info-row"><strong>Endereço</strong><span>${item.rua ? `${esc(item.rua)}, ` : ''}${esc(item.bairro)} (número só no anúncio)</span></div>
      </div>
      <div class="card-divider">
        <a class="btn btn-primary btn-sm" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Ver anúncio no QuintoAndar</a>
        <a class="btn btn-secondary btn-sm" href="${gmapsRouteUrl(item, 'walking')}" target="_blank" rel="noopener noreferrer">Rota Google Maps</a>
        <button class="btn btn-secondary btn-sm" data-save-anuncio="${item.id}">+ Caderno</button>
      </div>
    `;
  } else if (item.type === 'moradia') {
    const total = monthlyTotal(item);
    const waText = encodeURIComponent(`Olá! Vi a referência "${item.title}" (${item.bairro}, ${item.rua}) e gostaria de verificar unidades disponíveis para locação próximo ao Seminário RDNE. Podemos conversar?`);
    detailsHtml = `
      ${item.campus ? '' : '<div class="alert-box"><strong>Referência de preço, não é anúncio.</strong> O pino mostra uma posição aproximada no bairro.</div>'}
      <div class="metric-grid">
        <div class="metric-box">
          <div class="metric-label">Total estimado/mês</div>
          <div class="metric-val" style="color:var(--brand);">${total === null ? item.totalLabel : `~${fmtMoney(total)}/mês`}</div>
          <div class="metric-sub">${total === null ? 'na secretaria do Seminário' : `Alug. ${fmtMoney(item.rent)} + Cond. ${fmtMoney(item.cond)}`}</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Quartos / Área</div>
          <div class="metric-val" style="font-size:13px;">${item.quartos}</div>
          <div class="metric-sub">${item.area} · ${item.vagas}</div>
        </div>
      </div>

      <div class="info-list">
        <div class="info-row"><strong>${item.campus ? 'Endereço' : 'Região de referência'}</strong><span>${item.rua}</span></div>
        <div class="info-row"><strong>Detalhes</strong><span>${item.detalhes}</span></div>
        <div class="info-row">
          <strong>${item.campus ? 'Contato' : 'Quem consultar sobre imóveis assim'} (${item.responsavel})</strong>
          <span>
            ${item.phone ? `Tel: <a href="tel:+${item.phoneRaw}"><strong>${item.phone}</strong></a>` : ''}
            ${item.whatsapp ? ` · WhatsApp: <a href="https://wa.me/${item.whatsappRaw}?text=${waText}" target="_blank" rel="noopener noreferrer"><strong>${item.whatsapp}</strong></a>` : ''}
            ${item.email ? `<br>E-mail: <a href="mailto:${item.email}">${item.email}</a>` : ''}
          </span>
        </div>
      </div>

      <div class="card-divider">
        ${item.phoneRaw ? `<a class="btn btn-primary btn-sm" href="tel:+${item.phoneRaw}">Ligar ${item.phone}</a>` : ''}
        ${item.whatsappRaw ? `<a class="btn btn-soft btn-sm" href="https://wa.me/${item.whatsappRaw}?text=${waText}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
        ${item.email ? `<a class="btn btn-secondary btn-sm" href="mailto:${item.email}">E-mail</a>` : ''}
        <a class="btn btn-secondary btn-sm" href="${item.url}" target="_blank" rel="noopener noreferrer">${item.campus ? 'Site' : 'Buscar anúncios'}</a>
        <button class="btn btn-secondary btn-sm" data-save-moradia="${item.id}">+ Caderno</button>
      </div>
    `;
  } else if (item.type === 'bairro') {
    const church = ENTITY_MAP.get(item.nearestChurchId);
    const imobs = item.nearestImobIds.map(id => ENTITY_MAP.get(id)).filter(Boolean);
    const inCompare = state.persisted.compare.includes(item.id);
    const waText = encodeURIComponent(buildWhatsAppMessage(item.name));

    detailsHtml = `
      <div class="metric-grid">
        <div class="metric-box">
          <div class="metric-label">Quarto / República</div>
          <div class="metric-val">${fmtMoney(item.roomMin)}–${fmtMoney(item.roomMax)}</div>
          <div class="metric-sub">geralmente c/ contas</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Kitnet / 1 Quarto</div>
          <div class="metric-val">${fmtMoney(item.rent1Min)}–${fmtMoney(item.rent1Max)}</div>
          <div class="metric-sub">aluguel base/mês</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Apê 2 Quartos</div>
          <div class="metric-val">${fmtMoney(item.rent2Min)}–${fmtMoney(item.rent2Max)}</div>
          <div class="metric-sub">cond. ~${fmtMoney(item.condMin)}–${fmtMoney(item.condMax)}</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Casa / 3+ Quartos</div>
          <div class="metric-val">${fmtMoney(item.rent3Min)}–${fmtMoney(item.rent3Max)}</div>
          <div class="metric-sub">família ou república</div>
        </div>
      </div>

      ${item.crossesAnel ? `
        <div class="alert-box">
          <strong>Atenção ao Anel Rodoviário:</strong> este bairro fica do outro lado do Anel. Confira a passarela ou prefira metrô/ônibus/moto.
        </div>
      ` : ''}

      <div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--ink-muted);margin-bottom:6px;">
          Buscar imóveis disponíveis em ${item.name}
        </div>
        <div class="portal-links-grid">
          <a class="btn btn-primary btn-sm" href="${item.portals.olx}" target="_blank" rel="noopener noreferrer">OLX (Imóveis)</a>
          <a class="btn btn-soft btn-sm" href="${item.portals.webquarto}" target="_blank" rel="noopener noreferrer">WebQuarto (Quartos)</a>
          <a class="btn btn-secondary btn-sm" href="${item.portals.quintoandar}" target="_blank" rel="noopener noreferrer">QuintoAndar</a>
          <a class="btn btn-secondary btn-sm" href="${item.portals.zap}" target="_blank" rel="noopener noreferrer">ZAP Imóveis</a>
          <a class="btn btn-secondary btn-sm" href="${item.portals.vivareal}" target="_blank" rel="noopener noreferrer">VivaReal</a>
          <a class="btn btn-secondary btn-sm" href="${item.portals.imovelweb}" target="_blank" rel="noopener noreferrer">Imovelweb</a>
        </div>
      </div>

      <div class="info-list">
        <div class="info-row">
          <strong>Tipos comuns no bairro</strong>
          <span>${item.housingTypes.join(' · ')}</span>
        </div>
        <div class="info-row">
          <strong>Perfil do bairro</strong>
          <span>${item.profile}</span>
        </div>
        <div class="info-row">
          <strong>Pontos fortes</strong>
          <span>${item.pros}</span>
        </div>
        <div class="info-row">
          <strong>Transporte e Metrô</strong>
          <span>${item.metroInfo} · Ônibus: ${item.busLines.join(', ')}</span>
        </div>
        ${church ? `
          <div class="info-row">
            <strong>Igreja Presbiteriana mais próxima</strong>
            <span>
              <button class="btn btn-xs btn-secondary" data-jump-entity="${church.id}">${church.short} (${fmtKm(church.straightKm)})</button>
            </span>
          </div>
        ` : ''}
        ${imobs.length ? `
          <div class="info-row">
            <strong>Imobiliárias que atendem ${item.name}</strong>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;">
              ${imobs.map(im => im.whatsappRaw
                ? `<a class="btn btn-xs btn-soft" href="https://wa.me/${im.whatsappRaw}?text=${waText}" target="_blank" rel="noopener noreferrer">WhatsApp ${im.short}</a>`
                : `<a class="btn btn-xs btn-secondary" href="tel:+${im.phoneRaw}">${im.short} ${im.phone}</a>`
              ).join('')}
            </div>
          </div>
        ` : ''}
        <div class="info-row">
          <strong>Para o Elyan: buscar por perto no Google Maps</strong>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;">${familyLinks(item.name)}</div>
        </div>
      </div>

      <div class="card-divider">
        <a class="btn btn-dark btn-sm" href="${gmapsRouteUrl(item, mapCtrl?.routeMode === 'driving' ? 'driving' : 'walking')}" target="_blank" rel="noopener noreferrer">Google Maps</a>
        <a class="btn btn-secondary btn-sm" href="${wazeUrl(item)}" target="_blank" rel="noopener noreferrer">Waze</a>
        <button class="btn btn-secondary btn-sm" data-toggle-compare="${item.id}">${inCompare ? 'No comparador' : '+ Comparar'}</button>
        <button class="btn btn-secondary btn-sm" data-add-listing-bairro="${item.name}">+ Salvar imóvel</button>
      </div>
    `;
  } else if (item.type === 'igreja' || item.type === 'objetivo') {
    detailsHtml = `
      <div class="info-list">
        <div class="info-row">
          <strong>Endereço completo</strong>
          <span>${item.address} · CEP <code style="font-family:var(--font-mono);">${item.cep}</code></span>
        </div>
        ${item.phone ? `<div class="info-row"><strong>Telefone</strong><a href="tel:+${item.phoneRaw}">${item.phone}</a></div>` : ''}
        ${item.whatsapp ? `<div class="info-row"><strong>WhatsApp</strong>${item.whatsappRaw ? `<a href="https://wa.me/${item.whatsappRaw}" target="_blank" rel="noopener noreferrer">${item.whatsapp}</a>` : `<span>${item.whatsapp}</span>`}</div>` : ''}
        ${item.email ? `<div class="info-row"><strong>E-mail</strong><a href="mailto:${item.email}">${item.email}</a></div>` : ''}
        ${item.site ? `<div class="info-row"><strong>Site oficial</strong><a href="${item.site}" target="_blank" rel="noopener noreferrer">${item.site.replace(/^https?:\/\//, '')}</a></div>` : ''}
        ${item.instagram ? `<div class="info-row"><strong>Instagram</strong>${item.instagramUrl ? `<a href="${item.instagramUrl}" target="_blank" rel="noopener noreferrer">${item.instagram}</a>` : `<span>${item.instagram}</span>`}</div>` : ''}
        <div class="info-row"><strong>Cultos / Atendimento</strong><span>${item.schedule}</span></div>
        <div class="info-row"><strong>Observações</strong><span>${item.notes}</span></div>
      </div>
      <div class="card-divider">
        ${item.whatsappRaw ? `<a class="btn btn-primary btn-sm" href="https://wa.me/${item.whatsappRaw}" target="_blank" rel="noopener noreferrer">Chamar no WhatsApp</a>` : ''}
        ${item.phoneRaw ? `<a class="btn btn-secondary btn-sm" href="tel:+${item.phoneRaw}">Ligar</a>` : ''}
        ${item.id !== SEMINARIO.id ? `<a class="btn btn-secondary btn-sm" href="${gmapsRouteUrl(item, 'walking')}" target="_blank" rel="noopener noreferrer">Rota Google Maps</a>` : ''}
        <button class="btn btn-secondary btn-sm" id="copy-inspector-btn">Copiar contato</button>
      </div>
    `;
  } else if (item.type === 'imobiliaria') {
    const waText = encodeURIComponent(buildWhatsAppMessage());
    detailsHtml = `
      <div class="alert-box alert-box-green"><strong>${item.highlight}</strong></div>
      <div class="info-list">
        <div class="info-row"><strong>Bairros atendidos</strong><span>${item.bairros}</span></div>
        <div class="info-row"><strong>Endereço</strong><span>${item.address}</span></div>
        ${item.phone ? `<div class="info-row"><strong>Telefone</strong><a href="tel:+${item.phoneRaw}">${item.phone}</a></div>` : ''}
        ${item.whatsapp ? `<div class="info-row"><strong>WhatsApp</strong><a href="https://wa.me/${item.whatsappRaw}?text=${waText}" target="_blank" rel="noopener noreferrer">${item.whatsapp}</a></div>` : ''}
        ${item.email ? `<div class="info-row"><strong>E-mail</strong><a href="mailto:${item.email}">${item.email}</a></div>` : ''}
        ${item.site ? `<div class="info-row"><strong>Site</strong><a href="${item.site}" target="_blank" rel="noopener noreferrer">${item.site.replace(/^https?:\/\//, '')}</a></div>` : ''}
      </div>
      <div class="card-divider">
        ${item.whatsappRaw ? `<a class="btn btn-primary btn-sm" href="https://wa.me/${item.whatsappRaw}?text=${waText}" target="_blank" rel="noopener noreferrer">WhatsApp pronto</a>` : ''}
        <a class="btn btn-secondary btn-sm" href="tel:+${item.phoneRaw}">Ligar</a>
        <a class="btn btn-secondary btn-sm" href="${item.site}" target="_blank" rel="noopener noreferrer">Ver imóveis</a>
        <button class="btn btn-secondary btn-sm" id="copy-inspector-btn">Copiar</button>
      </div>
    `;
  } else {
    detailsHtml = `
      <div class="info-list">
        <div class="info-row"><strong>Localização</strong><span>${item.address}</span></div>
        <div class="info-row"><strong>Como ajuda o Brício</strong><span>${item.notes}</span></div>
      </div>
      <div class="card-divider">
        <a class="btn btn-primary btn-sm" href="${gmapsRouteUrl(item, 'walking')}" target="_blank" rel="noopener noreferrer">Rota a pé até o Seminário</a>
      </div>
    `;
  }

  panel.innerHTML = `
    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        ${badgeHtml}
        ${item.id !== SEMINARIO.id && item.type !== 'anuncio' ? `
          <button class="btn btn-xs ${isFav ? 'btn-soft' : 'btn-secondary'}" data-toggle-fav="${item.id}">
            ${isFav ? 'Favorito salvo' : 'Favoritar'}
          </button>
        ` : ''}
      </div>
      <h2 class="inspector-title">${item.name || item.title}</h2>
    </div>
    ${routeHtml}
    ${detailsHtml}
  `;

  panel.querySelectorAll('[data-route-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (mapCtrl) mapCtrl.setRouteMode(btn.dataset.routeMode, item);
      renderInspector();
    });
  });

  panel.querySelectorAll('[data-jump-entity]').forEach(btn => {
    btn.addEventListener('click', () => selectEntity(btn.dataset.jumpEntity, { fly: true }));
  });

  panel.querySelectorAll('[data-toggle-fav]').forEach(btn => {
    btn.addEventListener('click', () => toggleFavorite(btn.dataset.toggleFav));
  });

  panel.querySelectorAll('[data-toggle-compare]').forEach(btn => {
    btn.addEventListener('click', () => toggleCompare(btn.dataset.toggleCompare));
  });

  panel.querySelectorAll('[data-add-listing-bairro]').forEach(btn => {
    btn.addEventListener('click', () => {
      switchTab('imobiliarias');
      const sel = document.getElementById('listing-bairro');
      if (sel) sel.value = btn.dataset.addListingBairro;
      document.getElementById('caderno-anchor')?.scrollIntoView({ behavior: 'smooth' });
    });
  });

  panel.querySelector('[data-save-moradia]')?.addEventListener('click', () => saveReference(item));
  panel.querySelector('[data-save-anuncio]')?.addEventListener('click', () => saveAnuncio(item));

  document.getElementById('copy-inspector-btn')?.addEventListener('click', () => {
    const lines = [item.name || item.title];
    if (item.address) lines.push(`Endereço: ${item.address}${item.cep ? ` (CEP ${item.cep})` : ''}`);
    if (item.phone) lines.push(`Telefone: ${item.phone}`);
    if (item.whatsapp) lines.push(`WhatsApp: ${item.whatsapp}`);
    if (item.email) lines.push(`E-mail: ${item.email}`);
    if (item.site) lines.push(`Site: ${item.site}`);
    if (item.instagram) lines.push(`Instagram: ${item.instagram}`);
    copyText(lines.join('\n'), 'Contato copiado!');
  });
}

function toggleFavorite(id) {
  const list = state.persisted.favorites;
  const idx = list.indexOf(id);
  if (idx >= 0) {
    list.splice(idx, 1);
    showToast('Removido dos favoritos');
  } else {
    list.push(id);
    showToast('Salvo nos favoritos');
  }
  savePersisted();
  renderInspector();
  if (state.tab === 'bairros') renderBairrosTab();
}

function toggleCompare(id) {
  const list = state.persisted.compare;
  const idx = list.indexOf(id);
  if (idx >= 0) {
    list.splice(idx, 1);
    showToast('Removido do comparador');
  } else {
    if (list.length >= 3) list.shift();
    list.push(id);
    showToast('Adicionado ao comparador (máx. 3)');
  }
  savePersisted();
  updateNavCounts();
  renderInspector();
  if (state.tab === 'bairros') renderBairrosTab();
  if (state.tab === 'comparar') renderCompareTab();
}

// TAB: REFERÊNCIAS DE PREÇO (perfis típicos por bairro, não anúncios)
function renderImoveisTab() {
  const grid = document.getElementById('imoveis-catalogo-grid');
  if (!grid) return;
  const q = state.imovelSearch.toLowerCase().trim();

  let list = IMOVEIS_CATALOGO.map(item => {
    const b = item.campus ? ENTITY_MAP.get(SEMINARIO.id) : ENTITY_MAP.get(item.bairroId);
    const total = monthlyTotal(item);
    const fits = total === null || state.maxTotalBudget >= 5500 || total <= state.maxTotalBudget;
    return {
      ...item,
      total,
      fits,
      straightKm: b ? b.straightKm : 0,
      walkMin: b ? b.walkMin : 0,
      carMin: b ? b.carMin : 0
    };
  }).filter(it => {
    if (state.imovelFilter === 'fits' && !it.fits) return false;
    if (['quarto', '1q', '2q', '3q'].includes(state.imovelFilter) && it.modalidade !== state.imovelFilter) return false;
    if (q) {
      const hay = `${it.title} ${it.bairro} ${it.rua} ${it.responsavel} ${it.detalhes}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (state.imovelSort === 'price') list.sort((a, b) => (a.total ?? Infinity) === (b.total ?? Infinity) ? 0 : (a.total ?? Infinity) - (b.total ?? Infinity));
  if (state.imovelSort === 'dist') list.sort((a, b) => a.straightKm - b.straightKm);

  if (!list.length) {
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;padding:28px;text-align:center;color:var(--ink-secondary);">Nenhuma referência encontrada com esses filtros. Aumente o orçamento no topo ou limpe a busca.</div>`;
    return;
  }

  grid.innerHTML = list.map(it => {
    const waText = encodeURIComponent(`Olá! Vi a referência "${it.title}" (${it.bairro}, ${it.rua}) e gostaria de verificar unidades disponíveis para locação próximo ao Seminário RDNE. Podemos conversar?`);
    const copyStr = [
      it.title,
      `Bairro/Rua: ${it.bairro} — ${it.rua}`,
      `Detalhes: ${it.quartos} · ${it.area} · ${it.vagas}`,
      it.total === null ? 'Valor: a consultar' : `Valor estimado: Aluguel ${fmtMoney(it.rent)} + Cond. ${fmtMoney(it.cond)} = Total ${fmtMoney(it.total)}/mês`,
      `Contato: ${it.responsavel}`,
      it.phone ? `Telefone: ${it.phone}` : '',
      it.whatsapp ? `WhatsApp: ${it.whatsapp}` : '',
      it.email ? `E-mail: ${it.email}` : '',
      it.url ? `Link: ${it.url}` : ''
    ].filter(Boolean).join('\n');

    return `
      <article class="card card-hover entity-card">
        <div>
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              <span class="badge badge-green">${it.modalidadeLabel}</span>
              <span class="badge badge-blue">${it.bairro}</span>
              ${it.total === null ? '' : `<span class="badge ${it.fits ? 'badge-green' : 'badge-amber'}">${it.fits ? 'No orçamento' : 'Acima do teto'}</span>`}
            </div>
            <div style="text-align:right;">
              <div style="font-family:var(--font-mono);font-size:16px;font-weight:700;color:var(--brand);">${it.total === null ? it.totalLabel : `~${fmtMoney(it.total)}/mês`}</div>
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">${it.total === null ? 'na secretaria do Seminário' : `Estimativa: alug. ${fmtMoney(it.rent)} + cond. ${fmtMoney(it.cond)}`}</div>
            </div>
          </div>

          <h3 style="font-family:var(--font-serif);font-size:19px;margin:0 0 4px;">${it.title}</h3>
          <div style="font-family:var(--font-mono);font-size:12px;color:var(--ink-secondary);margin-bottom:8px;">
            ${it.campus ? 'Dentro do Seminário, sem deslocamento' : `Do centro do bairro: ${fmtKm(it.straightKm)} reta · ~${it.walkMin}m a pé · ~${it.carMin}m carro`}
          </div>

          <div class="metric-grid" style="margin-bottom:10px;">
            <div class="metric-box">
              <div class="metric-label">Quartos / Área</div>
              <div class="metric-val" style="font-size:13px;">${it.quartos} · ${it.area}</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Garagem / Acesso</div>
              <div class="metric-val" style="font-size:13px;">${it.vagas}</div>
            </div>
          </div>

          <div class="info-list">
            <div class="info-row"><strong>${it.campus ? 'Endereço' : 'Região de referência'}</strong><span>${it.rua}</span></div>
            <div class="info-row"><strong>Detalhes</strong><span>${it.detalhes}</span></div>
            <div class="info-row">
              <strong>${it.campus ? 'Contato' : 'Quem consultar sobre imóveis assim'} (${it.responsavel})</strong>
              <span>
                ${it.phone ? `Tel: <a href="tel:+${it.phoneRaw}"><strong>${it.phone}</strong></a>` : ''}
                ${it.whatsapp ? ` · WhatsApp: <a href="https://wa.me/${it.whatsappRaw}?text=${waText}" target="_blank" rel="noopener noreferrer"><strong>${it.whatsapp}</strong></a>` : ''}
                ${it.email ? `<br>E-mail: <a href="mailto:${it.email}?subject=${encodeURIComponent('Interesse em locação - ' + it.bairro)}">${it.email}</a>` : ''}
              </span>
            </div>
          </div>
        </div>

        <div class="card-divider">
          ${it.phoneRaw ? `<a class="btn btn-primary btn-sm" href="tel:+${it.phoneRaw}">Ligar ${it.phone}</a>` : ''}
          ${it.whatsappRaw ? `<a class="btn btn-soft btn-sm" href="https://wa.me/${it.whatsappRaw}?text=${waText}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
          ${it.email ? `<a class="btn btn-secondary btn-sm" href="mailto:${it.email}?subject=${encodeURIComponent('Interesse em locação - ' + it.bairro)}">E-mail</a>` : ''}
          <button class="btn btn-secondary btn-sm" data-cat-map="${it.id}">Mapa</button>
          <a class="btn btn-secondary btn-sm" href="${it.url}" target="_blank" rel="noopener noreferrer">${it.campus ? 'Site' : 'Buscar anúncios'}</a>
          <button class="btn btn-secondary btn-sm" data-cat-save="${it.id}">+ Caderno</button>
          <button class="btn btn-secondary btn-sm" data-cat-copy="${copyStr.replace(/"/g, '&quot;')}">Copiar</button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('[data-cat-map]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectEntity(btn.dataset.catMap, { fly: true, switchToMap: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  grid.querySelectorAll('[data-cat-save]').forEach(btn => {
    btn.addEventListener('click', () => {
      const it = IMOVEIS_CATALOGO.find(x => x.id === btn.dataset.catSave);
      if (!it) return;
      saveReference(it);
    });
  });

  grid.querySelectorAll('[data-cat-copy]').forEach(btn => {
    btn.addEventListener('click', () => copyText(btn.dataset.catCopy, 'Referência e contato copiados!'));
  });
}

// TAB 2: Bairros & Aluguéis
function renderAnunciosTab() {
  const grid = document.getElementById('anuncios-grid');
  const q = state.anuncioSearch.trim().toLowerCase();
  const ranked = rankedCache.length ? rankedCache : getRankedBairros();
  const list = ANUNCIOS.filter(a => {
    if (state.anuncioScope === 'perfil' && !anuncioFits(a, ranked)) return false;
    return !q || `${a.title} ${a.bairro} ${a.rua || ''}`.toLowerCase().includes(q);
  }).sort((a, b) => state.anuncioSort === 'dist' ? a.straightKm - b.straightKm : a.total - b.total);

  document.getElementById('anuncios-resumo').textContent = state.anuncioScope === 'perfil'
    ? `${list.length} de ${ANUNCIOS.length} anúncios combinam com ${roomModeLabel()}, ${state.maxTotalBudget >= 5500 ? 'sem limite de orçamento' : `até ${fmtMoney(state.maxTotalBudget)}/mês`} e o meio de transporte escolhidos no topo.`
    : `Mostrando ${list.length} de ${ANUNCIOS.length} anúncios, sem os filtros do topo.`;

  if (!list.length) {
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;padding:28px;text-align:center;color:var(--ink-secondary);">${state.roomMode === 'quarto' && state.anuncioScope === 'perfil' ? 'O QuintoAndar não anuncia quartos em república. Para quarto, veja as referências de preço e o WebQuarto.' : 'Nenhum anúncio com esses filtros. Aumente o orçamento no topo, mude o tipo de moradia ou clique em "Todos os anúncios".'}</div>`;
    return;
  }

  grid.innerHTML = list.map(a => `
    <article class="card card-hover entity-card">
      <div>
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <span class="badge badge-red">Anúncio real</span>
            <span class="badge badge-blue">${esc(a.bairro)}</span>
            ${a.mobiliado ? '<span class="badge badge-slate">Mobiliado</span>' : ''}
          </div>
          <div style="text-align:right;">
            <div style="font-family:var(--font-mono);font-size:16px;font-weight:700;color:var(--brand);">${fmtMoney(a.total)}/mês</div>
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">aluguel ${fmtMoney(a.aluguel)} + taxas</div>
          </div>
        </div>
        <h3 style="font-family:var(--font-serif);font-size:19px;margin:0 0 4px;">${esc(a.title)}</h3>
        <div style="font-size:13px;color:var(--ink-secondary);margin-bottom:6px;">${a.rua ? `${esc(a.rua)} · ` : ''}${esc(a.bairro)}${a.vagas ? ` · ${a.vagas} vaga${a.vagas > 1 ? 's' : ''}` : ''}</div>
        <div style="font-family:var(--font-mono);font-size:12px;color:var(--ink-secondary);">
          ${fmtKm(a.straightKm)} reta do Seminário · ~${a.walkMin} min a pé · ~${a.carMin} min carro${a.prec === 'bairro' ? ' (do centro do bairro)' : ''}
        </div>
      </div>
      <div class="card-divider">
        <a class="btn btn-primary btn-sm" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Ver anúncio</a>
        <button class="btn btn-secondary btn-sm" data-an-map="${a.id}">Mapa</button>
        <button class="btn btn-secondary btn-sm" data-an-save="${a.id}">+ Caderno</button>
      </div>
    </article>
  `).join('');

  grid.querySelectorAll('[data-an-map]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectEntity(btn.dataset.anMap, { fly: true, switchToMap: true });
      document.getElementById('map-anchor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  grid.querySelectorAll('[data-an-save]').forEach(btn => {
    btn.addEventListener('click', () => saveAnuncio(ENTITY_MAP.get(btn.dataset.anSave)));
  });
}

function renderBairrosTab() {
  let list = getRankedBairros();
  const q = state.bairroSearch.toLowerCase().trim();

  list = list.filter(b => {
    if (state.bairroFilter === 'divisa' && b.group !== 'divisa') return false;
    if (state.bairroFilter === 'proximo' && b.group !== 'proximo') return false;
    if (state.bairroFilter === 'fits' && !b.fitsAll) return false;
    if (state.bairroFilter === 'fav' && !state.persisted.favorites.includes(b.id)) return false;
    if (q) {
      const hay = `${b.name} ${b.metroInfo} ${b.busLines.join(' ')} ${b.profile} ${b.housingTypes.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (state.bairroSort === 'dist') list.sort((a, b) => a.straightKm - b.straightKm);
  if (state.bairroSort === 'room') list.sort((a, b) => a.roomMin - b.roomMin);
  if (state.bairroSort === 'rent1') list.sort((a, b) => a.rent1Min - b.rent1Min);
  if (state.bairroSort === 'rent2') list.sort((a, b) => a.rent2Min - b.rent2Min);
  if (state.bairroSort === 'score') list.sort((a, b) => b.score - a.score);

  const grid = document.getElementById('bairros-list-grid');
  if (!list.length) {
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;padding:28px;text-align:center;color:var(--ink-secondary);">Nenhum bairro encontrado com os filtros atuais. Aumente o orçamento no topo ou limpe a busca.</div>`;
    return;
  }

  grid.innerHTML = list.map(b => {
    const church = ENTITY_MAP.get(b.nearestChurchId);
    const isFav = state.persisted.favorites.includes(b.id);
    const inCompare = state.persisted.compare.includes(b.id);

    return `
      <article class="card card-hover entity-card">
        <div>
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <div>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:4px;">
                <h3 style="font-family:var(--font-serif);font-size:20px;margin:0;">${b.name}</h3>
                <span class="badge ${b.group === 'divisa' ? 'badge-green' : 'badge-blue'}">${b.group === 'divisa' ? 'Divisa direta' : '5–15 min'}</span>
                ${b.fitsAll ? '<span class="badge badge-green">No orçamento</span>' : '<span class="badge badge-amber">Acima do teto</span>'}
                ${b.crossesAnel ? '<span class="badge badge-amber">Cruza Anel</span>' : ''}
              </div>
              <div style="font-family:var(--font-mono);font-size:12px;color:var(--ink-secondary);">
                ${fmtKm(b.straightKm)} reta (~${fmtKm(b.estRoadKm)} vias) · A pé ~${b.walkMin}m · Bike ~${b.bikeMin}m · Carro ~${b.carMin}m
              </div>
            </div>
            <button class="btn btn-xs ${isFav ? 'btn-soft' : 'btn-secondary'}" data-b-fav="${b.id}">${isFav ? 'Salvo' : 'Favoritar'}</button>
          </div>

          <div class="metric-grid" style="margin:10px 0;">
            <div class="metric-box">
              <div class="metric-label">Quarto / República</div>
              <div class="metric-val">${fmtMoney(b.roomMin)} – ${fmtMoney(b.roomMax)}</div>
              <div class="metric-sub">Kitnet/1Q: ${fmtMoney(b.rent1Min)}–${fmtMoney(b.rent1Max)}</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Apê 2Q / Casa 3Q</div>
              <div class="metric-val">${fmtMoney(b.rent2Min)} – ${fmtMoney(b.rent2Max)}</div>
              <div class="metric-sub">3+Q: ${fmtMoney(b.rent3Min)}–${fmtMoney(b.rent3Max)}</div>
            </div>
          </div>

          <p style="font-size:13px;color:var(--ink-secondary);margin:0 0 8px;">${b.profile}</p>
          <div style="font-size:12.5px;color:var(--ink-secondary);display:flex;flex-direction:column;gap:4px;">
            <div><strong style="color:var(--ink);">Opções comuns:</strong> ${b.housingTypes.join(' · ')}</div>
            <div><strong style="color:var(--ink);">Transporte:</strong> ${b.metroInfo} (${b.busLines.join(', ')})</div>
            <div><strong style="color:var(--ink);">Igreja IPB:</strong> ${church ? `${church.short} (${fmtKm(church.straightKm)})` : '—'}</div>
          </div>
        </div>

        <div class="card-divider">
          <button class="btn btn-primary btn-sm" data-b-map="${b.id}">Rota no Mapa</button>
          <a class="btn btn-soft btn-sm" href="${b.portals.olx}" target="_blank" rel="noopener noreferrer">OLX</a>
          <a class="btn btn-secondary btn-sm" href="${b.portals.webquarto}" target="_blank" rel="noopener noreferrer">WebQuarto</a>
          <a class="btn btn-secondary btn-sm" href="${b.portals.quintoandar}" target="_blank" rel="noopener noreferrer">QuintoAndar</a>
          <a class="btn btn-secondary btn-sm" href="${b.portals.zap}" target="_blank" rel="noopener noreferrer">ZAP</a>
          <button class="btn btn-secondary btn-sm" data-b-cmp="${b.id}">${inCompare ? 'Comparando' : '+ Comparar'}</button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('[data-b-map]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectEntity(btn.dataset.bMap, { fly: true, switchToMap: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
  grid.querySelectorAll('[data-b-fav]').forEach(btn => btn.addEventListener('click', () => toggleFavorite(btn.dataset.bFav)));
  grid.querySelectorAll('[data-b-cmp]').forEach(btn => btn.addEventListener('click', () => toggleCompare(btn.dataset.bCmp)));
}

// TAB 3: Imobiliárias & Caderno de Imóveis
function renderImobiliariasTab() {
  const waMsg = buildWhatsAppMessage();
  const preview = document.getElementById('wa-message-preview');
  if (preview) preview.textContent = waMsg;

  const waEncoded = encodeURIComponent(waMsg);
  const grid = document.getElementById('imob-grid');

  grid.innerHTML = IMOBILIARIAS.map(im => {
    const copyStr = [
      im.name,
      `Endereço: ${im.address}`,
      `Bairros: ${im.bairros}`,
      `Telefone: ${im.phone}`,
      im.whatsapp ? `WhatsApp: ${im.whatsapp}` : '',
      im.email ? `E-mail: ${im.email}` : '',
      `Site: ${im.site}`
    ].filter(Boolean).join('\n');

    return `
      <article class="card card-hover entity-card" style="${im.featured ? 'border-color:var(--brand);' : ''}">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <span class="badge ${im.featured ? 'badge-green' : 'badge-slate'}">${im.highlight}</span>
            ${im.straightKm !== null ? `<span style="font-family:var(--font-mono);font-size:11.5px;color:var(--ink-muted);">${fmtKm(im.straightKm)} do Seminário</span>` : ''}
          </div>
          <h3 style="font-family:var(--font-serif);font-size:19px;margin:0 0 8px;">${im.name}</h3>
          <div class="info-list">
            <div class="info-row"><strong>Bairros atendidos</strong><span>${im.bairros}</span></div>
            <div class="info-row"><strong>Endereço</strong><span>${im.address}</span></div>
            <div class="info-row">
              <strong>Contatos</strong>
              <span>
                <a href="tel:+${im.phoneRaw}">${im.phone}</a>
                ${im.whatsapp ? ` · WhatsApp: <a href="https://wa.me/${im.whatsappRaw}?text=${waEncoded}" target="_blank" rel="noopener noreferrer">${im.whatsapp}</a>` : ''}
              </span>
            </div>
            ${im.email ? `<div class="info-row"><strong>E-mail</strong><a href="mailto:${im.email}">${im.email}</a></div>` : ''}
          </div>
        </div>
        <div class="card-divider">
          ${im.whatsappRaw ? `<a class="btn btn-primary btn-sm" href="https://wa.me/${im.whatsappRaw}?text=${waEncoded}" target="_blank" rel="noopener noreferrer">WhatsApp pronto</a>` : ''}
          <a class="btn btn-secondary btn-sm" href="tel:+${im.phoneRaw}">Ligar</a>
          <a class="btn btn-secondary btn-sm" href="${im.site}" target="_blank" rel="noopener noreferrer">Site</a>
          ${im.lat ? `<button class="btn btn-secondary btn-sm" data-im-map="${im.id}">Mapa</button>` : ''}
          <button class="btn btn-secondary btn-sm" data-copy-str="${copyStr.replace(/"/g, '&quot;')}">Copiar</button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('[data-im-map]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectEntity(btn.dataset.imMap, { fly: true, switchToMap: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
  grid.querySelectorAll('[data-copy-str]').forEach(btn => {
    btn.addEventListener('click', () => copyText(btn.dataset.copyStr, 'Contato copiado!'));
  });

  renderListingsNotebook();
  renderChecklist();
}

function persistNotebook(message) {
  const ok = savePersisted();
  updateNavCounts();
  renderListingsNotebook();
  if (state.tab === 'comparar') renderCompareTab();
  showToast(ok ? message : 'Não foi possível salvar neste navegador');
}

function addListing(data, message) {
  if (state.persisted.listings.length >= MAX_LISTINGS) {
    showToast(`O caderno chegou ao limite de ${MAX_LISTINGS} imóveis`);
    return;
  }
  state.persisted.listings.unshift(normalizeListing({ ...data, id: newListingId(), updatedAt: Date.now() }));
  persistNotebook(message);
}

function saveReference(it) {
  addListing({
    title: it.title,
    bairro: it.bairro,
    rent: it.rent,
    cond: it.cond,
    contact: [it.responsavel, it.phone, it.whatsapp, it.email].filter(Boolean).join(' · '),
    url: it.url,
    notes: `${it.rua} (${it.quartos}, ${it.area})`,
    estimated: true,
    walkMin: it.campus ? 0 : null
  }, 'Referência salva no caderno. Edite quando achar o anúncio real.');
}

function saveAnuncio(a) {
  if (state.persisted.listings.some(l => l.url === a.url)) {
    showToast('Este anúncio já está no caderno');
    return;
  }
  addListing({
    title: a.title,
    bairro: a.bairro,
    rent: a.aluguel,
    cond: a.total - a.aluguel,
    contact: 'QuintoAndar',
    url: a.url,
    notes: `${a.rua ? `${a.rua}. ` : ''}No anúncio, o total de ${fmtMoney(a.total)} soma aluguel, condomínio, IPTU e taxas.`,
    checkedAt: ANUNCIOS_COLETA
  }, 'Anúncio salvo no caderno');
}

function checkedBadge(it) {
  if (it.estimated) return '<span class="badge badge-amber">Referência, não é anúncio</span>';
  if (!it.checkedAt) return '<span class="badge badge-slate">Anúncio sem data de verificação</span>';
  const days = Math.round((Date.parse(todayIso()) - Date.parse(it.checkedAt)) / 86400000);
  return `<span class="badge ${days > 14 ? 'badge-amber' : 'badge-slate'}">Verificado em ${fmtDate(it.checkedAt)}${days > 14 ? ' · confira de novo' : ''}</span>`;
}

function monthlyLabel(it) {
  const total = monthlyTotal(it);
  return total === null ? 'A consultar' : `${it.estimated ? '~' : ''}${fmtMoney(total)}/mês`;
}

function entryLabel(it) {
  const { value, missing } = entryCost(it);
  if (missing.includes('aluguel')) return 'A calcular (falta o aluguel)';
  return `${fmtMoney(value)}${missing.length ? ` + ${missing.join(' e ')} a confirmar` : ''}`;
}

function walkLabel(it) {
  if (it.walkMin !== null) return it.walkMin === 0 ? 'No local' : `${it.walkMin} min`;
  const b = BAIRROS.find(x => x.name === it.bairro);
  return b ? `~${b.walkMin} min (centro do bairro)` : 'A confirmar';
}

function familyLabel(it) {
  const ok = [it.school && 'escola/creche', it.health && 'posto de saúde', it.pediatric && 'pediatra'].filter(Boolean);
  return ok.length ? ok.join(', ') : 'A verificar';
}

const FORM_TEXT = ['title', 'bairro', 'rent', 'cond', 'contact', 'url', 'notes', 'checkedAt', 'walkMin', 'guarantee', 'guaranteeCost', 'movingCost', 'rating'];
const FORM_CHECKS = ['estimated', 'school', 'health', 'pediatric'];

function resetListingForm() {
  const form = document.getElementById('listing-form');
  form.reset();
  form.elements.checkedAt.value = todayIso();
  state.editingId = null;
  document.getElementById('listing-form-title').textContent = 'Cadastrar imóvel encontrado';
  document.getElementById('listing-submit').textContent = 'Salvar imóvel no caderno';
  document.getElementById('listing-cancel').hidden = true;
}

function editListing(id) {
  const it = state.persisted.listings.find(x => x.id === id);
  if (!it) return;
  resetListingForm();
  const form = document.getElementById('listing-form');
  // Um caderno recebido pode trazer um bairro fora da lista: preserva em vez de trocar.
  const sel = form.elements.bairro;
  if (![...sel.options].some(o => o.value === it.bairro)) sel.add(new Option(it.bairro || 'Não informado', it.bairro));
  FORM_TEXT.forEach(k => { form.elements[k].value = it[k] ?? ''; });
  FORM_CHECKS.forEach(k => { form.elements[k].checked = it[k]; });
  state.editingId = id;
  document.getElementById('listing-form-title').textContent = 'Editar imóvel';
  document.getElementById('listing-submit').textContent = 'Salvar alterações';
  document.getElementById('listing-cancel').hidden = false;
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  form.elements.title.focus({ preventScroll: true });
}

function submitListingForm(e) {
  e.preventDefault();
  const form = e.target;
  const data = {};
  FORM_TEXT.forEach(k => { data[k] = form.elements[k].value; });
  FORM_CHECKS.forEach(k => { data[k] = form.elements[k].checked; });
  if (!data.title.trim()) {
    showToast('Informe um título ou rua para o imóvel');
    return;
  }

  const idx = state.persisted.listings.findIndex(x => x.id === state.editingId);
  if (idx >= 0) {
    const old = state.persisted.listings[idx];
    state.persisted.listings[idx] = normalizeListing({ ...old, ...data, updatedAt: Date.now() });
    persistNotebook('Alterações salvas');
  } else {
    addListing(data, 'Imóvel salvo no caderno do Brício!');
  }
  resetListingForm();
}

async function shareNotebook() {
  if (!state.persisted.listings.length) {
    showToast('Salve um imóvel antes de compartilhar o caderno');
    return;
  }
  const hash = await encodeShareHash(state.persisted.listings);
  copyText(location.href.split('#')[0] + hash, 'Link do caderno copiado! Envie só para a família.');
}

async function readSharedNotebook() {
  try {
    const listings = await decodeShareHash(location.hash);
    if (!listings) return;
    state.pendingImport = listings;
    document.getElementById('import-text').textContent =
      `Você recebeu um caderno com ${listings.length} ${listings.length === 1 ? 'imóvel' : 'imóveis'}. Ao juntar, nada do seu caderno é apagado; se o mesmo imóvel mudou, vale a edição mais recente.`;
    document.getElementById('import-banner').hidden = false;
    window.scrollTo({ top: 0 });
  } catch {
    clearImport();
    showToast('Link do caderno incompleto ou inválido. Peça um novo.');
  }
}

function clearImport() {
  state.pendingImport = null;
  document.getElementById('import-banner').hidden = true;
  history.replaceState(null, '', location.pathname + location.search);
}

function acceptImport() {
  if (!state.pendingImport) return;
  const { listings, added, updated } = mergeListings(state.persisted.listings, state.pendingImport);
  state.persisted.listings = listings;
  clearImport();
  switchTab('imobiliarias');
  persistNotebook(`Caderno atualizado: ${added} novos, ${updated} alterados`);
}

function renderListingsNotebook() {
  const listEl = document.getElementById('saved-listings');
  const items = state.persisted.listings;

  if (!items.length) {
    listEl.innerHTML = `
      <div class="card" style="padding:24px;text-align:center;color:var(--ink-secondary);">
        <div style="font-weight:600;color:var(--ink);margin-bottom:4px;">Nenhum imóvel salvo ainda</div>
        <div style="font-size:13px;">Cadastre aqui os anúncios encontrados nos portais para somar os custos e acompanhar as visitas. Os dados ficam neste navegador; use "Compartilhar caderno" para enviar a outra pessoa.</div>
      </div>
    `;
    return;
  }

  const statusBadge = {
    'Analisando': 'badge-slate',
    'WhatsApp enviado': 'badge-blue',
    'Visita agendada': 'badge-amber',
    'Visitado - Gostei': 'badge-green',
    'Descartado': 'badge-red'
  };

  listEl.innerHTML = items.map(it => {
    const wa = whatsappDigits(it.contact);
    const inCompare = state.persisted.compareListings.includes(it.id);

    return `
      <article class="card entity-card" style="margin-bottom:10px;">
        <div>
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                <span class="badge ${statusBadge[it.status]}">${esc(it.status)}</span>
                <span class="badge badge-green">${esc(it.bairro)}</span>
                ${checkedBadge(it)}
              </div>
              <h4 class="user-text" style="font-size:15px;font-weight:700;margin:0;">${esc(it.title)}</h4>
            </div>
            <div style="text-align:right;">
              <div style="font-family:var(--font-mono);font-size:16px;font-weight:700;color:var(--brand);">${monthlyLabel(it)}</div>
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">Alug. ${fmtMoneyOr(it.rent)} + Cond. ${fmtMoneyOr(it.cond)}</div>
            </div>
          </div>
          <div style="font-size:12.5px;color:var(--ink-secondary);margin-top:8px;">
            <strong style="color:var(--ink);">Entrada:</strong> ${entryLabel(it)}<br>
            <strong style="color:var(--ink);">Garantia:</strong> ${esc(it.guarantee)} · <strong style="color:var(--ink);">A pé:</strong> ${walkLabel(it)}${it.rating ? ` · <strong style="color:var(--ink);">Nota:</strong> ${it.rating}/5` : ''}<br>
            <strong style="color:var(--ink);">Perto, para o Elyan:</strong> ${familyLabel(it)}
          </div>
          ${it.notes ? `<p class="user-text" style="font-size:13px;color:var(--ink-secondary);margin:8px 0 0;">${esc(it.notes)}</p>` : ''}
          ${it.contact ? `<div class="user-text" style="font-size:12.5px;color:var(--ink-secondary);margin-top:6px;"><strong style="color:var(--ink);">Contato:</strong> ${esc(it.contact)}</div>` : ''}
        </div>
        <div class="card-divider" style="justify-content:space-between;align-items:center;">
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <select class="select-input" aria-label="Status do imóvel" style="width:auto;padding:5px 8px;font-size:12px;" data-listing-status="${esc(it.id)}">
              ${STATUS.map(s => `<option value="${s}" ${it.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            ${wa ? `<a class="btn btn-soft btn-xs" href="https://wa.me/${wa}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
            ${it.url ? `<a class="btn btn-secondary btn-xs" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${it.estimated ? 'Abrir site' : 'Abrir anúncio'}</a>` : ''}
            <button class="btn btn-xs btn-secondary" data-listing-cmp="${esc(it.id)}">${inCompare ? 'No comparador' : '+ Comparar'}</button>
            <button class="btn btn-xs btn-secondary" data-listing-edit="${esc(it.id)}">Editar</button>
          </div>
          <button class="btn btn-xs btn-secondary" data-listing-del="${esc(it.id)}">Remover</button>
        </div>
      </article>
    `;
  }).join('');

  listEl.querySelectorAll('[data-listing-status]').forEach(sel => {
    sel.addEventListener('change', () => {
      const target = state.persisted.listings.find(x => x.id === sel.dataset.listingStatus);
      if (!target) return;
      target.status = sel.value;
      target.updatedAt = Date.now();
      persistNotebook('Status atualizado');
    });
  });
  listEl.querySelectorAll('[data-listing-cmp]').forEach(btn => {
    btn.addEventListener('click', () => toggleCompareListing(btn.dataset.listingCmp));
  });
  listEl.querySelectorAll('[data-listing-edit]').forEach(btn => {
    btn.addEventListener('click', () => editListing(btn.dataset.listingEdit));
  });
  listEl.querySelectorAll('[data-listing-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.listingDel;
      state.persisted.listings = state.persisted.listings.filter(x => x.id !== id);
      state.persisted.compareListings = state.persisted.compareListings.filter(x => x !== id);
      if (state.editingId === id) resetListingForm();
      persistNotebook('Imóvel removido do caderno');
    });
  });
}

function renderChecklist() {
  const wrap = document.getElementById('checklist-wrap');
  wrap.innerHTML = CHECKLIST_VISITA.map(item => {
    const checked = !!state.persisted.checklist[item.id];
    return `
      <label class="checklist-item ${checked ? 'checked' : ''}">
        <input type="checkbox" data-ck="${item.id}" ${checked ? 'checked' : ''} />
        <span>${item.text}</span>
      </label>
    `;
  }).join('');

  wrap.querySelectorAll('[data-ck]').forEach(cb => {
    cb.addEventListener('change', () => {
      state.persisted.checklist[cb.dataset.ck] = cb.checked;
      savePersisted();
      renderChecklist();
    });
  });
}

// TAB 4: Comparar imóveis salvos e bairros
function toggleCompareListing(id) {
  const list = state.persisted.compareListings;
  const idx = list.indexOf(id);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    if (list.length >= 3) list.shift();
    list.push(id);
  }
  persistNotebook(idx >= 0 ? 'Removido do comparador' : 'Adicionado ao comparador (máx. 3)');
}

function renderListingCompare() {
  const items = state.persisted.listings;
  const picks = document.getElementById('compare-listing-pills');
  const wrap = document.getElementById('compare-listings-container');

  picks.innerHTML = items.length ? items.map(it => {
    const active = state.persisted.compareListings.includes(it.id);
    return `<button class="chip-toggle ${active ? 'active' : ''}" aria-pressed="${active}" data-cmp-listing="${esc(it.id)}">${active ? '✓ ' : '+ '}${esc(it.title)}</button>`;
  }).join('') : '<span style="font-size:13px;color:var(--ink-secondary);">Salve imóveis no caderno para compará-los aqui.</span>';
  picks.querySelectorAll('[data-cmp-listing]').forEach(btn => {
    btn.addEventListener('click', () => toggleCompareListing(btn.dataset.cmpListing));
  });

  const chosen = state.persisted.compareListings.map(id => items.find(x => x.id === id)).filter(Boolean);
  if (!chosen.length) {
    wrap.innerHTML = '';
    return;
  }
  const rows = [
    ['Custo por mês', it => `<strong>${monthlyLabel(it)}</strong>`],
    ['Custo de entrada', entryLabel],
    ['A pé até o Seminário', walkLabel],
    ['Garantia', it => esc(it.guarantee)],
    ['Nota da visita', it => (it.rating ? `${it.rating}/5` : 'Sem nota')],
    ['Perto, para o Elyan', familyLabel],
    ['Bairro', it => esc(it.bairro)],
    ['Situação', it => `${esc(it.status)}<br>${checkedBadge(it)}`],
    ['Anotações', it => `<span class="user-text">${esc(it.notes) || '—'}</span>`]
  ];
  wrap.innerHTML = `
    <div class="card compare-table-wrap">
      <table class="compare-table">
        <thead><tr><th>Critério</th>${chosen.map(it => `<th class="user-text">${esc(it.title)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(([label, fn]) => `<tr><th>${label}</th>${chosen.map(it => `<td>${fn(it)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
  `;
}

function renderCompareTab() {
  renderListingCompare();
  const selector = document.getElementById('compare-pills');
  selector.innerHTML = BAIRROS.map(b => {
    const active = state.persisted.compare.includes(b.id);
    return `
      <button class="chip-toggle ${active ? 'active' : ''}" data-cmp-pick="${b.id}" style="${active ? 'border-color:var(--brand);background:var(--brand-soft);color:var(--brand);' : ''}">
        ${active ? '✓ ' : '+ '}${b.name}
      </button>
    `;
  }).join('');

  selector.querySelectorAll('[data-cmp-pick]').forEach(btn => {
    btn.addEventListener('click', () => toggleCompare(btn.dataset.cmpPick));
  });

  const chosen = state.persisted.compare.map(id => ENTITY_MAP.get(id)).filter(Boolean).map(evaluateBairro);
  const tableWrap = document.getElementById('compare-table-container');

  if (!chosen.length) {
    tableWrap.innerHTML = `<div class="card" style="padding:28px;text-align:center;color:var(--ink-secondary);">Selecione até 3 bairros acima para comparar lado a lado.</div>`;
    return;
  }

  const rows = [
    { label: 'Classificação', fn: b => `<span class="badge ${b.group === 'divisa' ? 'badge-green' : 'badge-blue'}">${b.group === 'divisa' ? 'Divisa direta' : '5 a 15 min'}</span>` },
    { label: 'Distância do Seminário', fn: b => `<strong style="font-family:var(--font-mono);">${fmtKm(b.straightKm)} reta</strong><br><span style="color:var(--ink-secondary);font-size:12px;">~${fmtKm(b.estRoadKm)} por vias</span>` },
    { label: 'Tempo estimado', fn: b => `A pé: <strong>~${b.walkMin} min</strong><br>Bike: ~${b.bikeMin} min · Carro: ~${b.carMin} min` },
    { label: 'Cruza Anel Rodoviário?', fn: b => b.crossesAnel ? '<span class="badge badge-amber">Sim — atenção a pé</span>' : '<span class="badge badge-green">Não — acesso direto</span>' },
    { label: 'Quarto / República', fn: b => `<strong style="font-family:var(--font-mono);">${fmtMoney(b.roomMin)} – ${fmtMoney(b.roomMax)}</strong>` },
    { label: 'Kitnet / 1 Quarto', fn: b => `<strong style="font-family:var(--font-mono);">${fmtMoney(b.rent1Min)} – ${fmtMoney(b.rent1Max)}</strong>` },
    { label: 'Apê 2 Quartos', fn: b => `<strong style="font-family:var(--font-mono);">${fmtMoney(b.rent2Min)} – ${fmtMoney(b.rent2Max)}</strong>` },
    { label: 'Casa / 3+ Quartos', fn: b => `<strong style="font-family:var(--font-mono);">${fmtMoney(b.rent3Min)} – ${fmtMoney(b.rent3Max)}</strong>` },
    { label: 'Transporte & Metrô', fn: b => `${b.metroInfo}<br><span style="color:var(--ink-secondary);font-size:12px;">Ônibus: ${b.busLines.join(', ')}</span>` },
    { label: 'Igreja IPB próxima', fn: b => { const c = ENTITY_MAP.get(b.nearestChurchId); return c ? `<strong>${c.short}</strong> (${fmtKm(c.straightKm)})` : '—'; } },
    { label: 'Para o Elyan (Google Maps)', fn: b => `<div style="display:flex;flex-wrap:wrap;gap:6px;">${familyLinks(b.name)}</div>` },
    {
      label: 'Ações',
      fn: b => `
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          <button class="btn btn-primary btn-xs" data-cmp-map="${b.id}">Mapa</button>
          <a class="btn btn-soft btn-xs" href="${b.portals.olx}" target="_blank" rel="noopener noreferrer">OLX</a>
          <a class="btn btn-secondary btn-xs" href="${b.portals.webquarto}" target="_blank" rel="noopener noreferrer">WebQuarto</a>
          <a class="btn btn-secondary btn-xs" href="${b.portals.quintoandar}" target="_blank" rel="noopener noreferrer">QuintoAndar</a>
        </div>
      `
    }
  ];

  tableWrap.innerHTML = `
    <div class="card compare-table-wrap">
      <table class="compare-table">
        <thead>
          <tr>
            <th>Critério</th>
            ${chosen.map(b => `<th>${b.name}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <th>${r.label}</th>
              ${chosen.map(b => `<td>${r.fn(b)}</td>`).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  tableWrap.querySelectorAll('[data-cmp-map]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectEntity(btn.dataset.cmpMap, { fly: true, switchToMap: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

// TAB 5: Seminário & Igrejas IPB
function renderIgrejasTab() {
  const list = [
    { ...SEMINARIO, straightKm: 0, estRoadKm: 0, walkMin: 0, carMin: 0 },
    ...IGREJAS
  ];
  const grid = document.getElementById('igrejas-list-grid');

  grid.innerHTML = list.map(c => {
    const isSem = c.id === SEMINARIO.id;
    const copyStr = [
      c.name,
      `Endereço: ${c.address} (CEP ${c.cep})`,
      !isSem ? `Distância do Seminário: ${fmtKm(c.straightKm)} reta (~${fmtKm(c.estRoadKm)} vias)` : '',
      c.phone ? `Telefone: ${c.phone}` : '',
      c.whatsapp ? `WhatsApp: ${c.whatsapp}` : '',
      c.email ? `E-mail: ${c.email}` : '',
      c.site ? `Site: ${c.site}` : '',
      c.instagram ? `Instagram: ${c.instagram}` : '',
      `Horários: ${c.schedule}`
    ].filter(Boolean).join('\n');

    return `
      <article class="card card-hover entity-card" style="${isSem ? 'border-color:var(--brand);' : ''}">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <span class="badge ${isSem ? 'badge-green' : 'badge-amber'}">
              ${isSem ? 'Objetivo Central · Campus' : `${fmtKm(c.straightKm)} reta (~${fmtKm(c.estRoadKm)} vias)`}
            </span>
            ${!isSem ? `<span style="font-family:var(--font-mono);font-size:11.5px;color:var(--ink-muted);">A pé ~${c.walkMin}m · Carro ~${c.carMin}m</span>` : ''}
          </div>
          <h3 style="font-family:var(--font-serif);font-size:19px;margin:0 0 4px;">${c.name}</h3>
          ${!isSem ? `<div style="font-size:12.5px;color:var(--ink-secondary);margin-bottom:8px;">Bairro: ${c.bairro}</div>` : ''}
          ${isSem ? `<div class="alert-box alert-box-green" style="margin-bottom:10px;"><strong>Moradia interna:</strong> ${c.campusHousing}</div>` : ''}

          <div class="info-list">
            <div class="info-row"><strong>Endereço</strong><span>${c.address} · CEP <code style="font-family:var(--font-mono);">${c.cep}</code></span></div>
            ${c.phone ? `<div class="info-row"><strong>Telefone</strong><a href="tel:+${c.phoneRaw}">${c.phone}</a></div>` : ''}
            ${c.whatsapp ? `<div class="info-row"><strong>WhatsApp</strong>${c.whatsappRaw ? `<a href="https://wa.me/${c.whatsappRaw}" target="_blank" rel="noopener noreferrer">${c.whatsapp}</a>` : `<span>${c.whatsapp}</span>`}</div>` : ''}
            ${c.email ? `<div class="info-row"><strong>E-mail</strong><a href="mailto:${c.email}">${c.email}</a></div>` : ''}
            ${c.site ? `<div class="info-row"><strong>Site</strong><a href="${c.site}" target="_blank" rel="noopener noreferrer">${c.site.replace(/^https?:\/\//, '')}</a></div>` : ''}
            ${c.instagram ? `<div class="info-row"><strong>Instagram</strong>${c.instagramUrl ? `<a href="${c.instagramUrl}" target="_blank" rel="noopener noreferrer">${c.instagram}</a>` : `<span>${c.instagram}</span>`}</div>` : ''}
            <div class="info-row"><strong>Cultos / Horários</strong><span>${c.schedule}</span></div>
            <div class="info-row"><strong>Detalhes</strong><span>${c.notes}</span></div>
          </div>
        </div>

        <div class="card-divider">
          <button class="btn btn-primary btn-sm" data-ch-map="${c.id}">Ver no Mapa</button>
          ${c.whatsappRaw ? `<a class="btn btn-soft btn-sm" href="https://wa.me/${c.whatsappRaw}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
          ${c.phoneRaw ? `<a class="btn btn-secondary btn-sm" href="tel:+${c.phoneRaw}">Ligar</a>` : ''}
          ${!isSem ? `<a class="btn btn-secondary btn-sm" href="${gmapsRouteUrl(c, 'walking')}" target="_blank" rel="noopener noreferrer">Rota Maps</a>` : ''}
          <button class="btn btn-secondary btn-sm" data-copy-ch="${copyStr.replace(/"/g, '&quot;')}">Copiar</button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('[data-ch-map]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectEntity(btn.dataset.chMap, { fly: true, switchToMap: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
  grid.querySelectorAll('[data-copy-ch]').forEach(btn => {
    btn.addEventListener('click', () => copyText(btn.dataset.copyCh, 'Contato da igreja copiado!'));
  });
}

let mapExpanded = false;
let scrollBeforeExpand = 0;

function setMapDetails(open) {
  document.getElementById('map-anchor').classList.toggle('show-details', open);
  const btn = document.getElementById('btn-map-details');
  btn.textContent = open ? 'Ocultar detalhes' : 'Ver detalhes';
  btn.setAttribute('aria-expanded', String(open));
}

// O CSS já cobre a janela inteira; a tela cheia nativa é um extra, pois o iPhone não a oferece.
// Ela é pedida na página toda para que os avisos (toast) continuem visíveis.
function setMapExpanded(expanded) {
  if (expanded === mapExpanded) return;
  mapExpanded = expanded;
  if (expanded) scrollBeforeExpand = window.scrollY;

  setMapDetails(false);
  document.documentElement.classList.toggle('map-expanded', expanded);
  document.getElementById('btn-expand-map').textContent = expanded ? 'Reduzir' : 'Ampliar mapa';

  if (expanded) {
    document.documentElement.requestFullscreen?.()
      .then(() => { if (!mapExpanded) return document.exitFullscreen(); })
      .catch(() => {});
  } else {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    window.scrollTo({ top: scrollBeforeExpand, behavior: 'instant' });
  }
}

function switchTab(tab) {
  if (tab !== 'mapa') setMapExpanded(false);
  state.tab = tab;
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.view-section').forEach(sec => {
    sec.classList.toggle('active', sec.id === `view-${tab}`);
  });

  if (tab === 'mapa') mapCtrl?.invalidateSize();
  else if (tab === 'imoveis') renderImoveisTab();
  else if (tab === 'anuncios') renderAnunciosTab();
  else if (tab === 'bairros') renderBairrosTab();
  else if (tab === 'imobiliarias') renderImobiliariasTab();
  else if (tab === 'comparar') renderCompareTab();
  else if (tab === 'igrejas') renderIgrejasTab();
}

function exportWhatsAppSummary() {
  const favBairros = state.persisted.favorites
    .map(id => ENTITY_MAP.get(id))
    .filter(x => x?.type === 'bairro');
  const lines = [
    '*Resumo de Moradia — Seminário RDNE (Palmares, BH)*',
    `Objetivo: Rua Joviano Naves, 301 – Palmares`,
    `Perfil: ${roomModeLabel()} · Orçamento ${state.maxTotalBudget >= 5500 ? 'sem limite' : `até ${fmtMoney(state.maxTotalBudget)}/mês`}`,
    ''
  ];

  if (favBairros.length) {
    lines.push('*Bairros favoritos:*');
    favBairros.forEach(b => {
      const c = getBairroCost(b);
      lines.push(`- ${b.name}: ${fmtKm(b.straightKm)} reta (~${b.walkMin}m a pé) | ${roomModeLabel()} ${fmtMoney(c.rentMin)}–${fmtMoney(c.rentMax)}`);
    });
    lines.push('');
  }

  if (state.persisted.listings.length) {
    lines.push('*Imóveis anotados no caderno:*');
    state.persisted.listings.forEach(it => {
      const total = monthlyTotal(it);
      const price = total === null ? 'preço a consultar' : `Total ${fmtMoney(total)}/mês${it.estimated ? ' (estimativa)' : ''}`;
      lines.push(`- [${it.status}] ${it.title} (${it.bairro}) — ${price}${it.contact ? ` · ${it.contact}` : ''}`);
    });
  } else {
    lines.push('Contatos iniciais prioritários:');
    lines.push('- Seminário RDNE (alojamento/aptos): (31) 7240-5524');
    lines.push('- Casa Imóveis (mesma rua do Seminário): (31) 99333-7136');
    lines.push('- BH Lar Imóveis (Cidade Nova/União): (31) 99633-0302');
  }

  copyText(lines.join('\n'), 'Resumo formatado para WhatsApp copiado!');
}

function initEvents() {
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('[data-room-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.roomMode = btn.dataset.roomMode;
      const defaults = { quarto: 900, '1q': 1600, '2q': 2800, '3q': 3800 };
      state.maxTotalBudget = defaults[state.roomMode] ?? 1800;
      syncDecisionUI();
    });
  });

  const slider = document.getElementById('budget-slider');
  const handleSlider = e => {
    state.maxTotalBudget = Number(e.target.value);
    syncDecisionUI();
  };
  slider.addEventListener('input', handleSlider);
  slider.addEventListener('change', handleSlider);

  document.querySelectorAll('[data-budget-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.maxTotalBudget = Number(btn.dataset.budgetPreset);
      syncDecisionUI();
    });
  });

  document.getElementById('commute-select').addEventListener('change', e => {
    state.commuteMode = e.target.value;
    syncDecisionUI();
  });

  document.querySelectorAll('[data-map-layer]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.mapLayer;
      const next = !btn.classList.contains('active');
      btn.classList.toggle('active', next);
      btn.setAttribute('aria-pressed', String(next));
      mapCtrl?.setLayerVisible(key, next);
    });
  });

  document.getElementById('btn-reset-map').addEventListener('click', () => mapCtrl?.resetView());
  const videoDialog = document.getElementById('video-guia');
  const videoPlayer = document.getElementById('video-guia-player');
  document.getElementById('btn-video-guia').addEventListener('click', () => {
    videoDialog.showModal();
    videoPlayer.play().catch(() => {});
  });
  videoDialog.querySelector('[data-close-video]').addEventListener('click', () => videoDialog.close());
  videoDialog.addEventListener('click', e => { if (e.target === videoDialog) videoDialog.close(); });
  videoDialog.addEventListener('close', () => videoPlayer.pause());

  document.getElementById('btn-expand-map').addEventListener('click', () => setMapExpanded(!mapExpanded));
  document.getElementById('btn-map-details').addEventListener('click', e => {
    setMapDetails(e.currentTarget.getAttribute('aria-expanded') !== 'true');
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) setMapExpanded(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !videoDialog.open) setMapExpanded(false);
  });

  document.querySelectorAll('[data-ifilter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.imovelFilter = btn.dataset.ifilter;
      document.querySelectorAll('[data-ifilter]').forEach(b => b.classList.toggle('active', b === btn));
      renderImoveisTab();
    });
  });
  document.querySelectorAll('[data-anscope]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.anuncioScope = btn.dataset.anscope;
      document.querySelectorAll('[data-anscope]').forEach(b => b.classList.toggle('active', b === btn));
      renderAnunciosTab();
    });
  });
  document.getElementById('anuncio-search').addEventListener('input', e => {
    state.anuncioSearch = e.target.value;
    renderAnunciosTab();
  });
  document.getElementById('anuncio-sort').addEventListener('change', e => {
    state.anuncioSort = e.target.value;
    renderAnunciosTab();
  });
  document.getElementById('imovel-search')?.addEventListener('input', e => {
    state.imovelSearch = e.target.value;
    renderImoveisTab();
  });
  document.getElementById('imovel-sort')?.addEventListener('change', e => {
    state.imovelSort = e.target.value;
    renderImoveisTab();
  });

  document.querySelectorAll('[data-bfilter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.bairroFilter = btn.dataset.bfilter;
      document.querySelectorAll('[data-bfilter]').forEach(b => b.classList.toggle('active', b === btn));
      renderBairrosTab();
    });
  });
  document.getElementById('bairro-search').addEventListener('input', e => {
    state.bairroSearch = e.target.value;
    renderBairrosTab();
  });
  document.getElementById('bairro-sort').addEventListener('change', e => {
    state.bairroSort = e.target.value;
    renderBairrosTab();
  });

  document.getElementById('btn-copy-wa-tpl').addEventListener('click', () => {
    copyText(buildWhatsAppMessage(), 'Mensagem pronta copiada!');
  });
  document.getElementById('btn-export-summary').addEventListener('click', exportWhatsAppSummary);
  document.getElementById('btn-export-summary-2')?.addEventListener('click', exportWhatsAppSummary);

  const bairroSel = document.getElementById('listing-bairro');
  bairroSel.innerHTML = BAIRROS.map(b => `<option value="${b.name}">${b.name}</option>`).join('');

  document.getElementById('listing-guarantee').innerHTML = GARANTIAS.map(g => `<option>${g}</option>`).join('');
  resetListingForm();
  document.getElementById('listing-form').addEventListener('submit', submitListingForm);
  document.getElementById('listing-cancel').addEventListener('click', resetListingForm);
  document.getElementById('btn-share-notebook').addEventListener('click', shareNotebook);
  document.getElementById('import-accept').addEventListener('click', acceptImport);
  document.getElementById('import-dismiss').addEventListener('click', clearImport);
  window.addEventListener('hashchange', readSharedNotebook);
}

document.addEventListener('DOMContentLoaded', () => {
  initEvents();
  readSharedNotebook();

  mapCtrl = new RealMapController('real-map', {
    onSelect: id => {
      if (mapExpanded) setMapDetails(true);
      selectEntity(id, { fly: false });
    },
    onRouteUpdate: info => {
      state.routeInfo = info;
      renderInspector();
    }
  });
  mapCtrl.init();

  syncDecisionUI();
  selectEntity('b-santacruz', { fly: false });
});

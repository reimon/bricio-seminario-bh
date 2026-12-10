import {
  SEMINARIO,
  BAIRROS,
  OPCOES_MORADIA,
  IMOVEIS_CATALOGO_GEO,
  IGREJAS,
  IMOBILIARIAS,
  ESTACOES_METRO,
  CHECKLIST_VISITA
} from './data.js';
import { RealMapController } from './map.js';

const IMOVEIS_CATALOGO = IMOVEIS_CATALOGO_GEO;
const STORAGE_KEY = 'bricio_seminario_bh_state_v2';

const ALL_ENTITIES = [
  { ...SEMINARIO, straightKm: 0, estRoadKm: 0, walkMin: 0, bikeMin: 0, carMin: 0 },
  ...BAIRROS,
  ...IMOVEIS_CATALOGO_GEO,
  ...IGREJAS,
  ...IMOBILIARIAS,
  ...ESTACOES_METRO
];
const ENTITY_MAP = new Map(ALL_ENTITIES.map(e => [e.id, e]));

const DEFAULT_PERSISTED = {
  favorites: ['b-santacruz', 'b-mariavirginia'],
  compare: ['b-santacruz', 'b-mariavirginia', 'b-saopaulo'],
  listings: [],
  checklist: {}
};

function loadPersisted() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_PERSISTED);
    const parsed = JSON.parse(raw);
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      compare: Array.isArray(parsed.compare) ? parsed.compare.slice(0, 3) : DEFAULT_PERSISTED.compare,
      listings: Array.isArray(parsed.listings) ? parsed.listings : [],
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
  persisted: loadPersisted()
};

function savePersisted() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.persisted));
  } catch {
    // ignore
  }
}

function fmtMoney(v) {
  return 'R$ ' + Math.round(v).toLocaleString('pt-BR');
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
  const origin = item.address
    ? encodeURIComponent(item.address)
    : encodeURIComponent(`Bairro ${item.name}, Belo Horizonte - MG`);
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

function syncDecisionUI() {
  const ranked = getRankedBairros();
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
      selectedId: state.selectedId,
      maxTotalBudget: state.maxTotalBudget
    });
  }

  renderTop3(ranked);
  renderOpcoesMoradia();
  renderInspector();
  if (state.tab === 'imoveis') renderImoveisTab();
  if (state.tab === 'bairros') renderBairrosTab();
  if (state.tab === 'imobiliarias') renderImobiliariasTab();
  if (state.tab === 'comparar') renderCompareTab();
  updateNavCounts();
}

function updateNavCounts() {
  document.getElementById('count-imoveis').textContent = IMOVEIS_CATALOGO.length;
  document.getElementById('count-bairros').textContent = BAIRROS.length;
  document.getElementById('count-compare').textContent = state.persisted.compare.length;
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
      : '<span class="badge badge-amber">Acima do teto</span>';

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
    const fits = state.maxTotalBudget >= 5500 || op.custoRef <= state.maxTotalBudget;
    return `
      <article class="card card-hover entity-card" style="${fits ? '' : 'opacity:0.65;'}">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <span class="badge badge-green">${op.modalidade}</span>
            <span class="badge ${fits ? 'badge-blue' : 'badge-slate'}">${fits ? 'Dentro do orçamento' : 'Acima do teto'}</span>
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
  else if (item.type === 'bairro') badgeHtml = item.group === 'divisa'
    ? '<span class="badge badge-green">Bairro · Divisa Direta</span>'
    : '<span class="badge badge-blue">Bairro · 5 a 15 min</span>';
  else if (item.type === 'igreja') badgeHtml = '<span class="badge badge-amber">Igreja Presbiteriana (IPB)</span>';
  else if (item.type === 'imobiliaria') badgeHtml = '<span class="badge badge-slate">Imobiliária Local</span>';
  else badgeHtml = '<span class="badge badge-blue">Metrô / Referência</span>';

  let routeHtml = '';
  if (item.id === SEMINARIO.id) {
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
      : (r?.isRealStreet ? 'Rota real pelas ruas (OpenStreetMap)' : 'Estimativa viária sobre distância geodésica');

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
        <div style="font-size:11px;color:var(--ink-secondary);margin-top:4px;">${sourceTag}</div>
      </div>
    `;
  }

  let detailsHtml = '';
  if (item.type === 'moradia') {
    const total = item.rent + item.cond;
    const waText = encodeURIComponent(`Olá! Vi a referência "${item.title}" (${item.bairro}, ${item.rua}) e gostaria de verificar unidades disponíveis para locação próximo ao Seminário RDNE. Podemos conversar?`);
    detailsHtml = `
      <div class="metric-grid">
        <div class="metric-box">
          <div class="metric-label">Total estimado/mês</div>
          <div class="metric-val" style="color:var(--brand);">${item.totalLabel ? item.totalLabel : `${fmtMoney(total)}/mês`}</div>
          <div class="metric-sub">Alug. ${fmtMoney(item.rent)} + Cond. ${fmtMoney(item.cond)}</div>
        </div>
        <div class="metric-box">
          <div class="metric-label">Quartos / Área</div>
          <div class="metric-val" style="font-size:13px;">${item.quartos}</div>
          <div class="metric-sub">${item.area} · ${item.vagas}</div>
        </div>
      </div>

      <div class="info-list">
        <div class="info-row"><strong>Rua / Localização</strong><span>${item.rua}</span></div>
        <div class="info-row"><strong>Detalhes</strong><span>${item.detalhes}</span></div>
        <div class="info-row">
          <strong>Contato direto para ligar (${item.responsavel})</strong>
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
        <a class="btn btn-secondary btn-sm" href="${item.url}" target="_blank" rel="noopener noreferrer">Ver anúncios</a>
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
        ${item.id !== SEMINARIO.id ? `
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

  panel.querySelectorAll('[data-save-moradia]').forEach(btn => {
    btn.addEventListener('click', () => {
      const it = IMOVEIS_CATALOGO.find(x => x.id === btn.dataset.saveMoradia);
      if (!it) return;
      state.persisted.listings.unshift({
        id: 'lst-' + Date.now(),
        title: it.title,
        bairro: it.bairro,
        rent: it.rent,
        cond: it.cond,
        contact: [it.responsavel, it.phone, it.whatsapp, it.email].filter(Boolean).join(' · '),
        url: it.url,
        notes: `${it.rua} (${it.quartos}, ${it.area})`,
        status: 'Analisando'
      });
      savePersisted();
      updateNavCounts();
      showToast('Imóvel salvo no Caderno do Brício!');
    });
  });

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

// TAB: IMÓVEIS PARA ALUGAR (CATÁLOGO COM TELEFONE, WHATSAPP E E-MAIL)
function renderImoveisTab() {
  const grid = document.getElementById('imoveis-catalogo-grid');
  if (!grid) return;
  const q = state.imovelSearch.toLowerCase().trim();

  let list = IMOVEIS_CATALOGO.map(item => {
    const b = ENTITY_MAP.get(item.bairroId);
    const total = item.rent + item.cond;
    const fits = state.maxTotalBudget >= 5500 || total <= state.maxTotalBudget;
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

  if (state.imovelSort === 'price') list.sort((a, b) => a.total - b.total);
  if (state.imovelSort === 'dist') list.sort((a, b) => a.straightKm - b.straightKm);

  if (!list.length) {
    grid.innerHTML = `<div class="card" style="grid-column:1/-1;padding:28px;text-align:center;color:var(--ink-secondary);">Nenhum imóvel encontrado com esses filtros. Aumente o orçamento no topo ou limpe a busca.</div>`;
    return;
  }

  grid.innerHTML = list.map(it => {
    const waText = encodeURIComponent(`Olá! Vi a referência "${it.title}" (${it.bairro}, ${it.rua}) e gostaria de verificar unidades disponíveis para locação próximo ao Seminário RDNE. Podemos conversar?`);
    const copyStr = [
      it.title,
      `Bairro/Rua: ${it.bairro} — ${it.rua}`,
      `Detalhes: ${it.quartos} · ${it.area} · ${it.vagas}`,
      `Valor estimado: Aluguel ${fmtMoney(it.rent)} + Cond. ${fmtMoney(it.cond)} = Total ${fmtMoney(it.total)}/mês`,
      `Responsável: ${it.responsavel}`,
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
              <span class="badge ${it.fits ? 'badge-green' : 'badge-amber'}">${it.fits ? 'No orçamento' : 'Acima do teto'}</span>
            </div>
            <div style="text-align:right;">
              <div style="font-family:var(--font-mono);font-size:16px;font-weight:700;color:var(--brand);">${it.totalLabel ? it.totalLabel : `${fmtMoney(it.total)}/mês`}</div>
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">Alug. ${fmtMoney(it.rent)} + Cond. ${fmtMoney(it.cond)}</div>
            </div>
          </div>

          <h3 style="font-family:var(--font-serif);font-size:19px;margin:0 0 4px;">${it.title}</h3>
          <div style="font-family:var(--font-mono);font-size:12px;color:var(--ink-secondary);margin-bottom:8px;">
            ${fmtKm(it.straightKm)} reta · ~${it.walkMin}m a pé · ~${it.carMin}m carro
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
            <div class="info-row"><strong>Rua / Localização</strong><span>${it.rua}</span></div>
            <div class="info-row"><strong>Detalhes</strong><span>${it.detalhes}</span></div>
            <div class="info-row">
              <strong>Contato direto para ligar e fechar (${it.responsavel})</strong>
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
          <button class="btn btn-secondary btn-sm" data-cat-map="${it.bairroId}">Mapa</button>
          <a class="btn btn-secondary btn-sm" href="${it.url}" target="_blank" rel="noopener noreferrer">Ver anúncios</a>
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
      state.persisted.listings.unshift({
        id: 'lst-' + Date.now(),
        title: it.title,
        bairro: it.bairro,
        rent: it.rent,
        cond: it.cond,
        contact: [it.responsavel, it.phone, it.whatsapp, it.email].filter(Boolean).join(' · '),
        url: it.url,
        notes: `${it.rua} (${it.quartos}, ${it.area})`,
        status: 'Analisando'
      });
      savePersisted();
      updateNavCounts();
      showToast('Imóvel salvo no Caderno do Brício!');
    });
  });

  grid.querySelectorAll('[data-cat-copy]').forEach(btn => {
    btn.addEventListener('click', () => copyText(btn.dataset.catCopy, 'Ficha e contato do imóvel copiados!'));
  });
}

// TAB 2: Bairros & Aluguéis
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

function renderListingsNotebook() {
  const listEl = document.getElementById('saved-listings');
  const items = state.persisted.listings;

  if (!items.length) {
    listEl.innerHTML = `
      <div class="card" style="padding:24px;text-align:center;color:var(--ink-secondary);">
        <div style="font-weight:600;color:var(--ink);margin-bottom:4px;">Nenhum imóvel salvo ainda</div>
        <div style="font-size:13px;">Conforme o Brício encontrar quartos, kitnets ou apartamentos nos portais acima, cadastre ao lado para somar o custo total real e acompanhar visitas. Tudo fica salvo automaticamente neste navegador.</div>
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
    const total = (Number(it.rent) || 0) + (Number(it.cond) || 0);
    const digits = (it.contact || '').replace(/\D/g, '');
    const waLink = digits.length >= 10 ? `https://wa.me/${digits.startsWith('55') ? digits : '55' + digits}` : '';

    return `
      <article class="card entity-card" style="margin-bottom:10px;">
        <div>
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                <span class="badge ${statusBadge[it.status] || 'badge-slate'}">${it.status}</span>
                <span class="badge badge-green">${it.bairro}</span>
              </div>
              <h4 style="font-size:15px;font-weight:700;margin:0;">${it.title}</h4>
            </div>
            <div style="text-align:right;">
              <div style="font-family:var(--font-mono);font-size:16px;font-weight:700;color:var(--brand);">${fmtMoney(total)}/mês</div>
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">Alug. ${fmtMoney(it.rent)} + Cond. ${fmtMoney(it.cond)}</div>
            </div>
          </div>
          ${it.notes ? `<p style="font-size:13px;color:var(--ink-secondary);margin:8px 0 0;">${it.notes}</p>` : ''}
          ${it.contact ? `<div style="font-size:12.5px;color:var(--ink-secondary);margin-top:6px;"><strong style="color:var(--ink);">Contato:</strong> ${it.contact}</div>` : ''}
        </div>
        <div class="card-divider" style="justify-content:space-between;align-items:center;">
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <select class="select-input" style="width:auto;padding:5px 8px;font-size:12px;" data-listing-status="${it.id}">
              ${Object.keys(statusBadge).map(s => `<option value="${s}" ${it.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            ${waLink ? `<a class="btn btn-soft btn-xs" href="${waLink}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
            ${it.url ? `<a class="btn btn-secondary btn-xs" href="${it.url}" target="_blank" rel="noopener noreferrer">Abrir anúncio</a>` : ''}
          </div>
          <button class="btn btn-xs btn-secondary" data-listing-del="${it.id}">Remover</button>
        </div>
      </article>
    `;
  }).join('');

  listEl.querySelectorAll('[data-listing-status]').forEach(sel => {
    sel.addEventListener('change', () => {
      const target = state.persisted.listings.find(x => x.id === sel.dataset.listingStatus);
      if (target) {
        target.status = sel.value;
        savePersisted();
        renderListingsNotebook();
      }
    });
  });

  listEl.querySelectorAll('[data-listing-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.persisted.listings = state.persisted.listings.filter(x => x.id !== btn.dataset.listingDel);
      savePersisted();
      updateNavCounts();
      renderListingsNotebook();
      showToast('Imóvel removido do caderno');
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

// TAB 4: Comparar Bairros
function renderCompareTab() {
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

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.view-section').forEach(sec => {
    sec.classList.toggle('active', sec.id === `view-${tab}`);
  });

  if (tab === 'mapa') mapCtrl?.invalidateSize();
  else if (tab === 'imoveis') renderImoveisTab();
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
      const total = (Number(it.rent) || 0) + (Number(it.cond) || 0);
      lines.push(`- [${it.status}] ${it.title} (${it.bairro}) — Total ${fmtMoney(total)}/mês${it.contact ? ` · ${it.contact}` : ''}`);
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
      mapCtrl?.setLayerVisible(key, next);
    });
  });

  document.getElementById('btn-reset-map').addEventListener('click', () => mapCtrl?.resetView());

  document.querySelectorAll('[data-ifilter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.imovelFilter = btn.dataset.ifilter;
      document.querySelectorAll('[data-ifilter]').forEach(b => b.classList.toggle('active', b === btn));
      renderImoveisTab();
    });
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

  document.getElementById('listing-form').addEventListener('submit', e => {
    e.preventDefault();
    const title = document.getElementById('listing-title').value.trim();
    const bairro = document.getElementById('listing-bairro').value;
    const rent = Number(document.getElementById('listing-rent').value) || 0;
    const cond = Number(document.getElementById('listing-cond').value) || 0;
    const contact = document.getElementById('listing-contact').value.trim();
    const url = document.getElementById('listing-url').value.trim();
    const notes = document.getElementById('listing-notes').value.trim();

    if (!title) {
      showToast('Informe um título ou rua para o imóvel');
      return;
    }

    state.persisted.listings.unshift({
      id: 'lst-' + Date.now(),
      title,
      bairro,
      rent,
      cond,
      contact,
      url,
      notes,
      status: 'Analisando'
    });
    savePersisted();
    e.target.reset();
    updateNavCounts();
    renderListingsNotebook();
    showToast('Imóvel salvo no caderno do Brício!');
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initEvents();

  mapCtrl = new RealMapController('real-map', {
    onSelect: id => selectEntity(id, { fly: false }),
    onRouteUpdate: info => {
      state.routeInfo = info;
      renderInspector();
    }
  });
  mapCtrl.init();

  syncDecisionUI();
  selectEntity('b-santacruz', { fly: false });
});

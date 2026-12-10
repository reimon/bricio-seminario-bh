import {
  SEMINARIO,
  BAIRROS,
  IMOVEIS_CATALOGO_GEO,
  ANUNCIOS,
  IGREJAS,
  IMOBILIARIAS,
  ESTACOES_METRO,
  METRO_LINE_COORDS
} from './data.js?v=3';

const ICONS_SVG = {
  star: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l7.1-1.01L12 2z"/></svg>',
  church: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v5"/><path d="M9.5 5.5h5"/><path d="M4 21v-8l8-5 8 5v8"/><path d="M9 21v-5a3 3 0 0 1 6 0v5"/></svg>',
  imob: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 10h1"/><path d="M14 10h1"/><path d="M9 14h1"/><path d="M14 14h1"/></svg>',
  metro: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14"/><path d="M9 14h.01"/><path d="M15 14h.01"/><path d="M8 17l-2 4"/><path d="M16 17l2 4"/></svg>'
};

const routeCache = new Map();

// Mesmo estilo claro do theglobal.studio. Precisa de WebGL; sem ele, o mapa abre no OpenStreetMap.
function createLightLayer(L) {
  if (!L.maplibreGL || !window.maplibregl) return null;
  if (!document.createElement('canvas').getContext('webgl2')) return null;
  return L.maplibreGL({
    style: 'https://tiles.openfreemap.org/styles/positron',
    attributionControl: {
      customAttribution: '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }
  });
}

export class RealMapController {
  constructor(containerId, { onSelect, onRouteUpdate }) {
    this.containerId = containerId;
    this.onSelect = onSelect;
    this.onRouteUpdate = onRouteUpdate;
    this.map = null;

    this.layers = {
      rings: null,
      metroLine: null,
      bairros: null,
      moradias: null,
      anuncios: null,
      igrejas: null,
      imobiliarias: null,
      metro: null,
      route: null
    };

    this.layerVisibility = {
      rings: true,
      bairros: true,
      moradias: true,
      anuncios: true,
      igrejas: true,
      imobiliarias: true,
      metro: true
    };

    this.markers = new Map();
    this.selectedId = null;
    this.routeMode = 'foot'; // 'foot' | 'driving'
    this.activeRouteReq = 0;
  }

  init() {
    const L = window.L;
    if (!L) throw new Error('Leaflet não carregou.');

    this.map = L.map(this.containerId, {
      center: [SEMINARIO.lat - 0.004, SEMINARIO.lng + 0.004],
      zoom: 14,
      maxZoom: 19,
      zoomControl: false
    });

    L.control.zoom({ position: 'topright' }).addTo(this.map);

    // Real map base layers (100% keyless: OpenFreeMap, OpenStreetMap, Esri Street Map, Esri Satellite)
    const osm = L.tileLayer(
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
      }
    );

    const esriLight = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: '&copy; Esri &amp; OpenStreetMap',
        maxZoom: 19
      }
    );

    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: '&copy; Esri World Imagery',
        maxZoom: 19
      }
    );

    const light = createLightLayer(L);
    (light || osm).addTo(this.map);

    L.control.layers(
      {
        ...(light && { 'Mapa claro': light }),
        'OpenStreetMap (Ruas BH)': osm,
        'Ruas (Esri)': esriLight,
        'Satélite (Relevo / Prédios)': satellite
      },
      null,
      { position: 'bottomright' }
    ).addTo(this.map);

    // Initialize feature groups
    this.layers.rings = L.layerGroup().addTo(this.map);
    this.layers.metroLine = L.layerGroup().addTo(this.map);
    this.layers.route = L.layerGroup().addTo(this.map);
    this.layers.bairros = L.layerGroup().addTo(this.map);
    this.layers.moradias = L.layerGroup().addTo(this.map);
    this.layers.anuncios = L.layerGroup().addTo(this.map);
    this.layers.igrejas = L.layerGroup().addTo(this.map);
    this.layers.imobiliarias = L.layerGroup().addTo(this.map);
    this.layers.metro = L.layerGroup().addTo(this.map);

    this.drawRings();
    this.drawMetroLine();
    this.drawSeminarioMarker();
    this.drawStaticMarkers();

    // Redesenha o mapa sempre que a área muda (tela cheia, painel de detalhes, giro do celular)
    new ResizeObserver(() => this.map.invalidateSize({ pan: true, animate: false })).observe(this.map.getContainer());

    this.map.on('zoomend', () => {
      if (this._lastFilterArgs) {
        this.updateMoradiaMarkers(this._lastFilterArgs);
      }
      if (this._lastAnuncioArgs) this.updateAnuncioMarkers(this._lastAnuncioArgs);
    });
  }

  drawRings() {
    const L = window.L;
    this.layers.rings.clearLayers();
    const distances = [4000, 3000, 2000, 1000];

    distances.forEach(meters => {
      const isWalkZone = meters === 1000;
      L.circle([SEMINARIO.lat, SEMINARIO.lng], {
        radius: meters,
        color: isWalkZone ? '#004D2B' : '#7E8E85',
        weight: isWalkZone ? 1.8 : 1.1,
        dashArray: isWalkZone ? null : '5 6',
        fillColor: '#004D2B',
        fillOpacity: isWalkZone ? 0.06 : 0,
        interactive: false
      }).addTo(this.layers.rings);

      // North-edge label
      const latOffset = meters / 110574;
      L.marker([SEMINARIO.lat + latOffset, SEMINARIO.lng], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: `<div class="ring-label">${meters / 1000} km</div>`,
          iconSize: [0, 0]
        })
      }).addTo(this.layers.rings);
    });
  }

  drawMetroLine() {
    const L = window.L;
    this.layers.metroLine.clearLayers();
    L.polyline(METRO_LINE_COORDS, {
      color: '#185A82',
      weight: 3.2,
      opacity: 0.72,
      dashArray: '7 6',
      interactive: false
    }).addTo(this.layers.metroLine);
  }

  drawSeminarioMarker() {
    const L = window.L;
    const m = L.marker([SEMINARIO.lat, SEMINARIO.lng], {
      zIndexOffset: 2000,
      icon: L.divIcon({
        className: '',
        html: `<div class="pin-seminario">${ICONS_SVG.star}<span>Seminário RDNE</span></div>`,
        iconSize: [0, 0]
      })
    }).addTo(this.map);

    m.on('click', () => this.onSelect(SEMINARIO.id));
    this.markers.set(SEMINARIO.id, m);
  }

  drawStaticMarkers() {
    const L = window.L;

    // Igrejas IPB
    this.layers.igrejas.clearLayers();
    IGREJAS.forEach(ch => {
      const m = L.marker([ch.lat, ch.lng], {
        zIndexOffset: 300,
        icon: this.buildIconBadge('pin-church', ICONS_SVG.church, false)
      });
      m.bindTooltip(`<strong>${ch.short}</strong><br>${ch.bairro} · ${ch.straightKm.toFixed(2).replace('.', ',')} km`, {
        direction: 'top',
        offset: [0, -14]
      });
      m.on('click', () => this.onSelect(ch.id));
      m.addTo(this.layers.igrejas);
      this.markers.set(ch.id, m);
    });

    // Imobiliárias com endereço físico
    this.layers.imobiliarias.clearLayers();
    IMOBILIARIAS.filter(im => im.lat && im.lng).forEach(im => {
      const m = L.marker([im.lat, im.lng], {
        zIndexOffset: 250,
        icon: this.buildIconBadge('pin-imob', ICONS_SVG.imob, false)
      });
      m.bindTooltip(`<strong>${im.short}</strong><br>${im.highlight}`, {
        direction: 'top',
        offset: [0, -14]
      });
      m.on('click', () => this.onSelect(im.id));
      m.addTo(this.layers.imobiliarias);
      this.markers.set(im.id, m);
    });

    // Estações de Metrô & Minas Shopping
    this.layers.metro.clearLayers();
    ESTACOES_METRO.forEach(st => {
      const m = L.marker([st.lat, st.lng], {
        zIndexOffset: 220,
        icon: this.buildIconBadge('pin-metro', ICONS_SVG.metro, false)
      });
      m.bindTooltip(`<strong>${st.short}</strong><br>${st.straightKm.toFixed(2).replace('.', ',')} km do Seminário`, {
        direction: 'top',
        offset: [0, -12]
      });
      m.on('click', () => this.onSelect(st.id));
      m.addTo(this.layers.metro);
      this.markers.set(st.id, m);
    });
  }

  buildIconBadge(cls, svg, selected) {
    return window.L.divIcon({
      className: '',
      html: `<div class="pin-icon-badge ${cls} ${selected ? 'pin-selected' : ''}">${svg}</div>`,
      iconSize: [0, 0]
    });
  }

  buildBairroPin(bairro, { roomMode, selected }) {
    let minRent = bairro.rent1Min;
    if (roomMode === 'quarto') minRent = bairro.roomMin;
    else if (roomMode === '2q') minRent = bairro.rent2Min;
    else if (roomMode === '3q') minRent = bairro.rent3Min;

    const priceShort = minRent >= 1000
      ? `R$ ${(minRent / 1000).toFixed(1).replace('.', ',')}k`
      : `R$ ${minRent}`;
    const classes = [
      'pin-bairro',
      bairro.group === 'proximo' ? 'pin-proximo' : '',
      selected ? 'pin-selected' : ''
    ].filter(Boolean).join(' ');

    return window.L.divIcon({
      className: '',
      html: `<div class="${classes}"><span>${bairro.name}</span><span class="pin-price">${priceShort}+</span></div>`,
      iconSize: [0, 0]
    });
  }

  buildMoradiaPin(item, { selected, showLabel }) {
    const total = item.rent === null ? null : item.rent + item.cond;
    const priceShort = total === null
      ? 'Preço a consultar'
      : (total >= 1000 ? `~R$ ${(total / 1000).toFixed(1).replace('.', ',')}k/mês` : `~R$ ${total}/mês`);
    const modeCode = item.modalidade === 'quarto' ? 'QT' : item.modalidade.toUpperCase();
    const classes = [
      'pin-lollipop',
      `mode-${item.modalidade}`,
      selected ? 'pin-selected' : ''
    ].filter(Boolean).join(' ');

    const labelHtml = showLabel ? `
      <div class="pin-lollipop-label">
        <div class="pin-lollipop-label-title">${item.short}</div>
        <div class="pin-lollipop-label-sub">${priceShort} · ${item.bairro}</div>
      </div>
    ` : '';

    return window.L.divIcon({
      className: '',
      html: `
        <div class="${classes}">
          <div class="pin-lollipop-stem-col">
            <div class="pin-lollipop-head">${modeCode}</div>
            <div class="pin-lollipop-stem"></div>
            <div class="pin-lollipop-dot"></div>
          </div>
          ${labelHtml}
        </div>
      `,
      iconSize: [0, 0]
    });
  }

  updateMoradiaMarkers({ roomMode, maxTotalBudget, commuteBairros, selectedId }) {
    const L = window.L;
    this._lastFilterArgs = { roomMode, maxTotalBudget, commuteBairros, selectedId };
    this.layers.moradias.clearLayers();
    const zoom = this.map ? this.map.getZoom() : 14;

    IMOVEIS_CATALOGO_GEO.forEach(item => {
      const total = item.rent === null ? null : item.rent + item.cond;
      const fitsBudget = total === null || maxTotalBudget >= 5500 || total <= maxTotalBudget;
      const fitsCommute = item.campus || commuteBairros.has(item.bairro);
      const fits = item.modalidade === roomMode && fitsBudget && fitsCommute;
      const selected = item.id === selectedId;
      // Fora do filtro some do mapa; só o item aberto nos detalhes permanece
      if (!fits && !selected) return;

      const showLabel = selected || zoom >= 15;
      const m = L.marker([item.pinLat, item.pinLng], {
        zIndexOffset: selected ? 1100 : 520,
        icon: this.buildMoradiaPin(item, { selected, showLabel })
      });
      const totalFmt = total === null ? 'Preço a consultar' : `~R$ ${total.toLocaleString('pt-BR')}/mês (estimativa)`;
      m.bindTooltip(`<strong>${item.title}</strong><br>${totalFmt} · ${item.responsavel}${item.phone ? ` · ${item.phone}` : ''}<br><em>${item.campus ? 'No campus do Seminário' : 'Referência, posição aproximada'}</em>`, {
        direction: 'top',
        offset: [0, -34]
      });
      m.on('click', () => this.onSelect(item.id));
      m.addTo(this.layers.moradias);
      this.markers.set(item.id, m);
    });
  }

  // Anúncios reais: só os que passam nos filtros (visibleIds), mais o que estiver aberto nos detalhes
  updateAnuncioMarkers({ visibleIds, selectedId }) {
    const L = window.L;
    this._lastAnuncioArgs = { visibleIds, selectedId };
    this.layers.anuncios.clearLayers();
    const showLabel = (this.map ? this.map.getZoom() : 14) >= 15;

    ANUNCIOS.forEach(a => {
      const selected = a.id === selectedId;
      if (!visibleIds.has(a.id) && !selected) return;
      const price = a.total >= 1000 ? `R$ ${(a.total / 1000).toFixed(1).replace('.', ',')}k` : `R$ ${a.total}`;
      const m = L.marker([a.pinLat, a.pinLng], {
        zIndexOffset: selected ? 1150 : 600,
        icon: L.divIcon({
          className: '',
          html: `<div class="pin-anuncio ${selected ? 'pin-selected' : ''} ${showLabel || selected ? '' : 'pin-anuncio-dot'}"><span>${price}</span></div>`,
          iconSize: [0, 0]
        })
      });
      m.bindTooltip(`<strong>${a.title}</strong><br>${a.rua ? `${a.rua} · ` : ''}${a.bairro}<br>R$ ${a.total.toLocaleString('pt-BR')}/mês no total · anúncio real`, {
        direction: 'top',
        offset: [0, -12]
      });
      m.on('click', () => this.onSelect(a.id));
      m.addTo(this.layers.anuncios);
      this.markers.set(a.id, m);
    });
  }

  updateBairroMarkers({ roomMode, matchSet, commuteBairros, anuncioIds, selectedId, maxTotalBudget }) {
    const L = window.L;
    this.selectedId = selectedId;
    this.layers.bairros.clearLayers();

    BAIRROS.forEach(b => {
      const selected = b.id === selectedId;
      if (!matchSet.has(b.id) && !selected) return;
      const m = L.marker([b.lat, b.lng], {
        zIndexOffset: selected ? 900 : 450,
        icon: this.buildBairroPin(b, { roomMode, selected })
      });
      m.on('click', () => this.onSelect(b.id));
      m.addTo(this.layers.bairros);
      this.markers.set(b.id, m);
    });

    this.updateMoradiaMarkers({ roomMode, maxTotalBudget, commuteBairros, selectedId });
    this.updateAnuncioMarkers({ visibleIds: anuncioIds, selectedId });

    // Update highlight on non-bairro markers
    IGREJAS.forEach(ch => {
      const m = this.markers.get(ch.id);
      if (m) m.setIcon(this.buildIconBadge('pin-church', ICONS_SVG.church, ch.id === selectedId));
    });
    IMOBILIARIAS.filter(im => im.lat).forEach(im => {
      const m = this.markers.get(im.id);
      if (m) m.setIcon(this.buildIconBadge('pin-imob', ICONS_SVG.imob, im.id === selectedId));
    });
    ESTACOES_METRO.forEach(st => {
      const m = this.markers.get(st.id);
      if (m) m.setIcon(this.buildIconBadge('pin-metro', ICONS_SVG.metro, st.id === selectedId));
    });
  }

  setLayerVisible(key, visible) {
    this.layerVisibility[key] = visible;
    const layer = this.layers[key];
    if (!layer || !this.map) return;
    if (visible) {
      if (!this.map.hasLayer(layer)) layer.addTo(this.map);
      if (key === 'metro' && !this.map.hasLayer(this.layers.metroLine)) {
        this.layers.metroLine.addTo(this.map);
      }
    } else {
      if (this.map.hasLayer(layer)) this.map.removeLayer(layer);
      if (key === 'metro' && this.map.hasLayer(this.layers.metroLine)) {
        this.map.removeLayer(this.layers.metroLine);
      }
    }
  }

  setRouteMode(mode, target) {
    this.routeMode = mode;
    if (target && target.id !== SEMINARIO.id && !target.campus) {
      this.drawRouteToSeminario(target);
    }
  }

  focusPoint(target, fitRoute = false) {
    if (!this.map || !target || !target.lat) return;
    if (target.id === SEMINARIO.id || target.campus) {
      this.activeRouteReq++; // descarta rota ainda em andamento
      this.layers.route.clearLayers();
      this.map.flyTo([SEMINARIO.lat, SEMINARIO.lng], 15, { duration: 0.45 });
      this.onRouteUpdate(null);
      return;
    }

    if (fitRoute) {
      const bounds = window.L.latLngBounds(
        [SEMINARIO.lat, SEMINARIO.lng],
        [target.lat, target.lng]
      );
      this.map.fitBounds(bounds.pad(0.32), { maxZoom: 15, animate: true });
    } else {
      this.map.panTo([target.lat, target.lng], { animate: true });
    }

    this.drawRouteToSeminario(target);
  }

  resetView() {
    if (!this.map) return;
    this.map.flyTo([SEMINARIO.lat - 0.004, SEMINARIO.lng + 0.004], 14, { duration: 0.45 });
  }

  invalidateSize() {
    if (this.map) {
      setTimeout(() => this.map.invalidateSize(), 60);
    }
  }

  async drawRouteToSeminario(target) {
    const L = window.L;
    this.layers.route.clearLayers();
    const reqId = ++this.activeRouteReq;

    // Immediate straight dashed line while real street route fetches
    const fallbackLine = L.polyline(
      [[target.lat, target.lng], [SEMINARIO.lat, SEMINARIO.lng]],
      {
        color: '#004D2B',
        weight: 2.5,
        dashArray: '6 6',
        opacity: 0.6
      }
    ).addTo(this.layers.route);

    this.onRouteUpdate({
      loading: true,
      mode: this.routeMode,
      straightKm: target.straightKm,
      distanceKm: target.estRoadKm,
      durationMin: this.routeMode === 'foot' ? target.walkMin : target.carMin,
      isRealStreet: false
    });

    const cacheKey = `${target.id}:${this.routeMode}`;
    if (routeCache.has(cacheKey)) {
      const cached = routeCache.get(cacheKey);
      this.renderRealRoute(cached, target, fallbackLine);
      return;
    }

    try {
      // router.project-osrm.org ignora o perfil e sempre devolve rota de carro; este servidor tem base própria a pé.
      const profile = this.routeMode === 'foot' ? 'routed-foot/route/v1/foot' : 'routed-car/route/v1/driving';
      const url = `https://routing.openstreetmap.de/${profile}/${target.lng},${target.lat};${SEMINARIO.lng},${SEMINARIO.lat}?overview=full&geometries=geojson`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (!resp.ok) throw new Error('OSRM HTTP error');
      const data = await resp.json();
      if (reqId !== this.activeRouteReq) return;

      const route = data?.routes?.[0];
      if (!route?.geometry?.coordinates?.length) throw new Error('Sem geometria');

      const latLngs = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const distKm = +(route.distance / 1000).toFixed(2);
      // OSRM foot speed can be optimistic on BH hills; adjust gently for realism
      const rawMin = Math.round(route.duration / 60);
      const durationMin = this.routeMode === 'foot'
        ? Math.max(2, Math.round((distKm / 4.4) * 60))
        : Math.max(2, rawMin);

      const parsed = {
        latLngs,
        distanceKm: distKm,
        durationMin,
        mode: this.routeMode,
        isRealStreet: true
      };
      routeCache.set(cacheKey, parsed);
      this.renderRealRoute(parsed, target, fallbackLine);
    } catch {
      if (reqId !== this.activeRouteReq) return;
      this.onRouteUpdate({
        loading: false,
        mode: this.routeMode,
        straightKm: target.straightKm,
        distanceKm: target.estRoadKm,
        durationMin: this.routeMode === 'foot' ? target.walkMin : target.carMin,
        isRealStreet: false
      });
    }
  }

  renderRealRoute(routeData, target, fallbackLine) {
    const L = window.L;
    if (fallbackLine && this.layers.route.hasLayer(fallbackLine)) {
      this.layers.route.removeLayer(fallbackLine);
    }
    // Soft outer halo + crisp route line
    L.polyline(routeData.latLngs, {
      color: '#FFFFFF',
      weight: 7,
      opacity: 0.9
    }).addTo(this.layers.route);

    L.polyline(routeData.latLngs, {
      color: routeData.mode === 'foot' ? '#004D2B' : '#185A82',
      weight: 4,
      opacity: 0.95,
      dashArray: routeData.mode === 'foot' ? '1 8' : null,
      lineCap: 'round'
    }).addTo(this.layers.route);

    this.onRouteUpdate({
      loading: false,
      mode: routeData.mode,
      straightKm: target.straightKm,
      distanceKm: routeData.distanceKm,
      durationMin: routeData.durationMin,
      isRealStreet: true
    });
  }
}

'use strict';
// Load geography and Leaflet only on the first visit to a map.
let atlasAssets, atlasView, pinEditor;
function mapAssets() {
 if (!atlasAssets) {
  const library = window.L ? Promise.resolve() : new Promise((resolve,reject) => {
   const script = document.createElement('script');
   script.src = 'vendor/leaflet/leaflet.js';
   script.onload = resolve;
   script.onerror = reject;
   document.head.append(script);
  });
  const geography = fetch('regions.json').then(r => {
   if (!r.ok) throw Error('Map unavailable');
   return r.json();
  });
  atlasAssets = Promise.all([library,geography]).then(([,regions]) => regions)
   .catch(error => { atlasAssets = null; throw error; });
 }
 return atlasAssets;
}

function mapControl(map, label, html, action) {
 const control = L.control({position:'topright'});
 control.onAdd = () => {
  const button = document.createElement('button');
  button.className = 'atlas-control';
  button.type = 'button';
  button.innerHTML = html;
  button.title = label;
  button.setAttribute('aria-label',label);
  L.DomEvent.disableClickPropagation(button);
  button.onclick = action;
  return button;
 };
 control.addTo(map);
}

function atlasDark() {
 const theme = document.documentElement.getAttribute('data-vesta-theme');
 if (theme === 'dark') return true;
 if (theme === 'light') return false;
 return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
}
function atlasPalette() {
 return atlasDark()
  ? { ocean:'#0f1d2e', land:'#1e3046', border:'#334b68', lake:'#0f1d2e', river:'#3d5a78', road:'#4a627c', detail:'#334b68' }
  : { ocean:'#b6dce8', land:'#f4f4e6', border:'#95b7ac', lake:'#b6dce8', river:'#9acddb', road:'#e8cc9e', detail:'#b6bcae' };
}

// Load one local file rather than sending the viewport to a map service.
// Only the lines intersecting the visible region go to Leaflet.
let detailData;
function regionalLines(map,cartography) {
 if (!window.DecompressionStream) return;
 const layer = L.layerGroup().addTo(cartography);
 let active = true;
 map.on('unload',()=>{active = false;});
 async function update() {
  layer.clearLayers();
  if (map.getZoom()<5 || !map.hasLayer(cartography)) return;
  if (!detailData) detailData = fetch('region-lines.gz').then(r=>{
   if (!r.ok) throw Error('Map detail unavailable');
   return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  }).catch(()=>null);
  const data = await detailData;
  if (!active || !data || map.getZoom()<5 || !map.hasLayer(cartography)) return;
  const bounds = map.getBounds().pad(0.15);
  const paint = atlasPalette();
  function draw(lines,style) {
   const coordinates = [];
   for (const [west,south,east,north,points] of lines) {
    if (west<=bounds.getEast() && east>=bounds.getWest() && south<=bounds.getNorth() && north>=bounds.getSouth()) coordinates.push(points);
   }
   if (coordinates.length) L.geoJSON({type:'MultiLineString',coordinates},{interactive:false,...style}).addTo(layer);
  }
  layer.clearLayers();
  draw(data.borders,{color:paint.detail,weight:0.8,dashArray:'3 3'});
  draw(data.rivers,{color:paint.river,weight:1.2});
  if (map.getZoom()>=6) draw(data.roads,{color:paint.road,weight:1.35});
 }
 map.on('moveend',update);
 map.atlasDetail = update;
}

function paintAtlasMap(view) {
 if (!view || !view.land) return;
 const paint = atlasPalette();
 view.land.setStyle({ color: paint.border, fillColor: paint.land, fillOpacity: 1, weight: 0.85 });
 view.lakes.setStyle({ fillColor: paint.lake, fillOpacity: 1, stroke: false });
 if (view.map.atlasDetail) view.map.atlasDetail();
 if (view.map.getContainer()) view.map.getContainer().style.background = paint.ocean;
}
function watchAtlasTheme() {
 if (watchAtlasTheme.on) return;
 watchAtlasTheme.on = true;
 const redraw = () => { paintAtlasMap(atlasView); paintAtlasMap(pinEditor); };
 if (window.MutationObserver) new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-vesta-theme'] });
 if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
}

function createAtlasMap(container, regions) {
 const map = L.map(container,{
  zoomControl:false, attributionControl:false, preferCanvas:true, minZoom:0, maxZoom:9,
  zoomSnap:0.25, scrollWheelZoom:false, maxBounds:[[-85,-180],[85,180]],
  maxBoundsViscosity:1, zoomAnimation:false, fadeAnimation:false, inertia:false
 });
 const observer = new ResizeObserver(() => map.invalidateSize({pan:false}));
 observer.observe(container);
 map.on('unload',()=>observer.disconnect());
 const cartography = L.layerGroup().addTo(map);
 const paint = atlasPalette();
 container.style.background = paint.ocean;
 const draw = (coordinates,type,style) => L.geoJSON({type,coordinates},{interactive:false,...style}).addTo(cartography);
 const land = draw(regions.land,'MultiPolygon',{color:paint.border,weight:0.85,fillColor:paint.land,fillOpacity:1});
 regionalLines(map,cartography);
 const lakes = draw(regions.lakes,'MultiPolygon',{stroke:false,fillColor:paint.lake,fillOpacity:1});
 L.control.zoom({position:'topright'}).addTo(map);
 L.control.attribution({prefix:false}).addTo(map).addAttribution('Natural Earth');
 watchAtlasTheme();
 return {map,cartography,land,lakes};
}

// Reserve space for pins before placing country and city names.
function mapLabels(map, layer, regions, reserved) {
 layer.clearLayers();
 const zoom = map.getZoom(), bounds = map.getBounds();
 const size = map.getSize();
 function label(name,lat,lon,kind) {
  if (!bounds.contains([lat,lon])) return;
  const {x,y} = map.latLngToContainerPoint([lat,lon]);
  const w = name.length * (kind === 'country' ? 4.3 : 3.5) + 10;
  if (x-w<1 || x+w>size.x-1 || y<10 || y>size.y-13 || (x+w>size.x-59 && y<156)) return;
  if (reserved.some(r => Math.abs(x-r.x) < w+r.w && Math.abs(y-r.y) < 12+r.h)) return;
  reserved.push({x,y,w,h:12});
  const marker = L.divIcon({className:'geo-label '+kind,html:esc(name),iconSize:[2*w,18]});
  L.marker([lat,lon],{icon:marker,interactive:false,keyboard:false,zIndexOffset:-1500}).addTo(layer);
 }
 for (const [rank,name,lat,lon] of regions.labels) {
  if (rank <= zoom + 0.5 && zoom < 7) label(name,lat,lon,'country');
 }
 if (zoom >= 4 && atlasCities) {
  for (const index of regions.order) {
   const city = atlasCities[index];
   if (city) label(city.city,city.lat,city.lon,'city');
  }
 }
}

function mapPin(count=1) {
 return L.divIcon({className:'atlas-marker',iconSize:[44,48],iconAnchor:[22,45],
  html:`<svg width="38" height="44" viewBox="0 0 38 44" aria-hidden="true"><path d="M19 42C16 37 3 27 3 18a16 16 0 1 1 32 0c0 9-13 19-16 24Z" fill="currentColor" stroke="white" stroke-width="2.5"/>
  ${count === 1 ? '<circle cx="19" cy="18" r="6" fill="white"/>' : `<text x="19" y="23" fill="white" text-anchor="middle" font-size="14" font-weight="700">${count}</text>`}</svg>`});
}

function fitAtlas(map,points) {
 if (points.length) map.fitBounds(points,{paddingTopLeft:[42,65],paddingBottomRight:[68,46],maxZoom:6,animate:false});
 else map.setView([20,0],Math.log2(map.getSize().x/256));
}

function unmountAtlas() {
 if (atlasView) atlasView.map?.remove();
 atlasView = null;
}
async function mountAtlas() {
 const view = atlasView = {};
 const container = $('atlas-map');
 let regions;
 try { regions = await mapAssets(); }
 catch {
  if (view === atlasView) container.textContent = 'Map unavailable. Reload to try again. Your trips are listed below.';
  return;
 }
 if (view !== atlasView) return;
 const created = createAtlasMap(container,regions);
 view.map = created.map;
 view.land = created.land;
 view.lakes = created.lakes;
 const {map} = created;
 const pins = [...atlasSummary(atlasRows()).pins.values()];
 const points = pins.map(([{place}]) => [place.lat,place.lon]);
 const markers = L.layerGroup().addTo(map), labels = L.layerGroup().addTo(map);
 function refresh() {
  markers.clearLayers();
  const reserved = [], groups = [];
  for (const visits of pins) {
   const {place} = visits[0], point = map.latLngToContainerPoint(place);
   const group = groups.find(g => g.point.distanceTo(point)<42);
   if (group) group.visits.push(...visits);
   else groups.push({point,visits:[...visits]});
  }
  for (const {point,visits} of groups) {
   const {place,label,key} = visits[0];
   const cluster = visits.some(v => v.key !== key);
   const title = (cluster ? 'Nearby places' : label) + ' · ' + visits.length + (visits.length === 1 ? ' visit' : ' visits');
   const pin = L.marker(place,{icon:mapPin(visits.length),title,riseOnHover:true}).addTo(markers);
   pin.getElement().setAttribute('aria-label',title);
   pin.on('click',()=>{
    if (cluster && map.getZoom()<map.getMaxZoom()) {
     map.setView(place,Math.min(map.getZoom()+2,map.getMaxZoom()));
    } else if (cluster) {
     const list = document.createElement('div');
     for (const [id,row] of new Map(visits.map(v=>[v.key,v]))) {
      const b = document.createElement('button');
      b.type='button'; b.className='menu-row'; b.textContent=row.label;
      b.onclick=()=>act('atlas-pin',{dataset:{id}});
      list.append(b);
     }
     L.popup().setLatLng(place).setContent(list).openOn(map);
    } else act('atlas-pin',{dataset:{id:key}});
   });
   reserved.push({x:point.x,y:point.y-20,w:22,h:24});
   if (!cluster) {
    const name = String(place.city || label).slice(0,28);
    const w = name.length*4+8;
    if (!groups.some(g=>g.point!==point && Math.abs(g.point.x-point.x)<w+24 && Math.abs(g.point.y-point.y-28)<36)) {
     pin.bindTooltip(esc(name),{permanent:true,direction:'bottom',className:'place-name',offset:[0,1]});
     reserved.push({x:point.x,y:point.y+12,w,h:12});
    }
   }
  }
  mapLabels(map,labels,regions,reserved);
 }
 fitAtlas(map,points);
 map.on('moveend',refresh);
 refresh();
 mapControl(map,'Show all pins',icon('M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5',20),()=>fitAtlas(map,points));
}

function disposePinPicker() {
 if (!pinEditor) return;
 pinEditor.map?.remove();
 pinEditor = null;
 $('picker').classList.remove('pin-mode');
 $('picker-in').replaceChildren();
}

async function openPinPicker() {
 const field = $('trip-where'), draft = U.sheet;
 const initial = atlasPlace({where:field.value,pin:draft.pin});
 const editor = pinEditor = {};
 pickerFocus = document.activeElement;
 $('picker-in').innerHTML = `<div class="shead"><h1 id="picker-title" tabindex="-1">Choose a place</h1>
 <button type="button" class="round" data-act="pick-close" aria-label="Cancel">${icon('x',20)}</button></div>
 <div class="pin-search">${icon('search',20)}<input type="search" placeholder="Find a city" aria-label="Find a city" id="pin-search" maxlength="100" autocomplete="off">
 <div id="pin-results" hidden></div></div>
 <div class="pin-surface"><div id="pin-map" class="travel-map" aria-label="Tap to place a pin, or pan with arrow keys and press Enter"></div>
 <button type="button" id="pin-streets">Street map</button></div>
 <div class="pin-confirm"><span id="pin-caption" role="status">Tap the map to drop a pin</span>
 <button type="button" class="btn primary" id="use-pin" disabled>Use pin</button></div>`;
 $('picker').classList.add('on','pin-mode');
 syncDialogs();
 $('picker-title').focus({preventScroll:true});
 $('pin-search').value = field.value;
 let regions;
 try { regions = await mapAssets(); }
 catch {
  if (pinEditor === editor) $('pin-caption').textContent = 'Couldn’t load the map. Close and try again.';
  return;
 }
 if (pinEditor !== editor) return;
 const created = createAtlasMap($('pin-map'),regions);
 editor.map = created.map;
 editor.land = created.land;
 editor.lakes = created.lakes;
 const {map,cartography} = created;
 let marker, selection = null, selectedCity = null, streetLayer;
 const search = $('pin-search'), results = $('pin-results'), accept = $('use-pin');
 const labels = L.layerGroup().addTo(map);
 function refresh() {
  const point = marker && map.latLngToContainerPoint(marker.getLatLng());
  if (!streetLayer) mapLabels(map,labels,regions,point ? [{x:point.x,y:point.y-18,w:24,h:26}] : []);
 }
 function choose(latlng,city=null) {
  const pt = L.latLng(latlng);
  if (!atlasCoords(pt.lat,pt.lng)) return;
  selection = [pt.lat,pt.lng];
  selectedCity = city;
  if (!marker) {
   marker = L.marker(pt,{icon:mapPin(),draggable:true,autoPan:true,title:'Drag to adjust'}).addTo(map);
   marker.on('dragend',()=>choose(marker.getLatLng().wrap()));
  } else marker.setLatLng(pt);
  accept.disabled = false;
  $('pin-caption').textContent = city ? city.label : 'Pin placed · drag to adjust';
  results.hidden = true;
  refresh();
 }
 function find(city) {
  search.value = city.label;
  search.blur();
  map.setView(city,streetLayer ? 14 : 7);
  choose(city,city);
 }
 function suggest() {
  const choices = atlasChoices(search.value);
  results.replaceChildren();
  results.hidden = !search.value.trim();
  for (const city of choices) {
   const button = document.createElement('button');
   button.type = 'button';
   button.textContent = city.label;
   button.onclick = ()=>find(city);
   results.append(button);
  }
  if (!choices.length) results.textContent = atlasCities ? 'No city found. Tap anywhere on the map.' : 'City search unavailable';
 }
 search.oninput = ()=>{
  accept.disabled = true;
  $('pin-caption').textContent = 'Select a result or tap the map';
  suggest();
 };
 search.onfocus = ()=>{search.select(); suggest();};
 search.onkeydown = e=>{
  if (e.key==='Enter') { e.preventDefault(); results.firstElementChild?.click(); }
 };
 map.on('moveend',refresh);
 map.on('click',e=>{search.blur(); choose(e.latlng);});
 $('pin-map').addEventListener('keydown',e=>{
  if (e.key==='Enter' && e.target === $('pin-map')) choose(map.getCenter());
 });
 if (initial) {
  map.setView(initial,7);
  choose(initial,initial.city ? initial : null);
 } else fitAtlas(map,[]);
 if (atlasLoading) atlasLoading.then(()=>{
  if (editor !== pinEditor) return;
  refresh();
  if (document.activeElement === search) suggest();
 });
 accept.onclick = ()=>{
  if (!selection || U.sheet !== draft) return;
  draft.pin = selectedCity ? null : selection;
  if (selectedCity) field.value = selectedCity.label;
  else if (search.value.trim()) field.value = search.value.trim().slice(0,100);
  atlasSuggest(field);
  closePicker();
 };
 $('pin-streets').onclick = ()=>{
  if (streetLayer) return;
  if (!window.confirm('Load street detail from OpenStreetMap? Your IP address, Vesta site origin and visible map area will be shared with its tile server while this picker is open.')) return;
  const button = $('pin-streets');
  button.hidden = true;
  map.removeLayer(cartography);
  labels.clearLayers();
  map.setMaxZoom(19);
  streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
   maxZoom:19,noWrap:true,referrerPolicy:'origin',updateWhenIdle:true,
   attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>'
  });
  streetLayer.once('tileerror',()=>{
   if (editor !== pinEditor) return;
   map.removeLayer(streetLayer);
   streetLayer = null;
   cartography.addTo(map);
   map.setMaxZoom(9);
   button.hidden = false;
   $('pin-caption').textContent = 'Street map unavailable. Using the local map.';
   refresh();
  });
  streetLayer.addTo(map);
  if (selection) map.setView(selection,Math.max(14,map.getZoom()));
 };
}

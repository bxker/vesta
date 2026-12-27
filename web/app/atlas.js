'use strict';
// The static city index is shared by every household. Queries never leave this page.
let atlasCities, atlasLoading, atlasFailed;
const atlasNames = new Map();
const atlasKey = s => s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s*,\s*/g, ', ');
function atlasIndex(data) {
 atlasNames.clear();
 atlasCities = data.map(([city, region, country, lat, lon]) => {
  const label = [...new Set([city, region, country].filter(Boolean))].join(', ');
  const place = { city, region, country, lat, lon, label };
  const aliases = [city, label, city + ', ' + country];
  if (region) aliases.push(city + ', ' + region);
  if (country === 'United States of America') aliases.push(city + ', USA');
  if (country === 'United Kingdom') aliases.push(city + ', UK');
  for (const key of new Set(aliases.map(atlasKey))) atlasNames.set(key, atlasNames.has(key) ? null : place);
  return place;
 });
 // Keep ambiguous aliases unresolved, but make every suggested city selectable.
 for (const place of atlasCities) {
  if (!atlasNames.get(atlasKey(place.label))) {
   place.label += ' (' + place.lat + ', ' + place.lon + ')';
   atlasNames.set(atlasKey(place.label),place);
  }
 }
}
function loadAtlas() {
 if (atlasCities || atlasLoading || atlasFailed) return;
 atlasLoading = fetch('cities.json').then(r => {
  if (!r.ok) throw Error();
  return r.json();
 }).then(atlasIndex).catch(() => { atlasFailed = true; }).finally(() => {
  atlasLoading = null;
  if ($('trip-where')) atlasSuggest($('trip-where'));
  if ($('atlas')) render();
 });
}
function atlasSuggest(field) {
 const key = atlasKey(field.value);
 const choices = key.length < 2 ? [] : (atlasCities || []).filter(p => atlasKey(p.label).startsWith(key)).slice(0,12);
 $('trip-places').innerHTML = choices.map(p => `<option value="${esc(p.label)}"></option>`).join('');
 const place = atlasNames.get(key);
 $('trip-match').textContent = place ? 'Map match · ' + place.label :
  atlasFailed ? 'Couldn’t load cities. Reload or enter coordinates.' :
  !atlasCities ? 'Loading cities…' : 'Choose a suggested city or add coordinates below.';
}
function atlasCoords(lat,lon) {
 if (![lat,lon].every(Number.isFinite)) return null;
 return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
function atlasPlace(trip) {
 if (Array.isArray(trip.pin)) return atlasCoords(trip.pin[0],trip.pin[1]);
 return atlasNames.get(atlasKey(String(trip.where || ''))) || null;
}
function atlasFields(t) {
 loadAtlas();
 const point = Array.isArray(t.pin) && atlasPlace(t);
 return `<label class="field"><span>Where</span><input id="trip-where" name="where" list="trip-places" maxlength="100" value="${esc(t.where)}" aria-describedby="trip-match"></label>
 <datalist id="trip-places"></datalist><small id="trip-match"></small>
 <details class="more" ${point ? 'open' : ''}><summary>Custom map pin</summary>
 <p>Both coordinates override the city match. Clear both to use the city.</p>
 <div class="two">${[['Latitude','lat',90],['Longitude','lon',180]].map(([label,key,max]) =>
  `<label class="field"><span>${label}</span><input type="number" step="any" min="-${max}" max="${max}" name="${key}" value="${point ? point[key] : ''}"></label>`).join('')}</div></details>`;
}
function atlasRows(day = today(), all = false) {
 const rows = [];
 for (const trip of trips()) {
  const end = trip.end || trip.start;
  if (!trip.start || end >= day || end < trip.start || ymd(pd(trip.start)) !== trip.start || ymd(pd(end)) !== end) continue;
  const year = end.slice(0,4), place = atlasPlace(trip);
  const key = place ? `${place.lat},${place.lon}` : 'text:' + atlasKey(String(trip.where || ''));
  if (!all && ((U.atlasYear && year !== U.atlasYear) || (U.atlasWho && !forWho(trip,U.atlasWho)) ||
   (U.atlasDestination && key !== U.atlasDestination))) continue;
  rows.push({ trip, end, year, place, key, label: place?.label || trip.where || 'Unspecified' });
 }
 return rows.sort((a,b) => b.end.localeCompare(a.end));
}
function atlasSummary(rows) {
 const pins = new Map(), countries = new Set(), states = new Set();
 let days = 0;
 for (const row of rows) {
  days += diffDays(row.end,row.trip.start) + 1;
  if (!row.place) continue;
  if (row.place.country) countries.add(row.place.country);
  if (row.place.country === 'United States of America' && row.place.region && row.place.region !== 'District of Columbia') states.add(row.place.region);
  if (!pins.has(row.key)) pins.set(row.key, []);
  pins.get(row.key).push(row);
 }
 return { pins, countries, states, days };
}
function atlasFilter(key, label, options) {
 return `<select data-atlas="${key}" aria-label="${label}"><option value="">${label}</option>${options.map(([id,name]) =>
  `<option value="${esc(id)}" ${U[key] === id ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>`;
}
function atlasPin(visits) {
 const {place, label, key} = visits[0];
 const hint = label + ' · ' + visits.length + (visits.length === 1 ? ' visit' : ' visits');
 return `<button class="atlas-pin" type="button" data-act="atlas-pin" data-id="${key}" title="${esc(hint)}" aria-label="${esc(hint)}"
 style="left:${(180+place.lon)/3.6}%;top:${(90-place.lat)/1.8}%">${visits.length > 1 ? visits.length : ''}</button>`;
}
function viewAtlas() {
 loadAtlas();
 const all = atlasRows(today(),true);
 const years = [...new Set(all.map(r => r.year))].map(y => [y,y]);
 const destinations = [...new Map(all.map(r => [r.key,String(r.label)]))].sort((a,b) => a[1].localeCompare(b[1]));
 const people = HOME.people.map(p => [p.id,p.name]);
 const filters = [['atlasYear','All years',years],['atlasWho','All travelers',people],['atlasDestination','All destinations',destinations]];
 for (const [key,,options] of filters) if (!options.some(([v]) => v === U[key])) U[key] = '';
 const rows = atlasRows(), {pins,countries,states,days} = atlasSummary(rows);
 const counts = [[rows.length,'Trips'],[pins.size,'Places'],[countries.size,'Countries'],[days,'Trip days']];
 const badges = [[pins.size >= 5,'5 places'],[countries.size >= 10,'10 countries'],[states.size >= 50,'50 US states']];
 return `<section id="atlas" aria-label="Travel atlas">
 <div class="headrow"><h2>${U.atlasYear || 'Travel atlas'}</h2>${readOnly ? '' : '<button type="button" class="linkish" data-act="new-trip">Add a trip</button>'}</div>
 <div class="atlas-filters">${filters.map(args => atlasFilter(...args)).join('')}</div>
 <div class="atlas-card">
 <div class="atlas-counts" aria-live="polite">${counts.map(([n,l]) => `<span><strong>${n}</strong>${l}</span>`).join('')}</div>
 <div class="atlas-scroll" tabindex="0" aria-label="World map. All visits are listed below."><div class="atlas-world" style="width:${100*(U.atlasZoom || 1)}%">
 ${[...pins.values()].map(atlasPin).join('')}</div></div>
 <div class="atlas-tools"><small>Natural Earth · ${states.size} US states</small>
 ${[1,2,4,8].map(n => `<button type="button" data-act="atlas-zoom" data-id="${n}" aria-pressed="${(U.atlasZoom || 1) === n}">${n}×</button>`).join('')}</div></div>
 ${atlasFailed ? '<p>City map unavailable. Reload to retry. Custom pins still work.</p>' : ''}
 ${badges.filter(([earned]) => earned).map(([,name]) => `<span class="badge">★ ${name}</span>`).join(' ')}
 ${U.atlasDestination ? '<button type="button" class="back" data-act="atlas-pin" data-id="">‹ All destinations</button>' : ''}
 ${rows.map(({trip,year,end,label,place},i) => `${rows[i-1]?.year !== year ? `<h2>${year}</h2>` : ''}
 <div class="atlas-row"><button type="button" data-act="open-rec" data-id="${esc(trip.id)}"><strong>${esc(trip.title)}</strong>
 <span>${esc(label)} · ${shortDate(trip.start)}${end !== trip.start ? ' – ' + shortDate(end) : ''}</span>
 <small>${esc(whoText(trip.who))}</small></button>
 ${!place && !readOnly ? `<button type="button" class="linkish" data-act="edit-rec" data-id="${esc(trip.id)}">Add pin</button>` : ''}</div>`).join('') ||
 `<p class="empty">${all.length ? 'No trips match these filters.' : 'Trips appear the day after you return. Add a past trip to start your map.'}</p>`}
 </section>`;
}

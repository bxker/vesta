'use strict';
const test = require('node:test');
const { strictEqual: equal } = require('node:assert');
const load = require('./load');
test('travel atlas dates, ambiguity, repeat visits, filters and deletion', () => {
 const a = load(['core.js','atlas.js'], ['atlasIndex','atlasRows','atlasPlace','atlasCoords','atlasSummary','viewAtlas']);
 a.setHome({people:[{id:'a',name:'Ana'},{id:'b',name:'Ben'}]});
 const {R,U,atlasIndex,atlasRows,atlasPlace,atlasCoords,atlasSummary,viewAtlas} = a;
 atlasIndex([['Paris','','France',48,2],['London','Ontario','Canada',43,-81],['London','','United Kingdom',51,0]]);
 const add = (id, fields) => R.set(id,{id,title:id,type:'trip',where:'Paris',start:'2021-12-31',...fields});
 add('first',{who:['a']}); add('second',{where:'Paris, France',end:'2022-01-01'});
 add('third',{where:'<img src=x>'}); add('unknown',{start:''}); add('future',{start:'2099-01-01'});
 add('invalid',{start:'2021-02-29'});
 equal(atlasRows('2022-01-01').length,2);
 equal(atlasRows('2022-01-02')[0].trip.id,'second');
 equal(atlasPlace({where:'London'}),null);
 equal(atlasPlace({where:' London, Ontario '}).country,'Canada');
 equal(atlasPlace({where:'London, UK'}).lon,0);
 equal(atlasPlace({pin:[0,0]}).lat,0);
 for (const pair of [[91,0],[0,-181],['',1],['abc',0],[NaN,2]]) equal(atlasCoords(...pair),null);
 const s = atlasSummary(atlasRows());
 equal(s.days,4); equal(s.pins.size,1); equal(s.countries.size,1);
 equal([...s.pins.values()][0].length,2);
 equal(viewAtlas().includes('&lt;img src=x&gt;'),true);
 U.atlasWho='b'; equal(atlasRows().length,2);
 U.atlasYear='2022'; equal(atlasRows().length,1);
 U.atlasDestination='missing'; equal(atlasRows().length,0);
 U.atlasDestination=''; R.delete('second'); equal(atlasRows().length,0);
 equal(atlasSummary([{trip:{start:'2020-01-01'},end:'2020-01-01',place:{country:'United States of America',region:'District of Columbia'}}]).states.size,0);
 atlasIndex([['Town','Area','Country',10,20],['Town','Area','Country',20,30]]);
 equal(atlasPlace({where:'Town, Area, Country'}),null);
 equal(atlasPlace({where:'Town, Area, Country (10, 20)'}).lat,10);
});
test('both app entry points load Atlas before trip actions', () => {
 const { readFileSync } = require('node:fs');
 const source = name => readFileSync(require('node:path').join(__dirname, '../app', name), 'utf8');
 const html = source('index.html');
 const standalone = Array.from(html.matchAll(/<script src="([a-z0-9]+)\.js"/g), m => m[1]);
 const signedIn = source('auth.js').match(/for \(const f of \[([^\]]+)\]/)[1].split(',').map(f => f.trim().slice(1,-1));
 for (const scripts of [standalone,signedIn]) {
  equal(scripts.filter(s => s === 'atlas').length,1);
  equal(scripts.indexOf('atlas') > scripts.indexOf('core'),true);
  equal(scripts.indexOf('actions') > scripts.indexOf('atlas'),true);
  equal(scripts.includes('search'),true);
 }
 equal(html.includes('href="atlas.css"'),true);
});

test('every suggested label resolves back to its own city', () => {
 const a = load(['core.js','atlas.js'], ['atlasIndex','atlasPlace','getCities: () => atlasCities','atlasSummary']);
 const cities = require('../app/cities.json');
 a.atlasIndex(cities);
 const places = a.getCities();
 equal(places.length, cities.length);
 equal(places.every(p => p.label.length <= 100 && a.atlasPlace({where:p.label}) === p),true);
 const rows = places.map(place => ({place, key:place.label, trip:{start:'2020-01-01'}, end:'2020-01-01'}));
 equal(a.atlasSummary(rows).states.size,50);
 equal(a.atlasSummary(rows).states.has('District of Columbia'),false);
});


'use strict';
// Optional maintainer tool. Run node web/tools/atlas-data.js to refresh the
// public-domain Natural Earth layers. Vesta serves the generated files directly.
const fs = require('node:fs');
const {gzipSync} = require('node:zlib');
const revision = 'ca96624a56bd078437bca8184e78163e5039ad19';
async function read(layer) {
 const url = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/' + revision + '/geojson/ne_' + layer + '.geojson';
 const response = await fetch(url);
 if (!response.ok) throw Error(layer + ' ' + response.status);
 return (await response.json()).features;
}

// Douglas-Peucker simplification in degrees for the two displayed scales.
function simplify(points, tolerance) {
 const [a,b] = points[0], [x,y] = points.at(-1);
 const u = x-a, v = y-b;
 let split = 0, max = tolerance ** 2;
 for (let i=1; i<points.length-1; i++) {
  const dx = points[i][0]-a, dy = points[i][1]-b;
  const t = Math.max(0,Math.min(1,(dx*u+dy*v)/(u*u+v*v || 1)));
  const d = (dx-u*t)**2 + (dy-v*t)**2;
  if (d>max) { split = i; max = d; }
 }
 if (!split) return [points[0],points.at(-1)];
 return simplify(points.slice(0,split+1),tolerance).slice(0,-1).concat(simplify(points.slice(split),tolerance));
}

function line(points,tolerance) {
 return simplify(points,tolerance).map(([x,y])=>[+x.toFixed(3),+y.toFixed(3)]);
}

function polygons(features) {
 return features.flatMap(({geometry:g})=>{
  const shapes = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
  return shapes.map(shape=>shape.map(ring=>line(ring,0.05)))
   .filter(shape=>shape[0].length>3).map(shape=>shape.filter(ring=>ring.length>3));
 });
}

async function lines(layer,include) {
 const features = await read('10m_'+layer);
 const result = [];
 for (const {geometry:g,properties} of features) {
  if (!g || !include(properties)) continue;
  for (const points of g.type==='MultiLineString' ? g.coordinates : [g.coordinates]) {
   const path = line(points,0.015);
   const xs = path.map(p=>p[0]), ys = path.map(p=>p[1]);
   result.push([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys),path]);
  }
 }
 return result;
}

async function main() {
 const countries = await read('50m_admin_0_countries');
 const labels = countries.map(f=>f.properties).filter(p=>p.LABEL_X!=null)
  .map(p=>[p.MIN_LABEL,p.NAME,p.LABEL_Y,p.LABEL_X]).sort((a,b)=>a[0]-b[0]);
 const places = await read('10m_populated_places_simple');
 const population = new Map(places.map(({properties:p})=>[[p.name,+p.latitude.toFixed(4),+p.longitude.toFixed(4)].join(),p.pop_max]));
 const rank = require('../app/cities.json').map(([name,,,lat,lon])=>population.get([name,lat,lon].join()) || 0);
 const order = rank.map((_,i)=>i).sort((a,b)=>rank[b]-rank[a]);
 const base = {land:polygons(countries),lakes:polygons(await read('50m_lakes')),labels,order};
 const detail = {
  rivers:await lines('rivers_lake_centerlines',p=>p.scalerank<=7),
  roads:await lines('roads',p=>['Major Highway','Secondary Highway','Road'].includes(p.type) && p.scalerank<=7),
  borders:await lines('admin_1_states_provinces_lines',p=>p.MIN_ZOOM<8)
 };
 fs.writeFileSync('web/app/regions.json',JSON.stringify(base)+'\n');
 fs.writeFileSync('web/app/region-lines.gz',gzipSync(JSON.stringify(detail),{level:9}));
}
main().catch(e=>{console.error(e); process.exitCode=1;});

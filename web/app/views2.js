'use strict';
/* ================= Projects ================= */
const spent = p => (p.expenses || []).reduce((s, e) => s + (+e.amt || 0), 0);
function projTasks(p) { return tasks().filter(k => k.project === p.id); }
function projectRow(p) {
 const trip = p.type === 'trip', ts = projTasks(p), done = ts.filter(t => t.done).length;
 const pack = trip ? of('pack').filter(i => i.trip === p.id) : [];
 const meta = [trip ? p.where : p.area, trip && p.start ? shortDate(p.start) : '', p.due ? 'Finish by ' + shortDate(p.due) : '',
  ts.length ? done + '/' + ts.length + ' tasks' : 'No tasks', pack.length ? pack.filter(i => !i.done).length + ' to pack' : ''];
 const cost = spent(p), budget = +p.budget || 0;
 return `<button type="button" class="project-row ${trip ? 'p0' : 'p3'}" data-act="open-rec" data-id="${p.id}">
 <span class="summary-icon">${icon(trip ? 'plane' : 'folder', 20)}</span>
 <span class="project-name"><span class="ttl">${esc(p.title)}</span><span class="sub">${esc(meta.filter(Boolean).join(' · '))}</span>
 ${ts.length ? `<span class="bar"><span style="width:${Math.round(100 * done / ts.length)}%"></span></span>` : ''}</span>
 <span class="project-state"><span class="badge">${esc(trip ? tripLine(p) : p.status || 'Planning')}</span>
 ${budget || cost ? `<small class="${budget && cost > budget ? 'late' : ''}">${money(cost)}${budget ? ' of ' + money(budget) : ' spent'}</small>` : ''}</span>
 ${icon('chevron', 16)}</button>`;
}
function viewProjects() {
 if (U.detail) return projectDetail(R.get(U.detail));
 const ps = projects(), ts = trips();
 const filter = U.view === 'trips' ? 'trips' : U.planFilter || 'all';
 const active = [...ps, ...ts].filter(p => filter === 'all' || (filter === 'trips' ? p.type === 'trip' : p.type === 'project'));
 const finished = p => p.type === 'trip' ? !!p.start && (p.end || p.start) < today() : p.status === 'Done';
 const past = active.filter(finished), current = active.filter(p => !finished(p));
 const tg = goals().filter(g => g.category === 'Travel' && !g.cadence && !ts.some(x => (x.links || []).includes(g.id)));
 const homeGoals = goals().filter(g => g.category === 'Home' && !g.cadence && !ps.some(p => (p.links || []).includes(g.id)));
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Projects</h1><button type="button" class="btn sm primary" data-act="new-plan">${icon('plus', 16)} New project</button></div>
 <div class="seg" role="group" aria-label="Project type">${[['all','All'],['projects','General'],['trips','Trips']].map(([k,l]) => `<button type="button" data-act="plan-filter" data-id="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div>
 <div class="project-list">${current.map(projectRow).join('') || '<p class="empty">No active projects here.</p>'}</div>
 ${past.length ? `<details class="more"><summary>Finished (${past.length})</summary>${past.map(projectRow).join('')}</details>` : ''}
 ${tg.length && filter !== 'projects' ? `<button type="button" class="btn wide" data-act="trips-from-goals">Create trips from travel goals (${tg.length})</button>` : ''}
 ${homeGoals.length && filter !== 'trips' ? `<div class="empty" style="margin-top:14px">You have ${homeGoals.length} Home goals (${homeGoals.slice(0, 3).map(g => esc(g.title)).join(', ')}${homeGoals.length > 3 ? '…' : ''}). <button type="button" class="btn primary wide" data-act="projects-from-goals">Turn them into projects</button></div>` : ''}
`;
}
function projectDetail(p) {
 const back = `<button type="button" class="back" data-act="nav" data-v="projects">‹ Projects</button>`;
 if (!p || !['project','trip'].includes(p.type)) return back + '<p class="empty">This project was deleted. You can restore it from Activity.</p>';
 const trip = p.type === 'trip', ts = projTasks(p).sort((a, b) => (+!!a.done - +!!b.done) || byDeadline({r:a,due:a.due}, {r:b,due:b.due}));
 const d = ts.filter(k => k.done).length, b = +p.budget || 0, s = spent(p), chosen = (p.quotes || []).find(q => q.chosen);
 const panel = U.planPanel || 'work';
 const dates = trip ? (p.start ? shortDate(p.start) + (p.end && p.end !== p.start ? ' – ' + shortDate(p.end) + ' · ' + (diffDays(p.end,p.start)+1) + ' days' : '') : 'No dates yet')
  : (p.start ? shortDate(p.start) + ' → ' : '') + (p.due ? 'Finish by ' + shortDate(p.due) : 'No finish date');
 const tabs = [['work',trip ? 'Trip plan' : 'Tasks'],['money','Budget'],['notes','Notes & photos']];
 let body;
 if (panel === 'money') body = `<div class="kv"><div><small>Tasks</small><b>${d}/${ts.length}</b></div><div><small>Spent</small><b class="${b && s > b ? 'late' : ''}">${money(s)}</b></div><div><small>Budget</small><b>${b ? money(b) : '—'}</b></div></div>
${b ? `<div class="bar p1" style="height:10px"><span style="width:${Math.min(100, Math.round(s / b * 100))}%"></span></div><p class="note" style="margin-top:6px">${s > b ? '<span class="late">Over budget by ' + money(s - b) + '</span>' : money(b - s) + ' left'}${chosen ? ' · chosen quote: ' + esc(chosen.who) + ' ' + money(chosen.amt) : ''}</p>` : ''}
<h2><span>Quotes</span><small>${(p.quotes || []).length}</small></h2>
<ul class="rows">${(p.quotes || []).map(q => `<li><button type="button" class="tick${q.chosen ? ' on' : ''} p3" style="width:40px;height:40px" data-act="quote-pick" data-id="${p.id}" data-q="${q.id}" aria-pressed="${!!q.chosen}" aria-label="Choose ${esc(q.who)}">${TICK}</button><div class="rb"><b>${esc(q.who)}</b><small>${esc(q.note || '')}${q.chosen ? ' · chosen' : ''}</small></div><span class="amt">${money(q.amt)}</span><button type="button" class="xbtn" data-act="quote-del" data-id="${p.id}" data-q="${q.id}" aria-label="Remove quote from ${esc(q.who)}">${icon('x')}</button></li>`).join('')}</ul>
<form data-form="quote" data-id="${p.id}" autocomplete="off" class="rowform three"><label class="vh" for="qwho">${trip ? 'Provider' : 'Contractor'}</label><input type="text" id="qwho" name="who" placeholder="${trip ? 'Provider' : 'Contractor'}" required><label class="vh" for="qamt">Amount</label><input type="text" id="qamt" name="amt" placeholder="$ amount" inputmode="decimal" required><label class="vh" for="qnote">Note</label><input type="text" id="qnote" name="note" placeholder="Note (optional)"><button type="submit" class="btn">Add</button></form>
<h2><span>Spending</span><small>${money(s)}</small></h2>
<ul class="rows">${(p.expenses || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(e => `<li><div class="rb"><b>${esc(e.label)}</b><small>${esc(e.date ? shortDate(e.date) : '')}${e.by ? ' · ' + esc(pName(e.by)) : ''}</small></div><span class="amt">${money(e.amt)}</span><button type="button" class="xbtn" data-act="exp-del" data-id="${p.id}" data-q="${e.id}" aria-label="Remove ${esc(e.label)}">${icon('x')}</button></li>`).join('')}</ul>
<form data-form="expense" data-id="${p.id}" autocomplete="off" class="rowform"><label class="vh" for="elabel">What</label><input type="text" id="elabel" name="label" placeholder="${trip ? 'Hotel, tickets, food…' : 'Tile, paint, deposit…'}" required><label class="vh" for="eamt">Amount</label><input type="text" id="eamt" name="amt" placeholder="$" inputmode="decimal" required><button type="submit" class="btn">Add</button></form>
`;
 else if (panel === 'notes') body = `<h2><span>Notes</span><span class="saved" id="saved-${p.id}"></span></h2>
 ${rte('proj-' + p.id, p.notes, { label: trip ? 'Trip notes' : 'Project notes', ph: trip ? 'Ideas, confirmation numbers, places to eat…' : 'Measurements, decisions, links to products…' })}
 <h2><span>Photos</span><small>${(p.photos || []).length}</small></h2>
<div class="photos">${(p.photos || []).map(id => `<div><img ${photoSrc(id)} alt="Project photo" loading="lazy" onerror="this.style.visibility='hidden'"><button type="button" data-act="photo-del" data-id="${p.id}" data-q="${esc(id)}" aria-label="Remove photo">${icon('x')}</button></div>`).join('')}<label class="addphoto filebtn" style="aspect-ratio:1;border-radius:16px">${icon('photo', 26)}<span style="font-size:14px">Add photos</span><input type="file" accept="image/*" multiple data-upload="${p.id}"></label></div>
`;
 else body = `${trip ? tripPlans(p) : ''}
 <h2><span>Tasks</span><small>${ts.filter(k => !k.done).length} open</small></h2>
<form data-form="proj-task" data-id="${p.id}" autocomplete="off"><div class="inline"><label class="vh" for="ptask">New task for ${esc(p.title)}</label><input type="text" id="ptask" name="t" placeholder="Add a task… “get 3 quotes by Friday”"><button class="btn primary" type="submit">Add</button></div></form>
${ts.length ? `<div style="margin-top:10px">${cards(ts.map(r => ({ k: 'task', r })), {})}</div>` : ''}
`;
 return `${back}<section class="dhead ${trip ? 'p0' : 'p3'}">
 <div class="for">${icon(trip ? 'plane' : 'folder', 18)}${esc([trip ? tripLine(p) : 'Project', trip ? p.where : p.area].filter(Boolean).join(' · '))}</div>
 <h1 id="screen-title" tabindex="-1" dir="auto">${esc(p.title)}</h1><div class="sub">${esc(dates)} · ${esc(whoText(p.who))}</div>
 <div class="chips">${trip ? '' : `<label class="vh" for="pstat">Status</label><select id="pstat" data-change="proj-status" data-id="${p.id}">${PSTATUS.map(x => `<option${x === (p.status || 'Planning') ? ' selected' : ''}>${x}</option>`).join('')}</select>`}
 <button type="button" class="chip" data-act="edit-rec" data-id="${p.id}">Edit details</button></div></section>
 <div class="seg" role="group" aria-label="Project details">${tabs.map(([k,l]) => `<button type="button" data-act="plan-panel" data-id="${k}" aria-pressed="${panel === k}">${l}</button>`).join('')}</div>
 ${body}${linksBlock(p)}
 <div class="btns"><button type="button" class="btn danger" data-act="del-detail" data-id="${p.id}">Delete ${trip ? 'trip' : 'project'}</button></div>`;
}

/* ================= Goals ================= */
function goalRow(g) {
 const p = goalPct(g), late = !g.cadence && g.due && g.due < today() && g.status !== 'Done';
 return `<li class="goal ${areaCls(g.category)}${g.status === 'Done' ? ' done' : ''}"><button type="button" class="tick" data-act="goal-done" data-id="${g.id}" aria-label="${g.status === 'Done' ? 'Undo done' : 'Mark done'}: ${esc(g.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${g.id}"><span class="ttl" dir="auto">${esc(g.title)}</span><span class="sub${late ? ' late' : ''}">${g.cadence ? icon('repeat', 14) + ' ' + esc(g.cadence) : g.due ? (late ? 'Late since ' : 'By ') + esc(shortDate(g.due)) : 'No date'} · ${esc(whoText(g.who))}${g.target ? ' · ' + esc(g.target) : ''} ${linkBadge(g)}</span><span class="bar"><span style="width:${p}%"></span></span></button><span class="stat s-${esc((g.status || '').replace(' ', ''))}">${esc(g.status || 'Planned')}</span></li>`;
}
function viewGoals() {
 const habits = U.gview === 'habits', records = goals().filter(forF);
 const all = records.filter(g => !!g.cadence === habits);
 const mode = habits ? U.habitView || 'habits' : U.gview;
 const areas = [...new Set([...Object.keys(AREAS), ...all.map(g => g.category || 'Other')])].filter(a => all.some(g => (g.category || 'Other') === a));
 const done = all.filter(g => g.status === 'Done').length;
 const modes = [habits ? ['habits', 'Check-ins'] : ['quarter','This quarter'], ['areas','By area'], ['board','Board'], ['table','Table']];
 const seg = `<div class="filters"><div class="seg" role="group" aria-label="Goal type">
 <button type="button" data-act="gview" data-id="areas" aria-pressed="${!habits}">Goals · ${records.filter(g => !g.cadence).length}</button>
 <button type="button" data-act="gview" data-id="habits" aria-pressed="${habits}">Habits · ${records.filter(g => g.cadence).length}</button></div>
 <select id="goal-layout" data-change="goal-layout" aria-label="View">${modes.map(([k,l]) => `<option value="${k}"${mode === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
 let body = '';
 if (!all.length) body = `<p class="empty" style="margin-top:16px">No ${habits ? 'habits' : 'goals'} here yet.</p>`;
 else if (mode === 'quarter') {
  const base = quarterOf(addDays(today(), 12)); const q = U.tq || base; const [qs, qe] = qRange(q.y, q.q);
  const inQ = all.filter(g => !g.cadence && g.due && g.due >= qs && (g.start || g.due) <= qe);
  const dueQ = inQ.filter(g => g.due <= qe).sort((a, b) => a.due.localeCompare(b.due)), ongoing = inQ.filter(g => g.due > qe).sort((a, b) => a.due.localeCompare(b.due));
  const prev = q.q === 1 ? { y: q.y - 1, q: 4 } : { y: q.y, q: q.q - 1 }, next = q.q === 4 ? { y: q.y + 1, q: 1 } : { y: q.y, q: q.q + 1 };
  body = `<div class="monthbar"><button type="button" class="round" data-act="tq" data-id="${prev.y}-${prev.q}" aria-label="Previous quarter">‹</button><b>Q${q.q} ${q.y} · ${MO[(q.q - 1) * 3]}–${MO[q.q * 3 - 1]}</b><button type="button" class="round" data-act="tq" data-id="${next.y}-${next.q}" aria-label="Next quarter">›</button></div>
${section('Finish this quarter', dueQ.length ? `<ul class="cards">${dueQ.map(goalRow).join('')}</ul>` : '<p class="empty">Nothing due this quarter.</p>', dueQ.filter(g => g.status === 'Done').length + ' of ' + dueQ.length + ' done')}
${ongoing.length ? section('Keep moving', `<ul class="cards">${ongoing.map(goalRow).join('')}</ul>`, ongoing.length) : ''}
<p class="note">Habits live in the Habits tab. Goals without dates don’t appear here.</p>`;
 } else if (mode === 'board') {
  body = `<div class="board">${STATUS.map(s => { const c = all.filter(g => (g.status || 'Planned') === s).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')); return `<div class="bcol" data-drop="${s}"><h3>${s}<small>${c.length}</small></h3>${c.map(g => `<button type="button" class="bcard ${areaCls(g.category)}" draggable="true" data-drag="${g.id}" data-act="open-rec" data-id="${g.id}"><span class="tag"><i></i>${esc(g.category || '')}</span><span class="ttl" dir="auto">${esc(g.title)}</span><span class="sub">${g.cadence ? esc(g.cadence) : g.due ? 'By ' + esc(shortDate(g.due)) : 'No date'} ${shapes(g.who, 14)}</span></button>`).join('')}</div>`; }).join('')}</div><p class="note">Drag cards between columns on a computer, or tap a card to change its status.</p>`;
 } else if (mode === 'table') {
  const [k, dir] = U.sort; const ord = { Backlog: 0, Planned: 1, 'In progress': 2, Done: 3 };
  const val = g => k === 'progress' ? goalPct(g) : k === 'status' ? ord[g.status] ?? 1 : k === 'who' ? whoText(g.who) : String(g[k] || (k === 'due' ? '9999' : '')).toLowerCase();
  const rows = [...all].sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * dir);
  const cols = [['title', 'Goal'], ['category', 'Area'], ['who', 'Who'], ['status', 'Status'], ['due', 'By'], ['progress', 'Progress']];
  body = `<div class="tbl"><table class="stack"><thead><tr>${cols.map(([c, l]) => `<th data-act="sort" data-id="${c}"${c === k ? ` aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}>${l}</th>`).join('')}</tr></thead><tbody>${rows.map(g => `<tr data-act="open-rec" data-id="${g.id}" class="${areaCls(g.category)}"><td class="t" data-l="Goal">${esc(g.title)}</td><td data-l="Area"><span class="tag"><i></i>${esc(g.category || '')}</span></td><td data-l="Who">${shapes(g.who, 14)}</td><td data-l="Status">${esc(g.status || 'Planned')}</td><td data-l="By">${g.cadence ? esc(g.cadence) : g.due ? esc(shortDate(g.due)) : '—'}</td><td data-l="Progress">${goalPct(g)}%</td></tr>`).join('')}</tbody></table></div>`;
 } else if (mode === 'habits') {
  const hs = all.filter(g => g.status !== 'Done');
  body = hs.length ? `<p class="lede">Tick each habit when you do it. The squares show the last 10 periods. The number is your current streak.</p>${['Daily', 'Weekly', 'Biweekly', 'Monthly', 'Quarterly'].map(c => { const g = hs.filter(x => x.cadence === c); return g.length ? section(c, `<ul class="cards">${g.map(habitCard).join('')}</ul>`, g.filter(doneNow).length + ' of ' + g.length + ' done') : ''; }).join('')}` : '<p class="empty" style="margin-top:16px">All habits here are finished.</p>';
  const finished = all.filter(g => g.status === 'Done');
  if (finished.length) body += `<details class="more"><summary>Finished habits (${finished.length})</summary><ul class="cards">${finished.map(goalRow).join('')}</ul></details>`;
 } else {
  body = areas.map(a => { const g = all.filter(x => (x.category || 'Other') === a).sort((x, y) => (!!x.cadence - !!y.cadence) || (x.due || '9').localeCompare(y.due || '9')); const p = Math.round(g.reduce((s, x) => s + goalPct(x), 0) / g.length); return `<section class="area ${areaCls(a)}"><h2><span class="sq">${icon(areaIcon(a))}</span><span>${esc(a)}</span><small>${g.filter(x => x.status === 'Done').length}/${g.length} · ${p}%</small></h2><ul class="cards">${g.map(goalRow).join('')}</ul></section>`; }).join('');
 }
 const summary = habits ? all.filter(g => g.status !== 'Done' && !doneNow(g)).length + ' check-ins left' : done + ' of ' + all.length + ' done · ' + all.filter(g => g.due && g.due < today() && g.status !== 'Done').length + ' late';
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Goals</h1><button type="button" class="btn sm primary" data-act="${habits ? 'new-habit' : 'new-goal'}">${icon('plus', 16)} ${habits ? 'Habit' : 'Goal'}</button></div>
 <p class="lede">${summary}</p>${whoFilter()}${seg}${body}`;
}

/* ================= Meals & recipes ================= */
const IDEAS = [['Tacos', 'Tortillas\nGround beef\nLettuce\nCheese\nSalsa'], ['Pasta bake', 'Pasta\nTomato sauce\nMozzarella\nSpinach'], ['Stir fry', 'Noodles\nPeppers\nSoy sauce\nChicken'], ['Salmon and rice', 'Salmon\nRice\nBroccoli\nLemons'], ['Chicken soup', 'Chicken\nCarrots\nOnions\nStock'], ['Breakfast for dinner', 'Eggs\nBread\nAvocado\nCoffee']];
function viewMeals() {
 const tabs = `<div class="seg" role="group" aria-label="Meals"><button type="button" data-act="meal-tab" data-id="week" aria-pressed="${U.mealTab === 'week'}">This week</button><button type="button" data-act="meal-tab" data-id="recipes" aria-pressed="${U.mealTab === 'recipes'}">Recipes ${of('recipe').length ? '· ' + of('recipe').length : ''}</button></div>`;
 if (U.mealTab === 'recipes') {
  const rs = of('recipe').sort((a, b) => a.title.localeCompare(b.title));
  return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Meals</h1><button type="button" class="btn sm primary" data-act="new-recipe">${icon('plus', 16)} Recipe</button></div>${tabs}
${rs.length ? `<div class="pages">${rs.map(r => `<button type="button" class="pcard p3" data-act="open-rec" data-id="${r.id}"><span class="pi">${icon('recipe')}</span><span class="tn" dir="auto">${esc(r.title)}</span><span class="nb">${String(r.ingredients || '').split('\n').filter(Boolean).length} ingredients${r.tags ? ' · ' + esc(r.tags) : ''}${r.made ? ' · made ' + r.made + '×' : ''}</span></button>`).join('')}</div>` : '<p class="empty" style="margin-top:16px">No recipes yet. Save the dinners you make again and again, then plan them in one tap.</p>'}`;
 }
 const base = U.mealWeek || startOfWeek(today());
 const ms = of('meal');
 const rows = Array.from({ length: 7 }, (_, i) => addDays(base, i)).map(dd => { const m = ms.find(x => x.date === dd); const dt = pd(dd); return `<li class="mealrow${dd === today() ? ' now' : ''}"><span class="md"><b>${WD[dt.getDay()]}</b>${dt.getDate()}</span>${m ? `<button type="button" class="body" data-act="open-rec" data-id="${m.id}"><span class="ttl" dir="auto">${esc(m.title)}</span><span class="sub">${String(m.ingredients || '').split(/\n|,/).filter(s => s.trim()).length} ingredients${m.cook ? ' · ' + esc(pName(m.cook)) + ' cooking' : ''}${m.shopped ? ' · on the list' : ''}</span></button>${m.cook ? shape(m.cook, 22) : ''}` : `<button type="button" class="body muted" data-act="edit-meal" data-day="${dd}"><span class="ttl">Plan dinner</span></button>`}</li>`; }).join('');
 const planned = unshoppedMeals(base);
 const groc = groceryList(), rs = of('recipe');
 return `<h1 id="screen-title" tabindex="-1">Meals</h1>${tabs}
<div class="shopping-tools">${icon('cart', 18)}${groc ? `<button type="button" class="linkish" data-act="open-list" data-id="${groc.id}">${esc(groc.title)} · ${countOf(groc)} left ${icon('arrow', 14)}</button>` : ''}
${shoppingLists().length > 1 ? `<select aria-label="Shopping list" data-change="shopping-list">${shoppingLists().map(l => `<option value="${esc(l.id)}"${l.id === groc.id ? ' selected' : ''}>${esc(l.title)}</option>`).join('')}</select>` : ''}
${!shoppingLists().length ? '<button type="button" class="linkish" data-act="new-shopping">Create shopping list</button>' : ''}</div>
<div class="monthbar"><button type="button" class="round" data-act="meal-week" data-id="-7" aria-label="Previous week">‹</button><b>Week of ${esc(shortDate(base))}</b><button type="button" class="round" data-act="meal-week" data-id="7" aria-label="Next week">›</button></div>
<ul class="meals">${rows}</ul>
${groc ? `<button type="button" class="btn primary wide" data-act="meals-shop"${planned.length ? '' : ' disabled'}>${planned.length ? 'Add ingredients from ' + planned.length + (planned.length === 1 ? ' dinner' : ' dinners') + ' to ' + esc(groc.title) : 'No new ingredients to add'}</button>` : ''}
<h2>${rs.length ? 'From your recipes' : 'Quick ideas'}</h2><div class="chipsrow">${rs.length ? rs.slice(0, 12).map(r => `<button type="button" class="pillbtn" data-act="plan-recipe" data-id="${r.id}">${esc(r.title)}</button>`).join('') : IDEAS.map(([n], i) => `<button type="button" class="pillbtn" data-act="meal-idea" data-id="${i}">${esc(n)}</button>`).join('')}</div>`;
}

/* ================= Trips ================= */
const PACK_BASICS = ['Passports / IDs', 'Phone chargers', 'Medications', 'Toiletries', 'Clothes for each day', 'Comfortable walking shoes', 'Travel adapters', 'Snacks for the drive', 'House sitter / pet plan', 'Hold the mail'];
function tripLine(tr) { const t = today(); if (!tr.start) return 'Dates not set'; const d = diffDays(tr.start, t); return d > 1 ? d + ' days away' : d === 1 ? 'Tomorrow' : d === 0 ? 'Starts today' : (tr.end || tr.start) >= t ? 'Happening now' : 'Finished'; }
function tripPlans(tr) {
 const pk = of('pack').filter(p => p.trip === tr.id).sort((a, b) => a.done - b.done || (a.order || 0) - (b.order || 0));
 const plans = backlinks(tr.id).filter(r => r.type === 'event').concat(linksOf(tr).map(id => R.get(id)).filter(r => r.type === 'event')).filter((r, i, a) => a.indexOf(r) === i).sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
 return `<h2><span>Itinerary</span><button type="button" class="linkish" data-act="trip-plan" data-id="${tr.id}">Add plan</button></h2>
${plans.length ? cards(plans.map(r => ({ k: 'event', r })), { itinerary: true }) : '<p class="empty">Flights, hotels, reservations. Each plan goes on the calendar too.</p>'}
<h2><span>Packing</span><small>${pk.filter(p => !p.done).length} to pack</small></h2>
<form data-form="pack" data-id="${tr.id}" autocomplete="off"><div class="inline"><label class="vh" for="packin">Add to packing list</label><input type="text" id="packin" name="t" placeholder="Add to pack…"><button class="btn primary" type="submit">Add</button></div></form>
${pk.length ? `<ul class="items">${pk.map(p => `<li class="item${p.done ? ' done' : ''}"><span class="pic">${icon('pack')}</span><button type="button" class="ib" data-act="pack-who" data-id="${p.id}"><span class="ttl" dir="auto">${esc(p.title)}</span><span class="sub">${p.who && p.who.length && !isEveryone(p.who) ? esc(whoText(p.who)) + ' packs it · tap to change' : 'Anyone · tap to assign'}</span></button><button type="button" class="ctick ${p.doneBy ? pc(p.doneBy) : 'p0'}${p.done ? ' on' : ''}" data-act="pack-tick" data-id="${p.id}" aria-label="${p.done ? 'Unpack' : 'Packed'}: ${esc(p.title)}">${TICK}</button><button type="button" class="xbtn" data-act="pack-del" data-id="${p.id}" aria-label="Remove ${esc(p.title)}">${icon('x')}</button></li>`).join('')}</ul>` : `<button type="button" class="btn wide" data-act="pack-basics" data-id="${tr.id}">Start with the basics (${PACK_BASICS.length} items)</button>`}
`;
}

/* ================= Pages ================= */
const PAGE_ICONS = ['page', 'heart', 'plane', 'home', 'coin', 'star', 'book', 'leaf', 'case', 'meal'];
const HOUSE_BOOK = `Everything about the house in one place. No passwords here.

# Filters and sizes
- HVAC filter size:
- Fridge water filter:
- Light bulbs:

# Paint
- Living room:
- Bedrooms:
- Trim and doors:

# Appliances
- Fridge (brand, model, bought):
- Washer and dryer:
- Water heater (installed):
- HVAC (installed, last service):

# Warranties
- Roof:
- Appliances:

# Contacts
- Plumber:
- Electrician:
- HVAC:
- Foundation:
- Handyman:

# Utilities and accounts
- Electric provider:
- Water:
- Internet:
- Trash day:

# Where things are
- Main water shutoff:
- Breaker panel:
- Gas shutoff:`;
function viewPages() {
 if (U.detail) {
  const p = R.get(U.detail);
  if (!p) return `<button type="button" class="back" data-act="nav" data-v="pages">‹ Notes</button><p class="empty">This note was deleted. You can restore it from Activity.</p>`;
  return `<button type="button" class="back" data-act="nav" data-v="pages">‹ ${esc(folderOf(p) ? (folders().find(f => f.id === folderOf(p)) || {}).name : 'Notes')}</button>
<div class="doc"><form data-form="page-title" data-id="${p.id}" autocomplete="off"><label class="vh" for="ptitle">Title</label><input type="text" id="ptitle" name="title" class="ptitle" value="${esc(p.title)}" placeholder="Untitled" maxlength="120"></form>
<p class="note" style="margin-top:0">${p.by ? 'Last edited by ' + esc(pName(p.by)) + ' · ' : ''}${p.updatedAt ? esc(dayLabel(ymd(new Date(p.updatedAt)))) : ''} <span class="saved" id="saved-${p.id}"></span></p>
${tagsOf(p).length ? `<div class="ptags" style="margin:0 0 10px">${tagsOf(p).map(t => `<button type="button" class="tagc" data-act="ptag-open" data-id="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
${rte('page-' + p.id, p.body, { big: true, label: p.title || 'Note' })}
${linksBlock(p)}
<h2>Note settings</h2><div class="who" role="group" aria-label="Icon">${PAGE_ICONS.map((k, i) => `<button type="button" class="p${i % 5}" data-act="page-icon" data-id="${p.id}" data-q="${k}" aria-pressed="${(p.icon || 'page') === k}" aria-label="${k} icon" style="min-height:44px;padding:0 10px">${icon(k, 20)}</button>`).join('')}</div>
<label class="field"><span>Folder</span><select data-input="pfolder-move" data-id="${p.id}"><option value="">Notes (no folder)</option>${folders().map(f => `<option value="${esc(f.id)}"${folderOf(p) === f.id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label><p class="note">Add tags by typing #word anywhere in the note.</p>
<div class="btns"><button type="button" class="btn" data-act="page-pin" data-id="${p.id}">${p.pinned ? 'Unpin' : 'Pin to top'}</button><button type="button" class="btn danger" data-act="del-detail" data-id="${p.id}">Delete note</button></div></div>`;
 }
 // A projection only. Contextual notes keep their original owner, ID and save path.
 const attached = [...R.values()].filter(r => ['task','event','routine','goal','project','trip','bill'].includes(r.type) && String(r.notes || '').trim())
  .map(r => ({ ...r, body: r.notes, icon: tIcon(r.type), attached: true }));
 const ps = [...pages(), ...attached].sort((a,b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updatedAt || 0) - (a.updatedAt || 0)), q = (U.pq || '').trim().toLowerCase(), fs = folders();
 const cur = U.pfolder && U.pfolder !== 'all' && (['none','attached'].includes(U.pfolder) || fs.some(f => f.id === U.pfolder)) ? U.pfolder : 'all';
 const inFolder = (p, folder = cur) => folder === 'all' || (p.attached ? folder === 'attached' : folder === 'none' ? !folderOf(p) : folderOf(p) === folder);
 const allTags = new Map(); for (const p of ps) for (const t of tagsOf(p)) allTags.set(t, (allTags.get(t) || 0) + 1);
 const tag = U.ptag && allTags.has(U.ptag) ? U.ptag : null;
 let shown = ps.filter(p => inFolder(p) && (!tag || tagsOf(p).includes(tag)) && (!q || (p.title + ' ' + (p.body || '')).toLowerCase().includes(q)));
 if (U.psort === 'title') shown = shown.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(a.title || 'Untitled').localeCompare(String(b.title || 'Untitled')));
 const curName = cur === 'all' ? 'All notes' : cur === 'attached' ? 'Attached notes' : cur === 'none' ? 'Unfiled' : (fs.find(f => f.id === cur) || {}).name;
 const count = f => ps.filter(p => inFolder(p, f)).length;
 const fbtn = (id, name, ic) => `<button type="button" class="fbtn" data-act="pfolder" data-id="${esc(id)}" aria-pressed="${cur === id}">${icon(ic, 18)}<span class="fn" dir="auto">${esc(name)}</span><span class="fc">${count(id)}</span></button>`;
 const folderNav = `<nav class="pfolders" aria-label="Folders">${fbtn('all', 'All notes', 'page')}${fbtn('attached', 'Attached notes', 'link')}${fs.map(f => fbtn(f.id, f.name, 'folder')).join('')}${fs.length ? fbtn('none', 'Unfiled', 'page') : ''}<button type="button" class="fbtn add" data-act="folder-new">${icon('plus', 18)}<span class="fn">New folder</span></button></nav>`;
 const tagNav = allTags.size ? `<div class="ptags" role="group" aria-label="Tags">${[...allTags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, n]) => `<button type="button" class="tagc" data-act="ptag" data-id="${esc(t)}" aria-pressed="${tag === t}">#${esc(t)} <span>${n}</span></button>`).join('')}</div>` : '';
 const preview = p => String(p.body || '').replace(/^[#>\-* \[\]xX0-9.]+/gm, '').replace(/\*\*|~~|__|\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 140);
 const when = p => { if (!p.updatedAt) return ''; const d = new Date(p.updatedAt), day = ymd(d), dd = diffDays(day, today()); return dd === 0 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : dd > -7 ? WDL[d.getDay()] : `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`; };
 const group = p => { if (p.pinned) return 'Pinned'; if (U.psort === 'title' || !p.updatedAt) return 'Notes'; const day = ymd(new Date(p.updatedAt || 0)), dd = diffDays(day, today()); if (dd === 0) return 'Today'; if (dd === -1) return 'Yesterday'; if (dd > -7) return 'Previous 7 days'; if (dd > -30) return 'Previous 30 days'; const d = new Date(p.updatedAt || 0); return d.getFullYear() === new Date().getFullYear() ? MONTHS[d.getMonth()] : String(d.getFullYear()); };
 const fName = p => { if (p.attached) return recordName(p); const f = fs.find(x => x.id === folderOf(p)); return f ? f.name : ''; };
 let list = '';
 if (!shown.length) list = `<p class="empty" style="margin-top:16px">${q || tag ? 'No notes match.' : cur === 'all' ? 'No notes yet. Tap New note to start one.' : 'This folder is empty.'}</p>`;
 else if (U.pview === 'grid') list = `<div class="pages">${shown.map(p => `<button type="button" class="pcard ${p.attached ? tCls(p) : 'p' + PAGE_ICONS.indexOf(p.icon || 'page') % 5}" data-act="${p.attached ? 'context-note' : 'open-rec'}" data-id="${p.id}"><span class="pi">${icon(p.icon || 'page')}</span><span class="tn" dir="auto">${p.pinned ? '★ ' : ''}${esc(p.title || 'Untitled')}</span><span class="nb" dir="auto">${p.attached ? esc(recordName(p)) + ' · ' : ''}${esc(preview(p))}</span></button>`).join('')}</div>`;
 else {
  const groups = []; for (const p of shown) { const g = group(p); const last = groups[groups.length - 1]; if (last && last[0] === g) last[1].push(p); else groups.push([g, [p]]); }
  list = groups.map(([g, rows]) => `<h3 class="ngroup">${esc(g)}</h3><ul class="nlist">${rows.map(p => `<li><button type="button" class="nrow" data-act="${p.attached ? 'context-note' : 'open-rec'}" data-id="${p.id}"><span class="nt" dir="auto">${esc(p.title || 'Untitled')}</span><span class="nm"><b>${esc(when(p))}</b> <span dir="auto">${esc(preview(p)) || 'No additional text'}</span></span>${(p.attached || cur === 'all') && fName(p) ? `<span class="nf">${icon(p.attached ? p.icon : 'folder', 14)} ${esc(fName(p))}</span>` : ''}</button></li>`).join('')}</ul>`).join('');
 }
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Notes</h1><button type="button" class="btn sm primary" data-act="new-page">${icon('plus', 16)} New note</button></div>
<div class="pwrap"><aside class="pside">${folderNav}${tagNav}</aside><section class="pmain" aria-label="${esc(curName)}">
<div class="ptools"><div class="inline" style="margin-top:0;flex:1"><label class="vh" for="psearch">Search notes</label><input type="search" id="psearch" data-input="pq" placeholder="Search ${esc(cur === 'all' ? 'all notes' : curName)}…" value="${esc(U.pq || '')}"></div>
<div class="seg pseg" role="group" aria-label="View" style="margin-top:0"><button type="button" data-act="pview" data-id="list" aria-pressed="${U.pview !== 'grid'}" aria-label="List">${icon('rows', 18)}</button><button type="button" data-act="pview" data-id="grid" aria-pressed="${U.pview === 'grid'}" aria-label="Gallery">${icon('grid', 18)}</button></div></div>
<div class="pbar"><h2 style="margin:0">${esc(curName)}${tag ? ` <small>#${esc(tag)}</small>` : ''} <small>${shown.length} ${shown.length === 1 ? 'note' : 'notes'}</small></h2><span>${!['all','attached','none'].includes(cur) ? `<button type="button" class="linkish" data-act="folder-edit" data-id="${esc(cur)}">Edit folder</button> · ` : ''}<button type="button" class="linkish" data-act="psort">${U.psort === 'title' ? 'Sorted by title' : 'Sorted by date edited'}</button></span></div>
${list}</section></div>`;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const folders = () => (HOME.folders || []).slice().sort((a, b) => a.name.localeCompare(b.name));
const folderOf = p => (p.folder && (HOME.folders || []).some(f => f.id === p.folder) ? p.folder : '');
// Tags are written in the note itself, like Apple Notes: #word (a heading's "# " doesn't count).
const tagsOf = p => { const out = new Set(); const re = /(^|[\s(])#([\p{L}\p{N}][\p{L}\p{N}_-]{0,39})/gu; let m; const b = String(p.body || '').replace(/\]\([^)]*\)/g, ']'); while ((m = re.exec(b))) out.add(m[2].toLowerCase()); return [...out]; };

/* ================= Sunday reset ================= */
const RESET_STEPS = ['Look back', 'The week ahead', 'Meals', 'Money', 'Home', 'Habits', 'Done'];
function viewReset() {
 const s = Math.min(U.resetStep || 0, RESET_STEPS.length - 1), t = today();
 const wk0 = pd(t).getDay() === 0 ? addDays(t, 1) : t, wkEnd = addDays(wk0, 7);
 const steps = `<div class="steps" aria-hidden="true">${RESET_STEPS.map((x, i) => `<span${i <= s ? ' class="on"' : ''}></span>`).join('')}</div>`;
 const nav = (nextLabel) => `<div class="btns">${s ? '<button type="button" class="btn" data-act="reset-step" data-id="-1">Back</button>' : ''}<button type="button" class="btn primary" data-act="${s === RESET_STEPS.length - 2 ? 'reset-done' : 'reset-step'}" data-id="1">${nextLabel || 'Next'}</button></div>`;
 let body = '';
 if (s === 0) {
  const week = allLog().filter(e => Date.now() - e.t < 7 * 864e5 && ['completed', 'checked in', 'paid', 'done'].includes(e.a));
  const by = HOME.people.map(p => [p, week.filter(e => e.who === p.id).length]);
  const late = datedWork(() => true).filter(x => x.late).sort(byDeadline);
  body = `<p class="lede">${week.length} things got done in the last 7 days.</p><div class="lb">${by.map(([p, n]) => `<div class="lbrow ${pc(p.id)}"><span>${shape(p.id, 14)} ${esc(p.name)}</span><span class="tr"><span style="width:${week.length ? Math.round(n / week.length * 100) : 0}%"></span></span><b>${n}</b></div>`).join('')}</div>
${section('Still late', late.length ? cards(late, { late: true }) : '<p class="empty">Nothing late. Great week.</p>', late.length || null)}`;
 } else if (s === 1) {
  body = `<p class="lede">What’s coming up from ${esc(shortDate(wk0))} to ${esc(shortDate(addDays(wkEnd, -1)))}.</p>` + Array.from({ length: 7 }, (_, i) => addDays(wk0, i)).map(dd => { const its = itemsOn(dd, 'all'); return `<h2><span>${esc(dayLabel(dd))}</span><small>${its.length || ''}</small></h2>${its.length ? cards(its, { day: dd }) : `<button type="button" class="empty" style="width:100%;text-align:left;border:0" data-act="new-event" data-id="${dd}">Free · add something</button>`}`; }).join('');
 } else if (s === 2) {
  const ms = of('meal').filter(m => m.date >= wk0 && m.date < wkEnd);
  const groc = groceryList();
  const shopping = !groc ? '<button type="button" class="btn" data-act="new-shopping">Create shopping list</button>'
   : unshoppedMeals(wk0).length ? `<button type="button" class="btn" data-act="meals-shop-week" data-id="${wk0}">Add ingredients to ${esc(groc.title)}</button>`
   : `<button type="button" class="btn" data-act="open-list" data-id="${groc.id}">Open ${esc(groc.title)}</button>`;
  body = `<p class="lede">${ms.length} of 7 dinners planned for the week.</p>${ms.length ? `<ul class="cards">${ms.sort((a, b) => a.date.localeCompare(b.date)).map(m => card({ k: 'meal', r: m, who: m.cook ? [m.cook] : [] })).join('')}</ul>` : ''}<div class="btns"><button type="button" class="btn" data-act="go-meals-week" data-id="${startOfWeek(wk0)}">Plan dinners</button>${shopping}</div>`;
 } else if (s === 3) {
  const due = bills().filter(b => !b.paidFor && b.due && b.due < addDays(t, 15));
  const budget = goals().find(g => /budget/i.test(g.title) && g.cadence);
  body = `<p class="lede">Bills due in the next two weeks: ${money(due.reduce((x, b) => x + (+b.amount || 0), 0))}.</p>${due.length ? cards(due.map(r => ({ k: 'bill', r })), { late: false }) : '<p class="empty">No bills due. Add your bills in Bills.</p>'}${budget ? `<h2>Budget check-in</h2><ul class="cards">${habitCard(budget)}</ul>` : ''}`;
 } else if (s === 4) {
  const rs = routines().filter(r => r.next && r.next < addDays(t, 15));
  body = `<p class="lede">House jobs due in the next two weeks. Assign them so nobody has to ask.</p>${rs.length ? cards(rs.map(r => ({ k: 'routine', r })), {}) : '<p class="empty">Nothing due. Add recurring jobs in Home.</p>'}`;
 } else if (s === 5) {
  const hs = goals().filter(g => g.cadence && g.status !== 'Done' && ['Weekly', 'Biweekly', 'Monthly'].includes(g.cadence));
  body = `<p class="lede">Check in on this week’s habits.</p><ul class="cards">${hs.map(habitCard).join('')}</ul>`;
 } else {
  body = `<section class="hero p2"><div class="for">${icon('reset', 18)} Done</div><div class="ttl">The week is planned</div><div class="sub">${HOME.lastReset ? 'Saved ' + esc(dayLabel(HOME.lastReset)) + '.' : ''} See you next week.</div></section><div class="btns"><button type="button" class="btn" data-act="nav" data-v="today">Back to Today</button><button type="button" class="btn" data-act="reset-step" data-id="-99">Start over</button></div>`;
 }
 return `<h1 id="screen-title" tabindex="-1">Weekly review</h1><p class="lede">Ten minutes together, once a week. Step ${s + 1} of ${RESET_STEPS.length}: <b style="color:var(--ink)">${RESET_STEPS[s]}</b></p>${steps}${body}${s < RESET_STEPS.length - 1 ? nav(s === RESET_STEPS.length - 2 ? 'Finish' : 'Next') : ''}`;
}

/* ================= Activity (audit log) ================= */
const VERB = { added: 'added', edited: 'edited', deleted: 'deleted', completed: 'finished', reopened: 'reopened', 'checked in': 'checked in on', paid: 'paid', done: 'did', got: 'got', restored: 'restored', moved: 'moved', snoozed: 'pushed back', planned: 'planned', imported: 'imported', joined: 'set up', claimed: 'joined as' };
function viewActivity() {
 const f = U.actWho, log = allLog().filter(e => f === 'all' || e.who === f);
 const t = today(), days = [...new Set(log.map(e => ymd(new Date(e.t))))];
 const del = allLog().filter(e => e.a === 'deleted' && e.snap && !R.has(e.id)).slice(0, 20);
 const d30 = allLog().filter(e => Date.now() - e.t < 30 * 864e5 && ['completed', 'checked in', 'paid', 'done', 'got'].includes(e.a));
 const openBy = id => openTasks().filter(k => whoList(k.who).includes(id) && whoList(k.who).length === 1).length + routines().filter(r => whoList(r.who).includes(id) && whoList(r.who).length === 1 && r.next && r.next <= addDays(t, 14)).length;
 const mx = Math.max(1, ...HOME.people.map(p => Math.max(openBy(p.id), d30.filter(e => e.who === p.id).length)));
 const row = e => { const r = R.get(e.id); return `<div class="entry">${shape(e.who, 22, pName(e.who))}<div class="tx"><b>${esc(pName(e.who))}</b> ${esc(VERB[e.a] || e.a)} ${e.k && TYPE[e.k] ? esc((r ? recordName(r) : tName(e.k)).toLowerCase()) + ' ' : ''}${r ? `<button type="button" class="linkish" style="padding:0;font-size:15px" data-act="open-rec" data-id="${e.id}">${esc(e.title)}</button>` : `<b>${esc(e.title)}</b>`}${e.d ? `<small>${esc(e.d)}</small>` : ''}<small>${new Date(e.t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></div>${e.a === 'deleted' && e.snap && !r ? `<button type="button" class="mini" data-act="restore" data-id="${esc(e.id)}" data-t="${e.t}">Restore</button>` : ''}</div>`; };
 return `<h1 id="screen-title" tabindex="-1">Activity</h1><p class="lede">Everything anyone in the household changes, for the last 60 days. Deleted things can be restored here.</p>
<h2>Who’s carrying what</h2><div class="lb">${HOME.people.map(p => `<div class="lbrow ${pc(p.id)}"><span>${shape(p.id, 14)} ${esc(p.name)}</span><span class="tr" title="Open tasks and house jobs due soon"><span style="width:${Math.round(openBy(p.id) / mx * 100)}%"></span></span><b>${openBy(p.id)} open</b></div><div class="lbrow ${pc(p.id)}"><span style="color:var(--ink2)">done, 30 days</span><span class="tr"><span style="width:${Math.round(d30.filter(e => e.who === p.id).length / mx * 100)}%;opacity:.55"></span></span><b>${d30.filter(e => e.who === p.id).length}</b></div>`).join('')}</div>
<p class="note">Open means tasks and house jobs (next two weeks) assigned to one person. Shared ones aren’t counted.</p>
${del.length ? section('Recently deleted', del.map(row).join(''), del.length) : ''}
<div class="seg" role="group" aria-label="Show activity for"><button type="button" data-act="act-who" data-id="all" aria-pressed="${f === 'all'}">Everyone</button>${HOME.people.map(p => `<button type="button" data-act="act-who" data-id="${esc(p.id)}" aria-pressed="${f === p.id}">${shape(p.id, 16)}${esc(p.name)}</button>`).join('')}</div>
${days.length ? days.slice(0, 30).map(d => section(dayLabel(d), log.filter(e => ymd(new Date(e.t)) === d).map(row).join(''))).join('') : '<p class="empty" style="margin-top:16px">Nothing yet. Changes from now on show up here.</p>'}`;
}

/* ================= Family & settings ================= */
// A photo's source. In an encrypted household the data layer opens it (claude-shim.js).
const photoSrc = id => typeof VESTA !== 'undefined' && VESTA.household && VESTA.household.encrypted ? `data-sealed="${esc(id)}"` : `src="/_blob/${encodeURIComponent(id)}"`;
function viewFamily() {
 return `<h1 id="screen-title" tabindex="-1">Family & settings</h1><p class="lede">Names, colours and shapes show who each thing is for, everywhere in the app.</p>
<form data-form="family" autocomplete="off"><label class="field"><span>Home name</span><input type="text" name="home" value="${esc(HOME.name || '')}" maxlength="40"></label>
${HOME.people.map((p, i) => `<div class="member">${shape(p.id, 30)}<label class="vh" for="pn${i}">Name</label><input type="text" id="pn${i}" name="n${i}" value="${esc(p.name)}" maxlength="24"><div class="sw" role="group" aria-label="Colour for ${esc(p.name)}">${SHAPES.map((s, c) => `<button type="button" class="p${c}" data-act="pcolor" data-i="${i}" data-c="${c}" aria-pressed="${p.c % 5 === c}" aria-label="${COLOR_NAMES[c]}"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="${s}" fill="var(--pc)"/></svg></button>`).join('')}</div>${ME === p.id ? '<span class="badge">This is you</span>' : typeof ACCOUNT !== 'undefined' && ACCOUNT.taken(p.id) ? '' : `<button type="button" class="btn sm" data-act="claim" data-id="${esc(p.id)}">This is me</button>`}</div>`).join('')}
<div class="btns"><button type="submit" class="btn primary">Save</button><button type="button" class="btn" data-act="add-person">Add a person</button></div></form>
<h2>Appearance</h2><div class="seg" role="group" aria-label="Theme" style="margin-top:0">${['auto', 'light', 'dark'].map(t => `<button type="button" data-act="theme" data-id="${t}" aria-pressed="${THEME === t}">${icon(THEME_ICON[t], 16)}${t === 'auto' ? 'Match my device' : THEME_LABEL[t]}</button>`).join('')}</div><p class="note">Saved on this device only, so each of you can pick your own.</p>
${window.VESTA_PUSH ? VESTA_PUSH.html() : ''}
${window.VESTA_NOTICES ? VESTA_NOTICES.html() : ''}
${typeof ACCOUNT !== 'undefined' ? ACCOUNT.html() : ''}
<h2>Calendar</h2><div class="btns" style="margin-top:0"><button type="button" class="btn" data-act="export">${icon('dl', 18)} Export with reminders</button><button type="button" class="btn" data-act="import-ics">${icon('ul', 18)} Import a calendar file</button></div>
<h2>Backup</h2><p class="note" style="margin-top:0">Download everything as a backup file, or as spreadsheets. Deleted items can also be restored from Activity for 60 days.</p><div class="btns"><button type="button" class="btn" data-act="backup-json">Full backup (.json)</button><button type="button" class="btn" data-act="backup-csv" data-id="task">Tasks (.csv)</button><button type="button" class="btn" data-act="backup-csv" data-id="goal">Goals (.csv)</button><button type="button" class="btn" data-act="backup-csv" data-id="bill">Bills (.csv)</button></div>${typeof ACCOUNT !== 'undefined' ? ACCOUNT.backupNote() : ''}
<h2>Import</h2><p class="note" style="margin-top:0">Bring in a backup file or an import file. Anything already here is kept; only new things are added, so importing the same file twice is safe.</p><div class="btns" style="margin-top:0"><label class="btn" for="impfile">${icon('dl', 18)} Import a file (.json)</label><input type="file" id="impfile" accept=".json,application/json" data-input="import-file" class="vh"></div>
<p class="note" style="margin-top:28px">Vesta is free software, under the AGPL. <a href="https://github.com/bxker/vesta" target="_blank" rel="noopener">Source code</a></p>`;
}
function householdLinks() {
 return [['family', 'Family & settings', 'people'], ['activity', 'Activity', 'activity'], ['reset', 'Weekly review', 'reset']].map(([key, name, ic]) =>
  `<button type="button" class="menu-row" data-act="nav" data-v="${key}">${icon(ic, 20)}${name}${icon('chevron', 16)}</button>`).join('');
}
function viewMore() {
 const C = counts();
 const info = { house: 'Jobs and chores', money: 'Payments', meals: 'Dinners and recipes', projects: 'Projects and trips', goals: 'Goals and habits', pages: 'Notes and folders' };
 const colors = { house: 2, meals: 3, money: 1, projects: 0, goals: 4, pages: 2 };
 const groups = NAV.slice(1).map(([label, links]) => `<h2>${label}</h2><div class="directory">${links.map(([key, name, ic]) =>
  `<button type="button" class="menu-row p${colors[key]}" data-act="nav" data-v="${key}"><span class="summary-icon">${icon(ic, 21)}</span><span>${name}<small>${info[key]}</small></span>${cntHtml(C[key])}${icon('chevron', 17)}</button>`).join('')}</div>`);
 return `<h1 id="screen-title" tabindex="-1">More</h1><div class="more-groups">${groups.map(g => `<section>${g}</section>`).join('')}
 <section><h2>${esc(HOME.name || 'Our home')}</h2><div class="directory">${householdLinks()}</div></section></div>`;
}

/* ================= render ================= */
let lastView = null, pendingRender = false;
// Keep unsaved entries local to this tab and to the project or list they belong to.
const entryDrafts = new Map();
function render(force) {
 const ae = document.activeElement;
 const top = renderShell();
 const draft = $('cap-today');
 if (!force && ae && ae.closest && ae.closest('#app .ed')) { pendingRender = true; return; }
 pendingRender = false;
 const aid = ae && ae.id && $('app').contains(ae) ? ae.id : null;
 const sel = aid && ae.setSelectionRange && ae.type === 'text' ? [ae.selectionStart, ae.selectionEnd] : null;
 const val = aid && 'value' in ae ? ae.value : null;
 const sy = window.scrollY;
 if (mode === 'connecting' || (mode === 'shared' && !loaded && !stale)) { $('app').innerHTML = top + '<p class="empty" style="margin-top:30px">Opening your home…</p>'; return; }
 const V = { today: viewToday, calendar: viewCalendar, tasks: viewTasks, lists: viewLists, house: viewHouse, money: viewMoney, projects: viewProjects, goals: viewGoals, meals: viewMeals, trips: viewProjects, pages: viewPages, reset: viewReset, activity: viewActivity, family: viewFamily, more: viewMore, search: viewSearch }[U.view];
 const note = stale && mode === 'shared' ? '<p class="empty" style="margin-top:10px">Can’t reach the shared space right now, so this may be out of date.</p>' : mode === 'shared' && loaded && !R.size && U.view !== 'today' ? '<p class="empty" style="margin-top:14px">Your home is empty. Add your first event, list or goal with the Add button.</p>' : '';
 const claimBox = needsClaim() ? `<section class="hero p4" style="margin-top:12px"><div class="for">${icon('people', 18)} One quick thing</div><div class="ttl" style="font-size:22px">Which one of you is this?</div><div class="sub">So everything you tick off and add is credited to you. You only do this once.${homeSaved ? '' : ' You can change the names in Family & settings.'}</div><div class="chips">${HOME.people.map(p => `<button type="button" class="chip" data-act="claim" data-id="${esc(p.id)}">${shape(p.id, 16)}&nbsp;I’m ${esc(p.name)}</button>`).join('')}</div></section>` : '';
 const expanded = new Set([...$('app').querySelectorAll('details[data-disclosure][open]')].map(el => el.dataset.disclosure));
 const entry = $('app').querySelector('input[data-draft]');
 if (entry) {
  if (entry.value) entryDrafts.set(entry.dataset.draft, entry.value);
  else entryDrafts.delete(entry.dataset.draft);
 }
 $('app').setAttribute?.('data-view', U.view);
 $('app').innerHTML = top + claimBox + note + V();
 const nextEntry = $('app').querySelector('input[data-draft]');
 if (nextEntry) {
  nextEntry.value = entryDrafts.get(nextEntry.dataset.draft) || '';
  if (nextEntry.id === 'newtask' && nextEntry.value) taskPreview(nextEntry);
 }
 for (const el of $('app').querySelectorAll('details[data-disclosure]')) if (expanded.has(el.dataset.disclosure)) el.open = true;
 if (draft && draft.value && U.view === 'today') {
  const field = $('cap-today');
  field.value = draft.value;
  if (draft.dataset.kind) field.dataset.kind = draft.dataset.kind;
  capPreview(field);
 }
 for (const ed of $('app').querySelectorAll('.ed')) {
  const key = ed.id.slice(3), [kind, ...rest] = key.split('-'), id = rest.join('-'), field = kind === 'page' ? 'body' : 'notes';
  RTE_SAVE.set(ed.id, md => { const r = R.get(id); if (!r || (r[field] || '') === md) return; patch(id, { [field]: md }, 'edited'); const s = $('saved-' + id); if (s) s.textContent = 'Saved'; });
 }
 if (aid && $(aid) && (ae !== entry || entry.dataset.draft === nextEntry?.dataset.draft)) { const el = $(aid); if (val != null && el.value !== val && el.type === 'text') el.value = val; el.focus({ preventScroll: true }); if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) {} window.scrollTo(0, sy); }
 else if (lastView !== U.view + U.detail) { const h = $('screen-title'); if (h && force) h.focus({ preventScroll: true }); window.scrollTo(0, 0); }
 else window.scrollTo(0, sy);
 lastView = U.view + U.detail;
 const dt = U.detail && R.get(U.detail);
 const title = { house: 'Home', money: 'Bills', trips: 'Projects', pages: 'Notes', reset: 'Weekly review', family: 'Family & settings' };
 document.title = (dt ? dt.title : title[U.view] || U.view[0].toUpperCase() + U.view.slice(1)) + ' · Vesta';
}

/* Command Center. This public file holds no names, tasks or keys: everything private loads on the device.
   The data repo is this page's own name plus "-data", on the same account. */
'use strict';
var VERSION = 'e2861337';
(function () {
  const P = 'cc-test:', KEEP = 60; // this address is shared with other pages, so every saved item carries this prefix
  const repo = (location.pathname.split('/')[1] || 'command-center') + '-data', API = 'https://api.github.com/repos/' + location.hostname.split('.')[0] + '/' + repo + '/contents/';
  const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
  const get = (k, d) => { try { const v = localStorage.getItem(P + k); return v ? JSON.parse(v) : d; } catch { return d; } }, put = (k, v) => localStorage.setItem(P + k, JSON.stringify(v));
  const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  let device = get('device'); if (!device) put('device', device = uid());
  let D = get('state'); if (!D || D.v !== 1) D = null;
  let busy = false, again = false, problem = '', reg = null, undo = null, tm = 0;

  /* ---- sending and receiving ---- */
  function call(path, opt = {}) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
    return fetch(API + path, { method: opt.method || 'GET', body: opt.body, cache: 'no-store', signal: stop.signal, headers: { Authorization: 'Bearer ' + get('key', ''), Accept: opt.accept || 'application/vnd.github+json', ...(opt.etag && { 'If-None-Match': opt.etag }), 'X-GitHub-Api-Version': '2022-11-28' } }).finally(() => clearTimeout(t));
  }
  const b64 = s => { let o = ''; new TextEncoder().encode(s).forEach(c => o += String.fromCharCode(c)); return btoa(o); };
  const explain = r => r.status === 401 ? 'GitHub says this key is wrong, expired or turned off.' : r.status === 403 ? 'GitHub refused. The key may not have "Contents: Read and write".' : r.status === 404 ? 'GitHub can\'t find the data with this key. Check that the key was given the ' + repo + ' repository.' : 'GitHub answered with error ' + r.status + '. It will try again.';
  const queue = () => get('queue', []);
  function record(type, text, task, data) { const q = queue(), c = { id: uid(), type, text, task: task || null, ...(data && { data }), at: new Date().toISOString(), offline: !navigator.onLine, state: 'here' }; q.unshift(c); put('queue', q); draw(); sync(); return c.id; }
  const mark = (id, st) => put('queue', queue().map(c => c.id === id ? { ...c, state: st } : c));
  async function sync() {
    if (!get('key')) return; if (busy) { again = true; return; } busy = true; problem = ''; let fresh = false;
    try {
      for (const c of queue().filter(c => c.state === 'here').reverse()) { // oldest first
        const r = await call('changes/' + c.id + '.json', { method: 'PUT', body: JSON.stringify({ message: 'change', content: b64(JSON.stringify({ id: c.id, type: c.type, text: c.text, task: c.task, data: c.data, at: c.at, offline: c.offline, device })) }) });
        if (r.ok || r.status === 422) mark(c.id, 'sent'); else if (r.status === 409) { again = true; break; } else { problem = explain(r); break; }
      }
      if (!problem) {
        const s = await call('state.json', { accept: 'application/vnd.github.raw+json', etag: D && get('etag', '') });
        if (s.status === 304) { /* nothing new: saves his phone data */ } else if (s.ok) {
          const st = await s.json(); if (st.v === 1) { fresh = !D || D.generated !== st.generated; D = st; put('state', st); put('etag', s.headers.get('etag') || ''); }
          const q = queue().map(c => (st.received || []).includes(c.id) ? { ...c, state: 'pc' } : c), open = q.filter(c => c.state !== 'pc'); put('queue', [...open, ...q.filter(c => c.state === 'pc').slice(0, KEEP)].sort((a, b) => b.at.localeCompare(a.at)));
        } else problem = explain(s);
      }
    } catch { problem = 'offline'; }
    busy = false; if (fresh || problem || !typing()) draw(); if (again) { again = false; setTimeout(sync, 1500); }
  }

  /* ---- dates ---- */
  const ymd = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const at = d => new Date(d + 'T12:00:00'), plus = (d, n) => { const x = at(d); x.setDate(x.getDate() + n); return ymd(x); }, gap = (a, b) => Math.round((at(b) - at(a)) / 864e5);
  const ord = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const wd = d => at(d).toLocaleDateString('en-US', { weekday: 'short' }), md = d => (at(d).getMonth() + 1) + '/' + at(d).getDate();
  const lunar = d => { const m = D.dates.moons.filter(x => x <= d).pop(); const n = m ? gap(m, d) + 1 : 0; return n > 0 && n < 31 ? n : 0; };
  // his date, two lines: "23rd of the 10th moon, 5951", then "4th week, 1st day"
  const luna = (d, yr) => { const n = lunar(d); if (!n) return wd(d) + ' ' + md(d); const no = (D.dates.count || {})[D.dates.moons.filter(x => x <= d).pop()]; return ord(n) + (no ? ` of the ${ord(no)} moon${yr && D.dates.yr ? ', ' + D.dates.yr : ''}` : ' day of the moon'); };
  const lweek = d => { const n = lunar(d); return [n === 1 ? 'New Moon day' : n > 1 && n < 30 ? weekOf(d) + ', ' + wday(d) : '', isSab(d) ? 'Sabbath' : ''].filter(Boolean).join(', '); };
  const wday = d => { const n = lunar(d); return !n ? wd(d) : n === 1 ? 'New Moon' : n === 30 ? '30th' : ord((n - 2) % 7 + 1) + ' day'; }, monthOf = d => { const no = (D.dates.count || {})[D.dates.moons.filter(x => x <= d).pop()]; return no ? ord(no) + ' moon' : ''; }, weekOf = d => { const n = lunar(d); return n > 1 && n < 30 ? ord(Math.ceil((n - 1) / 7)) + ' week' : ''; };
  const isSab = d => D.dates.sabbaths.includes(d), hhmm = t => { const [h, m] = t.split(':').map(Number); return ((h + 11) % 12 + 1) + (m ? ':' + String(m).padStart(2, '0') : ''); };
  const evs = d => D.calendar.events.filter(e => e.d === d).filter(e => !isSab(d) || !e.t);

  /* ---- light or dark: his choice on this device, or follow the device ---- */
  const night = matchMedia('(prefers-color-scheme:dark)'), theme = () => { const p = get('theme', 'auto'), dark = p === 'dark' || (p === 'auto' && night.matches); document.documentElement.toggleAttribute('data-dark', dark); };
  theme(); night.addEventListener('change', theme);

  /* ---- tasks ---- */
  const S = Object.assign({ v: 'today', h: '0', n: 0, d: '', c: '@Phone', a: 'Family', l: 'write', o: '', i: 0, all: false, k: 'a' }, get('view', {})); S.m = null; S.e = ''; S.f = ''; S.pg = null; S.r = ''; S.w = false; S.q = ''; S.td = ''; S.tk = null;
  const hourMode = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };
  const day = iso => ymd(new Date(iso)); let seenQ = null, seenD = null, seenDay = '', W = null;
  function view() { // the PC's copy, with anything still on its way from this device laid over it by the PC's own rules
    const raw = localStorage.getItem(P + 'queue') || '', d = ymd(); if (W && raw === seenQ && D === seenD && d === seenDay) return W;
    const T = D.time || {}, s = JSON.parse(JSON.stringify({ tasks: D.tasks, projects: D.projects || [], habits: D.habits || [], inboxes: D.inboxes || [], goals: D.goals || [], clock: { running: T.running || null, days: T.days || {} } }));
    s.tasks.forEach(t => { t.status = t.done && !CORE.again(t) ? 'done' : 'open'; if (CORE.again(t) && t.done && t.doneAt && !(t.doneDays || []).includes(day(t.doneAt))) t.doneDays = [...(t.doneDays || []), day(t.doneAt)]; });
    queue().filter(c => c.state !== 'pc' && CORE.TYPES.includes(c.type)).reverse().forEach(c => { try { CORE.apply(s, c, day); } catch {} });
    s.tasks = s.tasks.filter(t => t.status !== 'dropped'); s.tasks.forEach(t => { if (CORE.again(t)) { const l = (t.doneDays || []).slice().sort().pop(); t.done = (t.doneDays || []).includes(d); if (t.done && (!t.doneAt || day(t.doneAt) !== d)) t.doneAt = new Date().toISOString(); t.off = !!(t.every && !t.done && l && gap(l, d) < t.every && plus(l, t.every)); if (t.off) t.back = plus(l, t.every); } else t.done = t.status === 'done'; });
    s.habits = s.habits.filter(h => !h.off); seenQ = raw; seenD = D; seenDay = d; return W = s;
  }
  const every = () => view().tasks, tasks = () => every().filter(t => !t.off), proj = n => view().projects.find(p => p.name === n), live = p => !p.hold && p.kind !== 'person', openIn = n => every().filter(t => t.project === n && !t.done).sort(heavy);
  const goals = () => D.areas.flatMap(A => A.goals.map(g => ({ ...g, area: A.name }))), goalOf = t => (t.project && (proj(t.project) || {}).goal) || t.goal || '';
  const weekStart = () => { const b = D.dates.sabbaths.filter(x => x < ymd()).pop(); return b && gap(b, ymd()) < 9 ? plus(b, 1) : plus(ymd(), -6); };
  const inGoal = g => tasks().filter(t => !t.done && goalOf(t) === g.name && !((proj(t.project) || {}).hold)).sort(heavy), movable = () => goals().filter(g => !(g.people || []).length && inGoal(g).length), still = () => { const w = weekStart(); return movable().filter(g => CORE.moved(g, view(), day) < w); };
  const heavy = (a, b) => (b.score ?? -1) - (a.score ?? -1), can = t => t.score != null && !t.waits && !t.done && !t.every && t.ctx !== '@Sabbath', friendly = t => t.sabbath ? t.sabbath === 'yes' : t.ctx === '@Sabbath' || t.area === 'Ministry' || t.kind === 'person';
  const familyDay = d => isSab(plus(d, -1));
  function builder(all, d) { // same rule as the PC, for a day the PC hasn't reached
    const last = t => (t.doneDays || []).filter(x => x < d).sort().pop() || '', fits = t => t.days ? t.days.includes(familyDay(d) ? 'Family Day' : wd(d)) : !familyDay(d);
    return all.filter(t => t.kind === 'build' && !t.waits && fits(t)).sort((a, b) => !!b.days - !!a.days || last(a).localeCompare(last(b)))[0];
  }
  const onJob = d => get('job', '') === d;
  function three(all, d) { // two that clear the deck, one that builds; on a job day, one of each
    if (isSab(d)) return []; let ids = D.three;
    if (D.day !== d) { let k = get('three', {}); if (k.day !== d) put('three', k = { day: d, ids: [...all.filter(can).sort(heavy).slice(0, 2), builder(all, d)].filter(Boolean).map(t => t.id) }); ids = k.ids; }
    const l = ids.map(i => all.find(t => t.id === i)).filter(Boolean), clear = l.filter(t => t.kind !== 'build'), b = l.filter(t => t.kind === 'build');
    return onJob(d) ? [...clear.sort((x, y) => !!y.done - !!x.done).slice(0, 1), ...b] : [...clear, ...b];
  }
  const BOX = { A: 'Critical', B: 'Important', C: 'Small', 1: 'urgent', 2: 'soon', 3: 'someday' };
  const linked = s => String(s ?? '').split(/(https?:\/\/[^\s)"<>]*[^\s)"<>.,;])/).map((x, i) => i % 2 ? `<a href="${esc(x)}" target="_blank" rel="noopener noreferrer">${esc(x.replace(/^https?:\/\/(www\.)?/, '').slice(0, 44))}</a>` : phones(x)).join('');
  const phones = s => esc(s).replace(/\(?\b(\d{3})\)?[-. ](\d{3})-(\d{4})\b/g, (m, a, b, c) => `<a href="tel:+1${a}${b}${c}">${m}</a>`);
  const REP = { 1: 'every day', 7: 'every week', 14: 'every 2 weeks', 30: 'every month' };
  const row = t => `<div class="task ${t.done ? 'done' : ''}"><button class="tick" data-a="tick" data-x="${t.id}" aria-pressed="${!!t.done}" aria-label="${t.done ? 'Uncheck' : 'Check off'}: ${esc(t.title)}"><i>${t.done ? '\u2713' : ''}</i></button><button class="body" data-a="open" data-x="${t.id}"><b>${esc(t.title)}</b><small>${t.why ? `<span class="why">${esc(t.why)}</span> ` : ''}${t.waits ? 'Waits on ' + esc(t.waits) + '. ' : ''}${t.every ? 'Repeats ' + REP[t.every] + (t.off ? ', back ' + wd(t.back) + ' ' + md(t.back) : '') + '. ' : ''}${(t.steps || []).length ? `Steps: ${t.steps.filter(x => x.done).length} of ${t.steps.length}. ` : ''}${esc(t.project || t.goal ? (t.project || t.goal) + ', ' : '')}${esc(t.area)}${!t.project && !t.goal && !t.kind ? '. No goal yet' : ''}</small></button>${t.score != null ? `<button class="sc" data-a="open" data-x="${t.id}" aria-label="Score ${t.score}">${t.score}</button>` : '<span></span>'}</div>`;
  const gl = (n, h) => `<button class="glink ${h || ''}" data-a="goal" data-x="${esc(n)}">${esc(n)}</button>`;
  const tell = (k, x) => `<h2>Tell Claude</h2><textarea id="tn" aria-label="Tell Claude about this" placeholder="What happened, what's wrong, not needed"></textarea><button class="btn alt" data-a="${k}" data-x="${esc(x)}">Send to Claude</button>`;
  // description, notes and links: the same on every goal, project and task page
  function info(kind, id, o, files, from) {
    const k = kind + ':' + id, D0 = `data-x="${kind}" data-t="${esc(id)}"`, L0 = o.links || [];
    return `<h2>Description</h2>${o.about ? `<p class="words">${linked(o.about)}</p>` : from ? `<p class="words">${linked(from)}</p><p class="soft">From your charter page.</p>` : '<p class="soft">None yet.</p>'}${o.notes ? `<h2>Notes</h2><p class="words">${linked(o.notes)}</p>` : ''}
      ${o.cut ? '<p class="soft">These notes are too long to edit here.</p>' : `<button class="btn alt" data-a="inf" ${D0} aria-expanded="${S.f === k}">${o.about || o.notes ? 'Edit description and notes' : 'Add a description or notes'}</button>`}${S.f === k && !o.cut ? `<div class="form" data-k="info:${esc(k)}">${field('Description', `<textarea data-f="about">${esc(o.about || '')}</textarea>`)}${field('Notes', `<textarea data-f="notes" class="tall">${esc(o.notes || '')}</textarea>`)}<button class="btn" data-a="infsave" ${D0}>Save</button></div>` : ''}
      <h2>Links</h2>${[...(files || []), ...L0].map(l => `<div class="hr hb"><a href="${esc(CORE.url(l.u))}" target="_blank" rel="noopener noreferrer">${esc(l.t)}</a>${L0.includes(l) ? `<button class="lnk" data-a="unlink" ${D0} data-u="${esc(l.u)}" aria-label="Remove ${esc(l.t)}">Remove</button>` : `<span class="soft">${/github\.com/.test(l.u) ? 'on GitHub' : ''}</span>`}</div>`).join('') || '<p class="soft">None yet.</p>'}<details><summary>Add a link</summary><div class="form" data-k="link:${esc(k)}">${field('Address', '<input data-f="u" inputmode="url" autocapitalize="none" placeholder="https://">')}${field('Name', '<input data-f="t" maxlength="80">')}<button class="btn alt" data-a="linkadd" ${D0}>Add link</button><p class="warn" data-f="err"></p></div></details>`;
  }
  function taskPage(id) {
    const t = every().find(t => t.id === id); if (!t) return '<h1>Not on your lists any more</h1>'; const g = goalOf(t);
    return `<h1 class="ttl">${esc(t.title)}</h1><p>${t.project ? `${gl2(t.project)} ` : ''}${g ? `<span class="soft">for</span> ${gl(g)}` : '<span class="soft">No goal yet</span>'}</p><div class="btns"><button data-a="tick" data-x="${t.id}">${t.done ? 'Done. Undo?' : 'Done'}</button><button class="alt" data-a="ck-task" data-x="${t.id}">Start the clock</button><button class="alt" data-a="edit" data-x="${t.id}" aria-expanded="${S.e === t.id}">Edit</button></div>${S.e === t.id ? editor(t) : ''}
      <p>${esc(t.ctx)}. ${esc(t.area)}.${t.deadline ? ' <b>Due ' + wd(t.deadline) + ' ' + md(t.deadline) + '.</b>' : ''}${t.waits ? ' Waits on ' + esc(t.waits) + '.' : ''}${t.every ? ' Repeats ' + REP[t.every] + (t.off ? ', back ' + wd(t.back) + ' ' + md(t.back) : '') + '.' : ''}</p>${t.why ? `<p>${esc(t.why)}</p>` : ''}<h2>Steps</h2>${checks('step', t.steps, t.id)}${info('task', t.id, t)}
      ${t.score != null ? `<details><summary>Why it scores ${t.score}</summary><div class="parts"><span>Importance, borrowed from ${esc(t.from)}</span><b>${t.imp} of 40</b><span>What waits on it</span><b>${t.path} of 30</b><span>Time${t.deadline ? ', due ' + md(t.deadline) : ''}</span><b>${t.time} of 30</b><span>${t.box}: ${BOX[t.box[0]]}, ${BOX[t.box[1]]}</span></div></details>` : ''}${tell('note', t.id)}`;
  }
  function goalPage(n) {
    const g = goals().find(g => g.name === n); if (!g) return '<h1>Not on a charter page any more</h1>'; const o = view().goals.find(x => x.name === n) || {}, P0 = view().projects.filter(p => p.goal === n && p.area === g.area), one = P0.filter(p => !p.ongoing && !p.hold), on = P0.filter(p => p.ongoing && !p.hold), held = P0.filter(p => p.hold), m = CORE.moved(g, view(), day), loose = tasks().filter(t => !t.done && !t.project && t.goal === n).sort(heavy), ppl = (g.people || []).length;
    return `<h1>${esc(n)}</h1><p><span class="soft">Goal,</span> <button class="glink" data-a="area2" data-x="${esc(g.area)}">${esc(g.area)}</button>${ppl ? '' : ` <span class="soft">${m ? (m >= weekStart() ? 'Moved ' : 'Last moved ') + wd(m) + ' ' + md(m) : 'Not moved yet'}</span>`}</p>${ppl ? persons(g) : ''}${one.length ? '<h2>Projects</h2>' + one.map(pRow).join('') : ''}${on.length ? '<h2>Ongoing</h2>' + on.map(pRow).join('') : ''}${loose.length ? '<h2>Tasks on their own</h2>' + list(loose) : ''}${held.length ? '<h2>Waiting</h2>' + held.map(pRow).join('') : ''}
      <details><summary>Add a project here</summary><div class="form" data-k="np:${esc(n)}">${field('Project', '<input data-f="name" maxlength="100">')}${field('Kind', '<select data-f="kind"><option>One-off, it gets finished</option><option>Ongoing, it keeps going</option></select>')}<button class="btn alt" data-a="projask" data-x="${esc(n)}">Send to Claude</button></div></details>${info('goal', n, o, null, g.line)}${tell('gnote', 'goal "' + n + '"')}`;
  }
  const gl2 = n => `<button class="glink" data-a="proj" data-x="${esc(n)}">${esc(n)}</button>`, persons = g => (g.people || []).map(p => `<details><summary class="hand">${esc(p.name)}</summary>${p.now ? `<p><b>Now:</b> ${esc(p.now)}</p>` : ''}${p.home ? `<p><b>At home:</b> ${esc(p.home)}</p>` : ''}<p class="soft">${p.notes ? esc(p.notes) : 'No notes yet. Add one with + Add.'}</p></details>`).join('');
  const opts = (l, on) => l.map(([v, n]) => `<option value="${esc(v)}"${v === on ? ' selected' : ''}>${esc(n)}</option>`).join(''), ctxs = on => opts(CORE.CTX.filter(c => c !== '@Waiting').map(c => [c, c]), on), projs = on => opts([['', 'None'], ...view().projects.filter(p => !p.hold || p.name === on).map(p => [p.name, p.name]).sort((a, b) => a[1].localeCompare(b[1]))], on || '');
  const field = (l, f) => `<label>${l}${f}</label>`;
  const checks = (kind, l, x) => { const w = kind === 'step' ? 'step' : 'milestone'; return `<div class="form" data-k="${kind}:${esc(x)}">${(l || []).map(m => `<button class="chk ${m.done ? 'on' : ''}" data-a="${kind}" data-x="${esc(x)}" data-t="${esc(m.t)}" aria-pressed="${!!m.done}"><i>${m.done ? '\u2713' : ''}</i><span>${esc(m.t)}</span></button>`).join('')}<div class="add1"><input data-f="t" aria-label="Add a ${w}" placeholder="Add a ${w}" maxlength="140"><button class="btn alt" data-a="${kind}new" data-x="${esc(x)}">Add</button></div></div>`; };
  const editor = t => `<div class="form" data-k="edit:${t.id}">${field('What to do', `<input data-f="title" value="${esc(t.title)}" maxlength="160">`)}${field('Where', `<select data-f="ctx">${ctxs(t.ctx)}</select>`)}${field('Waits on', `<input data-f="waits" value="${esc(t.waits || '')}" maxlength="80" placeholder="Nothing">`)}${field('Due', `<input type="date" data-f="deadline" value="${esc(t.deadline || '')}">`)}${field('Repeats', `<select data-f="every">${opts([['', 'No'], ['1', 'Every day'], ['7', 'Every week'], ['14', 'Every 2 weeks'], ['30', 'Every month']], String(t.every || ''))}</select>`)}${field('Fine on the Sabbath', `<select data-f="sabbath">${opts([['', friendly({ ...t, sabbath: '' }) ? 'Yes, by its kind' : 'No, by its kind'], ['yes', 'Yes'], ['no', 'No']], t.sabbath || '')}</select>`)}${field('Project', `<select data-f="project">${projs(t.project)}</select>`)}<div class="btns"><button data-a="editsave" data-x="${t.id}">Save changes</button><button class="alt" data-a="dropit" data-x="${t.id}">Not needed</button></div></div>`;
  const list = a => a.map(row).join('');
  const evRow = e => `<div class="hr"><span>${e.t ? hhmm(e.t) + (e.e ? ' to ' + hhmm(e.e) : '') : 'All day'}</span><div><b>${esc(e.title)}</b>${e.where ? `<br><span class="soft">${esc(e.where)}</span>` : ''}</div></div>`;
  const evList = d => evs(d).map(evRow).join('') || '<p>Nothing on the calendar.</p>';
  const calNote = () => D.calendar.live ? '' : `<p class="soft">Calendar copied ${stamp(D.calendar.asOf)}. Later changes aren't here yet.</p>`;
  const stamp = t => new Date(t).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const NUM = ['Nothing', 'One', 'Two', 'Three'], finished = t3 => t3.length > 0 && t3.every(t => t.done);
  const today3 = (t3, d) => { const c = t3.filter(t => t.kind !== 'build'), b = t3.filter(t => t.kind === 'build'), n = t3.filter(t => t.done).length; return `<h2>Clear the deck</h2>${list(c) || '<p>Nothing pressing.</p>'}${b.length ? `<h2>Build</h2>${list(b)}` : ''}${n && !finished(t3) ? `<p><b>${NUM[n]} of ${NUM[t3.length].toLowerCase()} done.</b> Keep going.</p>` : ''}<button class="lnk soft" data-a="job">${onJob(d) ? 'Not on a job today: show all three' : 'On a job today? Show one of each'}</button>`; };
  function extra(all, t3, d) { // the three are done: say so, then offer the best next thing from each list
    if (!finished(t3)) return ''; const n = all.filter(t => t.done && ymd(new Date(t.doneAt)) === d).length, over = n - t3.length, open = all.filter(can).filter(t => !t3.includes(t)).sort(heavy);
    return `<div class="big"><span class="hand">${over > 0 ? over + ' past what today asked for.' : 'What mattered today is done.'}</span><p>${over > 0 ? n + ' done today. Every one of these is a thing you won\'t carry tomorrow.' : 'You could stop here with a clear conscience. If you have more in you, everything now is ground gained.'}</p></div>${lag(open)}<h2>Got more in you?</h2><p class="soft">The heaviest one from each list. Pick what fits where you are.</p>${['@Phone', '@Computer', '@Errands', '@Home', '@Claude'].map(c => { const l = open.filter(t => t.ctx === c); return l.length ? `<div class="more1"><button class="lnk" data-a="ctx" data-x="${c}">${c}, ${l.length} open</button>${row(l[0])}</div>` : ''; }).join('')}`;
  }

  const regular = all => { const l = all.filter(t => t.every && !t.waits).sort((a, b) => a.every - b.every); return l.length ? `<h2>Regular, due today</h2>${list(l)}` : ''; };
  const lag = open => { const l = still().map(g => ({ g, t: open.find(t => goalOf(t) === g.name) })).filter(x => x.t).sort((a, b) => b.t.score - a.t.score)[0]; return l ? `<h2>A goal that hasn't moved this week</h2><p class="soft">${esc(l.g.name)}</p>${row(l.t)}` : ''; };

  /* ---- habits, inboxes ---- */
  const habits = () => { const d = ymd(), H = view().habits; return H.map(h => { const on = (h.days || []).includes(d); return `<button class="chk ${on ? 'on' : ''}" data-a="habit" data-x="${h.id}" aria-pressed="${on}"><i>${on ? '\u2713' : ''}</i><span>${esc(h.name)}</span><em aria-label="${[...Array(7)].filter((_, i) => (h.days || []).includes(plus(d, -i))).length} of the last 7 days">${[...Array(7)].map((_, i) => (h.days || []).includes(plus(d, i - 6)) ? '\u25cf' : '\u25cb').join('')}</em></button>`; }).join(''); };
  function inboxes() { // the ones that fill every day, and one of the weekly ones each night
    const d = ymd(), B = view().inboxes; if (!B.length) return ''; const due = b => b.last === d || !b.last || gap(b.last, d) >= b.every, weekly = B.filter(b => b.every > 1), did = weekly.filter(b => b.last === d), pick = did.length ? did : weekly.filter(due).sort((a, b) => (a.last || '').localeCompare(b.last || '')).slice(0, 1);
    const line = b => { const on = b.last === d; return `<button class="chk ${on ? 'on' : ''}" data-a="inbox" data-x="${b.id}" aria-pressed="${on}"><i>${on ? '\u2713' : ''}</i><span>${esc(b.name)}</span></button>`; }, q = (D.sweep || [])[Math.floor(at(d) / 864e5) % ((D.sweep || []).length || 1)];
    return `<h2>Empty these tonight</h2><p class="soft">Anything you find goes in + Add. Check it when it's empty.</p>${[...B.filter(b => b.every <= 1), ...pick].map(line).join('')}${q ? `<p><b>${esc(q)}</b></p><button class="btn alt" data-a="add">Add what comes to mind</button>` : ''}<details><summary>All your inboxes</summary>${B.map(b => `<div class="hr one"><div>${esc(b.name)}<br><span class="soft">${b.last ? 'Emptied ' + wd(b.last) + ' ' + md(b.last) : 'Not emptied yet since this started'}</span></div></div>`).join('')}</details>`;
  }

  /* ---- time ---- */
  const TA = () => (D.time || {}).areas || [], areaOf = id => TA().find(a => a.id === id) || { id, name: id, group: '' }, dur = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : ''); }, clk = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const what = e => { const p = ((D.time || {}).phases || {})[e.phase]; return [areaOf(e.area).name, e.job, p ? (p[1][e.task] || p[0]) : ''].filter(Boolean).join(', '); };
  const bar = () => { const R = view().clock.running; return R ? `<button class="clock" data-a="time"><b>${esc(what(R))}</b><span>${dur(Date.now() - R.start)}</span></button>` : S.v === 'today' || wide.matches ? '<button class="lnk" data-a="time">Start the clock</button>' : ''; };
  const sums = l => { const m = {}; l.forEach(e => m[e.area] = (m[e.area] || 0) + e.end - e.start); const a = Object.entries(m).sort((x, y) => y[1] - x[1]), top = a.length ? a[0][1] : 1; return a.map(([k, v]) => `<div class="sum"><span>${esc(areaOf(k).name)}</span><b>${dur(v)}</b><progress max="${top}" value="${v}" aria-hidden="true"></progress></div>`).join(''); };
  function timer() {
    const C = view().clock, R = C.running, d = S.td || ymd(), T = D.time || {}, p = S.tk; if (!TA().length) return '<p>The time list hasn\'t come from your PC yet.</p>'; let h = '';
    if (R) { const long = Date.now() - R.start > 6 * 36e5; h += `<div class="big form" data-k="run"><span class="soft">Running since ${clk(R.start)}</span><span class="hand">${esc(what(R))}</span>${R.note ? `<p>${esc(R.note)}</p>` : ''}<p><b>${dur(Date.now() - R.start)}</b></p><div class="btns"><button data-a="ck-stop">Stop</button></div><details${long ? ' open' : ''}><summary>${long ? 'Still going? Set when it really ended' : 'It ended earlier'}</summary><div class="add1"><input type="time" data-f="end" aria-label="When it ended"><button class="btn alt" data-a="ck-end">Stop then</button></div></details></div>`; }
    if (p) { // on a job: which one, and which part of it
      const ph = T.phases || {}, chip = (k, v, l) => `<button data-a="ck-set" data-x="${esc(v)}" data-t="${k}" aria-pressed="${p[k] === v}">${esc(l)}</button>`;
      h += `<h2>${esc(areaOf(p.area).name)}: which job?</h2><div class="chips">${(T.jobs || []).map(j => chip('job', j, j)).join('')}</div><h2>Which part?</h2><div class="chips">${Object.entries(ph).map(([k, v]) => chip('phase', k, v[0])).join('')}</div>${p.phase && ph[p.phase] ? `<div class="chips">${Object.entries(ph[p.phase][1]).map(([k, v]) => chip('task', k, v)).join('')}</div>` : ''}<div class="btns"><button data-a="ck-go">Start</button><button class="alt" data-a="ck-no">Never mind</button></div>`;
    } else {
      const seen = {}, recent = Object.keys(C.days).sort().reverse().flatMap(k => [...C.days[k]].reverse()).filter(e => e.via !== 'claude' && e.job && areaOf(e.area).site && !seen[what(e)] && (seen[what(e)] = 1)).slice(0, 3);
      h += `<h2>${R ? 'Switch to' : 'What are you doing?'}</h2><p class="soft">One tap starts it. Starting something new stops the last one.</p>${recent.length ? `<div class="chips">${recent.map(e => `<button data-a="ck-again" data-x="${e.id}">${esc(what(e))}</button>`).join('')}</div>` : ''}${[...new Set(TA().map(a => a.group))].map(g => `<p class="soft">${esc(g)}</p><div class="chips tight">${TA().filter(a => a.group === g).map(a => `<button data-a="ck" data-x="${a.id}" aria-pressed="${!!R && R.area === a.id}">${esc(a.name)}</button>`).join('')}</div>`).join('')}`;
    }
    const l = [...(C.days[d] || [])].sort((a, b) => a.start - b.start), w = weekStart(), wk = Object.keys(C.days).filter(k => k >= w && k <= ymd()).flatMap(k => C.days[k]);
    return h + `<h2>${d === ymd() ? 'Today' : wd(d) + ' ' + md(d)}</h2><div class="btns"><button class="alt" data-a="td" data-x="${plus(d, -1)}">Day before</button>${d < ymd() ? `<button class="alt" data-a="td" data-x="${plus(d, 1)}">Day after</button>` : ''}</div>${l.map(e => `<div class="hr time"><span>${clk(e.start)}<br>${clk(e.end)}</span><div><b>${esc(what(e))}</b> <span class="soft">${dur(e.end - e.start)}${e.via === 'claude' ? ', from Claude\'s record' : ''}</span>${e.note ? `<br><span class="soft">${esc(e.note)}</span>` : ''}</div><button class="lnk" data-a="ck-del" data-x="${esc(e.id)}" data-t="${d}" aria-label="Remove ${esc(what(e))}">Remove</button></div>`).join('') || '<p>Nothing logged.</p>'}${l.length ? '<h2>Where it went</h2>' + sums(l) : ''}
      <details><summary>Add time you forgot</summary><div class="form" data-k="block">${field('Doing what', `<select data-f="area">${opts(TA().map(a => [a.id, a.name]))}</select>`)}${field('Job, if it was one', `<select data-f="job">${opts([['', 'None'], ...(T.jobs || []).map(j => [j, j])])}</select>`)}${field('From', '<input type="time" data-f="start">')}${field('To', '<input type="time" data-f="end">')}${field('Note', '<input data-f="note" maxlength="140">')}<button class="btn" data-a="ck-add" data-x="${d}">Add it to ${d === ymd() ? 'today' : wd(d) + ' ' + md(d)}</button><p class="warn" data-f="err"></p></div></details>
      <h2>This week</h2><p class="soft">Since ${wd(w)} ${md(w)}. Time with Claude is added by your PC.</p>${sums(wk) || '<p>Nothing yet.</p>'}`;
  }

  /* ---- projects, someday, find ---- */
  const pRow = p => { const o = openIn(p.name), M = p.milestones || []; return `<button class="prow" data-a="proj" data-x="${esc(p.name)}"><b>${esc(p.name)}</b><small>${p.ongoing ? 'Ongoing. ' : ''}${o.length ? 'Next: ' + esc(o[0].title) : p.hold ? 'Waiting' : p.kind === 'person' ? 'A person, not a to-do' : '<span class="warn">Needs a next action</span>'}${M.length ? `${o.length && /[.?!]$/.test(o[0].title) ? ' ' : '. '}${M.filter(m => m.done).length} of ${M.length} milestones` : ''}</small></button>`; };
  function projects() {
    const R = S.r, P0 = view().projects.filter(p => !R || (R === 'o' ? p.ongoing : !p.ongoing)), none = P0.filter(p => live(p) && !openIn(p.name).length), held = P0.filter(p => p.hold && p.goal), w = weekStart(), loose = tasks().filter(t => !t.done && !t.project && !t.goal && !t.kind);
    return `<div class="seg">${[['', 'All'], ['1', 'One-off'], ['o', 'Ongoing']].map(([k, l]) => `<button data-a="pr" data-x="${k}" aria-pressed="${R === k}">${l}</button>`).join('')}</div>` + (none.length ? `<h2>Needs a next action</h2>${none.map(pRow).join('')}` : '<p class="soft">Every live project has a next action.</p>') + (loose.length ? `<details><summary>${loose.length} tasks with no goal yet</summary><p class="soft">Edit one to put it in a project, or tell Claude which goal it serves.</p>${list(loose)}</details>` : '') +
      D.areas.map(A => { const G = A.goals.map(g => { const l = P0.filter(p => p.goal === g.name && p.area === A.name && !p.hold), m = CORE.moved(g, view(), day), one = R ? [] : tasks().filter(t => !t.done && !t.project && t.goal === g.name), a = l.filter(p => !p.ongoing), b = l.filter(p => p.ongoing); return l.length || one.length ? `<h2>${gl(g.name, 'hd')}</h2>${(g.people || []).length ? '' : `<p class="soft">${m >= w ? 'Moved ' + wd(m) + ' ' + md(m) : 'Not moved yet this week'}</p>`}${a.map(pRow).join('')}${a.length && b.length ? '<p class="split">Ongoing</p>' : ''}${b.map(pRow).join('')}${one.length ? `<details><summary>${one.length} on ${one.length > 1 ? 'their' : 'its'} own</summary>${list(one)}</details>` : ''}` : ''; }).join(''); return G ? `<h1 class="grp">${esc(A.name)}</h1>${G}` : ''; }).join('') + (P0.some(p => !p.goal) ? `<h1 class="grp">Not on a charter page</h1><p class="soft">The page changed. Claude needs to match these up again.</p>${P0.filter(p => !p.goal).map(pRow).join('')}` : '') + (held.length ? `<h1 class="grp">Waiting</h1>${held.map(pRow).join('')}` : '');
  }
  function project(n) {
    const p = proj(n); if (!p) return '<h1>Not here any more</h1>'; const g = goals().find(g => g.name === p.goal && g.area === p.area) || {}, c = (g.projects || []).find(x => x.name === n) || {}, o = openIn(n), rep = o.filter(CORE.again), once = o.filter(t => !CORE.again(t)), did = tasks().filter(t => t.project === n && t.done && !CORE.again(t)), who = p.kind === 'person';
    return `<h1>${esc(n)}</h1><p><span class="soft">${who ? 'Person,' : p.ongoing ? 'Ongoing,' : 'Project,'} for</span> ${p.goal ? gl(p.goal) : '<span class="soft">no goal</span>'} <span class="soft">${esc(p.area || '')}</span></p>${p.hold ? '<p><b>Waiting.</b> It isn\'t asking for time right now.</p>' : ''}<h2>Next actions</h2>${list(once) || (rep.length || !live(p) ? '<p>None.</p>' : '<p class="warn">Nothing yet. What\'s the very next thing?</p>')}${c.next ? `<p class="soft">Your charter page says: ${linked(c.next)}</p>` : ''}${adder('new:' + n, n)}${rep.length ? '<h2>Keeps coming back</h2>' + list(rep) : ''}${who ? '' : `<h2>Milestones</h2>${checks('mile', p.milestones, n)}`}${info('proj', n, p, p.files, p.status)}${did.length ? `<h2>Done lately</h2>${list(did)}` : ''}${tell('gnote', 'project "' + n + '"')}${who ? '' : `<div class="btns"><button class="alt" data-a="projset" data-x="${esc(n)}">${p.ongoing ? 'Make it a one-off project' : 'Make it ongoing'}</button>${live(p) && !p.ongoing ? `<button class="alt" data-a="fin" data-x="${esc(n)}">This project is finished</button>` : ''}</div>`}`;
  }
  const adder = (k, n) => `<div class="form" data-k="${esc(k)}">${field('Add a next action', '<input data-f="title" maxlength="160" placeholder="Start with a verb">')}<div class="add1"><select data-f="ctx" aria-label="Where">${ctxs('@Computer')}</select><button class="btn" data-a="newsave" data-x="${esc(n)}">Add</button></div></div>`;
  const back = () => { const gone = new Set(queue().filter(c => c.type === 'new' && c.data && c.data.from).map(c => c.data.from)); return (D.someday || []).filter(i => !gone.has(i.t)); };
  const idea = i => `<div class="hr one"><div><b>${esc(i.t)}</b>${i.n ? `<br><span class="soft">${esc(i.n)}</span>` : ''}<br><button class="lnk" data-a="bring" data-x="${esc(i.t)}">Bring it back</button></div></div>`;
  function someday() { const m = new Map(); back().forEach(i => m.set(i.s, [...(m.get(i.s) || []), i])); return `<p class="soft">Ideas you kept for later. Nothing here is asking for anything.</p>${[...m].map(([k, l]) => `<details><summary>${esc(k || 'Other')}, ${l.length}</summary>${l.map(idea).join('')}</details>`).join('') || '<p>Nothing here.</p>'}`; }
  function found(q) {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean), hit = s => w.every(x => String(s).toLowerCase().includes(x)); if (q.trim().length < 2) return '<p class="soft">Searches tasks, projects, someday ideas and notes.</p>';
    const t = tasks().filter(t => hit([t.title, t.why, t.notes, t.project, t.goal, t.waits].join(' '))).sort((a, b) => !!a.done - !!b.done || heavy(a, b)).slice(0, 25), p = view().projects.filter(p => hit(p.name + ' ' + p.goal)), i = back().filter(i => hit(i.t + ' ' + i.n)).slice(0, 25), n = notes().filter(n => hit(n.text)).slice(0, 10);
    return (p.length ? '<h2>Projects</h2>' + p.map(pRow).join('') : '') + (t.length ? '<h2>Tasks</h2>' + list(t) : '') + (i.length ? '<h2>Someday</h2>' + i.map(idea).join('') : '') + (n.length ? '<h2>Notes</h2>' + n.map(n => `<p>${esc(n.text)}<br><span class="soft">${esc(n.s)}</span></p>`).join('') : '') || '<p>Nothing found.</p>';
  }

  function status() {
    const w = queue().filter(c => c.state === 'here').length, old = Date.now() - Date.parse(D.generated) > 3 * 36e5;
    if (problem && problem !== 'offline') return `<p class="warn">${esc(problem)}</p>`;
    if (!navigator.onLine || problem === 'offline') return `<p class="soft">No signal. Keep going, it sends later.${w ? ' ' + w + ' waiting.' : ''} This copy is from ${stamp(D.generated)}.</p>`;
    return old ? `<p class="warn">Your PC last updated this ${stamp(D.generated)}. Is it on?</p>` : '';
  }
  const box = () => `<textarea id="dl" aria-label="How today went">${esc(get('dl', ''))}</textarea><button class="btn" data-a="log">Save to today's log</button>`;
  const talk = (k, label) => { const u = (D.claude || {})[k] || ''; return u.startsWith('https://claude.ai/code/new?') ? `<p><a class="btn alt lk" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${label}</a></p>` : ''; };
  const bold = (m, x) => '<b>' + x + '</b>', para = s => esc(s).replace(/\*\*(.+?)\*\*/g, bold).replace(/^#+ (.+)$/gm, bold);
  const entry = x => `${x.text ? `<p class="words">${para(x.text)}</p>` : ''}${x.talk ? `<p class="soft">From talking with Claude:</p><p class="words">${para(x.talk)}</p>` : ''}${x.done.length ? `<p><b>Done:</b> ${x.done.map(esc).join('; ')}</p>` : ''}`;
  const sections = md => md.split(/^## /m).map((s, i) => i ? { h: s.split('\n')[0].trim(), b: s.slice(s.indexOf('\n') + 1).trim() } : { h: '', b: s.trim() }).filter(s => s.b);
  const md1 = s => linked(s).replace(/\*\*(.+?)\*\*/g, bold).replace(/^#+ (.+)$/gm, bold).replace(/(^|\s)_(.+?)_(?=\s|$)/gm, (m, a, b) => a + b);
  const reader = md => sections(md).map((s, i) => s.h ? `<details${i < 1 ? ' open' : ''}><summary>${esc(s.h)}</summary><p class="words">${md1(s.b)}</p></details>` : `<p class="words soft">${md1(s.b)}</p>`).join('');
  function notes() { // what he sent, newest first, and where each one ended up
    const on = D.notes || [], ids = new Set(on.map(n => n.id)), way = queue().filter(c => (c.type === 'capture' || c.type === 'note') && !ids.has(c.id)).map(c => ({ when: stamp(c.at), text: c.text, s: { here: 'On this device, waiting for signal', sent: 'Sent, waiting for your PC', pc: 'Reached your PC' }[c.state] }));
    return [...way, ...on.map(n => ({ ...n, s: n.filed ? 'Filed: ' + n.filed : n.asks ? 'Claude: ' + n.asks : 'On your PC. Claude files it in a few minutes' }))];
  }
  function logs() { // the PC's days, plus anything on this device the PC hasn't sent back yet
    const m = {}, at = d => m[d] ??= { d, text: '', talk: '', done: [] }; (D.days || []).forEach(x => m[x.d] = { ...x, done: [] });
    queue().filter(c => c.type === 'log' && c.state !== 'pc').reverse().forEach(c => { const x = at(ymd(new Date(c.at))); x.text += (x.text ? '\n\n' : '') + '**' + stamp(c.at) + '**\n\n' + c.text; });
    const now = {}; tasks().filter(t => t.done).forEach(t => (now[ymd(new Date(t.doneAt))] ??= []).push(t.title)); const undone = tasks().filter(t => !t.done && !CORE.again(t)).map(t => t.title), notNow = tasks().filter(t => !t.done && CORE.again(t)).map(t => t.title);
    (D.days || []).forEach(x => m[x.d].done = x.done.filter(t => !undone.includes(t) && !(x.d === ymd() && notNow.includes(t)))); for (const d in now) { const x = at(d); x.done = [...new Set([...x.done, ...now[d]])]; }
    return Object.values(m).filter(x => x.text || x.talk || x.done.length).sort((a, b) => b.d.localeCompare(a.d));
  }
  const briefed = d => { const b = D.brief; if (!b) return ''; const day = ymd(new Date(b.at)); return `<h2>Morning brief</h2><p class="${day === d ? 'soft' : 'warn'}">${day === d ? 'From ' + stamp(b.at) + '. Drafts in it haven\'t been sent.' : 'Today\'s isn\'t here yet. This one is from ' + stamp(b.at) + '.'}</p>${reader(b.text)}`; };
  const verse = s => s.quote ? `<div class="verse"><p class="hand">${esc(s.quote.t)}</p><p class="soft">Memory verse, ${esc(s.quote.ref)}</p></div>` : `<p><b>Memory verse:</b> ${esc(s.verse || 'not chosen yet')}</p>`;
  const moving = () => { const m = movable(), s = still(); return m.length ? `<h2>Did every goal move this week?</h2><p>${m.length - s.length} of ${m.length} so far.</p>${s.length ? `<details><summary>Not yet, ${s.length}</summary>${s.map(g => `<h2>${gl(g.name, 'hd')}</h2>${row(inGoal(g)[0])}`).join('')}</details>` : ''}` : ''; };
  const V = {
    today() {
      const d = ymd(), all = tasks(), t3 = three(all, d), m = S.m || hourMode(), s = D.statements;
      const head = `<div class="head"><h1 class="luna">${luna(d, 1)}</h1><span class="tools"><span class="soft">${wd(d)} ${md(d)}</span>${isSab(d) ? '' : `<button class="lnk" data-a="mode" data-x="reset" aria-pressed="${m === 'reset'}">Lost track?</button>`}<button class="gear" data-a="set" aria-label="Settings">\u2699</button></span></div>${lweek(d) ? `<p class="hand sub wk">${lweek(d)}</p>` : ''}${status()}${isSab(d) ? '' : bar()}`;
      if (isSab(d)) { const l = all.filter(t => friendly(t) && !t.done && !t.waits && t.kind !== 'person').sort(heavy), tm = plus(d, 1);
        return head + `<p class="motto hand">Sabbath rest.</p>${verse(s)}<button class="lnk" data-a="st">All my statements</button>${view().habits.length ? '<h2>Today</h2>' + habits() : ''}<ul>${D.rhythms.map(r => `<li>${esc(r)}</li>`).join('')}</ul><h2>If you want it</h2><p class="soft">Ministry and other things that fit the day. No work.</p>${list(l.slice(0, 8)) || '<p>Nothing.</p>'}${evs(d).length ? '<h2>The day</h2>' + evList(d) : ''}${wide.matches && S.v === 'log' ? '' : `<h2>How was the day?</h2>${box()}`}<h2>Tomorrow, ${lunar(tm) ? wday(tm) + ', ' : ''}${wd(tm)} ${md(tm)}</h2>${evList(tm)}<p class="soft">Work tasks are put away until then.</p>`; }
      const seg = `<div class="seg">${[['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Tonight']].map(([k, l]) => `<button data-a="mode" data-x="${k}" aria-pressed="${m === k}">${l}</button>`).join('')}</div>`;
      if (m === 'morning') return head + seg + `<p class="motto hand">${esc(s.motto)}</p>${verse(s)}<button class="lnk" data-a="st">All my statements</button><h2>Before the list</h2>${habits()}<ul>${D.rhythms.map(r => `<li>${esc(r)}</li>`).join('')}</ul>${today3(t3, d)}${regular(all)}${extra(all, t3, d)}<h2>The day</h2>${evList(d)}${calNote()}${briefed(d)}`;
      if (m === 'afternoon') {
        const now = new Date().toTimeString().slice(0, 5), left = evs(d).filter(e => e.t && (e.e || e.t) > now), did = all.filter(t => t.done && ymd(new Date(t.doneAt)) === d), wait = t3.filter(t => !t.done);
        return head + seg + (finished(t3) ? extra(all, t3, d) : `<h2>Still to do</h2>${list(wait) || '<p>Nothing set for today.</p>'}`) + regular(all) + `<h2>Rest of the day</h2>${left.map(evRow).join('') || '<p>Nothing left on the calendar.</p>'}${calNote()}<h2>Done so far</h2>${did.length ? `<ul>${did.map(t => `<li>${esc(t.title)}</li>`).join('')}</ul>` : '<p>Nothing checked off yet. One is enough to turn the day.</p>'}${wide.matches && S.v === 'log' ? '' : `<h2>How is it going?</h2>${box()}`}`;
      }
      if (m === 'reset') {
        const q = [...t3.filter(t => !t.done), ...all.filter(can).filter(t => !t3.includes(t)).sort(heavy)], t = q[S.i % (q.length || 1)], now = new Date().toTimeString().slice(0, 5), left = evs(d).filter(e => e.t && (e.e || e.t) > now);
        if (finished(t3)) return head + seg + extra(all, t3, d) + `<h2>Still on the calendar today</h2>${left.map(evRow).join('') || '<p>Nothing.</p>'}`;
        return head + seg + (t ? `<div class="big"><span class="soft">${t.kind === 'build' ? 'Build with this one' : 'Do this one thing'}</span><span class="hand">${esc(t.title)}</span>${t.why ? `<p>${esc(t.why)}</p>` : ''}<p class="soft">${t.ctx}. ${esc(t.project || t.area)}</p>${/\d{3}-\d{4}/.test(t.notes || '') ? `<p class="notes">${linked((t.notes.match(/[^\n.]*\d{3}[-. )]+\d{3}-\d{4}[^\n.]*/) || [''])[0])}</p>` : ''}<div class="btns"><button data-a="tick" data-x="${t.id}">Done</button><button class="alt" data-a="next">Can't right now</button></div></div>` : '<p>The list is clear.</p>') +
          `<h2>Where am I?</h2><p class="soft">See only what you can do from there.</p><div class="btns">${['@Phone', '@Computer', '@Errands', '@Home'].map(c => `<button class="alt" data-a="ctx" data-x="${c}">${c}</button>`).join('')}</div>${talk('open', 'Ask Claude')}<h2>Still on the calendar today</h2>${left.map(evRow).join('') || '<p>Nothing.</p>'}<h2>Affirmation</h2><p class="motto hand">${esc((s.affirmation.match(/[^.]+\./g) || []).slice(1, 3).join(''))}</p>`;
      }
      const tm = plus(d, 1), next = all.filter(can).sort(heavy)[0], did = all.filter(t => t.done && ymd(new Date(t.doneAt)) === d);
      return head + seg + `<h2>Tomorrow, ${lunar(tm) ? wday(tm) + ', ' : ''}${wd(tm)} ${md(tm)}</h2>${isSab(tm) ? `<p>Sabbath. No work.</p>${list(all.filter(t => friendly(t) && !t.done && !t.waits && t.kind !== 'person').sort(heavy).slice(0, 3))}` : evList(tm) + calNote() + (next ? `<h2>Start with</h2>${row(next)}` : '')}<h2>Done today</h2>${finished(t3) ? '<p><b>What mattered got done. Rest easy.</b></p>' : ''}${list(did) || '<p>Nothing checked off yet. What\'s unfinished carries over by itself.</p>'}${wide.matches && S.v === 'log' ? '' : `<h2>Say how it went</h2><p class="soft">Type it or use the keyboard mic. It goes in your daily log.</p>${box()}${talk('log', 'Talk it through with Claude instead')}`}${inboxes()}${view().habits.length ? '<h2>Habits</h2>' + habits() : ''}<h2>As I am going to bed</h2><p class="motto hand">${esc((s.resolutions[11] || '').replace(/^Resolved,?\s*/, ''))}</p>`;
    },
    month(seg) { // his month: New Moon day, then four weeks that each end on the Sabbath
      const d = ymd(), M = D.dates.moons, i = M.findLastIndex(x => x <= d), k = i + (S.n ? 1 : 0), a = M[k]; if (!a) return seg + '<p>The next New Moon isn\'t in ICM yet.</p>';
      const n = M[k + 1] ? gap(a, M[k + 1]) : 29, all = tasks(), many = {}; D.calendar.events.forEach(e => many[e.title] = (many[e.title] || 0) + 1); // a block that's there every workday isn't news
      const has = x => [...evs(x).filter(e => many[e.title] < 9 && e.title !== 'Sabbath').map(e => ({ t: (e.t ? hhmm(e.t) + ' ' : '') + e.title })), ...all.filter(t => t.deadline === x && !t.done).map(t => ({ t: 'Due: ' + t.title })), ...(D.year || []).filter(y => y.d === x).map(y => ({ t: y.what }))];
      const cell = q => { const x = plus(a, q - 1), h = has(x); return `<button class="cell ${isSab(x) ? 'sab' : ''} ${x === d ? 'now' : x < d ? 'past' : ''}" data-a="day" data-x="${x}" aria-pressed="${S.d === x}" aria-label="${ord(q)} day, ${wd(x)} ${md(x)}${h.length ? ', ' + h.length + ' things' : ''}"><span class="hand">${q}</span><small>${md(x)}</small><i>${'\u2022'.repeat(Math.min(3, h.length))}</i></button>`; };
      const pick = S.d && S.d >= a && S.d < plus(a, n) ? S.d : d >= a ? d : a, ph = has(pick); let g = ''; for (let q = 2; q <= n; q++) g += cell(q);
      const next = [...Array(n)].map((_, q) => plus(a, q)).filter(x => x >= d && x !== pick && has(x).length);
      return `${seg}<div class="seg">${[[0, 'This month'], [1, 'Next month']].map(([v, l]) => `<button data-a="mo" data-x="${v}" aria-pressed="${!!S.n === !!v}">${l}</button>`).join('')}</div>${monthOf(a) ? `<p class="hand sub">${monthOf(a)}${D.dates.yr ? ', ' + D.dates.yr : ''}</p>` : ''}<p class="soft">${md(a)} to ${md(plus(a, n - 1))}. The top row is the New Moon day. Each week ends on the Sabbath.</p><div class="grid"><div class="new">${cell(1)}</div>${g}</div>
        <h2>${luna(pick)}</h2><p>${lweek(pick)}</p><p class="soft">${wd(pick)} ${md(pick)}</p>${ph.map(h => `<p>${esc(h.t)}</p>`).join('') || (isSab(pick) ? '' : '<p>Nothing special.</p>')}${next.length ? '<h2>Coming up</h2>' + next.map(x => `<div class="day"><div><span class="hand">${ord(gap(a, x) + 1)}</span><br><span class="soft">${wd(x)} ${md(x)}</span></div><div>${has(x).map(h => esc(h.t)).join('<br>')}</div></div>`).join('') : ''}${calNote()}${M[k + 1] ? '' : '<p class="soft">Sabbaths past this month aren\'t set yet. They wait on the New Moon.</p>'}`;
    },
    year(seg) {
      const d = ymd(), big = [...(D.year || []), ...tasks().filter(t => t.deadline && !t.done).map(t => ({ d: t.deadline, area: t.area, what: t.title })), ...D.dates.moons.map(m => ({ d: m, area: '', what: 'New Moon' }))].filter(y => (y.d + '-31').slice(0, 10) >= d).sort((a, b) => a.d.localeCompare(b.d)); let mo = '';
      const list = big.map(y => { const k = y.d.slice(0, 7), h = k !== mo ? `<h2>${at((mo = k) + '-15').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2>` : ''; return h + `<div class="hr"><span>${y.d.length > 7 ? wd(y.d) + ' ' + md(y.d) : 'Sometime'}</span><div>${esc(y.what)}${y.area ? ` <span class="soft">${esc(y.area)}</span>` : ''}</div></div>`; }).join('');
      return `${seg}<p class="motto hand">${esc(D.statements.motto)}</p><h2>What I'm building</h2><p class="soft">Your goals, and what's moving under each one.</p>${D.areas.map(A => `<details><summary class="hand">${esc(A.name)}</summary>${A.goals.map(g => `<p>${gl(g.name)}${g.group ? ` <span class="soft">${esc(g.group)}</span>` : ''}<br><span class="soft">${g.projects.filter(p => !p.hold).map(p => esc(p.name)).join('; ') || (g.people ? 'People, not projects' : 'Nothing active')}</span></p>`).join('')}</details>`).join('')}<h1 class="grp">Big dates</h1>${list || '<p>None recorded.</p>'}<p class="soft">Only dates written down in ICM. Tell Claude about any that are missing.</p>`;
    },
    ahead() {
      const seg = `<div class="seg">${[['0', 'Week'], ['1', 'Next'], ['month', 'Month'], ['year', 'Year']].map(([k, l]) => `<button data-a="wk" data-x="${k}" aria-pressed="${S.h === k}">${l}</button>`).join('')}</div>`;
      if (S.h === 'month') return '<h1>Month</h1>' + V.month(seg); if (S.h === 'year') return '<h1>Year</h1>' + V.year(seg);
      const d = ymd(), sb = D.dates.sabbaths; let end = sb.find(x => x >= d), start = sb.filter(x => x < d).pop(); start = start ? plus(start, 1) : d; if (!end) end = plus(d, 6);
      if (S.h === '1') { start = plus(end, 1); end = sb.find(x => x >= start) || plus(start, 6); } const all = tasks(); let b = '';
      for (let x = start; x <= end; x = plus(x, 1)) { const e = evs(x), due = all.filter(t => t.deadline === x && !t.done); b += `<div class="day ${isSab(x) ? 'sab' : x === d ? 'today' : x < d ? 'past' : ''}"><div><span class="hand">${wday(x)}</span><br><span class="soft">${wd(x)} ${md(x)}</span></div><div>${e.map(v => (v.t ? hhmm(v.t) + ' ' : '') + `<b>${esc(v.title)}</b>`).join('<br>')}${due.map(t => `<br><span class="soft">Due: ${esc(t.title)}</span>`).join('')}</div></div>`; }
      return `<h1>${S.h === '1' ? 'Next week' : 'This week'}</h1>${seg}${lunar(end) ? `<p class="hand sub">${[monthOf(end), weekOf(end)].filter(Boolean).join(', ')}</p>` : ''}${b}${calNote()}${moving()}<h2>Is it covered?</h2><p class="soft">A need that isn't covered pushes its tasks up. Once it's covered, they drop back.</p>${D.needs.map(r => `<details><summary>${esc(r.name)}: ${r.covered ? 'covered' : 'not covered'}</summary><p>${esc(r.now)}</p><p class="soft">Covered when: ${esc(r.when)}</p></details>`).join('')}`;
    },
    log() {
      const d = ymd(), m = S.l, seg = `<div class="seg">${[['write', 'Today'], ['time', 'Time'], ['past', 'Past'], ['week', 'Week'], ['notes', 'Notes']].map(([k, l]) => `<button data-a="lg" data-x="${k}" aria-pressed="${m === k}">${l}</button>`).join('')}</div>`, H = `<h1>${m === 'time' ? 'Time' : 'Daily log'}</h1>` + seg, L = logs(); if (m === 'time') return H + timer();
      if (m === 'past') { const p = L.filter(x => x.d !== d); return H + (p.map(x => `<details><summary class="hand">${luna(x.d)}${lunar(x.d) ? `, ${wd(x.d)} ${md(x.d)}` : ''}</summary>${entry(x)}</details>`).join('') || '<p>No past days yet. This log starts today, and each day you write or talk will be kept here.</p>'); }
      if (m === 'week') {
        const sb = D.dates.sabbaths, end = sb.find(x => x >= d), last = sb.filter(x => x < d).pop(), from = last ? plus(last, 1) : plus(d, -6), w = L.filter(x => x.d >= from && x.d <= d), did = w.flatMap(x => x.done);
        return H + `<p class="soft">Since the last Sabbath.${end ? ' Review day is ' + wd(plus(end, 1)) + ' ' + md(plus(end, 1)) + '.' : ''}</p>${talk('week', 'Talk through the week with Claude')}<h2>Got done</h2>${did.length ? `<ul>${did.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p>Nothing checked off in the app yet.</p>'}<h2>How the days went</h2>${w.filter(x => x.text || x.talk).map(x => `<h2>${wd(x.d)} ${md(x.d)}</h2>${entry({ ...x, done: [] })}`).join('') || '<p>Nothing written yet.</p>'}<h2>Still not covered</h2><p>${D.needs.filter(n => !n.covered).map(n => esc(n.name)).join(', ') || 'Everything is covered.'}</p><h2>Past weekly reviews</h2>${(D.reviews || []).map(r => `<details><summary class="hand">${wd(r.d)} ${md(r.d)}</summary><div class="in">${reader(r.text)}</div></details>`).join('') || '<p>None yet.</p>'}`;
      }
      if (m === 'notes') return H + `<p class="soft">Everything you've added, and where it went.</p>${notes().map(n => `<div class="hr one"><div><b>${esc(n.text)}</b><br><span class="${n.filed ? '' : 'soft'}">${esc(n.s)}</span> <span class="soft">${esc(n.when)}</span>${n.asks ? `<br><button class="lnk" data-a="answer" data-x="${esc(n.text.slice(0, 80))}">Answer</button>` : ''}</div></div>`).join('') || '<p>Nothing yet. Use + Add.</p>'}`;
      const t = L.find(x => x.d === d); return H + `<h2>How is today going?</h2><p class="soft">Type it or use the keyboard mic. Add to it as often as you like.</p>${box()}${talk('log', 'Talk it through with Claude instead')}<h2>Today so far</h2>${t ? entry(t) : '<p>Nothing yet.</p>'}`;
    },
    lists() {
      const seg = `<div class="seg">${[['a', 'Actions'], ['p', 'Projects'], ['s', 'Someday'], ['f', 'Find']].map(([k, l]) => `<button data-a="lk" data-x="${k}" aria-pressed="${S.k === k}">${l}</button>`).join('')}</div>`;
      if (S.k === 'p') return '<h1>Projects</h1>' + seg + projects(); if (S.k === 's') return '<h1>Someday</h1>' + seg + someday();
      if (S.k === 'f') return `<h1>Find</h1>${seg}<input id="q" type="search" aria-label="Find" placeholder="A word or two" value="${esc(S.q)}"><div id="res">${found(S.q)}</div>`;
      const rest = isSab(ymd()) && !S.w, every0 = tasks().filter(t => !t.done), all = every0.filter(t => !rest || friendly(t)), away = every0.length - all.length, C = ['@Phone', '@Computer', '@Errands', '@Home', '@Claude', '@Sabbath', '@Waiting'], inC = c => c === '@Waiting' ? all.filter(t => t.waits || t.ctx === c) : all.filter(t => t.ctx === c && !t.waits);
      const l = inC(S.c), people = l.filter(t => t.kind === 'person'), build = l.filter(CORE.again), w = l.filter(t => t.kind !== 'person' && !CORE.again(t)).sort(heavy), n = 10;
      return `<h1>${S.c === '@Waiting' ? 'Waiting' : 'Next actions: ' + S.c}</h1>${seg}<div class="chips">${C.map(c => `<button data-a="ctx" data-x="${c}" aria-pressed="${S.c === c}">${c} ${inC(c).length}</button>`).join('')}</div>${rest && away ? `<p class="soft">Sabbath. ${away} work tasks are put away until tomorrow. <button class="lnk" data-a="work">Show them</button></p>` : ''}<p class="soft">Heaviest first. Tap one for details. The points are Claude's guesses; if one is wrong, say so in its note.</p>${list(S.all ? w : w.slice(0, n)) || '<p>Nothing here.</p>'}${w.length > n && !S.all ? `<button class="lnk" data-a="all">Show the other ${w.length - n}</button>` : ''}${build.length ? '<h2>Keeps coming back</h2>' + list(build) : ''}${people.length ? '<h2>People</h2>' + list(people) : ''}`;
    },
    charter() {
      const tabs = `<div class="tabs">${['Statements', ...D.areas.map(a => a.name), 'Settings'].map(a => `<button data-a="area" data-x="${a}" aria-pressed="${S.a === a}">${a}</button>`).join('')}</div>`, wrap = (h, b) => `<h1>${h}</h1><div class="binder"><div>${b}</div>${tabs}</div>`, s = D.statements;
      if (S.a === 'Settings') return wrap('Settings', `<h2>Light or dark</h2><div class="seg">${[['auto', 'Same as device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button data-a="theme" data-x="${k}" aria-pressed="${get('theme', 'auto') === k}">${l}</button>`).join('')}</div><h2>Text size</h2><div class="seg">${[['1', 'Normal'], ['2', 'Bigger'], ['3', 'Biggest']].map(([k, l]) => `<button data-a="size" data-x="${k}" aria-pressed="${get('size', '1') === k}">${l}</button>`).join('')}</div><h2>Habits</h2>${view().habits.map(h => `<div class="hr hb"><div>${esc(h.name)}</div><button class="lnk" data-a="habitoff" data-x="${h.id}">Stop tracking</button></div>`).join('') || '<p>None yet.</p>'}<div class="form add1" data-k="habit"><input data-f="name" aria-label="Add a habit" placeholder="Add a habit" maxlength="80"><button class="btn alt" data-a="habitnew">Add</button></div><h2>About</h2><p>Version ${esc(VERSION)}. The app updates itself.</p><p>Your PC last updated this ${stamp(D.generated)}.</p><p>${D.calendar.live ? 'Calendar is live.' : 'Calendar is a saved copy from ' + stamp(D.calendar.asOf) + '.'}</p><div class="btns"><button data-a="now">Check now</button><button class="alt" data-a="forget">Remove the key and data from this device</button></div>`);
      if (S.a === 'Statements') return wrap('Statements', `<h2>Memory verse</h2>${verse(s)}${(s.passage || []).length > 1 ? `<details><summary>The whole passage</summary>${s.passage.map(l => `<p><b>${l.n}</b> ${esc(l.t)}</p>`).join('')}</details>` : ''}<h2>Motto</h2><p class="motto hand">${esc(s.motto)}</p><h2>Declaration of Resolve</h2><p>${esc(s.declaration)}</p><h2>Affirmation of Commitment</h2><p>${esc(s.affirmation)}</p><h2>Resolutions</h2><p>${esc(s.intro)}</p><ol>${s.resolutions.map(x => `<li>${esc(x)}</li>`).join('')}</ol>`);
      const A = D.areas.find(a => a.name === S.a) || D.areas[0], t = tasks().filter(t => t.area === A.name && !t.done).sort(heavy); let g0 = '';
      return wrap(esc(A.name), (A.fresh ? '' : '<p class="soft">This page hasn\'t been cleaned up yet, so some next steps may be old.</p>') + A.goals.map(g => { const h = g.group && g.group !== g0 ? `<h1 class="grp">${esc(g0 = g.group)}</h1>` : ''; return h + `<h2>${gl(g.name, 'hd')}</h2>${g.line ? `<p>${esc(g.line)}</p>` : ''}${persons(g)}${g.projects.map(p => `${proj(p.name) ? pRow(proj(p.name)) : `<details><summary>${esc(p.name)}</summary><p>${p.next ? 'Next: ' + linked(p.next) : 'No next action written.'}</p></details>`}`).join('') || '<p class="soft">No active project.</p>'}`; }).join('') + `<h2>Tasks here</h2>${t.length ? `<details><summary>${t.length} open</summary>${list(t)}</details>` : '<p>None.</p>'}`);
    }
  };
  const setup = () => `<h1>Command Center</h1><h2>Connect this device</h2><p>Paste the key you made for this device. It stays on this device and is only sent to GitHub.</p><label for="key">Key</label><input id="key" type="password" autocomplete="off" autocapitalize="none" spellcheck="false"><button class="btn" data-a="connect">Connect</button><p id="km" class="warn" role="alert"></p>`;

  /* ---- drawing ---- */
  const wide = matchMedia('(min-width:900px)'), size = () => document.documentElement.setAttribute('data-size', get('size', '1')), typing = () => /TEXTAREA|INPUT|SELECT/.test((document.activeElement || {}).tagName || '') || !!($('#tn') && $('#tn').value);
  size(); const typed = {}, fkey = e => { const f = e.closest('.form'); return f && e.dataset.f ? (e.closest('#left') ? 'l/' : 'r/') + f.dataset.k + '/' + e.dataset.f : ''; }; // half-typed boxes survive a redraw
  const clearForm = f => { for (const k in typed) if (k.slice(2).startsWith(f.dataset.k + '/')) delete typed[k]; f.querySelectorAll('input,textarea').forEach(e => { e.value = ''; }); if (document.activeElement) document.activeElement.blur(); };
  /* ---- back: every screen he opens is a step the phone's own back button can undo ---- */
  let depth = 0; const NAV = ['v', 'h', 'c', 'a', 'l', 'k', 'm', 'r', 'pg'], where = () => JSON.stringify(NAV.map(k => S[k] ?? null)), snap = () => ({ cc: 1, n: depth, s: Object.fromEntries(NAV.map(k => [k, S[k] ?? null])), y: ($('#right') || {}).scrollTop || 0 });
  function step(from, old) { if (where() === from) return; history.replaceState(old, ''); depth++; history.pushState(snap(), ''); document.querySelectorAll('.bk').forEach(b => { b.hidden = false; }); }
  addEventListener('popstate', e => { const h = e.state; if (!h || !h.cc) return; document.querySelectorAll('dialog[open]').forEach(d => d.close()); depth = h.n; Object.assign(S, h.s); S.e = S.f = ''; if (document.activeElement) document.activeElement.blur(); draw(1); $('#right').scrollTop = h.y; });
  function draw(top) {
    const act = document.activeElement, fk = act && act.dataset ? fkey(act) : '', cur = fk && act.selectionStart;
    const side = ($('.tabs') || {}).scrollTop || 0, keep = $('#tn') && $('#tn').value, foc = (document.activeElement || {}).id, open = [...document.querySelectorAll('#right details')].map(x => x.open);
    if (!get('key') || !D) { $('#nav').hidden = true; $('#left').innerHTML = ''; $('#right').innerHTML = !get('key') ? (foc === 'key' ? $('#right').innerHTML : setup()) : `<h1>Command Center</h1><p>${esc(problem === 'offline' ? 'No signal yet. This needs signal the first time.' : problem || 'Loading your list. If your PC was just set up, give it 2 minutes.')}</p><button class="btn alt" data-a="forget">Use a different key</button>`; return; }
    $('#nav').hidden = false; const v = wide.matches && S.v === 'today' ? 'ahead' : S.v, pg = S.pg && ({ task: taskPage, proj: project, goal: goalPage })[S.pg.t], show = () => pg ? pg(S.pg.x) : V[v]();
    $('#left').innerHTML = wide.matches ? V.today() : ''; $('#right').innerHTML = `<button class="bk" data-a="back" aria-label="Back"${depth ? '' : ' hidden'}>\u2039</button>` + ((v === 'today' && !pg) || wide.matches ? show() : show().replace('</h1>', m => m + status() + (v === 'log' && S.l === 'time' ? '' : bar()))); // every screen says when its copy is old
    if ($('.tabs')) $('.tabs').scrollTop = side; // keep the side tabs where he left them
    if (top) $('#right').scrollTop = 0; else document.querySelectorAll('#right details').forEach((x, i) => { x.open = !!open[i]; });
    if (keep && $('#tn')) $('#tn').value = keep; if ((foc === 'tn' || foc === 'dl') && $('#' + foc)) { const e = $('#' + foc); e.focus({ preventScroll: true }); e.setSelectionRange(e.value.length, e.value.length); }
    document.querySelectorAll('#book [data-f]').forEach(e => { const k = fkey(e); if (k && k in typed) e.value = typed[k]; if (k && k === fk && !top) { e.focus({ preventScroll: true }); try { e.setSelectionRange(cur, cur); } catch {} } });
    if (foc === 'q' && !top && $('#q')) { $('#q').focus({ preventScroll: true }); $('#q').setSelectionRange(S.q.length, S.q.length); }
    $('#nav').innerHTML = [['today', 'Today'], ['ahead', 'Ahead'], ['lists', 'Lists'], ['add', '+ Add'], ['log', 'Log'], ['charter', 'Charter']].map(([k, l]) => k === 'add' ? `<button class="add" data-a="add">${l}</button>` : `<button data-a="go" data-x="${k}" aria-pressed="${v === k && !pg}">${l}</button>`).join('');
    put('view', { v: S.v, c: S.c, a: S.a, l: S.l, k: S.k });
  }
  const say = (t, f) => { undo = f; $('#msg').innerHTML = `<span>${esc(t)}</span>${f ? '<button data-a="undo">Undo</button>' : ''}`; $('#msg').classList.add('on'); clearTimeout(tm); tm = setTimeout(() => $('#msg').classList.remove('on'), 5000); };
  const drop = id => { put('queue', queue().filter(c => c.id !== id || c.state !== 'here')); };
  function ask(o) { // the box that asks for a next action
    const n = $('#nx'); n.dataset.k = 'ask'; n.innerHTML = `<h1>${esc(o.head)}</h1><p class="soft">${esc(o.line)}</p>${field('What to do', `<input data-f="title" maxlength="160" value="${esc(o.title || '')}">`)}${field('Where', `<select data-f="ctx">${ctxs('@Computer')}</select>`)}${o.project ? '' : field('Project', `<select data-f="project">${projs('')}</select>`)}<div class="btns"><button data-a="asksave" data-x="${esc(o.project || '')}" data-t="${esc(o.from || '')}">Save</button><button class="alt" data-a="askno">Not now</button>${o.project ? `<button class="alt" data-a="fin" data-x="${esc(o.project)}">The project is finished</button><button class="alt" data-a="askundo" data-x="${esc(o.task)}">Undo the check-off</button>` : ''}</div>`; n.showModal();
  }
  const val = (f, k) => { const e = f.querySelector(`[data-f="${k}"]`); return e ? e.value.trim() : ''; }, onDay = (d, t) => new Date(d + 'T' + t + ':00').getTime(), start = (o, m) => { S.tk = null; record('clock', 'Started ' + what(o), null, o); say(m || 'Clock started: ' + what(o)); };
  function tick(x) {
    const t = tasks().find(t => t.id === x); if (!t) return; record(t.done ? 'undo' : 'done', t.title, x); if (t.done) return; say('Done', () => record('undo', t.title, x));
    const p = t.project && !CORE.again(t) && proj(t.project); if (p && live(p) && !openIn(p.name).length) ask({ head: `What's next for ${p.name}?`, line: 'That was the last next action on it. What\'s the very next thing?', project: p.name, task: x });
  }
  async function connect() {
    const k = $('#key').value.trim(); if (!k) return; $('#km').textContent = 'Checking.'; put('key', k); await sync();
    if (problem) { localStorage.removeItem(P + 'key'); const m = problem === 'offline' ? 'No signal. Try again when you have some.' : problem; problem = ''; document.activeElement.blur(); draw(); $('#km').textContent = m; } else { document.activeElement.blur(); draw(1); }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const { a, x, t: t0, u: u0 } = b.dataset, f = b.closest('.form'); if (a === 'back') { if (depth) history.back(); return; } const from = where(), old = snap();
    act(a, x, t0, u0, f); step(from, old);
  });
  function act(a, x, t0, u0, f) {
    if (a === 'go') { S.v = x; S.pg = null; S.e = S.f = ''; S.all = false; draw(1); }
    else if (a === 'mode') { S.m = x; S.pg = null; S.i = 0; draw(1); }
    else if (a === 'lg') { S.l = x; draw(1); }
    else if (a === 'wk') { S.h = x; S.n = 0; S.d = ''; draw(1); }
    else if (a === 'mo') { S.n = +x; S.d = ''; draw(); }
    else if (a === 'day') { S.d = x; draw(); }
    else if (a === 'theme') { put('theme', x); theme(); draw(); }
    else if (a === 'set') { S.pg = null; S.a = 'Settings'; S.v = 'charter'; draw(1); }
    else if (a === 'job') { put('job', onJob(ymd()) ? '' : ymd()); draw(); }
    else if (a === 'ctx') { S.pg = null; S.c = x; S.v = 'lists'; S.k = 'a'; S.all = false; draw(1); }
    else if (a === 'area') { S.a = x; draw(1); }
    else if (a === 'st') { S.pg = null; S.a = 'Statements'; S.v = 'charter'; draw(1); }
    else if (a === 'all') { S.all = true; draw(); }
    else if (a === 'next') { S.i++; draw(); }
    else if (a === 'open' || a === 'proj' || a === 'goal') { if ($('#tn')) $('#tn').value = ''; S.pg = { t: a === 'open' ? 'task' : a, x }; S.e = S.f = ''; draw(1); }
    else if (a === 'area2') { S.pg = null; S.v = 'charter'; S.a = x; draw(1); }
    else if (a === 'pr') { S.r = x; draw(1); }
    else if (a === 'work') { S.w = true; draw(); }
    else if (a === 'tick') tick(x);
    else if (a === 'lk') { S.k = x; draw(1); }
    else if (a === 'inf') { const k = x + ':' + t0; S.f = S.f === k ? '' : k; draw(); }
    else if (a === 'infsave') { const o = (x === 'task' ? every().find(t => t.id === t0) : x === 'proj' ? proj(t0) : view().goals.find(g => g.name === t0)) || {}, d = { kind: x, id: t0 }; for (const k of ['about', 'notes']) { const v = val(f, k); if (v !== (o[k] || '')) { d[k] = v; d['was_' + k] = CORE.hash(o[k] || ''); } } clearForm(f); S.f = ''; if ('about' in d || 'notes' in d) { record('info', 'Description or notes', null, d); say('Saved'); } else draw(); }
    else if (a === 'linkadd') { const u = CORE.url(val(f, 'u')); if (!u) { f.querySelector('[data-f="err"]').textContent = 'That isn\'t a web address.'; return; } const d = { kind: x, id: t0, u, t: val(f, 't') }; clearForm(f); record('link', u, null, d); say('Link added'); }
    else if (a === 'unlink') { record('unlink', u0, null, { kind: x, id: t0, u: u0 }); say('Removed', () => record('link', u0, null, { kind: x, id: t0, u: u0 })); }
    else if (a === 'gnote') { const v = $('#tn').value.trim(); if (!v) return; $('#tn').value = ''; record('capture', 'About the ' + x + ': ' + v); say('Saved for Claude'); }
    else if (a === 'projask') { const v = val(f, 'name'); if (!v) return; const k = val(f, 'kind'); clearForm(f); record('capture', `New project under the goal "${x}": ${v}. ${k}. Add it to its charter page.`); say('Claude will add it to your charter page'); }
    else if (a === 'projset') { const p = proj(x); if (p) record('projset', x, null, { project: x, ongoing: !p.ongoing }); }
    else if (a === 'time') { S.pg = null; S.v = 'log'; S.l = 'time'; draw(1); }
    else if (a === 'size') { put('size', x); size(); draw(); }
    else if (a === 'edit') { S.e = S.e === x ? '' : x; draw(); }
    else if (a === 'step' || a === 'mile') { const l = a === 'step' ? (tasks().find(t => t.id === x) || {}).steps : (proj(x) || {}).milestones, m = (l || []).find(m => m.t === t0); if (m) record(a, m.t, a === 'step' ? x : null, { t: m.t, done: !m.done, ...(a === 'mile' && { project: x }) }); }
    else if (a === 'stepnew' || a === 'milenew') { const v = val(f, 't'); if (!v) return; clearForm(f); record(a, v, a === 'stepnew' ? x : null, { t: v, ...(a === 'milenew' && { project: x }) }); }
    else if (a === 'editsave') { const t = tasks().find(t => t.id === x), d = {}; if (!t || !val(f, 'title')) return; for (const k of ['title', 'ctx', 'waits', 'deadline', 'project', 'every', 'sabbath']) if (val(f, k) !== String(t[k] || '')) d[k] = val(f, k); clearForm(f); S.e = ''; if (Object.keys(d).length) { record('edit', t.title, x, d); say('Changed'); } else draw(); }
    else if (a === 'dropit') { const t = tasks().find(t => t.id === x); if (!t) return; S.e = ''; clearForm(f); const id = record('edit', t.title, x, { drop: true }); if (depth) setTimeout(() => history.back(), 0); say('Taken off your lists', () => { const c = queue().find(c => c.id === id); if (c && c.state === 'here') { drop(id); draw(); } else record('undo', t.title, x); }); }
    else if (a === 'newsave') { const v = val(f, 'title'); if (!v) return; const d = { title: v, ctx: val(f, 'ctx'), project: x }; clearForm(f); record('new', v, null, d); say('Added'); }
    else if (a === 'bring') ask({ head: 'Bring it back', line: 'Make it something you can do. Start with a verb.', title: x, from: x });
    else if (a === 'asksave') { const v = val(f, 'title'), p = x || val(f, 'project'); if (!v) return; $('#nx').close(); record('new', v, null, { title: v, ctx: val(f, 'ctx'), ...(p && { project: p }), ...(t0 && { from: t0 }) }); say('Added'); }
    else if (a === 'askno') $('#nx').close();
    else if (a === 'askundo') { $('#nx').close(); const t = tasks().find(t => t.id === x); record('undo', t ? t.title : '', x); }
    else if (a === 'fin') { if ($('#nx').open) $('#nx').close(); record('capture', `The project "${x}" is finished. Close it on its area page.`); say('Claude will close it on its page'); }
    else if (a === 'habit') { const h = view().habits.find(h => h.id === x); if (h) record('habit', h.name, null, { id: x, day: ymd(), done: !(h.days || []).includes(ymd()) }); }
    else if (a === 'habitnew') { const v = val(f, 'name'); if (!v) return; clearForm(f); record('habitnew', v, null, { name: v }); }
    else if (a === 'habitoff') { const h = view().habits.find(h => h.id === x); if (h) { record('habitoff', h.name, null, { id: x, off: true }); say('Stopped', () => record('habitoff', h.name, null, { id: x, off: false })); } }
    else if (a === 'inbox') { const i = view().inboxes.find(i => i.id === x); if (i) record('inbox', i.name, null, { id: x, done: i.last !== ymd() }); }
    else if (a === 'answer') { $('#capt').value = 'About "' + x + '": '; $('#cap').showModal(); $('#capt').focus(); }
    else if (a === 'td') { S.td = x === ymd() ? '' : x; draw(); }
    else if (a === 'ck') { if (areaOf(x).site) { S.tk = { area: x, job: ((D.time || {}).jobs || [])[0] }; draw(); } else start({ area: x }); }
    else if (a === 'ck-set') { S.tk[t0] = S.tk[t0] === x ? '' : x; if (t0 === 'phase') S.tk.task = ''; draw(); }
    else if (a === 'ck-go') start(S.tk);
    else if (a === 'ck-no') { S.tk = null; draw(); }
    else if (a === 'ck-again') { const e = Object.values(view().clock.days).flat().find(e => e.id === x); if (e) start({ area: e.area, job: e.job, phase: e.phase, task: e.task }); }
    else if (a === 'ck-task') { const t = tasks().find(t => t.id === x); if (!t) return; const A = TA().find(A => (A.projects || []).includes(t.project)) || TA().find(A => (A.areas || []).includes(t.area)) || TA().find(A => A.id === 'other'); if (A) start({ area: A.id, note: t.title }); }
    else if (a === 'ck-stop') { record('clock', 'Stopped', null, {}); say('Clock stopped'); }
    else if (a === 'ck-end') { const R = view().clock.running, v = val(f, 'end'); if (!R || !v) return; let e = onDay(ymd(), v); if (e > Date.now()) e -= 864e5; if (e <= R.start) return say('That\'s before it started'); clearForm(f); record('clock', 'Stopped at ' + v, null, { end: e }); say('Stopped at ' + clk(e)); }
    else if (a === 'ck-add') { const er = m => { f.querySelector('[data-f="err"]').textContent = m; }, u = val(f, 'start'), v = val(f, 'end'); if (!u || !v) return er('Fill in both times.'); const s0 = onDay(x, u); let e0 = onDay(x, v); if (e0 <= s0) e0 = onDay(plus(x, 1), v); if (e0 > Date.now()) return er('That ends in the future.'); const d = { start: s0, end: e0, area: val(f, 'area'), job: val(f, 'job'), note: val(f, 'note') }; clearForm(f); record('block', what(d), null, d); say('Added'); }
    else if (a === 'ck-del') { const e = (view().clock.days[t0] || []).find(e => e.id === x); if (!e) return; const { via, id, ...d } = e; record('unblock', what(e), null, { id: x, day: t0 }); say('Removed', () => record('block', what(e), null, d)); }
    else if (a === 'note') { const v = $('#tn').value.trim(); if (!v) return; $('#tn').value = ''; record('note', v, x); say('Saved for Claude'); }
    else if (a === 'log') { const v = $('#dl').value.trim(); if (!v) return; put('dl', ''); $('#dl').value = ''; $('#dl').blur(); record('log', v); say('Saved to today\'s log'); }
    else if (a === 'add') { $('#capt').value = get('draft', ''); $('#cap').showModal(); $('#capt').focus(); }
    else if (a === 'close') $('#cap').close();
    else if (a === 'save') { const v = $('#capt').value.trim(); if (!v) return; put('draft', ''); $('#capt').value = ''; $('#cap').close(); const id = record('capture', v); say(navigator.onLine ? 'Saved' : 'Saved. Sends when there\'s signal', navigator.onLine ? null : () => { drop(id); draw(); }); }
    else if (a === 'undo') { if (undo) undo(); $('#msg').classList.remove('on'); }
    else if (a === 'now') { say('Checking'); sync(); }
    else if (a === 'connect') connect();
    else if (a === 'forget') { const w = queue().some(c => c.state === 'here'); if (confirm(w ? 'Some items haven\'t been sent yet and would be lost. Remove the key and data from this device anyway?' : 'Remove the key and data from this device?')) { Object.keys(localStorage).filter(k => k.startsWith(P)).forEach(k => localStorage.removeItem(k)); put('device', device); D = null; problem = ''; draw(); } }
  }
  let sw = null; const slide = v => { if (sw) sw.el.style.transform = v ? `translateX(${v}px)` : ''; }; // swipe a task to the right to check it off
  document.addEventListener('touchstart', e => { const el = e.target.closest('.task:not(.done)'), p = e.touches[0]; sw = el && e.touches.length === 1 && !e.target.closest('.more') && p.clientX > 28 ? { el, x: p.clientX, y: p.clientY, d: 0 } : null; }, { passive: true });
  document.addEventListener('touchmove', e => { if (!sw) return; const p = e.touches[0], dx = p.clientX - sw.x, dy = Math.abs(p.clientY - sw.y); if (dy > 30 && dx < 60) { slide(0); sw = null; return; } sw.d = dx; slide(dx > 14 ? Math.min(dx, 140) : 0); sw.el.classList.toggle('go', dx > 95); }, { passive: true });
  document.addEventListener('touchend', () => { if (!sw) return; const { el, d } = sw; slide(0); el.classList.remove('go'); sw = null; if (d > 95) tick(el.querySelector('.tick').dataset.x); });
  document.addEventListener('touchcancel', () => { slide(0); if (sw) sw.el.classList.remove('go'); sw = null; });
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.f ? fkey(e.target) : ''; if (k) typed[k] = e.target.value; if (e.target.id === 'q') { S.q = e.target.value; $('#res').innerHTML = found(S.q); } if (e.target.id === 'capt') put('draft', e.target.value); if (e.target.id === 'dl') put('dl', e.target.value); });
  wide.addEventListener('change', () => draw()); addEventListener('online', sync); addEventListener('offline', () => draw());
  let seen = ymd(); document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (seen !== ymd()) { seen = ymd(); S.m = null; S.i = 0; } if (!typing()) draw(); sync(); if (reg) reg.update().catch(() => {}); });
  setInterval(() => { if (!document.hidden) sync(); }, 45000);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    let had = !!navigator.serviceWorker.controller, once = false, want = false; const go = () => { if (want && !once && !typing()) { once = true; location.reload(); } };
    navigator.serviceWorker.register('sw.js').then(r => { reg = r; return r.update(); }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { want = true; go(); } had = true; }); setInterval(go, 3000); // never reload while he's typing
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  { const h = history.state; if (h && h.cc) { depth = h.n; Object.assign(S, h.s); } else { const v = S.v; S.v = 'today'; history.replaceState(snap(), ''); if (v !== 'today') { S.v = v; depth = 1; history.pushState(snap(), ''); } } }
  draw(1); sync();
})();

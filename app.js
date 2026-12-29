/* Command Center. This public file holds no names, tasks or keys: everything private loads on the device.
   The data repo is this page's own name plus "-data", on the same account. */
'use strict';
var VERSION = '74420925';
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
  function record(type, text, task) { const q = queue(), c = { id: uid(), type, text, task: task || null, at: new Date().toISOString(), offline: !navigator.onLine, state: 'here' }; q.unshift(c); put('queue', q); draw(); sync(); return c.id; }
  const mark = (id, st) => put('queue', queue().map(c => c.id === id ? { ...c, state: st } : c));
  async function sync() {
    if (!get('key')) return; if (busy) { again = true; return; } busy = true; problem = ''; let fresh = false;
    try {
      for (const c of queue().filter(c => c.state === 'here').reverse()) { // oldest first
        const r = await call('changes/' + c.id + '.json', { method: 'PUT', body: JSON.stringify({ message: 'change', content: b64(JSON.stringify({ id: c.id, type: c.type, text: c.text, task: c.task, at: c.at, offline: c.offline, device })) }) });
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
  const isSab = d => D.dates.sabbaths.includes(d), hhmm = t => { const [h, m] = t.split(':').map(Number); return ((h + 11) % 12 + 1) + (m ? ':' + String(m).padStart(2, '0') : ''); };
  const evs = d => D.calendar.events.filter(e => e.d === d).filter(e => !isSab(d) || !e.t);

  /* ---- light or dark: his choice on this device, or follow the device ---- */
  const night = matchMedia('(prefers-color-scheme:dark)'), theme = () => { const p = get('theme', 'auto'), dark = p === 'dark' || (p === 'auto' && night.matches); document.documentElement.toggleAttribute('data-dark', dark); };
  theme(); night.addEventListener('change', theme);

  /* ---- tasks ---- */
  const S = Object.assign({ v: 'today', h: '0', n: 0, d: '', c: '@Phone', a: 'Family', l: 'write', o: '', i: 0, all: false }, get('view', {})); S.m = null; S.o = '';
  const hourMode = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };
  function tasks() { // the PC's copy, with anything still on its way from this device laid over it
    const last = {}; queue().filter(c => c.task && c.state !== 'pc' && (c.type === 'done' || c.type === 'undo')).reverse().forEach(c => last[c.task] = c);
    return D.tasks.map(t => t.kind === 'build' && t.done && ymd(new Date(t.doneAt)) !== ymd() ? { ...t, done: false } : t).map(t => last[t.id] && !(t.kind === 'build' && ymd(new Date(last[t.id].at)) !== ymd()) ? { ...t, done: last[t.id].type === 'done', doneAt: last[t.id].at } : t);
  }
  const heavy = (a, b) => (b.score ?? -1) - (a.score ?? -1), can = t => t.score != null && !t.waits && !t.done && t.ctx !== '@Sabbath';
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
  const linked = s => esc(s).replace(/\(?\b(\d{3})\)?[-. ](\d{3})-(\d{4})\b/g, (m, a, b, c) => `<a href="tel:+1${a}${b}${c}">${m}</a>`);
  const row = t => `<div class="task ${t.done ? 'done' : ''}"><button class="tick" data-a="tick" data-x="${t.id}" aria-pressed="${!!t.done}" aria-label="${t.done ? 'Uncheck' : 'Check off'}: ${esc(t.title)}"><i>${t.done ? '\u2713' : ''}</i></button><button class="body" data-a="open" data-x="${t.id}" aria-expanded="${S.o === t.id}"><b>${esc(t.title)}</b><small>${t.why ? `<span class="why">${esc(t.why)}</span> ` : ''}${t.waits ? 'Waits on ' + esc(t.waits) + '. ' : ''}${esc(t.project ? t.project + ', ' : '')}${esc(t.area)}</small></button>${t.score != null ? `<button class="sc" data-a="open" data-x="${t.id}" aria-label="Score ${t.score}">${t.score}</button>` : '<span></span>'}${S.o === t.id ? more(t) : ''}</div>`;
  const more = t => `<div class="more">${t.score != null ? `<div class="parts"><span>Importance, borrowed from ${esc(t.from)}</span><b>${t.imp} of 40</b><span>What waits on it</span><b>${t.path} of 30</b><span>Time${t.deadline ? ', due ' + md(t.deadline) : ''}</span><b>${t.time} of 30</b><span>${t.box}: ${BOX[t.box[0]]}, ${BOX[t.box[1]]}</span></div>` : ''}${t.notes ? `<p class="notes">${linked(t.notes)}</p>` : ''}<textarea id="tn" aria-label="Tell Claude about this task" placeholder="Tell Claude about this: what happened, wrong score, not needed"></textarea><button class="btn alt" data-a="note" data-x="${t.id}">Save note</button></div>`;
  const list = a => a.map(row).join('');
  const evRow = e => `<div class="hr"><span>${e.t ? hhmm(e.t) + (e.e ? ' to ' + hhmm(e.e) : '') : 'All day'}</span><div><b>${esc(e.title)}</b>${e.where ? `<br><span class="soft">${esc(e.where)}</span>` : ''}</div></div>`;
  const evList = d => evs(d).map(evRow).join('') || '<p>Nothing on the calendar.</p>';
  const calNote = () => D.calendar.live ? '' : `<p class="soft">Calendar copied ${stamp(D.calendar.asOf)}. Later changes aren't here yet.</p>`;
  const stamp = t => new Date(t).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const NUM = ['Nothing', 'One', 'Two', 'Three'], finished = t3 => t3.length > 0 && t3.every(t => t.done);
  const today3 = (t3, d) => { const c = t3.filter(t => t.kind !== 'build'), b = t3.filter(t => t.kind === 'build'), n = t3.filter(t => t.done).length; return `<h2>Clear the deck</h2>${list(c) || '<p>Nothing pressing.</p>'}${b.length ? `<h2>Build</h2>${list(b)}` : ''}${n && !finished(t3) ? `<p><b>${NUM[n]} of ${NUM[t3.length].toLowerCase()} done.</b> Keep going.</p>` : ''}<button class="lnk soft" data-a="job">${onJob(d) ? 'Not on a job today: show all three' : 'On a job today? Show one of each'}</button>`; };
  function extra(all, t3, d) { // the three are done: say so, then offer the best next thing from each list
    if (!finished(t3)) return ''; const n = all.filter(t => t.done && ymd(new Date(t.doneAt)) === d).length, over = n - t3.length, open = all.filter(can).filter(t => !t3.includes(t)).sort(heavy);
    return `<div class="big"><span class="hand">${over > 0 ? over + ' past what today asked for.' : 'What mattered today is done.'}</span><p>${over > 0 ? n + ' done today. Every one of these is a thing you won\'t carry tomorrow.' : 'You could stop here with a clear conscience. If you have more in you, everything now is ground gained.'}</p></div><h2>Got more in you?</h2><p class="soft">The heaviest one from each list. Pick what fits where you are.</p>${['@Phone', '@Computer', '@Errands', '@Home', '@Claude'].map(c => { const l = open.filter(t => t.ctx === c); return l.length ? `<div class="more1"><button class="lnk" data-a="ctx" data-x="${c}">${c}, ${l.length} open</button>${row(l[0])}</div>` : ''; }).join('')}`;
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
    return [...way, ...on.map(n => ({ ...n, s: n.filed ? 'Filed: ' + n.filed : 'On your PC, waiting for a Claude session to file it' }))];
  }
  function logs() { // the PC's days, plus anything on this device the PC hasn't sent back yet
    const m = {}, at = d => m[d] ??= { d, text: '', talk: '', done: [] }; (D.days || []).forEach(x => m[x.d] = { ...x, done: [] });
    queue().filter(c => c.type === 'log' && c.state !== 'pc').reverse().forEach(c => { const x = at(ymd(new Date(c.at))); x.text += (x.text ? '\n\n' : '') + '**' + stamp(c.at) + '**\n\n' + c.text; });
    const now = {}; tasks().filter(t => t.done).forEach(t => (now[ymd(new Date(t.doneAt))] ??= []).push(t.title)); const undone = tasks().filter(t => !t.done && t.kind !== 'build').map(t => t.title), notNow = tasks().filter(t => !t.done && t.kind === 'build').map(t => t.title);
    (D.days || []).forEach(x => m[x.d].done = x.done.filter(t => !undone.includes(t) && !(x.d === ymd() && notNow.includes(t)))); for (const d in now) { const x = at(d); x.done = [...new Set([...x.done, ...now[d]])]; }
    return Object.values(m).filter(x => x.text || x.talk || x.done.length).sort((a, b) => b.d.localeCompare(a.d));
  }
  const briefed = d => { const b = D.brief; if (!b) return ''; const day = ymd(new Date(b.at)); return `<h2>Morning brief</h2><p class="${day === d ? 'soft' : 'warn'}">${day === d ? 'From ' + stamp(b.at) + '. Drafts in it haven\'t been sent.' : 'Today\'s isn\'t here yet. This one is from ' + stamp(b.at) + '.'}</p>${reader(b.text)}`; };
  const verse = s => s.quote ? `<div class="verse"><p class="hand">${esc(s.quote.t)}</p><p class="soft">Memory verse, ${esc(s.quote.ref)}</p></div>` : `<p><b>Memory verse:</b> ${esc(s.verse || 'not chosen yet')}</p>`;
  const V = {
    today() {
      const d = ymd(), all = tasks(), t3 = three(all, d), m = S.m || hourMode(), n = lunar(d), s = D.statements;
      const head = `<div class="head"><h1>${n ? ord(n) + ' day' : wd(d)}</h1><span class="tools"><span class="soft">${wd(d)} ${md(d)}</span>${isSab(d) ? '' : `<button class="lnk" data-a="mode" data-x="reset" aria-pressed="${m === 'reset'}">Lost track?</button>`}<button class="gear" data-a="set" aria-label="Settings">\u2699</button></span></div>${status()}`;
      if (isSab(d)) return head + `<p class="motto hand">Sabbath rest.</p>${verse(s)}<h2>If you want it</h2>${list(all.filter(t => t.ctx === '@Sabbath' && !t.done)) || '<p>Nothing.</p>'}<p class="soft">The rest of the list is still under Lists. It keeps.</p>`;
      const seg = `<div class="seg">${[['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Tonight']].map(([k, l]) => `<button data-a="mode" data-x="${k}" aria-pressed="${m === k}">${l}</button>`).join('')}</div>`;
      if (m === 'morning') return head + seg + `<p class="motto hand">${esc(s.motto)}</p>${verse(s)}<button class="lnk" data-a="st">All my statements</button><h2>Before the list</h2><ul>${D.rhythms.map(r => `<li>${esc(r)}</li>`).join('')}</ul>${today3(t3, d)}${extra(all, t3, d)}<h2>The day</h2>${evList(d)}${calNote()}${briefed(d)}`;
      if (m === 'afternoon') {
        const now = new Date().toTimeString().slice(0, 5), left = evs(d).filter(e => e.t && (e.e || e.t) > now), did = all.filter(t => t.done && ymd(new Date(t.doneAt)) === d), wait = t3.filter(t => !t.done);
        return head + seg + (finished(t3) ? extra(all, t3, d) : `<h2>Still to do</h2>${list(wait) || '<p>Nothing set for today.</p>'}`) + `<h2>Rest of the day</h2>${left.map(evRow).join('') || '<p>Nothing left on the calendar.</p>'}${calNote()}<h2>Done so far</h2>${did.length ? `<ul>${did.map(t => `<li>${esc(t.title)}</li>`).join('')}</ul>` : '<p>Nothing checked off yet. One is enough to turn the day.</p>'}${wide.matches && S.v === 'log' ? '' : `<h2>How is it going?</h2>${box()}`}`;
      }
      if (m === 'reset') {
        const q = [...t3.filter(t => !t.done), ...all.filter(can).filter(t => !t3.includes(t)).sort(heavy)], t = q[S.i % (q.length || 1)], now = new Date().toTimeString().slice(0, 5), left = evs(d).filter(e => e.t && (e.e || e.t) > now);
        if (finished(t3)) return head + seg + extra(all, t3, d) + `<h2>Still on the calendar today</h2>${left.map(evRow).join('') || '<p>Nothing.</p>'}`;
        return head + seg + (t ? `<div class="big"><span class="soft">${t.kind === 'build' ? 'Build with this one' : 'Do this one thing'}</span><span class="hand">${esc(t.title)}</span>${t.why ? `<p>${esc(t.why)}</p>` : ''}<p class="soft">${t.ctx}. ${esc(t.project || t.area)}</p>${/\d{3}-\d{4}/.test(t.notes || '') ? `<p class="notes">${linked((t.notes.match(/[^\n.]*\d{3}[-. )]+\d{3}-\d{4}[^\n.]*/) || [''])[0])}</p>` : ''}<div class="btns"><button data-a="tick" data-x="${t.id}">Done</button><button class="alt" data-a="next">Can't right now</button></div></div>` : '<p>The list is clear.</p>') +
          `<h2>Where am I?</h2><p class="soft">See only what you can do from there.</p><div class="btns">${['@Phone', '@Computer', '@Errands', '@Home'].map(c => `<button class="alt" data-a="ctx" data-x="${c}">${c}</button>`).join('')}</div>${talk('open', 'Ask Claude')}<h2>Still on the calendar today</h2>${left.map(evRow).join('') || '<p>Nothing.</p>'}<h2>Affirmation</h2><p class="motto hand">${esc((s.affirmation.match(/[^.]+\./g) || []).slice(1, 3).join(''))}</p>`;
      }
      const tm = plus(d, 1), next = all.filter(can).sort(heavy)[0], did = all.filter(t => t.done && ymd(new Date(t.doneAt)) === d);
      return head + seg + `<h2>Tomorrow, ${lunar(tm) ? ord(lunar(tm)) + ' day, ' : ''}${wd(tm)} ${md(tm)}</h2>${isSab(tm) ? '<p>Sabbath. Nothing to start.</p>' : evList(tm) + calNote() + (next ? `<h2>Start with</h2>${row(next)}` : '')}<h2>Done today</h2>${finished(t3) ? '<p><b>What mattered got done. Rest easy.</b></p>' : ''}${list(did) || '<p>Nothing checked off yet. What\'s unfinished carries over by itself.</p>'}${wide.matches && S.v === 'log' ? '' : `<h2>Say how it went</h2><p class="soft">Type it or use the keyboard mic. It goes in your daily log.</p>${box()}${talk('log', 'Talk it through with Claude instead')}`}<h2>As I am going to bed</h2><p class="motto hand">${esc((s.resolutions[11] || '').replace(/^Resolved,?\s*/, ''))}</p><p class="soft">Nothing to fill in, and nothing is saved.</p>`;
    },
    month(seg) { // his month: New Moon day, then four weeks that each end on the Sabbath
      const d = ymd(), M = D.dates.moons, i = M.findLastIndex(x => x <= d), k = i + (S.n ? 1 : 0), a = M[k]; if (!a) return seg + '<p>The next New Moon isn\'t in ICM yet.</p>';
      const n = M[k + 1] ? gap(a, M[k + 1]) : 29, all = tasks(), many = {}; D.calendar.events.forEach(e => many[e.title] = (many[e.title] || 0) + 1); // a block that's there every workday isn't news
      const has = x => [...evs(x).filter(e => many[e.title] < 9 && e.title !== 'Sabbath').map(e => ({ t: (e.t ? hhmm(e.t) + ' ' : '') + e.title })), ...all.filter(t => t.deadline === x && !t.done).map(t => ({ t: 'Due: ' + t.title })), ...(D.year || []).filter(y => y.d === x).map(y => ({ t: y.what }))];
      const cell = q => { const x = plus(a, q - 1), h = has(x); return `<button class="cell ${isSab(x) ? 'sab' : ''} ${x === d ? 'now' : x < d ? 'past' : ''}" data-a="day" data-x="${x}" aria-pressed="${S.d === x}" aria-label="${ord(q)} day, ${wd(x)} ${md(x)}${h.length ? ', ' + h.length + ' things' : ''}"><span class="hand">${q}</span><small>${md(x)}</small><i>${'\u2022'.repeat(Math.min(3, h.length))}</i></button>`; };
      const pick = S.d && S.d >= a && S.d < plus(a, n) ? S.d : d >= a ? d : a, ph = has(pick); let g = ''; for (let q = 2; q <= n; q++) g += cell(q);
      const next = [...Array(n)].map((_, q) => plus(a, q)).filter(x => x >= d && x !== pick && has(x).length);
      return `${seg}<div class="seg">${[[0, 'This month'], [1, 'Next month']].map(([v, l]) => `<button data-a="mo" data-x="${v}" aria-pressed="${!!S.n === !!v}">${l}</button>`).join('')}</div><p class="soft">${md(a)} to ${md(plus(a, n - 1))}. The top row is the New Moon day. Each week ends on the Sabbath.</p><div class="grid"><div class="new">${cell(1)}</div>${g}</div>
        <h2>${ord(gap(a, pick) + 1)} day, ${wd(pick)} ${md(pick)}</h2>${isSab(pick) ? '<p><b>Sabbath</b></p>' : ''}${ph.map(h => `<p>${esc(h.t)}</p>`).join('') || (isSab(pick) ? '' : '<p>Nothing special.</p>')}${next.length ? '<h2>Coming up</h2>' + next.map(x => `<div class="day"><div><span class="hand">${ord(gap(a, x) + 1)}</span><br><span class="soft">${wd(x)} ${md(x)}</span></div><div>${has(x).map(h => esc(h.t)).join('<br>')}</div></div>`).join('') : ''}${calNote()}${M[k + 1] ? '' : '<p class="soft">Sabbaths past this month aren\'t set yet. They wait on the New Moon.</p>'}`;
    },
    year(seg) {
      const d = ymd(), big = [...(D.year || []), ...tasks().filter(t => t.deadline && !t.done).map(t => ({ d: t.deadline, area: t.area, what: t.title })), ...D.dates.moons.map(m => ({ d: m, area: '', what: 'New Moon' }))].filter(y => (y.d + '-31').slice(0, 10) >= d).sort((a, b) => a.d.localeCompare(b.d)); let mo = '';
      const list = big.map(y => { const k = y.d.slice(0, 7), h = k !== mo ? `<h2>${at((mo = k) + '-15').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2>` : ''; return h + `<div class="hr"><span>${y.d.length > 7 ? wd(y.d) + ' ' + md(y.d) : 'Sometime'}</span><div>${esc(y.what)}${y.area ? ` <span class="soft">${esc(y.area)}</span>` : ''}</div></div>`; }).join('');
      return `${seg}<p class="motto hand">${esc(D.statements.motto)}</p><h2>What I'm building</h2><p class="soft">Your goals, and what's moving under each one.</p>${D.areas.map(A => `<details><summary class="hand">${esc(A.name)}</summary>${A.goals.map(g => `<p><b>${esc(g.name)}</b>${g.group ? ` <span class="soft">${esc(g.group)}</span>` : ''}<br><span class="soft">${g.projects.filter(p => !p.hold).map(p => esc(p.name)).join('; ') || (g.people ? 'People, not projects' : 'Nothing active')}</span></p>`).join('')}</details>`).join('')}<h1 class="grp">Big dates</h1>${list || '<p>None recorded.</p>'}<p class="soft">Only dates written down in ICM. Tell Claude about any that are missing.</p>`;
    },
    ahead() {
      const seg = `<div class="seg">${[['0', 'Week'], ['1', 'Next'], ['month', 'Month'], ['year', 'Year']].map(([k, l]) => `<button data-a="wk" data-x="${k}" aria-pressed="${S.h === k}">${l}</button>`).join('')}</div>`;
      if (S.h === 'month') return '<h1>Month</h1>' + V.month(seg); if (S.h === 'year') return '<h1>Year</h1>' + V.year(seg);
      const d = ymd(), sb = D.dates.sabbaths; let end = sb.find(x => x >= d), start = sb.filter(x => x < d).pop(); start = start ? plus(start, 1) : d; if (!end) end = plus(d, 6);
      if (S.h === '1') { start = plus(end, 1); end = sb.find(x => x >= start) || plus(start, 6); } const all = tasks(); let b = '';
      for (let x = start; x <= end; x = plus(x, 1)) { const e = evs(x), due = all.filter(t => t.deadline === x && !t.done), n = lunar(x); b += `<div class="day ${isSab(x) ? 'sab' : x === d ? 'today' : x < d ? 'past' : ''}"><div><span class="hand">${n ? ord(n) : wd(x)}</span><br><span class="soft">${wd(x)} ${md(x)}</span></div><div>${e.map(v => (v.t ? hhmm(v.t) + ' ' : '') + `<b>${esc(v.title)}</b>`).join('<br>')}${due.map(t => `<br><span class="soft">Due: ${esc(t.title)}</span>`).join('')}</div></div>`; }
      return `<h1>${S.h === '1' ? 'Next week' : 'This week'}</h1>${seg}${b}${calNote()}<h2>Is it covered?</h2><p class="soft">A need that isn't covered pushes its tasks up. Once it's covered, they drop back.</p>${D.needs.map(r => `<details><summary>${esc(r.name)}: ${r.covered ? 'covered' : 'not covered'}</summary><p>${esc(r.now)}</p><p class="soft">Covered when: ${esc(r.when)}</p></details>`).join('')}`;
    },
    log() {
      const d = ymd(), m = S.l, seg = `<div class="seg">${[['write', 'Today'], ['past', 'Past days'], ['week', 'Week'], ['notes', 'Notes']].map(([k, l]) => `<button data-a="lg" data-x="${k}" aria-pressed="${m === k}">${l}</button>`).join('')}</div>`, H = '<h1>Daily log</h1>' + seg, L = logs();
      if (m === 'past') { const p = L.filter(x => x.d !== d); return H + (p.map(x => `<details><summary class="hand">${lunar(x.d) ? ord(lunar(x.d)) + ' day, ' : ''}${wd(x.d)} ${md(x.d)}</summary>${entry(x)}</details>`).join('') || '<p>No past days yet. This log starts today, and each day you write or talk will be kept here.</p>'); }
      if (m === 'week') {
        const sb = D.dates.sabbaths, end = sb.find(x => x >= d), last = sb.filter(x => x < d).pop(), from = last ? plus(last, 1) : plus(d, -6), w = L.filter(x => x.d >= from && x.d <= d), did = w.flatMap(x => x.done);
        return H + `<p class="soft">Since the last Sabbath.${end ? ' Review day is ' + wd(plus(end, 1)) + ' ' + md(plus(end, 1)) + '.' : ''}</p>${talk('week', 'Talk through the week with Claude')}<h2>Got done</h2>${did.length ? `<ul>${did.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p>Nothing checked off in the app yet.</p>'}<h2>How the days went</h2>${w.filter(x => x.text || x.talk).map(x => `<h2>${wd(x.d)} ${md(x.d)}</h2>${entry({ ...x, done: [] })}`).join('') || '<p>Nothing written yet.</p>'}<h2>Still not covered</h2><p>${D.needs.filter(n => !n.covered).map(n => esc(n.name)).join(', ') || 'Everything is covered.'}</p><h2>Past weekly reviews</h2>${(D.reviews || []).map(r => `<details><summary class="hand">${wd(r.d)} ${md(r.d)}</summary><div class="in">${reader(r.text)}</div></details>`).join('') || '<p>None yet.</p>'}`;
      }
      if (m === 'notes') return H + `<p class="soft">Everything you've added, and where it went.</p>${notes().map(n => `<div class="hr one"><div><b>${esc(n.text)}</b><br><span class="${n.filed ? '' : 'soft'}">${esc(n.s)}</span> <span class="soft">${esc(n.when)}</span></div></div>`).join('') || '<p>Nothing yet. Use + Add.</p>'}`;
      const t = L.find(x => x.d === d); return H + `<h2>How is today going?</h2><p class="soft">Type it or use the keyboard mic. Add to it as often as you like.</p>${box()}${talk('log', 'Talk it through with Claude instead')}<h2>Today so far</h2>${t ? entry(t) : '<p>Nothing yet.</p>'}`;
    },
    lists() {
      const all = tasks().filter(t => !t.done), C = ['@Phone', '@Computer', '@Errands', '@Home', '@Claude', '@Sabbath', '@Waiting'], inC = c => c === '@Waiting' ? all.filter(t => t.waits || t.ctx === c) : all.filter(t => t.ctx === c && !t.waits);
      const l = inC(S.c), people = l.filter(t => t.kind === 'person'), build = l.filter(t => t.kind === 'build'), w = l.filter(t => t.kind !== 'person' && t.kind !== 'build').sort(heavy), n = 10;
      return `<h1>${S.c === '@Waiting' ? 'Waiting' : 'Next actions: ' + S.c}</h1><div class="chips">${C.map(c => `<button data-a="ctx" data-x="${c}" aria-pressed="${S.c === c}">${c} ${inC(c).length}</button>`).join('')}</div><p class="soft">Heaviest first. Tap one for details. The points are Claude's guesses; if one is wrong, say so in its note.</p>${list(S.all ? w : w.slice(0, n)) || '<p>Nothing here.</p>'}${w.length > n && !S.all ? `<button class="lnk" data-a="all">Show the other ${w.length - n}</button>` : ''}${build.length ? '<h2>Comes back every week</h2>' + list(build) : ''}${people.length ? '<h2>People</h2>' + list(people) : ''}`;
    },
    charter() {
      const tabs = `<div class="tabs">${['Statements', ...D.areas.map(a => a.name), 'Settings'].map(a => `<button data-a="area" data-x="${a}" aria-pressed="${S.a === a}">${a}</button>`).join('')}</div>`, wrap = (h, b) => `<h1>${h}</h1><div class="binder"><div>${b}</div>${tabs}</div>`, s = D.statements;
      if (S.a === 'Settings') return wrap('Settings', `<h2>Light or dark</h2><div class="seg">${[['auto', 'Same as device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button data-a="theme" data-x="${k}" aria-pressed="${get('theme', 'auto') === k}">${l}</button>`).join('')}</div><h2>About</h2><p>Version ${esc(VERSION)}. The app updates itself.</p><p>Your PC last updated this ${stamp(D.generated)}.</p><p>${D.calendar.live ? 'Calendar is live.' : 'Calendar is a saved copy from ' + stamp(D.calendar.asOf) + '.'}</p><div class="btns"><button data-a="now">Check now</button><button class="alt" data-a="forget">Remove the key and data from this device</button></div>`);
      if (S.a === 'Statements') return wrap('Statements', `<h2>Memory verse</h2>${verse(s)}${(s.passage || []).length > 1 ? `<details><summary>The whole passage</summary>${s.passage.map(l => `<p><b>${l.n}</b> ${esc(l.t)}</p>`).join('')}</details>` : ''}<h2>Motto</h2><p class="motto hand">${esc(s.motto)}</p><h2>Declaration of Resolve</h2><p>${esc(s.declaration)}</p><h2>Affirmation of Commitment</h2><p>${esc(s.affirmation)}</p><h2>Resolutions</h2><p>${esc(s.intro)}</p><ol>${s.resolutions.map(x => `<li>${esc(x)}</li>`).join('')}</ol>`);
      const A = D.areas.find(a => a.name === S.a) || D.areas[0], t = tasks().filter(t => t.area === A.name && !t.done).sort(heavy); let g0 = '';
      return wrap(esc(A.name), (A.fresh ? '' : '<p class="soft">This page hasn\'t been cleaned up yet, so some next steps may be old.</p>') + A.goals.map(g => { const h = g.group && g.group !== g0 ? `<h1 class="grp">${esc(g0 = g.group)}</h1>` : ''; return h + `<h2>${esc(g.name)}</h2>${g.line ? `<p>${esc(g.line)}</p>` : ''}${(g.people || []).map(p => `<details><summary class="hand">${esc(p.name)}</summary>${p.now ? `<p><b>Now:</b> ${esc(p.now)}</p>` : ''}${p.home ? `<p><b>At home:</b> ${esc(p.home)}</p>` : ''}<p class="soft">${p.notes ? esc(p.notes) : 'No notes yet. Add one with + Add.'}</p></details>`).join('')}${g.projects.map(p => `<details><summary>${esc(p.name)}${p.hold ? ' <span class="soft">(waiting)</span>' : ''}</summary><p>${p.next ? 'Next: ' + linked(p.next) : 'No next action written.'}</p></details>`).join('') || '<p class="soft">No active project.</p>'}`; }).join('') + `<h2>Tasks here</h2>${t.length ? `<details><summary>${t.length} open</summary>${list(t)}</details>` : '<p>None.</p>'}`);
    }
  };
  const setup = () => `<h1>Command Center</h1><h2>Connect this device</h2><p>Paste the key you made for this device. It stays on this device and is only sent to GitHub.</p><label for="key">Key</label><input id="key" type="password" autocomplete="off" autocapitalize="none" spellcheck="false"><button class="btn" data-a="connect">Connect</button><p id="km" class="warn" role="alert"></p>`;

  /* ---- drawing ---- */
  const wide = matchMedia('(min-width:900px)'), typing = () => /TEXTAREA|INPUT/.test((document.activeElement || {}).tagName || '') || !!($('#tn') && $('#tn').value);
  function draw(top) {
    const side = ($('.tabs') || {}).scrollTop || 0, keep = $('#tn') && $('#tn').value, foc = (document.activeElement || {}).id, open = [...document.querySelectorAll('#right details')].map(x => x.open);
    if (!get('key') || !D) { $('#nav').hidden = true; $('#left').innerHTML = ''; $('#right').innerHTML = !get('key') ? (foc === 'key' ? $('#right').innerHTML : setup()) : `<h1>Command Center</h1><p>${esc(problem === 'offline' ? 'No signal yet. This needs signal the first time.' : problem || 'Loading your list. If your PC was just set up, give it 2 minutes.')}</p><button class="btn alt" data-a="forget">Use a different key</button>`; return; }
    $('#nav').hidden = false; const v = wide.matches && S.v === 'today' ? 'ahead' : S.v;
    $('#left').innerHTML = wide.matches ? V.today() : ''; $('#right').innerHTML = v === 'today' || wide.matches ? V[v]() : V[v]().replace('</h1>', m => m + status()); // every screen says when its copy is old
    if ($('.tabs')) $('.tabs').scrollTop = side; // keep the side tabs where he left them
    if (top) $('#right').scrollTop = 0; else document.querySelectorAll('#right details').forEach((x, i) => { x.open = !!open[i]; });
    if (keep && $('#tn')) $('#tn').value = keep; if ((foc === 'tn' || foc === 'dl') && $('#' + foc)) { const e = $('#' + foc); e.focus({ preventScroll: true }); e.setSelectionRange(e.value.length, e.value.length); }
    $('#nav').innerHTML = [['today', 'Today'], ['ahead', 'Ahead'], ['lists', 'Lists'], ['add', '+ Add'], ['log', 'Log'], ['charter', 'Charter']].map(([k, l]) => k === 'add' ? `<button class="add" data-a="add">${l}</button>` : `<button data-a="go" data-x="${k}" aria-pressed="${v === k}">${l}</button>`).join('');
    put('view', { v: S.v, c: S.c, a: S.a, l: S.l });
  }
  const say = (t, f) => { undo = f; $('#msg').innerHTML = `<span>${esc(t)}</span>${f ? '<button data-a="undo">Undo</button>' : ''}`; $('#msg').classList.add('on'); clearTimeout(tm); tm = setTimeout(() => $('#msg').classList.remove('on'), 5000); };
  const drop = id => { put('queue', queue().filter(c => c.id !== id || c.state !== 'here')); };
  async function connect() {
    const k = $('#key').value.trim(); if (!k) return; $('#km').textContent = 'Checking.'; put('key', k); await sync();
    if (problem) { localStorage.removeItem(P + 'key'); const m = problem === 'offline' ? 'No signal. Try again when you have some.' : problem; problem = ''; document.activeElement.blur(); draw(); $('#km').textContent = m; } else { document.activeElement.blur(); draw(1); }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const { a, x } = b.dataset;
    if (a === 'go') { S.v = x; S.all = false; S.o = ''; draw(1); }
    else if (a === 'mode') { S.m = x; S.i = 0; S.o = ''; draw(1); }
    else if (a === 'lg') { S.l = x; draw(1); }
    else if (a === 'wk') { S.h = x; S.n = 0; S.d = ''; draw(1); }
    else if (a === 'mo') { S.n = +x; S.d = ''; draw(); }
    else if (a === 'day') { S.d = x; draw(); }
    else if (a === 'theme') { put('theme', x); theme(); draw(); }
    else if (a === 'set') { S.a = 'Settings'; S.v = 'charter'; draw(1); }
    else if (a === 'job') { put('job', onJob(ymd()) ? '' : ymd()); draw(); }
    else if (a === 'ctx') { S.c = x; S.v = 'lists'; S.all = false; S.o = ''; draw(1); }
    else if (a === 'area') { S.a = x; S.o = ''; draw(1); }
    else if (a === 'st') { S.a = 'Statements'; S.v = 'charter'; draw(1); }
    else if (a === 'all') { S.all = true; draw(); }
    else if (a === 'next') { S.i++; draw(); }
    else if (a === 'open') { if ($('#tn')) $('#tn').value = ''; S.o = S.o === x ? '' : x; draw(); }
    else if (a === 'tick') { const t = tasks().find(t => t.id === x); if (!t) return; record(t.done ? 'undo' : 'done', t.title, x); if (!t.done) say('Done', () => record('undo', t.title, x)); }
    else if (a === 'note') { const v = $('#tn').value.trim(); if (!v) return; $('#tn').value = ''; S.o = ''; record('note', v, x); say('Saved for Claude'); }
    else if (a === 'log') { const v = $('#dl').value.trim(); if (!v) return; put('dl', ''); $('#dl').value = ''; $('#dl').blur(); record('log', v); say('Saved to today\'s log'); }
    else if (a === 'add') { $('#capt').value = get('draft', ''); $('#cap').showModal(); $('#capt').focus(); }
    else if (a === 'close') $('#cap').close();
    else if (a === 'save') { const v = $('#capt').value.trim(); if (!v) return; put('draft', ''); $('#capt').value = ''; $('#cap').close(); const id = record('capture', v); say(navigator.onLine ? 'Saved' : 'Saved. Sends when there\'s signal', navigator.onLine ? null : () => { drop(id); draw(); }); }
    else if (a === 'undo') { if (undo) undo(); $('#msg').classList.remove('on'); }
    else if (a === 'now') { say('Checking'); sync(); }
    else if (a === 'connect') connect();
    else if (a === 'forget') { const w = queue().some(c => c.state === 'here'); if (confirm(w ? 'Some items haven\'t been sent yet and would be lost. Remove the key and data from this device anyway?' : 'Remove the key and data from this device?')) { Object.keys(localStorage).filter(k => k.startsWith(P)).forEach(k => localStorage.removeItem(k)); put('device', device); D = null; problem = ''; draw(); } }
  });
  document.addEventListener('input', e => { if (e.target.id === 'capt') put('draft', e.target.value); if (e.target.id === 'dl') put('dl', e.target.value); });
  wide.addEventListener('change', () => draw()); addEventListener('online', sync); addEventListener('offline', () => draw());
  let seen = ymd(); document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (seen !== ymd()) { seen = ymd(); S.m = null; S.i = 0; } if (!typing()) draw(); sync(); if (reg) reg.update().catch(() => {}); });
  setInterval(() => { if (!document.hidden) sync(); }, 45000);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    let had = !!navigator.serviceWorker.controller, once = false, want = false; const go = () => { if (want && !once && !typing()) { once = true; location.reload(); } };
    navigator.serviceWorker.register('sw.js').then(r => { reg = r; return r.update(); }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { want = true; go(); } had = true; }); setInterval(go, 3000); // never reload while he's typing
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  draw(1); sync();
})();

/* What each kind of change does. The phone runs this to show a change at once; the PC runs the same code to keep it for good.
   store: { tasks, projects, habits, inboxes, clock: { running, days } }. Returns true when the change was understood. */
(function (root) {
  const CTX = ['@Phone', '@Computer', '@Errands', '@Home', '@Claude', '@Sabbath', '@Waiting'], DATE = /^\d{4}-\d\d-\d\d$/, own = { Personal: 'P', Family: 'F', Business: 'C', Finance: 'F', Property: 'F', Relationships: 'F', Ministry: 'N' };
  const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/<!--|-->/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, n || 200);
  const text = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/<!--|-->/g, ' ').trim().slice(0, n || 6000);
  const hash = s => { let x = 5381; for (const c of String(s || '')) x = (x * 33 ^ c.charCodeAt(0)) >>> 0; return x; }; // tells whether the PC's words changed since the phone last saw them
  const url = u => { u = str(u, 500); if (u && !/^[a-z]+:/i.test(u)) u = 'https://' + u; return /^https?:\/\/[^\s"<>]+\.[^\s"<>]+$/i.test(u) ? u : ''; }, again = t => t.kind === 'build' || !!t.every;
  const flip = (l, k, on, v) => { const s = (l || []).filter(x => x !== k); if (on) s.push(v || k); return s.slice(-400); };
  function apply(s, c, dayOf) {
    const d = c.data && typeof c.data === 'object' ? c.data : {}, t = c.task && s.tasks.find(x => x.id === c.task), day = dayOf(c.at), ms = Date.parse(c.at);
    const proj = n => s.projects.find(p => p.name === n), C = s.clock;
    const close = end => { const r = C.running; C.running = null; if (!r || end - r.start < 60000) return; const k = dayOf(new Date(r.start).toISOString()); (C.days[k] = C.days[k] || []).push({ ...r, end }); };
    const target = d => { if (d.kind === 'task') return s.tasks.find(x => x.id === d.id); if (d.kind === 'proj') return proj(d.id); if (d.kind !== 'goal' || !str(d.id)) return null; s.goals = s.goals || []; let g = s.goals.find(g => g.name === d.id); if (!g) s.goals.push(g = { name: str(d.id, 120) }); return g; };
    switch (c.type) {
      case 'done': if (!t) return false; if (again(t)) t.doneDays = flip(t.doneDays, day, true); else { t.status = 'done'; t.doneAt = c.at; } return true;
      case 'undo': if (!t) return false; if (again(t) && t.status !== 'dropped') t.doneDays = flip(t.doneDays, day, false); else { t.status = 'open'; delete t.doneAt; } return true;
      case 'new': {
        const title = str(d.title, 160); if (!title) return false; const p = proj(d.project), like = s.tasks.filter(x => p && x.project === p.name && x.borrows).sort((a, b) => b.share - a.share)[0] || {}, area = own[d.area] ? d.area : (p && p.area) || 'Personal';
        const n = { id: 'p-' + c.id, title, area, ctx: CTX.includes(d.ctx) ? d.ctx : '@Computer', status: 'open', borrows: like.borrows || own[area], share: like.share || 0.6, path: 10, time: 8, fresh: true };
        if (p) n.project = p.name; else if (d.goal) n.goal = str(d.goal, 100); if (like.need) { n.need = like.need; n.own = like.own; } if (DATE.test(d.deadline)) n.deadline = d.deadline; if (d.waits) n.waits = str(d.waits, 80); if (d.why) n.why = str(d.why, 160); if (d.notes) n.notes = str(d.notes, 1500);
        if (!s.tasks.some(x => x.id === n.id)) s.tasks.push(n); return true;
      }
      case 'edit': {
        if (!t) return false; if (d.drop) { t.status = 'dropped'; t.droppedAt = c.at; return true; }
        if (str(d.title)) t.title = str(d.title, 160); if (CTX.includes(d.ctx)) t.ctx = d.ctx;
        if ('waits' in d) { t.waits = str(d.waits, 80); if (!t.waits) delete t.waits; } if ('deadline' in d) { if (DATE.test(d.deadline)) t.deadline = d.deadline; else delete t.deadline; }
        if ('every' in d) { if ([1, 7, 14, 30].includes(+d.every)) t.every = +d.every; else delete t.every; } if ('sabbath' in d) { if (d.sabbath === 'yes' || d.sabbath === 'no') t.sabbath = d.sabbath; else delete t.sabbath; }
        if (d.project && proj(d.project)) { t.project = d.project; delete t.goal; if (proj(d.project).area) t.area = proj(d.project).area; } return true;
      }
      case 'step': { const x = t && (t.steps || []).find(x => x.t === d.t); if (!x) return false; if (d.done) x.done = day; else delete x.done; return true; }
      case 'stepnew': { const v = str(d.t, 140); if (!t || !v) return false; t.steps = t.steps || []; if (!t.steps.some(x => x.t === v)) t.steps.push({ t: v }); return true; }
      case 'mile': { const p = proj(d.project), x = p && (p.milestones || []).find(x => x.t === d.t); if (!x) return false; if (d.done) x.done = day; else delete x.done; return true; }
      case 'milenew': { const p = proj(d.project), v = str(d.t, 140); if (!p || !v) return false; p.milestones = p.milestones || []; if (!p.milestones.some(x => x.t === v)) p.milestones.push({ t: v }); return true; }
      case 'info': { // description and notes; if the PC's words changed meanwhile, both are kept
        const o = target(d); if (!o) return false; for (const k of ['about', 'notes']) if (k in d) { const v = text(d[k]), cur = o[k] || ''; o[k] = cur && cur !== v && hash(cur) !== d['was_' + k] ? cur + '\n\n' + v : v; if (!o[k]) delete o[k]; } return true;
      }
      case 'link': { const o = target(d), u = url(d.u); if (!o || !u) return false; o.links = (o.links || []).filter(l => l.u !== u); o.links.push({ t: str(d.t, 80) || u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60), u }); return true; }
      case 'unlink': { const o = target(d); if (!o) return false; o.links = (o.links || []).filter(l => l.u !== d.u); if (!o.links.length) delete o.links; return true; }
      case 'projset': { const p = proj(d.project); if (!p) return false; if (d.ongoing) p.ongoing = true; else delete p.ongoing; return true; }
      case 'habit': { const h = s.habits.find(h => h.id === d.id); if (!h || !DATE.test(d.day)) return false; h.days = flip(h.days, d.day, !!d.done); return true; }
      case 'habitnew': { const v = str(d.name, 80); if (!v) return false; if (!s.habits.some(h => h.id === 'h-' + c.id)) s.habits.push({ id: 'h-' + c.id, name: v, days: [] }); return true; }
      case 'habitoff': { const h = s.habits.find(h => h.id === d.id); if (!h) return false; h.off = !!d.off; return true; }
      case 'inbox': { const b = s.inboxes.find(b => b.id === d.id); if (!b) return false; if (d.done === false) { b.last = b.prev || ''; } else if (b.last !== day) { b.prev = b.last || ''; b.last = day; } return true; }
      case 'clock': { // starting one thing stops the last; no area means stop
        if (C.running && ms < C.running.start) return false; close(C.running && +d.end > C.running.start && +d.end < ms ? +d.end : ms); const a = str(d.area, 20); if (a) { C.running = { id: c.id, start: ms, area: a }; for (const k of ['job', 'phase', 'task', 'note']) if (str(d[k])) C.running[k] = str(d[k], 140); } return true;
      }
      case 'block': { const a = +d.start, b = +d.end; if (!(b > a) || b - a > 864e5 || !str(d.area)) return false; const k = dayOf(new Date(a).toISOString()), e = { id: c.id, start: a, end: b, area: str(d.area, 20) }; for (const f of ['job', 'phase', 'task', 'note']) if (str(d[f])) e[f] = str(d[f], 140); C.days[k] = (C.days[k] || []).filter(x => x.id !== c.id); C.days[k].push(e); return true; }
      case 'unblock': { if (!DATE.test(d.day) || !C.days[d.day]) return false; C.days[d.day] = C.days[d.day].filter(e => e.id !== d.id); return true; }
    }
    return false;
  }
  const TYPES = ['done', 'undo', 'new', 'edit', 'step', 'stepnew', 'mile', 'milenew', 'info', 'link', 'unlink', 'projset', 'habit', 'habitnew', 'habitoff', 'inbox', 'clock', 'block', 'unblock'];
  // When a goal last moved: the newest finished task, step, milestone or habit under it.
  function moved(goal, s, dayOf) {
    const names = goal.projects.map(p => p.name); let m = goal.moved || ''; const see = d => { if (d && d > m) m = d; };
    s.tasks.filter(t => names.includes(t.project) || (!t.project && t.goal === goal.name)).forEach(t => { if (t.status === 'done' || (t.done && t.doneAt)) see(dayOf(t.doneAt)); (t.doneDays || []).forEach(see); (t.steps || []).forEach(x => see(x.done)); });
    s.projects.filter(p => names.includes(p.name)).forEach(p => (p.milestones || []).forEach(x => see(x.done))); s.habits.filter(h => h.goal === goal.name).forEach(h => (h.days || []).forEach(see)); return m;
  }
  const api = { apply, moved, TYPES, CTX, str, hash, url, again }; if (typeof module !== 'undefined') module.exports = api; else root.CORE = api;
})(typeof self !== 'undefined' ? self : this);

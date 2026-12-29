/* Command Center phone test. Holds no names, tasks or keys: everything private loads on the device.
   The data repo is this page's own name plus "-data", on the same account. */
'use strict';
var VERSION = 'e8fa4cae';
(function () {
  var P = 'cc-test:'; // this address is shared with other pages, so every saved item carries this prefix
  var owner = location.hostname.split('.')[0];
  var repo = (location.pathname.split('/')[1] || 'command-center') + '-data';
  var API = 'https://api.github.com/repos/' + owner + '/' + repo + '/contents/';
  var $ = function (id) { return document.getElementById(id); };
  var get = function (k, d) { try { var v = localStorage.getItem(P + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  var put = function (k, v) { localStorage.setItem(P + k, JSON.stringify(v)); };
  var uid = function () { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); };
  var device = get('device'); if (!device) { device = uid(); put('device', device); }
  var busy = false, again = false, problem = '';

  function call(path, opt) {
    opt = opt || {};
    var stop = new AbortController(), t = setTimeout(function () { stop.abort(); }, 20000);
    return fetch(API + path, {
      method: opt.method || 'GET', body: opt.body, cache: 'no-store', signal: stop.signal,
      headers: { Authorization: 'Bearer ' + get('key', ''), Accept: opt.accept || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    }).finally(function () { clearTimeout(t); });
  }
  function b64(s) { var b = new TextEncoder().encode(s), o = ''; b.forEach(function (c) { o += String.fromCharCode(c); }); return btoa(o); }
  function explain(r) {
    if (r.status === 401) return 'GitHub says this key is wrong, expired or turned off.';
    if (r.status === 403) return 'GitHub refused. The key may not have "Contents: Read and write".';
    if (r.status === 404) return 'GitHub can\'t find the data with this key. Check that the key was given the ' + repo + ' repository.';
    return 'GitHub answered with error ' + r.status + '. It will try again.';
  }

  function record(type, text, task) {
    var q = get('queue', []);
    q.unshift({ id: uid(), type: type, text: text, task: task || null, at: new Date().toISOString(), offline: !navigator.onLine, state: 'here' });
    put('queue', q); draw(); sync();
  }
  function mark(id, state) { put('queue', get('queue', []).map(function (c) { if (c.id === id) c.state = state; return c; })); }

  async function sync() {
    if (!get('key')) return;
    if (busy) { again = true; return; }
    busy = true; problem = '';
    try {
      var wait = get('queue', []).filter(function (c) { return c.state === 'here'; }).reverse(); // oldest first
      for (var i = 0; i < wait.length; i++) {
        var c = wait[i];
        var body = { id: c.id, type: c.type, text: c.text, task: c.task, at: c.at, offline: c.offline, device: device };
        var r = await call('changes/' + c.id + '.json', { method: 'PUT', body: JSON.stringify({ message: 'change', content: b64(JSON.stringify(body)) }) });
        if (r.ok || r.status === 422) mark(c.id, 'sent'); // 422: it is already there from an earlier try
        else if (r.status === 409) { again = true; break; }
        else { problem = explain(r); break; }
      }
      if (!problem) {
        var s = await call('state.json', { accept: 'application/vnd.github.raw+json' });
        if (s.ok) {
          var st = await s.json(); put('state', st); put('checked', Date.now());
          put('queue', get('queue', []).map(function (c) { if ((st.received || []).indexOf(c.id) >= 0) c.state = 'pc'; return c; }).slice(0, 50));
        } else problem = explain(s);
      }
    } catch (e) { problem = 'offline'; }
    busy = false; draw();
    if (again) { again = false; setTimeout(sync, 1500); }
  }

  function ago(ms) {
    var m = Math.round((Date.now() - ms) / 60000);
    return m < 1 ? 'less than a minute ago' : m < 60 ? m + (m === 1 ? ' minute ago' : ' minutes ago') : new Date(ms).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function el(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }

  function draw() {
    var on = !!get('key'), st = get('state'), q = get('queue', []);
    $('setup').hidden = on; $('work').hidden = !on; $('forget').hidden = !on; $('now').hidden = !on;
    var waiting = q.filter(function (c) { return c.state === 'here'; }).length;
    $('net').textContent = problem && problem !== 'offline' ? problem
      : !navigator.onLine || problem === 'offline' ? 'No signal. Keep going, it sends later.' + (waiting ? ' ' + waiting + ' waiting.' : '')
      : on ? 'Online.' : 'Online. Not connected yet.';
    var box = $('tasks'); box.textContent = '';
    ((st && st.tasks) || []).forEach(function (t) {
      var last = q.filter(function (c) { return c.task === t.id && c.state !== 'pc'; })[0];
      var done = last ? last.type === 'done' : !!t.done;
      var b = el('button', null, 'task'); b.setAttribute('aria-pressed', done);
      b.append(el('i', done ? '\u2713' : ''), el('span', t.text));
      b.onclick = function () { record(done ? 'undo' : 'done', t.text, t.id); };
      box.append(b);
    });
    if (!box.children.length) box.append(el('p', st ? 'No task.' : 'Loading the task.'));
    var L = $('log'); L.textContent = '';
    var say = { here: 'On this device, waiting for signal', sent: 'Sent. Waiting for your PC', pc: 'Reached your PC' };
    var kind = { capture: '', done: 'Checked off: ', undo: 'Unchecked: ' };
    q.forEach(function (c) { var li = el('li'); li.append(el('b', kind[c.type] + c.text), el('small', say[c.state] + (c.offline ? '. Made with no signal' : ''))); L.append(li); });
    if (!q.length) L.append(el('li', 'Nothing yet.'));
    $('age').textContent = st ? 'Your PC last updated this ' + ago(Date.parse(st.generated)) + '.' : '';
  }

  $('save').onclick = async function () {
    var k = $('key').value.trim(); if (!k) return;
    put('key', k); $('key').value = ''; $('keymsg').textContent = 'Checking.';
    await sync();
    if (problem) { if (problem !== 'offline') localStorage.removeItem(P + 'key'); else localStorage.removeItem(P + 'key'); $('keymsg').textContent = problem === 'offline' ? 'No signal. Try again when you have some.' : problem; problem = ''; draw(); }
    else $('keymsg').textContent = '';
  };
  $('add').onclick = function () { var t = $('note').value.trim(); if (!t) return; $('note').value = ''; put('draft', ''); record('capture', t); };
  $('note').value = get('draft', ''); $('note').oninput = function () { put('draft', $('note').value); };
  $('now').onclick = sync;
  $('forget').onclick = function () { if (confirm('Remove the key from this device? Anything still waiting stays here until you connect again.')) { localStorage.removeItem(P + 'key'); draw(); } };

  addEventListener('online', sync); addEventListener('offline', draw);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { sync(); if (reg) reg.update().catch(function () {}); } });
  setInterval(function () { if (!document.hidden) sync(); }, 30000);

  var reg = null;
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    var had = !!navigator.serviceWorker.controller, once = false;
    navigator.serviceWorker.register('sw.js').then(function (r) { reg = r; return r.update(); }).catch(function () {});
    // a new version installed itself: show it now, the typed draft is already saved
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (had && !once) { once = true; location.reload(); } had = true; });
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  $('ver').textContent = 'Version ' + VERSION;
  draw(); sync();
})();

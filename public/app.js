'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => n >= 1000 ? (n/1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n);
const safe = u => /^https?:\/\//i.test(u || '') ? u : '#';
function row(p, i) {
  const nums = [p.github_stars ? '<span><b>' + fmt(p.github_stars) + '</b> GitHub stars</span>' : '',
    p.hn_points ? '<span><b>' + fmt(p.hn_points) + '</b> HN points</span>' : '',
    p.users ? '<span><b>' + fmt(p.users) + '</b> users</span>' : ''].filter(Boolean).join('<br>');
  const who = p.author ? 'by ' + (p.author_url ? '<a href="' + esc(safe(p.author_url)) + '" rel="noopener nofollow">' + esc(p.author) + '</a>' : esc(p.author)) : '';
  const disc = (p.discussed || []).map(d => '<a href="' + esc(safe(d.url)) + '" rel="noopener nofollow">' + esc(d.label) + '</a>').join(', ');
  const meta = [who, p.country ? esc(p.country) : '', disc ? 'discussed: ' + disc : ''].filter(Boolean).join(' &middot; ');
  return '<li><span class="n">' + (i + 1) + '</span><div><a class="name" href="' + esc(safe(p.url)) + '" rel="noopener nofollow">' + esc(p.name) + '</a>' +
    '<p class="desc">' + esc(p.description) + '</p><div class="meta">' + meta + '</div></div><div class="nums">' + nums + '</div></li>';
}
async function check(q, push) {
  q = q.trim(); if (!q) return;
  $('#q').value = q;
  const v = $('#verdict'); v.hidden = false; $('#roast').textContent = 'Checking who got there first...';
  if (push) history.replaceState(null, '', '?q=' + encodeURIComponent(q) + '#check');
  try {
    const r = await (await fetch('/api/search?q=' + encodeURIComponent(q))).json();
    $('#cnt').textContent = r.count;
    $('#cntlbl').textContent = r.count === 1 ? 'already exists' : 'already exist';
    $('#roast').textContent = r.roast; $('#nextTxt').textContent = r.next_step;
    $('#res').innerHTML = r.results.length ? '<ol class="list">' + r.results.map(row).join('') + '</ol>' : '';
  } catch { $('#roast').textContent = 'The catalog did not answer. Try again in a moment.'; }
}
$('#askForm').addEventListener('submit', e => { e.preventDefault(); check($('#q').value, true); });
document.querySelectorAll('.chips button').forEach(b => b.addEventListener('click', () => check(b.textContent, true)));
let all = [];
function renderCatalog(tag) {
  const list = tag ? all.filter(p => p.tags.includes(tag)) : all;
  $('#catalog').innerHTML = list.length ? '<ol class="list">' + list.map(row).join('') + '</ol>' : '<p class="empty">Nothing here yet.</p>';
  document.querySelectorAll('.filters button').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.tag || '') === (tag || ''))));
}
fetch('/api/projects').then(r => r.json()).then(d => {
  all = d.projects; $('#total').textContent = d.count;
  const counts = {}; all.forEach(p => p.tags.forEach(t => counts[t] = (counts[t] || 0) + 1));
  const tags = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  $('#filters').innerHTML = '<button type="button" data-tag="" aria-pressed="true">all ' + all.length + '</button>' +
    tags.map(t => '<button type="button" data-tag="' + esc(t) + '" aria-pressed="false">' + esc(t.replace(/-/g, ' ')) + ' ' + counts[t] + '</button>').join('');
  $('#filters').addEventListener('click', e => { const b = e.target.closest('button'); if (b) renderCatalog(b.dataset.tag); });
  renderCatalog('');
});
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch {}
  const ta = document.createElement('textarea'); ta.value = s; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok;
}
document.querySelectorAll('.copy, .install').forEach(b => b.addEventListener('click', async () => {
  const ok = await copyText(document.getElementById(b.dataset.for).textContent.trim());
  const t = b.textContent; b.textContent = ok ? 'Copied' : 'Copy failed, open the prompt below'; setTimeout(() => b.textContent = t, 2000);
  if (b.id === 'installBtn' && ok) $('#installMsg').textContent = 'Copied. Now paste it into your agent.';
}));
$('#t').value = Date.now();
$('#addForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('button'), m = $('#addMsg');
  btn.disabled = true; btn.textContent = 'Checking the link...'; m.hidden = true;
  try {
    const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(f))) });
    const d = await r.json();
    m.className = 'msg ' + (d.ok ? 'ok' : 'err'); m.textContent = d.ok ? d.message : d.error; m.hidden = false;
    if (d.ok) f.reset();
  } catch { m.className = 'msg err'; m.textContent = 'Could not reach the server. Your text is still in the form, try again.'; m.hidden = false; }
  btn.disabled = false; btn.textContent = 'Send for confirmation';
});
const sp = new URLSearchParams(location.search);
if (sp.get('confirmed')) { $('#banner').hidden = false; $('#banner').querySelector('.wrap').textContent = 'Confirmed. Your entry is live and the next person will find it before they burn their credits.'; }
if (sp.get('confirm') === 'expired') { $('#banner').hidden = false; $('#banner').style.background = 'var(--berry)'; $('#banner').querySelector('.wrap').textContent = 'That confirmation link has expired or was already used. Submit the entry again.'; }
if (sp.get('q')) check(sp.get('q'), false);

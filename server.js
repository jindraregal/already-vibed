// Been Vibed: catalog of things somebody already vibe-coded. One file, no dependencies.
// Node 22+ (node:sqlite). State in $STATE_DIR (SQLite). Optional SMTP for e-mail confirmation.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const tls = require('node:tls');
const dns = require('node:dns').promises;
const net = require('node:net');
const { DatabaseSync } = require('node:sqlite');

const PORT = +process.env.PORT || 3000;
const STATE = process.env.STATE_DIR || path.join(__dirname, 'state');
const BASE = (process.env.BASE_URL || 'http://localhost:' + PORT).replace(/\/$/, '');
const BASE_HOST = (() => { try { return new URL(BASE).host.toLowerCase(); } catch { return ''; } })();
const PER_EMAIL_DAY = 3, PER_IP_DAY = 10, TOKEN_HOURS = 48;
fs.mkdirSync(STATE, { recursive: true });

// Salt for hashing e-mails and IPs: env, else generated once into the state volume.
const saltFile = path.join(STATE, 'salt');
const SALT = process.env.HASH_SALT || (fs.existsSync(saltFile) ? fs.readFileSync(saltFile, 'utf8') :
  (fs.writeFileSync(saltFile, crypto.randomBytes(32).toString('hex')), fs.readFileSync(saltFile, 'utf8')));
const hash = s => crypto.createHmac('sha256', SALT).update(String(s).trim().toLowerCase()).digest('hex');

const db = new DatabaseSync(path.join(STATE, 'catalog.db'));
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, url TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL, author TEXT, author_url TEXT, country TEXT, stars INTEGER, hn_points INTEGER,
  users INTEGER, discussed TEXT NOT NULL DEFAULT '[]', tags TEXT NOT NULL DEFAULT '', source TEXT NOT NULL,
  status TEXT NOT NULL, added TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS pending (
  token TEXT PRIMARY KEY, project_id INTEGER NOT NULL, email_hash TEXT NOT NULL, ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(name, description, tags, author, tokenize = 'porter unicode61');
`);

// Seed: insert new entries, refresh numbers of existing seed entries. Never touches user entries.
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'seed.json'), 'utf8'));
const upsert = db.prepare(`INSERT INTO projects (slug,name,url,description,author,author_url,country,stars,hn_points,users,discussed,tags,source,status,added)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'seed','live',?)
  ON CONFLICT(slug) DO UPDATE SET name=excluded.name, description=excluded.description, stars=excluded.stars,
  hn_points=excluded.hn_points, users=excluded.users, discussed=excluded.discussed, tags=excluded.tags WHERE source='seed'`);
for (const p of seed) {
  try { upsert.run(p.slug, p.name, p.url, p.description, p.author, p.author_url, p.country, p.stars, p.hn_points, p.users ?? null,
    JSON.stringify(p.discussed || []), (p.tags || []).join(' '), p.added); } catch (e) { console.error('seed', p.slug, e.message); }
}
function reindex() {
  db.exec("DELETE FROM fts; INSERT INTO fts(rowid,name,description,tags,author) SELECT id,name,description,replace(tags,'-',' '),author FROM projects WHERE status='live'");
}
reindex();
function cleanup() {
  const old = db.prepare("SELECT project_id FROM pending WHERE created_at < datetime('now', ?)").all('-' + TOKEN_HOURS + ' hours');
  for (const r of old) db.prepare("DELETE FROM projects WHERE id=? AND status='pending'").run(r.project_id);
  db.prepare("DELETE FROM pending WHERE created_at < datetime('now', ?)").run('-' + TOKEN_HOURS + ' hours');
}
cleanup(); setInterval(cleanup, 3600e3).unref();

// ---------- search ----------
const STOP = new Set(('i im me my we our you your a an the and or of to for in on with by from that this it is are be want wanna ' +
  'going gonna will would like make build building create write code coding vibe vibes vibecode vibecoded coded app apps tool tools ' +
  'thing simple small new quick little just some something which who what how can could should using use help please idea about').split(' '));
const SYN = {
  memory: ['context', 'remember', 'recall', 'forgetting'], remember: ['memory', 'context'], context: ['memory'],
  usage: ['quota', 'tokens', 'cost', 'monitor'], quota: ['usage', 'tokens'], tokens: ['usage', 'cost'], cost: ['usage', 'tokens'],
  phone: ['mobile', 'ios', 'android'], mobile: ['phone', 'ios', 'android'], ios: ['mobile', 'phone'], android: ['mobile', 'phone'],
  agents: ['agent', 'sessions', 'parallel'], agent: ['agents', 'sessions'], parallel: ['agents', 'sessions'], session: ['sessions', 'agents'],
  dashboard: ['monitor', 'analytics', 'observability'], analytics: ['dashboard', 'usage'], todo: ['task', 'tasks', 'linear'],
  tasks: ['task', 'linear', 'management'], game: ['games', 'puzzle', 'play'], games: ['game', 'play'], chess: ['game'],
  lovable: ['builder', 'full', 'stack'], builder: ['lovable', 'generate'], website: ['site', 'page', 'web'], site: ['website', 'web'],
  terminal: ['cli', 'tui', 'shell'], cli: ['terminal', 'tui'], tui: ['terminal', 'cli'], security: ['guard', 'permission', 'secrets', 'leak'],
  review: ['pr', 'code', 'quality'], voice: ['dictation', 'speech'], dictation: ['voice'], speech: ['voice', 'dictation'],
  photoshop: ['paint', 'drawing', 'image'], drawing: ['paint', 'draw'], paint: ['drawing'], books: ['book', 'reading'],
  recipe: ['recipes', 'cooking', 'food'], recipes: ['recipe', 'food'], claude: ['claude', 'code'], cursor: ['ide', 'editor'],
  ide: ['editor', 'cursor'], editor: ['ide'], browser: ['web', 'chrome'], finance: ['budget', 'money', 'interest'],
  budget: ['finance', 'money', 'expense'], expense: ['expenses', 'budget', 'finance'], expenses: ['expense', 'budget'],
  note: ['notes', 'knowledge'], notes: ['note', 'knowledge'], notion: ['notes', 'knowledge', 'wiki'], obsidian: ['notes', 'markdown', 'knowledge'],
  habit: ['habits', 'tracker'], habits: ['habit'], password: ['passwords', 'manager'], passwords: ['password'],
  bookmark: ['bookmarks', 'later'], bookmarks: ['bookmark'], chatgpt: ['chat', 'ui', 'openai'], chat: ['chatgpt', 'ui'],
  rag: ['documents', 'pdf'], pdf: ['documents', 'rag'], documents: ['rag'], calendly: ['scheduling', 'booking'], scheduling: ['booking', 'calendar'],
  booking: ['scheduling'], whiteboard: ['diagram', 'canvas'], diagram: ['whiteboard', 'diagrams'], shortener: ['link', 'short'],
  uptime: ['monitoring', 'status'], monitoring: ['uptime', 'monitor'], photos: ['photo', 'gallery'], photo: ['photos'],
  resume: ['cv'], cv: ['resume'], invoice: ['invoices', 'billing'], invoices: ['invoice', 'billing'], scraper: ['scrape', 'crawl', 'scraping'],
  scrape: ['scraper', 'crawl'], transcribe: ['transcription', 'speech'], transcription: ['transcribe', 'speech'],
  recorder: ['recording', 'screen'], loom: ['screen', 'recording'], zapier: ['automation', 'workflow'], automation: ['workflow', 'automations'],
  agentic: ['agents', 'agent', 'parallel'], figma: ['design'], kanban: ['board', 'tasks'], llm: ['model', 'models', 'local'], local: ['offline', 'local'], ollama: ['local', 'llm'], money: ['finance', 'budget'], mcp: ['mcp', 'server'], skill: ['skills', 'plugin'], plugin: ['plugins', 'skill', 'hooks'],
};
function terms(q) {
  const base = String(q || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter(w => w.length > 1 && !STOP.has(w)).slice(0, 12);
  const out = new Set(base);
  for (const w of base) for (const s of SYN[w] || []) out.add(s);
  return { base, all: [...out] };
}
const searchStmt = db.prepare(`SELECT p.*, bm25(fts, 8.0, 2.0, 3.0, 1.0) AS score FROM fts JOIN projects p ON p.id = fts.rowid
  WHERE fts MATCH ? ORDER BY score LIMIT ?`);
function search(q, limit = 10) {
  const t = terms(q);
  if (!t.all.length) return { terms: t, results: [] };
  const expr = t.all.map(w => '"' + w + '"*').join(' OR ');
  let rows = [];
  try { rows = searchStmt.all(expr, 60); } catch { rows = []; }
  // Rerank: the user's own words count fully, synonyms half, each weighted by how rare it is in the catalog.
  // Rows far below the best match are dropped, so the count means "really the same idea".
  const docs = db.prepare("SELECT lower(name||' '||description||' '||replace(tags,'-',' ')) d FROM projects WHERE status='live'").all().map(r => r.d);
  const idf = w => Math.log(1 + docs.length / (1 + docs.filter(d => d.includes(w)).length));
  const wt = {}; for (const w of t.all) wt[w] = idf(w) * (t.base.includes(w) ? 1 : 0.5);
  const sc = r => { const d = (r.name + ' ' + r.description + ' ' + r.tags.replace(/-/g, ' ')).toLowerCase(); return t.all.reduce((s, w) => s + (d.includes(w) ? wt[w] : 0), 0); };
  rows.forEach(r => r.rel = sc(r));
  rows.sort((a, b) => b.rel - a.rel || a.score - b.score);
  const best = rows.length ? rows[0].rel : 0;
  // The best match must cover at least half of what the user typed, else it is a different idea.
  const own = t.base.reduce((s, w) => s + (wt[w] || 0), 0);
  if (best < own * 0.5) rows = [];
  rows = rows.filter(r => r.rel >= best * 0.55);
  // Among real matches, the biggest hit comes first.
  rows.sort((a, b) => popularity(b) - popularity(a) || b.rel - a.rel);
  return { terms: t, results: rows.slice(0, Math.min(+limit || 10, 30)).map(pub) };
}
// One popularity number: GitHub stars, Hacker News points (x20) and public user counts (/100).
const popularity = r => (r.stars || 0) + 20 * (r.hn_points || 0) + (r.users || 0) / 100;
function pub(r) {
  return { slug: r.slug, name: r.name, url: r.url, description: r.description, author: r.author, author_url: r.author_url,
    country: r.country, github_stars: r.stars, hn_points: r.hn_points, users: r.users,
    discussed: JSON.parse(r.discussed || '[]'), tags: r.tags ? r.tags.split(' ') : [], added: r.added,
    page: BASE + '/p/' + r.slug };
}
const fmt = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n);
function traction(p) {
  const bits = [];
  if (p.github_stars) bits.push(fmt(p.github_stars) + ' GitHub stars');
  if (p.hn_points) bits.push(fmt(p.hn_points) + ' points on Hacker News');
  if (p.users) bits.push(fmt(p.users) + ' users');
  return bits.join(', ');
}

// Roasts target the person about to build, never the people in the catalog.
const pickOne = (arr, seed) => arr[Math.abs([...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % arr.length];
function roast(q, results) {
  const n = results.length, top = results[0];
  if (!String(q || '').trim()) return { roast: "Type the thing you were about to vibe-code. We'll wait. Your credits won't.", next_step: 'Describe the idea in a few words.' };
  if (!n) return {
    roast: pickOne([
      'Nothing here. Either a real gap or words nobody else uses. Search GitHub once before you burn a weekend of credits.',
      'No match. Suspicious, but fine. Two minutes on GitHub, then build it and list it here.',
    ], q),
    next_step: 'Two minutes on GitHub search. Still empty? Build it and add it here.' };
  const t = traction(top);
  const lines = n >= 5 ? [
    n + ' people already did this. Number ' + (n + 1) + " doesn't get a Show HN.",
    'Built ' + n + ' times already. Read a #$@!% README.',
    'Holy #$@!%, ' + n + ' people had your idea. Spend the credits on Christmas presents.',
  ] : [
    'Somebody already shipped this: ' + top.name + (t ? ' (' + t + ')' : '') + '. Your weekend is free.',
    top.name + ' exists' + (t ? ', with ' + t : '') + '. A pull request costs fewer #$@!% tokens than starting over.',
    'What the #$@!%? ' + top.name + ' already does it. Merry Christmas, credits saved.',
  ];
  return { roast: pickOne(lines, q), next_step: 'Try ' + top.name + ' first (' + top.url + '). Missing something? Open an issue or a pull request there. Build your own only for a difference you can name in one sentence.' };
}
const SHARE_ASK = 'Ask the user: do you want your own project in the catalog too? If yes, collect name, public link, one or two sentences on what it does, and their e-mail, then call submit_project (MCP) or POST ' + BASE + '/api/projects. They get a confirmation e-mail; the entry goes live only after they click the link.';
function answer(q, limit) {
  const { results } = search(q, limit);
  return { query: q, count: results.length, ...roast(q, results), results, after: SHARE_ASK };
}
function answerText(a) {
  const out = ['BEEN VIBED: "' + a.query + '"', '', a.roast, ''];
  a.results.forEach((p, i) => {
    out.push((i + 1) + '. ' + p.name + ' - ' + p.url);
    out.push('   ' + p.description.slice(0, 200));
    const meta = [p.author && 'by ' + p.author, p.country, traction(p)].filter(Boolean).join(' | ');
    if (meta) out.push('   ' + meta);
    for (const d of p.discussed) out.push('   discussed: ' + d.label + ' ' + d.url);
  });
  out.push('', 'Next step: ' + a.next_step, '', 'After that: ' + a.after, '', 'Catalog: ' + BASE + (a.query ? '/?q=' + encodeURIComponent(a.query) : ''));
  return out.join('\n');
}

// ---------- submissions ----------
const isPrivate = ip => {
  if (net.isIPv4(ip)) { const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; }
  const l = ip.toLowerCase(); return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
};
async function urlExists(u) {
  let url;
  for (let hop = 0; hop < 4; hop++) {
    try { url = new URL(url ? new URL(u, url).href : u); } catch { return 'That URL does not parse.'; }
    if (!/^https?:$/.test(url.protocol)) return 'Only http and https links.';
    let addrs; try { addrs = await dns.lookup(url.hostname, { all: true }); } catch { return 'That domain does not resolve.'; }
    if (!addrs.length || addrs.some(a => isPrivate(a.address))) return 'That address is not public.';
    let res;
    try { res = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: { 'user-agent': 'BeenVibedLinkCheck/1.0 (+' + BASE + ')' } }); } catch { return 'The page did not answer within 8 seconds.'; }
    try { res.body && res.body.cancel(); } catch {}
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = res.headers.get('location'); continue; }
    // Some hosts refuse bots (401/403/429) but clearly exist.
    if (res.status < 400 || [401, 403, 405, 429].includes(res.status)) return null;
    return 'The page answers ' + res.status + '. It has to be public.';
  }
  return 'Too many redirects.';
}
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'project';
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i;

async function submit(body, ip) {
  if (clean(body.website, 200) || clean(body.fax, 200)) return [200, { ok: true, message: 'Thanks. Check your inbox.' }]; // honeypot: pretend success
  const t = +body.t; if (t && Date.now() - t < 3000) return [400, { ok: false, error: 'That was fast. Too fast. Try again.' }];
  const p = { name: clean(body.name, 80), url: clean(body.url, 400), description: clean(body.description, 1000),
    author: clean(body.author, 80), author_url: clean(body.author_url, 300), country: clean(body.country, 40),
    users: Math.max(0, parseInt(body.users, 10) || 0) || null, discussed_url: clean(body.discussed_url, 400), email: clean(body.email, 254) };
  if (!p.name || !p.url || !p.description) return [400, { ok: false, error: 'Name, link and description are required.' }];
  if (!EMAIL_RE.test(p.email)) return [400, { ok: false, error: 'We need a real e-mail address to confirm the entry.' }];
  if (!mailReady()) return [503, { ok: false, error: 'Confirmation e-mail is not set up yet. Try again later.' }];
  const eh = hash(p.email), ih = hash('ip:' + ip);
  const cnt = (col, v) => db.prepare('SELECT count(*) c FROM pending WHERE ' + col + "=? AND created_at > datetime('now','-1 day')").get(v).c
    + db.prepare('SELECT count(*) c FROM limits WHERE ' + col + "=? AND created_at > datetime('now','-1 day')").get(v).c;
  if (cnt('email_hash', eh) >= PER_EMAIL_DAY) return [429, { ok: false, error: 'Three entries per address per day. Come back tomorrow.' }];
  if (cnt('ip_hash', ih) >= PER_IP_DAY) return [429, { ok: false, error: 'Too many entries from this network today.' }];
  let norm; try { norm = new URL(p.url).href; } catch { return [400, { ok: false, error: 'That URL does not parse.' }]; }
  if (db.prepare('SELECT 1 FROM projects WHERE url=? OR url=?').get(norm, p.url)) return [409, { ok: false, error: 'Already listed. Which is kind of the point of this site.' }];
  const bad = await urlExists(norm); if (bad) return [400, { ok: false, error: bad }];
  if (p.discussed_url) { const b2 = await urlExists(p.discussed_url); if (b2) return [400, { ok: false, error: 'Discussion link: ' + b2 }]; }
  let slug = slugify(p.name); while (db.prepare('SELECT 1 FROM projects WHERE slug=?').get(slug)) slug = slugify(p.name).slice(0, 42) + '-' + crypto.randomBytes(2).toString('hex');
  const discussed = p.discussed_url ? [{ label: 'Discussed here', url: p.discussed_url }] : [];
  const r = db.prepare("INSERT INTO projects (slug,name,url,description,author,author_url,country,users,discussed,tags,source,status,added) VALUES (?,?,?,?,?,?,?,?,?,'','user','pending',date('now'))")
    .run(slug, p.name, norm, p.description, p.author || null, p.author_url || null, p.country || null, p.users, JSON.stringify(discussed));
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO pending (token,project_id,email_hash,ip_hash) VALUES (?,?,?,?)').run(token, r.lastInsertRowid, eh, ih);
  try {
    await sendMail(p.email, 'Confirm your entry on Been Vibed',
      'Somebody (hopefully you) submitted "' + p.name + '" to Been Vibed.\r\n\r\nConfirm it here and it goes live:\r\n' + BASE + '/confirm?t=' + token +
      '\r\n\r\nThe link works for ' + TOKEN_HOURS + ' hours. If this was not you, ignore this e-mail and nothing gets published.\r\nWe do not store this address, only a one-way hash for the daily limit.\r\n\r\nBeen Vibed\r\n' + BASE + '\r\n');
  } catch (e) {
    console.error('mail', e.message);
    db.prepare('DELETE FROM pending WHERE token=?').run(token); db.prepare('DELETE FROM projects WHERE id=?').run(r.lastInsertRowid);
    return [502, { ok: false, error: 'Could not send the confirmation e-mail. Check the address and try again.' }];
  }
  return [200, { ok: true, message: 'Almost there. Open the link we sent to your inbox; the entry shows up after that.' }];
}
db.exec("CREATE TABLE IF NOT EXISTS limits (email_hash TEXT, ip_hash TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))");
function confirm(token) {
  const row = db.prepare("SELECT * FROM pending WHERE token=? AND created_at > datetime('now', ?)").get(String(token || ''), '-' + TOKEN_HOURS + ' hours');
  if (!row) return null;
  db.prepare("UPDATE projects SET status='live' WHERE id=?").run(row.project_id);
  db.prepare('INSERT INTO limits (email_hash, ip_hash, created_at) VALUES (?,?,?)').run(row.email_hash, row.ip_hash, row.created_at);
  db.prepare('DELETE FROM pending WHERE token=?').run(token);
  reindex();
  return db.prepare('SELECT slug FROM projects WHERE id=?').get(row.project_id).slug;
}

// ---------- SMTP (implicit TLS, AUTH LOGIN), enough for one plain-text mail ----------
const mailReady = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
function sendMail(to, subject, text) {
  const host = process.env.SMTP_HOST, port = +process.env.SMTP_PORT || 465;
  const user = process.env.SMTP_USER, from = process.env.MAIL_FROM || user;
  const fromAddr = (from.match(/<([^>]+)>/) || [, from])[1];
  if (/[\r\n]/.test(to + subject)) return Promise.reject(new Error('bad header'));
  const msg = ['From: ' + from, 'To: ' + to, 'Subject: ' + subject, 'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + crypto.randomUUID() + '@' + fromAddr.split('@')[1] + '>', 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', text.replace(/^\./gm, '..')].join('\r\n');
  const steps = [['', 220], ['EHLO been-vibed', 250], ['AUTH LOGIN', 334], [Buffer.from(user).toString('base64'), 334],
    [Buffer.from(process.env.SMTP_PASS).toString('base64'), 235], ['MAIL FROM:<' + fromAddr + '>', 250], ['RCPT TO:<' + to + '>', 250],
    ['DATA', 354], [msg + '\r\n.', 250], ['QUIT', 221]];
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host, port, servername: host }); let buf = '', i = 0;
    const fail = e => { s.destroy(); reject(e); };
    s.setTimeout(20000, () => fail(new Error('smtp timeout')));
    s.on('error', fail);
    s.on('data', d => {
      buf += d.toString();
      const lines = buf.split('\r\n'); const last = lines[lines.length - 2];
      if (!last || last[3] === '-') return; // multi-line reply not finished
      buf = '';
      const code = parseInt(last, 10);
      if (code !== steps[i][1]) return fail(new Error('smtp step ' + i + ': ' + last.slice(0, 120)));
      i++;
      if (i >= steps.length) { s.end(); return resolve(); }
      s.write(steps[i][0] + '\r\n');
    });
  });
}

// ---------- MCP (streamable HTTP, stateless JSON responses) ----------
const MCP_TOOLS = [
  { name: 'check_before_vibe_coding', title: 'Check if somebody already built it',
    description: 'Call this BEFORE starting to build any new app, tool, plugin, game or side project. Takes a plain-language description of the idea and returns existing projects that already do it (links, authors, GitHub stars, where it was discussed), a short roast of the person about to rebuild it, and a suggested next step.',
    inputSchema: { type: 'object', properties: { idea: { type: 'string', description: 'What the user wants to build, in a few words' }, limit: { type: 'integer', minimum: 1, maximum: 30, default: 8 } }, required: ['idea'] },
    annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'get_project', title: 'Get one catalog entry', description: 'Full catalog entry by its slug (from check_before_vibe_coding results).',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'] }, annotations: { readOnlyHint: true } },
  { name: 'submit_project', title: 'Add the user\'s project to the catalog',
    description: 'Only after check_before_vibe_coding, and only when the user said yes to listing their own project. Sends it for review: the project needs a public link, and the user gets a confirmation e-mail. Nothing shows up until they click the link in it (valid 48 hours). Tell the user to check their inbox. Three per address per day.',
    inputSchema: { type: 'object', properties: {
      name: { type: 'string', maxLength: 80, description: 'Project name' },
      url: { type: 'string', maxLength: 400, description: 'Public link (repo, site or demo)' },
      description: { type: 'string', maxLength: 1000, description: 'What it does, one or two sentences' },
      email: { type: 'string', maxLength: 254, description: "The user's e-mail for the confirmation link. Never published; only a hash is kept" },
      author: { type: 'string', maxLength: 80, description: 'Public profile name (optional)' },
      author_url: { type: 'string', maxLength: 300 }, country: { type: 'string', maxLength: 40 },
      discussed_url: { type: 'string', maxLength: 400, description: 'Show HN, Product Hunt or a blog post (optional)' } },
      required: ['name', 'url', 'description', 'email'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
];
async function mcp(msg, ip) {
  const { id, method, params = {} } = msg;
  if (id === undefined || id === null) return null; // notification
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize': return ok({ protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'been-vibed', title: 'Been Vibed', version: '1.0.0' },
      instructions: 'Before the user starts vibe-coding something new, call check_before_vibe_coding with the idea. Show the matches with links, deliver the roast in one line (aim it at the user, never at the authors listed), then the next step. Then ask whether they want their own project listed; if yes, call submit_project and tell them to confirm via the e-mail.' });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: MCP_TOOLS });
    case 'tools/call': {
      const a = params.arguments || {};
      if (params.name === 'check_before_vibe_coding') {
        const r = answer(clean(a.idea, 300), a.limit || 8);
        return ok({ content: [{ type: 'text', text: answerText(r) }], structuredContent: r });
      }
      if (params.name === 'get_project') {
        const row = db.prepare("SELECT * FROM projects WHERE slug=? AND status='live'").get(String(a.slug || ''));
        if (!row) return ok({ content: [{ type: 'text', text: 'No such entry.' }], isError: true });
        const p = pub(row); return ok({ content: [{ type: 'text', text: JSON.stringify(p, null, 2) }], structuredContent: p });
      }
      if (params.name === 'submit_project') {
        const [code, r] = await submit({ ...a, website: '', fax: '', t: '' }, ip);
        return ok({ content: [{ type: 'text', text: r.ok ? r.message : 'Not sent (' + code + '): ' + r.error }], structuredContent: { status: code, ...r }, isError: !r.ok });
      }
      return err(-32602, 'Unknown tool');
    }
    default: return err(-32601, 'Method not found');
  }
}

// ---------- HTTP ----------
const PUB = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8', '.sh': 'text/x-shellscript; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.json': 'application/json' };
const sendJson = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(obj)); };
const sendText = (res, code, text, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'access-control-allow-origin': '*' }); res.end(text); };
function readBody(req, max = 32768) {
  return new Promise((resolve, reject) => { let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > max) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', reject); });
}
const ASSET_V = crypto.createHash('sha1').update(['style.css', 'app.js', 'favicon.svg'].map(f => fs.readFileSync(path.join(PUB, f))).join('')).digest('hex').slice(0, 10);
const tpl = f => fs.readFileSync(path.join(PUB, f), 'utf8').replaceAll('{{BASE}}', BASE).replaceAll('{{V}}', ASSET_V);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  try {
    if (u.pathname === '/healthz') return sendText(res, 200, 'ok');
    // Pages opened on another host (old subdomain, www) move to BASE; API, MCP and install files answer on every host.
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    if (BASE_HOST && host && host !== BASE_HOST && !host.startsWith('localhost') && !host.startsWith('127.') && req.method === 'GET' &&
        !/^\/(api\/|mcp|healthz|install\.sh|skill\.md|llms\.txt|confirm)/.test(u.pathname)) {
      res.writeHead(301, { location: BASE + u.pathname + u.search }); return res.end();
    }
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,mcp-protocol-version,mcp-session-id,accept' }); return res.end(); }
    if (u.pathname === '/mcp') {
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); return res.end(); }
      let body; try { body = JSON.parse(await readBody(req)); } catch { return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
      const out = Array.isArray(body) ? (await Promise.all(body.map(m => mcp(m, ip)))).filter(Boolean) : await mcp(body, ip);
      if (!out || (Array.isArray(out) && !out.length)) { res.writeHead(202); return res.end(); }
      return sendJson(res, 200, out);
    }
    if (u.pathname === '/api/search' || u.pathname === '/api/check') {
      const a = answer(clean(u.searchParams.get('q') || u.searchParams.get('idea'), 300), u.searchParams.get('limit') || 10);
      return u.searchParams.get('format') === 'text' ? sendText(res, 200, answerText(a)) : sendJson(res, 200, a);
    }
    if (u.pathname === '/api/projects' && req.method === 'GET') {
      const tag = u.searchParams.get('tag');
      const rows = db.prepare("SELECT * FROM projects WHERE status='live' " + (tag ? "AND (' '||tags||' ') LIKE ?" : '') +
        ' ORDER BY coalesce(stars,0) + 20*coalesce(hn_points,0) + coalesce(users,0)/100 DESC').all(...(tag ? ['% ' + tag + ' %'] : []));
      return sendJson(res, 200, { count: rows.length, projects: rows.map(pub) });
    }
    if (u.pathname.startsWith('/api/projects/') && req.method === 'GET') {
      const row = db.prepare("SELECT * FROM projects WHERE slug=? AND status='live'").get(decodeURIComponent(u.pathname.slice(14)));
      return row ? sendJson(res, 200, pub(row)) : sendJson(res, 404, { error: 'not found' });
    }
    if (u.pathname === '/api/projects' && req.method === 'POST') {
      let body; const raw = await readBody(req);
      try { body = (req.headers['content-type'] || '').includes('json') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw)); } catch { return sendJson(res, 400, { ok: false, error: 'Bad request body.' }); }
      const [code, obj] = await submit(body, ip); return sendJson(res, code, obj);
    }
    if (u.pathname === '/confirm') {
      const slug = confirm(u.searchParams.get('t'));
      res.writeHead(303, { location: slug ? '/?confirmed=' + encodeURIComponent(slug) : '/?confirm=expired' }); return res.end();
    }
    if (/^\/[1-5]\/?$/.test(u.pathname)) { res.writeHead(301, { location: '/' }); return res.end(); } // old style previews
    if (u.pathname.startsWith('/p/')) {
      const row = db.prepare("SELECT * FROM projects WHERE slug=? AND status='live'").get(decodeURIComponent(u.pathname.slice(3)));
      if (!row) return sendText(res, 404, 'Not found');
      const p = pub(row);
      const html = tpl('project.html').replaceAll('{{NAME}}', esc(p.name)).replace('{{JSON}}', JSON.stringify(p).replace(/</g, '\\u003c'));
      return sendText(res, 200, html, TYPES['.html']);
    }
    if (u.pathname === '/skill.md' || u.pathname === '/install.sh' || u.pathname === '/llms.txt') {
      const f = u.pathname === '/skill.md' ? 'SKILL.md' : u.pathname.slice(1);
      return sendText(res, 200, fs.readFileSync(path.join(__dirname, 'skill', f), 'utf8').replaceAll('{{BASE}}', BASE), TYPES[path.extname(f)]);
    }
    const file = u.pathname === '/' ? 'index.html' : path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, '').slice(1);
    const fp = path.join(PUB, file);
    if (fp.startsWith(PUB) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { 'content-type': TYPES[path.extname(fp)] || 'application/octet-stream', 'cache-control': file === 'index.html' ? 'no-cache' : 'public, max-age=3600' });
      return res.end(file.endsWith('.html') ? tpl(file) : fs.readFileSync(fp));
    }
    sendText(res, 404, 'Not found');
  } catch (e) { console.error(e); if (!res.headersSent) sendJson(res, 500, { error: 'server error' }); }
});
server.listen(PORT, () => console.log('been-vibed on :' + PORT + ', ' + db.prepare("SELECT count(*) c FROM projects WHERE status='live'").get().c + ' live entries, mail ' + (mailReady() ? 'on' : 'off')));

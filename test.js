// Smoke test: node test.js (starts the server on a temp state dir)
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert');
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'av-'));
const port = 3000 + Math.floor(Math.random() * 2000);
const srv = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: { ...process.env, PORT: port, STATE_DIR: state, NODE_NO_WARNINGS: '1' }, stdio: 'inherit' });
const B = 'http://127.0.0.1:' + port;
const j = (p, o) => fetch(B + p, o).then(async r => ({ status: r.status, body: await r.json() }));
const mcp = body => j('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) });
(async () => {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(B + '/healthz')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  let r = await j('/api/search?q=' + encodeURIComponent('I want to build memory for Claude Code'));
  assert(r.body.count >= 3, 'memory search finds several'); assert(r.body.roast && r.body.next_step);
  console.log('memory ->', r.body.count, r.body.results.slice(0, 3).map(p => p.name).join(', '), '|', r.body.roast);
  for (const q of ['token usage monitor', 'run Claude Code on my phone', 'draw a fish game', 'open source Lovable', 'multiplayer flight simulator', 'quantum knitting planner']) {
    r = await j('/api/search?q=' + encodeURIComponent(q)); console.log(q, '->', r.body.count, r.body.results.slice(0, 3).map(p => p.name).join(', '));
  }
  const t = await (await fetch(B + '/api/search?q=chess&format=text')).text(); assert(t.includes('BEEN VIBED'));
  r = await j('/api/projects'); assert(r.body.count > 90, 'catalog seeded');
  r = await j('/api/projects/draw-a-fish'); assert.equal(r.body.name, 'Draw a Fish');
  r = await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.equal(r.body.result.serverInfo.name, 'been-vibed');
  assert.equal((await fetch(B + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).status, 202);
  r = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }); assert.equal(r.body.result.tools.length, 3);
  r = await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'check_before_vibe_coding', arguments: { idea: 'claude code session manager' } } });
  assert(r.body.result.structuredContent.count > 0);
  const post = b => j('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  r = await post({ name: 'x', url: 'https://example.com', description: 'y', email: 'a@b.cz', website: 'spam' }); assert(r.body.ok, 'honeypot pretends ok');
  r = await post({ name: 'x', url: 'https://example.com', description: 'y', email: 'nope' }); assert.equal(r.status, 400);
  r = await post({ name: 'x', url: 'https://drawafish.com/', description: 'y', email: 'a@b.cz' });
  console.log('dup/no-mail ->', r.status, r.body.error);
  assert.equal((await fetch(B + '/confirm?t=bad', { redirect: 'manual' })).headers.get('location'), '/?confirm=expired');
  const html = await (await fetch(B + '/')).text(); assert(html.includes('Been') && !html.includes('{{BASE}}'));
  const old = await fetch(B + '/?q=x', { redirect: 'manual', headers: { 'x-forwarded-host': 'alreadyvibed.wilido.com' } });
  assert.equal(old.status, 301); assert.equal(old.headers.get('location'), 'http://localhost:' + port + '/?q=x');
  assert.equal((await fetch(B + '/api/search?q=x', { headers: { 'x-forwarded-host': 'alreadyvibed.wilido.com' } })).status, 200, 'API answers on old host');
    assert.equal((await fetch(B + '/2', { redirect: 'manual' })).status, 301, 'old previews redirect');
  assert(html.includes('class="logo"') && html.includes('Archivo') && !html.includes('class="strip"'), 'swiss main page');
  const mc = async (m) => (await (await fetch(B + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 9, ...m }) })).json()).result;
  assert((await mc({ method: 'tools/list' })).tools.some(t => t.name === 'submit_project'), 'submit_project listed');
  const sub = await mc({ method: 'tools/call', params: { name: 'submit_project', arguments: { name: 'x', url: 'https://example.com', description: 'y', email: 'nope' } } });
  assert(sub.isError && /real e-mail/.test(sub.content[0].text), 'submit_project validates');
  assert(/After that: Ask the user/.test(await (await fetch(B + '/api/search?q=memory&format=text')).text()), 'search text asks to list');
  const sk = await (await fetch(B + '/skill.md')).text(); assert(sk.includes('submit_project'));
  const hit = await (await fetch(B + '/api/search?q=' + encodeURIComponent('coding agent in the terminal'))).json();
  assert.equal(hit.results[0].name, 'Claude Code', 'most popular match first');
  assert.equal((await (await fetch(B + '/api/search?q=quantum+knitting+planner')).json()).results.length, 0, 'no loose matches'); assert(sk.includes('name: been-vibed') && sk.includes('localhost:' + port));
  const ins = await (await fetch(B + '/install.sh')).text(); assert(ins.includes('$HOME/.claude/skills'));
  console.log('OK');
  srv.kill(); fs.rmSync(state, { recursive: true, force: true });
})().catch(e => { console.error('FAIL', e); srv.kill(); process.exit(1); });

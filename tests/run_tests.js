// Local test runner: builds fixtures, serves them on 127.0.0.1, runs one fresh Actor run per case (own storage dir),
// samples peak memory of the process tree and checks every row. Writes tests/results.json. Exits 0 only when ALL cases pass.
// Usage: node tests/run_tests.js [id ...]
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './fixtures.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const fixtures = await build();
const only = process.argv.slice(2).map(Number);

const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/status/')) { res.writeHead(Number(u.pathname.split('/')[2]), { 'content-type': 'text/html' }); return res.end('<html><title>Error</title><body>nope</body></html>'); }
    if (u.pathname === '/captcha') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html><head><title>Just a moment...</title></head><body>Checking your browser. Verify you are human.</body></html>'); }
    if (u.pathname === '/redirect-ok') { res.writeHead(302, { location: '/report.pdf' }); return res.end(); }
    if (u.pathname === '/redirect-private') { res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }); return res.end(); }
    if (u.pathname === '/slow') { return; } // never answers
    const f = path.join(fixtures, path.basename(u.pathname));
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('missing'); }
    const type = { '.pdf': 'application/pdf', '.png': 'image/png', '.html': 'text/html', '.txt': 'text/plain', '.csv': 'text/csv' }[path.extname(f)] ?? 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'content-length': fs.statSync(f).size });
    fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const sub = (o) => JSON.parse(JSON.stringify(o).replaceAll('{{BASE}}', BASE));
const cases = sub(JSON.parse(fs.readFileSync(path.join(here, 'inputs.json'), 'utf8')));

function treeRssMb(rootPid) {
    const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss=']).toString().trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    const kids = new Map(); const rss = new Map();
    for (const [pid, ppid, r] of out) { rss.set(pid, r); if (!kids.has(ppid)) kids.set(ppid, []); kids.get(ppid).push(pid); }
    let total = 0; const stack = [rootPid];
    while (stack.length) { const p = stack.pop(); total += rss.get(p) ?? 0; stack.push(...(kids.get(p) ?? [])); }
    return total / 1024;
}

async function runCase(c) {
    const dir = path.join(here, 'runs', String(c.id));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'key_value_stores', 'default'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'key_value_stores', 'default', 'INPUT.json'), JSON.stringify(c.input));
    const t0 = Date.now(); let peak = 0;
    const child = spawn('node', ['src/main.js'], { cwd: root, env: { ...process.env, DOCTEXT_ALLOW_LOCAL: '1', APIFY_LOCAL_STORAGE_DIR: dir, CRAWLEE_STORAGE_DIR: dir, APIFY_LOG_LEVEL: 'WARNING' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
    const timer = setInterval(() => { try { peak = Math.max(peak, treeRssMb(child.pid)); } catch { /* ignore */ } }, 300);
    const exitCode = await new Promise((res) => child.on('close', res));
    clearInterval(timer);
    const seconds = (Date.now() - t0) / 1000;
    const dsDir = path.join(dir, 'datasets', 'default');
    const rows = fs.existsSync(dsDir) ? fs.readdirSync(dsDir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dsDir, f), 'utf8'))) : [];
    const problems = [];
    for (const e of c.expect ?? []) {
        const r = rows.find((x) => x.url === e.url);
        if (!r) { problems.push(`no row for ${e.url}`); continue; }
        if (e.status && r.status !== e.status) problems.push(`${e.url}: expected ${e.status}, got ${r.status} (${r.message})`);
        if (e.statusIn && !e.statusIn.includes(r.status)) problems.push(`${e.url}: expected one of ${e.statusIn}, got ${r.status} (${r.message})`);
        if (r.status === 'success') {
            if (e.format && r.format !== e.format) problems.push(`${e.url}: format ${r.format} != ${e.format}`);
            if (e.pageCount && r.pageCount !== e.pageCount) problems.push(`${e.url}: pageCount ${r.pageCount} != ${e.pageCount}`);
            if (e.minPages && r.pageCount < e.minPages) problems.push(`${e.url}: pageCount ${r.pageCount} < ${e.minPages}`);
            if (e.ocrPages !== undefined && r.ocrPages !== e.ocrPages) problems.push(`${e.url}: ocrPages ${r.ocrPages} != ${e.ocrPages}`);
            if (e.units !== undefined && r.units !== e.units) problems.push(`${e.url}: units ${r.units} != ${e.units}`);
            for (const s of e.contains ?? []) if (!r.markdown.includes(s)) problems.push(`${e.url}: text lacks "${s}"`);
            for (const s of e.notContains ?? []) if (r.markdown.includes(s)) problems.push(`${e.url}: text has "${s}"`);
            if (e.notesContain && !r.notes.some((n) => n.includes(e.notesContain))) problems.push(`${e.url}: notes lack "${e.notesContain}" (${JSON.stringify(r.notes)})`);
            if (e.noPages && r.pages) problems.push(`${e.url}: pages should be null`);
            if (!e.noPages && !r.pages) problems.push(`${e.url}: pages missing`);
        }
    }
    // Rules for every row of every case
    for (const r of rows) {
        if (r.status === 'success') {
            if (!r.charged || r.units < 1) problems.push(`${r.url}: success but not charged`);
            if (!r.markdown || !r.wordCount) problems.push(`${r.url}: success without text`);
        } else {
            if (r.charged || r.units) problems.push(`${r.url}: ${r.status} row was charged`);
            if (!r.message) problems.push(`${r.url}: ${r.status} without a message`);
            if (r.markdown) problems.push(`${r.url}: ${r.status} row carries text`);
        }
    }
    const successes = rows.filter((r) => r.status === 'success').length;
    if (successes === 0 && exitCode === 0) problems.push('no data but the run exited with success');
    if (successes > 0 && exitCode !== 0) problems.push(`has data but exit code ${exitCode}`);
    if (c.expectFail && exitCode === 0) problems.push('run should have failed');
    const docs = rows.filter((r) => r.status === 'success');
    return { id: c.id, name: c.name, pass: problems.length === 0, problems, exitCode, seconds, peakRssMb: +peak.toFixed(0), rows: rows.length, successes,
        statuses: Object.fromEntries([...new Set(rows.map((r) => r.status))].map((s) => [s, rows.filter((r) => r.status === s).length])),
        units: docs.reduce((a, r) => a + r.units, 0), ocrPages: docs.reduce((a, r) => a + r.ocrPages, 0), tail: problems.length ? log.split('\n').slice(-6).join('\n') : undefined };
}

const results = [];
for (const c of cases) {
    if (only.length && !only.includes(c.id)) continue;
    const r = await runCase(c);
    results.push(r);
    console.log(`${r.pass ? 'PASS' : 'FAIL'} #${r.id} ${r.name} | ${r.seconds.toFixed(1)}s peak ${r.peakRssMb}MB rows ${r.rows} ok ${r.successes} ${JSON.stringify(r.statuses)}`);
    for (const p of r.problems) console.log(`     - ${p}`);
    if (r.tail) console.log(r.tail.split('\n').map((l) => `       ${l}`).join('\n'));
}
server.close();
fs.writeFileSync(path.join(here, 'results.json'), JSON.stringify(results, null, 2));
const pass = results.filter((r) => r.pass).length;
console.log(`\n${pass}/${results.length} cases passed (${((pass / results.length) * 100).toFixed(0)}%)`);
process.exit(pass === results.length ? 0 : 1);

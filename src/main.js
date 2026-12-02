// Document to Markdown. Apify SDK v3. Charges the `document` event only for a file that produced text.
// Never calls a paid API or LLM. Never gets around a bot check: a block is reported as `blocked` and is free.
import path from 'node:path';
import { Actor, log } from 'apify';
import { Agent, fetch } from 'undici';
import { checkHostResolves, guardedLookup, hostBlocked, looksBlocked, parseInputUrl } from './guard.js';
import { closeOcr, extractDocument, Unreadable, Unsupported } from './extract.js';

const MAX_REDIRECTS = 5;
const MAX_TEXT_CHARS = 4_000_000; // one dataset row must stay under Apify's 9 MB item limit
const OCR_PAGES_PER_EXTRA_UNIT = 5;
const SUMMARY = { requested: 0, success: 0, blocked: 0, http_error: 0, timeout: 0, too_large: 0, unsupported_format: 0, no_text: 0, unreadable: 0, refused: 0, skipped: 0, error: 0, charged: 0 };
const agent = new Agent({ connect: { lookup: guardedLookup } });

/** Turn share links to the customer's own files into direct download links. */
export function directLink(u) {
    const x = new URL(u);
    if (x.hostname === 'drive.google.com') {
        const id = x.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? x.searchParams.get('id');
        if (id) return `https://drive.google.com/uc?export=download&id=${id}`;
    }
    if (/(^|\.)dropbox\.com$/.test(x.hostname) && x.searchParams.get('dl') !== '1') { x.searchParams.set('dl', '1'); return x.toString(); }
    return u;
}

async function download(url, { timeoutMs, maxBytes }) {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const res = await fetch(current, {
            dispatcher: agent, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
            headers: { 'user-agent': 'Mozilla/5.0 (compatible; DocumentToTextActor/0.1)', accept: '*/*' },
        });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
            const next = new URL(res.headers.get('location'), current);
            if (!['http:', 'https:'].includes(next.protocol)) return { refused: 'redirect to a non-web address' };
            if (hostBlocked(next.hostname)) return { refused: 'redirect to a social network, video platform, search engine or AI chat app' };
            const why = await checkHostResolves(next.hostname);
            if (why) return { refused: `redirect refused: ${why}` };
            current = next.toString();
            await res.body?.cancel();
            continue;
        }
        const len = Number(res.headers.get('content-length') ?? 0);
        if (len > maxBytes) { await res.body?.cancel(); return { tooLarge: len, status: res.status, finalUrl: current }; }
        const chunks = [];
        let size = 0;
        for await (const c of res.body) {
            size += c.length;
            if (size > maxBytes) { await res.body.cancel(); return { tooLarge: size, status: res.status, finalUrl: current }; }
            chunks.push(c);
        }
        return { status: res.status, finalUrl: current, contentType: res.headers.get('content-type') ?? '', disposition: res.headers.get('content-disposition') ?? '', buf: Buffer.concat(chunks) };
    }
    return { refused: `too many redirects (more than ${MAX_REDIRECTS})` };
}

const fileNameOf = (finalUrl, disposition) => {
    const d = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1];
    if (d) { try { return decodeURIComponent(d); } catch { return d; } }
    try { return decodeURIComponent(path.basename(new URL(finalUrl).pathname)) || new URL(finalUrl).hostname; } catch { return finalUrl; }
};

export async function run() {
    const input = (await Actor.getInput()) ?? {};
    const cfg = {
        ocr: input.ocr !== 'off',
        maxOcrPages: Math.min(200, Math.max(0, Number(input.maxOcrPages ?? 10))),
        includePages: input.includePages !== false,
        maxDocs: Math.min(1000, Math.max(1, Number(input.maxDocuments ?? 100))),
        maxBytes: Math.min(100, Math.max(1, Number(input.maxFileMb ?? 30))) * 1024 * 1024,
        timeoutMs: Math.min(180, Math.max(10, Number(input.timeoutSecs ?? 60))) * 1000,
    };
    const urls = Array.isArray(input.urls) ? input.urls : [];
    if (!urls.length) { await Actor.fail('No documents were given. Add at least one link in "Document links".'); return; }

    let n = 0;
    for (const raw of urls) {
        n += 1;
        SUMMARY.requested += 1;
        const rawUrl = typeof raw === 'string' ? raw : raw?.url ?? String(raw);
        const row = {
            url: rawUrl, fileName: null, status: 'error', message: null, format: null, pageCount: null, wordCount: null, charCount: null,
            ocrPages: 0, markdown: null, pages: null, truncated: false, httpStatus: null, finalUrl: null, charged: false, units: 0, notes: [], processedAt: null,
        };
        const finish = async (status, message, extra = {}) => {
            Object.assign(row, { status, message: message ?? null, processedAt: new Date().toISOString() }, extra);
            SUMMARY[status] = (SUMMARY[status] ?? 0) + 1;
            await Actor.pushData(row);
        };
        try {
            const parsed = parseInputUrl(raw);
            if (parsed.error) { await finish('refused', parsed.error.replace('does not capture', 'does not read')); continue; }
            if (n > cfg.maxDocs) { await finish('skipped', `over the limit of ${cfg.maxDocs} documents per run (maxDocuments)`); continue; }
            const host = new URL(parsed.url).hostname;
            const why = await checkHostResolves(host);
            if (why) { await finish('refused', why); continue; }

            let dl;
            try { dl = await download(directLink(parsed.url), cfg); } catch (e) {
                const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
                await finish(timedOut ? 'timeout' : 'error', timedOut ? `the download took longer than ${cfg.timeoutMs / 1000} seconds` : `download failed (${e.cause?.message ?? e.message})`);
                continue;
            }
            if (dl.refused) { await finish('refused', dl.refused); continue; }
            if (dl.tooLarge) { await finish('too_large', `the file is ${(dl.tooLarge / 1048576).toFixed(1)} MB, over the limit of ${cfg.maxBytes / 1048576} MB (maxFileMb)`, { httpStatus: dl.status, finalUrl: dl.finalUrl }); continue; }
            Object.assign(row, { httpStatus: dl.status, finalUrl: dl.finalUrl, fileName: fileNameOf(dl.finalUrl, dl.disposition) });

            const peek = dl.buf.subarray(0, 4000).toString('utf8');
            const isHtml = /html/.test(dl.contentType) || /^\s*(<!doctype html|<html)/i.test(peek);
            const title = peek.match(/<title[^>]*>([^<]*)/i)?.[1];
            if (isHtml) {
                const block = looksBlocked({ httpStatus: dl.status, title, bodyText: peek.replace(/<[^>]+>/g, ' ') });
                if (block) { await finish('blocked', `this site blocks automated downloads: ${block}. Nothing was got around and nothing was charged`); continue; }
            }
            if ([403, 429].includes(dl.status)) { await finish('blocked', `the site refused the download (HTTP ${dl.status}). Nothing was got around and nothing was charged`); continue; }
            if (dl.status >= 400) { await finish('http_error', `the server answered HTTP ${dl.status}`); continue; }
            if (!dl.buf.length) { await finish('no_text', 'the download was empty'); continue; }

            let out;
            try {
                out = await extractDocument(dl.buf, { ocr: cfg.ocr, maxOcrPages: cfg.maxOcrPages, contentType: dl.contentType, name: row.fileName });
            } catch (e) {
                if (e instanceof Unsupported) { await finish('unsupported_format', e.message); continue; }
                if (e instanceof Unreadable) { await finish('unreadable', e.message); continue; }
                throw e;
            }
            const full = out.pages.map((p) => p.text).join('\n\n');
            if (full.replace(/\s/g, '').length < 1) {
                await finish('no_text', ['no text found in this file', ...out.notes].join('. '), { format: out.format, pageCount: out.pages.length, ocrPages: out.ocrPages, notes: out.notes });
                continue;
            }
            let markdown = full;
            let truncated = false;
            if (markdown.length > MAX_TEXT_CHARS) { markdown = markdown.slice(0, MAX_TEXT_CHARS); truncated = true; out.notes.push(`the text was cut at ${MAX_TEXT_CHARS} characters`); }
            const units = 1 + Math.ceil(out.ocrPages / OCR_PAGES_PER_EXTRA_UNIT);
            // Charge before the row is saved; if the platform refuses (spending limit), the row says so and stays free.
            let charged = true;
            let ch = null;
            try {
                ch = await Actor.charge({ eventName: 'document', count: units });
                // Locally (no pay-per-event pricing) the call is a logged no-op: count it as charged so tests see the call was made.
                const ppe = Actor.getChargingManager().getPricingInfo?.().isPayPerEvent;
                if (ppe && !(ch?.chargedCount > 0)) charged = false;
            } catch (e) { log.warning(`charge failed: ${e.message}`); charged = false; }
            await finish('success', null, {
                format: out.format, pageCount: out.pages.length, wordCount: (full.match(/\S+/g) ?? []).length, charCount: full.length, ocrPages: out.ocrPages,
                markdown, pages: cfg.includePages && !truncated ? out.pages : null, truncated, notes: out.notes, charged, units: charged ? units : 0,
            });
            if (charged) SUMMARY.charged += units;
            if (ch?.eventChargeLimitReached) { log.warning('Spending limit reached, stopping.'); break; }
        } catch (e) {
            log.exception(e, `Unexpected error on ${rawUrl}`);
            if (!SUMMARY.requested) throw e;
            await finish('error', `unexpected error (${e.message})`);
        }
    }
    await closeOcr();
    await Actor.setValue('RUN_SUMMARY', SUMMARY);
    log.info(`Done: ${JSON.stringify(SUMMARY)}`);
    if (SUMMARY.success === 0) await Actor.fail('No document produced text. See the dataset rows for the reason each one failed. Nothing was charged.');
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
    await Actor.init();
    try { await run(); } catch (e) { log.exception(e, 'Run crashed'); await Actor.fail(`Run crashed: ${e.message}`); }
    await Actor.exit();
}

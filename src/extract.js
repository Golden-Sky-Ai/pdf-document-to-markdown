// Document extractors. Each returns { format, pages: [{pageNumber, text}], markdown, ocrPages, notes }.
// No network and no paid API: everything runs inside the run. OCR is tesseract.js with the English model shipped in the image.
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { XMLParser } from 'fast-xml-parser';

const require = createRequire(import.meta.url);
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', preserveOrder: false, trimValues: false });
const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
td.use(gfm);
td.remove(['script', 'style', 'noscript', 'iframe', 'svg']);

export class Unsupported extends Error {}
export class Unreadable extends Error {}

const arr = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const clean = (s) => s.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Work out the format from magic bytes first, then content type and file name. */
export function detectFormat(buf, contentType = '', name = '') {
    const head = buf.subarray(0, 8);
    const ascii = buf.subarray(0, 1024).toString('latin1');
    if (ascii.includes('%PDF-')) return 'pdf';
    if (head[0] === 0x50 && head[1] === 0x4b) return 'zip'; // refined by looking inside
    if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) return 'legacy-office';
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e) return 'png';
    if (head[0] === 0xff && head[1] === 0xd8) return 'jpeg';
    if (ascii.startsWith('GIF8')) return 'gif';
    if (ascii.startsWith('BM')) return 'bmp';
    const ext = (name.split('?')[0].match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
    if (/html/.test(contentType) || ['html', 'htm', 'xhtml'].includes(ext) || /^\s*(<!doctype html|<html)/i.test(ascii)) return 'html';
    if (['md', 'markdown'].includes(ext)) return 'text';
    if (/^text\/(plain|markdown|csv)/.test(contentType) || ['txt', 'text', 'csv', 'tsv', 'log'].includes(ext)) return ext === 'csv' || ext === 'tsv' || /csv/.test(contentType) ? 'csv' : 'text';
    return 'unknown';
}

// ---------- PDF ----------
let pdfjs;
async function getPdfjs() { return (pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs')); }

function pageToText(items) {
    // Group text items into lines by their y position, then join lines into paragraphs by vertical gaps.
    const lines = [];
    for (const it of items) {
        if (!it.str && !it.hasEOL) continue;
        const y = it.transform[5];
        const last = lines[lines.length - 1];
        if (last && Math.abs(last.y - y) < Math.max(2, (it.height || 10) * 0.4)) {
            const gap = it.transform[4] - last.endX;
            last.text += (gap > (it.height || 10) * 0.15 && !last.text.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str;
            last.endX = it.transform[4] + (it.width || 0);
        } else lines.push({ y, h: it.height || 10, text: it.str, endX: it.transform[4] + (it.width || 0) });
    }
    let out = '';
    let prev = null;
    for (const l of lines) {
        const t = l.text.trim();
        if (!t) continue;
        if (prev) out += prev.y - l.y > prev.h * 1.8 ? '\n\n' : '\n';
        out += t;
        prev = l;
    }
    return out;
}

export async function extractPdf(buf, { ocr, maxOcrPages, onPageOcr }) {
    const { getDocument } = await getPdfjs();
    let doc;
    try {
        doc = await getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false, verbosity: 0 }).promise;
    } catch (e) {
        if (e.name === 'PasswordException') throw new Unreadable('the PDF is password protected');
        throw new Unreadable(`the PDF could not be read (${e.message})`);
    }
    const pages = [];
    const notes = [];
    let ocrPages = 0;
    let scannedSkipped = 0;
    for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        let text = pageToText(tc.items);
        if (text.replace(/\s/g, '').length < 20) {
            if (ocr && ocrPages < maxOcrPages) {
                const o = await onPageOcr(page);
                if (o) { text = o; ocrPages += 1; }
            } else if (!ocr || ocrPages >= maxOcrPages) scannedSkipped += 1;
        }
        pages.push({ pageNumber: i, text });
        page.cleanup();
    }
    await doc.destroy();
    if (scannedSkipped) notes.push(`${scannedSkipped} page(s) with no text layer were not read: ${ocr ? `over the OCR limit of ${maxOcrPages} pages (maxOcrPages)` : 'OCR is off'}`);
    return { format: 'pdf', pages, ocrPages, notes };
}

export async function renderPdfPageToPng(page) {
    const { createCanvas } = await import('@napi-rs/canvas');
    const vp = page.getViewport({ scale: 2 });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    return canvas.toBuffer('image/png');
}

// ---------- OCR ----------
let worker;
export async function ocrImage(png) {
    if (!worker) {
        const { createWorker } = await import('tesseract.js');
        const langPath = require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz').replace(/eng\.traineddata\.gz$/, '');
        worker = await createWorker('eng', 1, { langPath, gzip: true, cacheMethod: 'none', logger: () => {} });
    }
    const { data } = await worker.recognize(png);
    return clean(data.text || '');
}
export async function closeOcr() { if (worker) { await worker.terminate(); worker = null; } }

// ---------- Word ----------
export async function extractDocx(buf) {
    let html;
    try { html = (await mammoth.convertToHtml({ buffer: buf })).value; } catch (e) { throw new Unreadable(`the Word file could not be read (${e.message})`); }
    // Word tables have no header row; the Markdown table plugin needs one, so the first row becomes the header.
    html = html.replace(/<table>(<tbody>)?<tr>([\s\S]*?)<\/tr>/g, (m, tb, row) => `<table><thead><tr>${row.replace(/<td>/g, '<th>').replace(/<\/td>/g, '</th>')}</tr></thead>${tb ?? '<tbody>'}`);
    html = html.replace(/<t([dh])>([\s\S]*?)<\/t\1>/g, (m, t, c) => `<t${t}>${c.replace(/<\/p><p>/g, ' ').replace(/<\/?p>/g, '')}</t${t}>`);
    const markdown = clean(td.turndown(html));
    return { format: 'docx', pages: [{ pageNumber: 1, text: markdown }], ocrPages: 0, notes: ['Word files have no fixed pages, so the whole text is returned as page 1'] };
}

// ---------- PowerPoint ----------
const textRuns = (node, out = [], key = 'a:t') => {
    if (node === null || typeof node !== 'object') return out;
    for (const [k, v] of Object.entries(node)) {
        if (k === key) arr(v).forEach((t) => out.push(typeof t === 'object' ? t['#text'] ?? '' : String(t)));
        else if (typeof v === 'object') arr(v).forEach((c) => textRuns(c, out, key));
    }
    return out;
};
function paragraphs(tree) {
    const out = [];
    const walk = (n) => {
        if (n === null || typeof n !== 'object') return;
        for (const [k, v] of Object.entries(n)) {
            if (k === 'a:p') arr(v).forEach((p) => { const t = textRuns(p).join('').trim(); if (t) out.push(t); });
            else if (typeof v === 'object') arr(v).forEach(walk);
        }
    };
    walk(tree);
    return out;
}
const numKey = (a, b) => Number(a.match(/(\d+)\.xml$/)?.[1]) - Number(b.match(/(\d+)\.xml$/)?.[1]);

export async function extractPptx(zip) {
    const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort(numKey);
    if (!slides.length) throw new Unreadable('no slides found in the PowerPoint file');
    const pages = [];
    for (let i = 0; i < slides.length; i++) {
        const ps = paragraphs(xml.parse(await zip.file(slides[i]).async('string')));
        const n = slides[i].match(/slide(\d+)\.xml/)[1];
        const notesFile = zip.file(`ppt/notesSlides/notesSlide${n}.xml`);
        const notes = notesFile ? paragraphs(xml.parse(await notesFile.async('string'))).filter((t) => !/^\d+$/.test(t)) : [];
        let text = ps.length ? `## Slide ${i + 1}\n\n${ps.map((p, j) => (j === 0 ? `**${p}**` : `- ${p}`)).join('\n')}` : `## Slide ${i + 1}\n\n(no text)`;
        if (notes.length) text += `\n\nSpeaker notes: ${notes.join(' ')}`;
        pages.push({ pageNumber: i + 1, text });
    }
    return { format: 'pptx', pages, ocrPages: 0, notes: [] };
}

// ---------- Excel ----------
const colIndex = (ref) => ref.replace(/\d+/g, '').split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const mdCell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const MAX_ROWS = 10000;

export async function extractXlsx(zip) {
    const shared = [];
    const ss = zip.file('xl/sharedStrings.xml');
    if (ss) arr(xml.parse(await ss.async('string')).sst?.si).forEach((si) => shared.push(textRuns({ x: si }, [], 't').join('')));
    const wb = xml.parse(await zip.file('xl/workbook.xml').async('string'));
    const rels = xml.parse(await zip.file('xl/_rels/workbook.xml.rels').async('string'));
    const target = new Map(arr(rels.Relationships?.Relationship).map((r) => [r['@Id'], r['@Target']]));
    const sheets = arr(wb.workbook?.sheets?.sheet);
    const pages = [];
    const notes = [];
    for (let i = 0; i < sheets.length; i++) {
        const name = sheets[i]['@name'];
        let t = target.get(sheets[i]['@r:id']) ?? `worksheets/sheet${i + 1}.xml`;
        t = t.startsWith('/') ? t.slice(1) : `xl/${t}`;
        const f = zip.file(t);
        if (!f) continue;
        const rows = [];
        let width = 0;
        let cut = false;
        for (const row of arr(xml.parse(await f.async('string')).worksheet?.sheetData?.row)) {
            if (rows.length >= MAX_ROWS) { cut = true; break; }
            const cells = [];
            for (const c of arr(row.c)) {
                const idx = colIndex(c['@r'] ?? 'A1');
                let v = c.v;
                if (c['@t'] === 's') v = shared[Number(c.v)];
                else if (c['@t'] === 'inlineStr') v = textRuns({ x: c.is }, [], 't').join('');
                else if (c['@t'] === 'b') v = c.v === '1' || c.v === 1 ? 'TRUE' : 'FALSE';
                cells[idx] = typeof v === 'object' ? v?.['#text'] ?? '' : v ?? '';
            }
            if (cells.some((x) => x !== undefined && x !== '')) { rows.push(Array.from(cells, (x) => x ?? '')); width = Math.max(width, cells.length); }
        }
        if (cut) notes.push(`sheet "${name}" was cut at ${MAX_ROWS} rows`);
        let text = `## ${name}\n\n`;
        if (rows.length) {
            const pad = (r) => Array.from({ length: width }, (_, k) => mdCell(r[k]));
            text += `| ${pad(rows[0]).join(' | ')} |\n| ${Array(width).fill('---').join(' | ')} |\n${rows.slice(1).map((r) => `| ${pad(r).join(' | ')} |`).join('\n')}`;
        } else text += '(empty sheet)';
        pages.push({ pageNumber: i + 1, text: text.trim() });
    }
    if (!pages.length) throw new Unreadable('no sheets found in the Excel file');
    return { format: 'xlsx', pages, ocrPages: 0, notes };
}

// ---------- EPUB ----------
export async function extractEpub(zip) {
    const container = xml.parse(await zip.file('META-INF/container.xml').async('string'));
    const opfPath = arr(container.container?.rootfiles?.rootfile)[0]?.['@full-path'];
    if (!opfPath || !zip.file(opfPath)) throw new Unreadable('the EPUB has no package file');
    const opf = xml.parse(await zip.file(opfPath).async('string')).package;
    const base = opfPath.includes('/') ? opfPath.replace(/[^/]+$/, '') : '';
    const manifest = new Map(arr(opf.manifest?.item).map((i) => [i['@id'], i['@href']]));
    const pages = [];
    for (const ref of arr(opf.spine?.itemref)) {
        const href = manifest.get(ref['@idref']);
        const f = href && zip.file(decodeURIComponent(base + href));
        if (!f) continue;
        const text = clean(td.turndown(await f.async('string')));
        if (text) pages.push({ pageNumber: pages.length + 1, text });
    }
    if (!pages.length) throw new Unreadable('no readable chapters in the EPUB');
    return { format: 'epub', pages, ocrPages: 0, notes: ['EPUB chapters are returned as pages'] };
}

// ---------- others ----------
export function extractHtml(buf) {
    const html = buf.toString('utf8');
    const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;
    return { format: 'html', pages: [{ pageNumber: 1, text: clean(td.turndown(body)) }], ocrPages: 0, notes: [] };
}
export function extractText(buf, format) {
    let text = buf.toString('utf8');
    if (format === 'csv') {
        const sep = text.split('\n')[0].includes('\t') ? '\t' : ',';
        const rows = text.trim().split(/\r?\n/).map((l) => l.split(sep).map((c) => mdCell(c.replace(/^"|"$/g, ''))));
        if (rows.length > 1) {
            const w = Math.max(...rows.map((r) => r.length));
            const pad = (r) => Array.from({ length: w }, (_, k) => r[k] ?? '');
            text = `| ${pad(rows[0]).join(' | ')} |\n| ${Array(w).fill('---').join(' | ')} |\n${rows.slice(1).map((r) => `| ${pad(r).join(' | ')} |`).join('\n')}`;
        }
    }
    return { format, pages: [{ pageNumber: 1, text: clean(text) }], ocrPages: 0, notes: [] };
}

/** Main entry. `opts`: { ocr: boolean, maxOcrPages, contentType, name } */
export async function extractDocument(buf, opts) {
    let format = detectFormat(buf, opts.contentType, opts.name);
    let zip;
    if (format === 'zip') {
        try { zip = await JSZip.loadAsync(buf); } catch { throw new Unreadable('the file looks like a zip archive but could not be opened'); }
        if (zip.file('word/document.xml')) format = 'docx';
        else if (zip.file('ppt/presentation.xml')) format = 'pptx';
        else if (zip.file('xl/workbook.xml')) format = 'xlsx';
        else if (zip.file('META-INF/container.xml')) format = 'epub';
        else throw new Unsupported('this zip archive is not a Word, PowerPoint, Excel or EPUB file');
    }
    switch (format) {
        case 'pdf': return extractPdf(buf, { ocr: opts.ocr, maxOcrPages: opts.maxOcrPages, onPageOcr: async (p) => ocrImage(await renderPdfPageToPng(p)) });
        case 'docx': return extractDocx(buf);
        case 'pptx': return extractPptx(zip);
        case 'xlsx': return extractXlsx(zip);
        case 'epub': return extractEpub(zip);
        case 'html': return extractHtml(buf);
        case 'text': case 'csv': return extractText(buf, format);
        case 'png': case 'jpeg': case 'gif': case 'bmp': {
            if (!opts.ocr) throw new Unsupported('this is an image and OCR is off, so there is no text to read');
            const text = await ocrImage(buf);
            return { format, pages: [{ pageNumber: 1, text }], ocrPages: 1, notes: [] };
        }
        case 'legacy-office': throw new Unsupported('old binary Office files (.doc, .xls, .ppt) are not supported; save them as .docx, .xlsx or .pptx');
        default: throw new Unsupported('file type not recognised; supported: PDF, Word, PowerPoint, Excel, EPUB, HTML, text, CSV and PNG/JPEG images');
    }
}

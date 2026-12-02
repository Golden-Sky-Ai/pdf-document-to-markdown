// Builds the test documents into tests/fixtures/ (run by run_tests.js). No downloads: every file is made here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { createCanvas } from '@napi-rs/canvas';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

function pdf(objs) { // objs: array of strings/Buffers for objects 1..n
    const parts = [Buffer.from('%PDF-1.4\n')];
    const offsets = [];
    let len = parts[0].length;
    objs.forEach((o, i) => {
        offsets.push(len);
        const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o), Buffer.from('\nendobj\n')]);
        parts.push(b); len += b.length;
    });
    const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
    parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${len}\n%%EOF\n`));
    return Buffer.concat(parts);
}
const stream = (s) => `<< /Length ${Buffer.byteLength(s)} >>\nstream\n${s}\nendstream`;

function textPdf(pageTexts) {
    const n = pageTexts.length;
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pageTexts.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    pageTexts.forEach((lines, i) => {
        objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
        const body = `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`;
        objs.push(stream(body));
    });
    return pdf(objs);
}

function textPng(lines, w = 900, h = 300) {
    const c = createCanvas(w, h);
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#000'; x.font = 'bold 44px sans-serif';
    lines.forEach((l, i) => x.fillText(l, 40, 80 + i * 70));
    return c;
}

function scannedPdf(pageLinesList) {
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pageLinesList.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pageLinesList.length} >>`];
    pageLinesList.forEach((lines, i) => {
        const jpg = textPng(lines, 1200, 800).toBuffer('image/jpeg', 90);
        objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /XObject << /Im0 ${4 + i * 3} 0 R >> >> /Contents ${5 + i * 3} 0 R >>`);
        objs.push(Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1200 /Height 800 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`), jpg, Buffer.from('\nendstream')]));
        objs.push(stream('q 600 0 0 400 0 0 cm /Im0 Do Q'));
    });
    return pdf(objs);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
async function zipOf(files) { const z = new JSZip(); for (const [k, v] of Object.entries(files)) z.file(k, v); return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }); }

export async function build() {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const w = (n, b) => fs.writeFileSync(path.join(dir, n), b);
    w('report.pdf', textPdf([['Quarterly Report Alpha', 'Revenue grew 12 percent in Q3.', '', 'Second paragraph about margins.'], ['Page two heading Bravo', 'Closing remarks and next steps.']]));
    w('scanned.pdf', scannedPdf([['INVOICE 48213', 'Total due 1250 EUR']]));
    w('scanned3.pdf', scannedPdf([['PAGE ONE ZEBRA'], ['PAGE TWO MANGO'], ['PAGE THREE CEDAR']]));
    w('blank.pdf', pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>']));
    w('corrupt.pdf', Buffer.from('%PDF-1.4\nthis is not a real pdf at all\n%%EOF'));
    w('photo.png', textPng(['HELLO OCR WORLD', 'Receipt 7791']).toBuffer('image/png'));
    w('blankimage.png', (() => { const c = createCanvas(300, 200); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 200); return c.toBuffer('image/png'); })());
    const ct = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>';
    w('letter.docx', await zipOf({
        '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Contract Summary Delta</w:t></w:r></w:p>
<w:p><w:r><w:t>The supplier will deliver widgets by March.</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Price</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>Widget</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>42</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
</w:body></w:document>`,
    }));
    w('deck.pptx', await zipOf({
        '[Content_Types].xml': ct, 'ppt/presentation.xml': '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>',
        'ppt/slides/slide1.xml': '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Launch Plan Echo</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:txBody><a:p><a:r><a:t>Ship in June</a:t></a:r></a:p><a:p><a:r><a:t>Hire two engineers</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
        'ppt/slides/slide2.xml': '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Budget Foxtrot</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
        'ppt/notesSlides/notesSlide2.xml': '<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Mention the audit</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>',
    }));
    w('sheet.xlsx', await zipOf({
        '[Content_Types].xml': ct,
        'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Costs" sheetId="2" r:id="rId2"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="worksheets/sheet2.xml"/></Relationships>',
        'xl/sharedStrings.xml': '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Region</t></si><si><t>Revenue</t></si><si><t>North Golf</t></si><si><t>South | Hotel</t></si></sst>',
        'xl/worksheets/sheet1.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>1500</v></c></row><row r="3"><c r="A3" t="s"><v>3</v></c><c r="C3"><v>9</v></c></row></sheetData></worksheet>',
        'xl/worksheets/sheet2.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Rent India</t></is></c></row></sheetData></worksheet>',
    }));
    w('book.epub', await zipOf({
        'mimetype': 'application/epub+zip',
        'META-INF/container.xml': '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        'OEBPS/content.opf': '<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="c1" href="ch1.xhtml"/><item id="c2" href="ch2.xhtml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
        'OEBPS/ch1.xhtml': '<html><body><h1>Chapter Juliet</h1><p>It was a dark night.</p></body></html>',
        'OEBPS/ch2.xhtml': '<html><body><h1>Chapter Kilo</h1><p>Morning came.</p></body></html>',
    }));
    w('page.html', '<html><head><title>T</title><style>.x{color:red}</style><script>var hidden="SCRIPTTEXT"</script></head><body><h1>HTML Heading Lima</h1><p>Some <b>bold</b> words.</p><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>');
    w('notes.txt', 'Plain text Mike\nsecond line');
    w('data.csv', 'name,qty\nbolt,5\nnut,7\n');
    w('legacy.doc', Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(512)]));
    w('weird.bin', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0, 0, 0xfe]));
    w('empty.pdf', Buffer.alloc(0));
    w('big.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2 * 1024 * 1024, 32)]));
    w('notazip.docx', Buffer.concat([Buffer.from('PK'), Buffer.from('garbage garbage garbage')]));
    const manyPages = Array.from({ length: 12 }, (_, i) => [`Many pages test number ${i + 1}`]);
    w('many.pdf', textPdf(manyPages));
    return dir;
}
if (process.argv[1]?.endsWith('fixtures.js')) console.log(await build());

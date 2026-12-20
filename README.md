# PDF & Document to Markdown: Text, Tables, OCR for RAG

[![Run on Apify](https://apify.com/ext/run-on-apify.png)](https://apify.com/goldensky_api/pdf-document-to-markdown)

Turn PDF, Word, PowerPoint, Excel, EPUB and scanned files into clean Markdown with tables and page citations. OCR runs only on pages with no text. Failed files are free.

This repository is the full source of the [PDF & Document to Markdown: Text, Tables, OCR for RAG](https://apify.com/goldensky_api/pdf-document-to-markdown) Actor on Apify. Run it there with nothing to install and pay
only for results, or run it yourself from this code.

## Quick start

Get an Apify API token (free account) and call the Actor. It returns the results as JSON.

**curl**
```bash
curl -X POST "https://api.apify.com/v2/acts/goldensky_api~pdf-document-to-markdown/run-sync-get-dataset-items?token=$APIFY_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"urls": [{"url": "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"}, {"url": "https://www.irs.gov/pub/irs-pdf/fw9.pdf"}]}'
```

**Python** (`pip install apify-client`)
```python
from apify_client import ApifyClient

client = ApifyClient("YOUR_APIFY_TOKEN")
run = client.actor("goldensky_api/pdf-document-to-markdown").call(run_input={
  "urls": [
    {
      "url": "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"
    },
    {
      "url": "https://www.irs.gov/pub/irs-pdf/fw9.pdf"
    }
  ]
})
for item in client.dataset(run["defaultDatasetId"]).iterate_items():
    print(item)
```

**JavaScript** (`npm install apify-client`)
```javascript
import { ApifyClient } from 'apify-client';

const client = new ApifyClient({ token: 'YOUR_APIFY_TOKEN' });
const run = await client.actor('goldensky_api/pdf-document-to-markdown').call({
  "urls": [
    {
      "url": "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"
    },
    {
      "url": "https://www.irs.gov/pub/irs-pdf/fw9.pdf"
    }
  ]
});
const { items } = await client.dataset(run.defaultDatasetId).listItems();
console.log(items);
```

**n8n, Make, Zapier:** use Apify's own app with the action "Run Actor" and the Actor `goldensky_api/pdf-document-to-markdown`.

**Run it yourself:** `npm install`, then `npx apify-cli run` with your input in `storage/key_value_stores/default/INPUT.json`.

---

## Guides

- [Convert PDF to Markdown for RAG](guides/convert-pdf-to-markdown-for-rag.md)
- [DOCX to Markdown API: Word, PowerPoint and Excel Through the Same Call as PDFs](guides/docx-to-markdown-api.md)
- [Extract Tables from PDF to Markdown](guides/extract-tables-from-pdf-to-markdown.md)
- [LangChain PDF Loader Alternative: Markdown With Page Numbers From a Hosted API](guides/langchain-pdf-loader-alternative.md)
- [OCR Scanned PDF to Text API](guides/ocr-scanned-pdf-to-text-api.md)
- [PDF to Markdown in Python](guides/pdf-to-markdown-python.md)

---

# PDF & Document to Markdown: Text, Tables, OCR for RAG

**Turn PDF, Word, PowerPoint, Excel, EPUB, HTML and scanned files into clean Markdown, with tables and page citations.** Give it links, get one result per file. Scanned pages are read with OCR automatically, and only the pages that need it. **Failed files are free: you pay only for a file that returns text.**

From $0.003 per document (volume tiers go down to $0.0021). No proxy, no browser, no AI model and no API key needed, so there are no hidden costs on top.

## What you get

- **Markdown** with headings, lists and tables (Word tables, Excel sheets and HTML tables become Markdown tables).
- **Page by page text** with page numbers, for citations in RAG and search. PowerPoint slides, Excel sheets and EPUB chapters are returned as pages. Speaker notes are included.
- **OCR for scans.** A PDF page with no text layer is rendered and read automatically. PNG and JPEG files are read too. English text.
- **Counts:** pages, words, characters, OCR pages, file name and type, final link after redirects.
- **A clear status on every file**, so a batch of 1,000 never hides a failure.

## Price (checked 2026-11-17)

| Actor | Price per PDF | Scanned pages |
|---|---|---|
| **This Actor** | **$0.003** (Free/Bronze), $0.0026 Silver, $0.0021 Gold | **+1 document per 5 OCR pages** (about $0.0006 a page) |
| automation-lab/pdf-text-extractor | $0.00345 (Free) | not offered |
| lergassy/document-text-extractor | $0.0035 + $0.00015 per page | $0.01 per OCR page |
| memo23/pdf-text-extractor | $0.005 | $0.015 per OCR page |
| gochujang/pdf-text-extractor | $0.02 + $0.001 per page | not itemised |

Prices are read from each Actor's Store page and change; check before you compare. A 100-page text PDF costs one document here.

## Failed files are free

You are charged only for a file that produced text. These are always free: the link returns an error (404, 500), the site shows a bot check or refuses the download, the download times out, the file is too big, the file is empty, damaged, password protected, an old binary Office file (.doc, .xls, .ppt) or a file type we do not read, a scan with OCR off, and links we refuse for safety. Each one is a row with a `status` and a `message` saying why.

## Supported files

PDF · Word `.docx` · PowerPoint `.pptx` · Excel `.xlsx` · EPUB · HTML · plain text and Markdown · CSV/TSV · PNG and JPEG (OCR). Links to your own files on Google Drive and Dropbox work (share links are turned into download links). Not supported: old `.doc` / `.xls` / `.ppt` (save them as the new format), password-protected files, handwriting.

## Input

| Field | What it does |
|---|---|
| `urls` | Links to the files (required). |
| `ocr` | `auto` (default) reads scanned pages and images; `off` never runs OCR. |
| `maxOcrPages` | Most OCR pages per file (default 10). |
| `includePages` | Add the page-by-page list (default on). |
| `maxDocuments` | Most files per run (default 100); extra files are skipped, not charged. |
| `maxFileMb` | Largest file (default 30 MB). |
| `timeoutSecs` | Download timeout (default 60). |

```json
{ "urls": [{ "url": "https://arxiv.org/pdf/1706.03762" }], "ocr": "auto" }
```

## Output (one row per file)

```json
{
  "url": "https://arxiv.org/pdf/1706.03762",
  "fileName": "1706.03762",
  "status": "success",
  "format": "pdf",
  "pageCount": 15,
  "wordCount": 6200,
  "ocrPages": 0,
  "markdown": "Attention Is All You Need ...",
  "pages": [{ "pageNumber": 1, "text": "..." }],
  "charged": true,
  "units": 1
}
```

`status` is one of `success`, `http_error`, `blocked`, `timeout`, `too_large`, `unsupported_format`, `unreadable`, `no_text`, `refused`, `skipped`, `error`. Only `success` is charged. If no file in a run produces text, the run itself is marked failed, so you notice it.

## For AI agents and MCP

Call this Actor from Claude, Cursor or any MCP client through Apify's MCP server (`actors/<this-actor>`). Pass `urls`; read `markdown` for the whole document or `pages[].text` with `pageNumber` to cite the page. Check `status` before using `markdown`. It never calls a model, so results are the same every time.

## Good to know

- PDF tables are returned as text lines in reading order, not rebuilt as Markdown tables. Word, Excel and HTML tables are real Markdown tables.
- Text is returned as the file stores it. A PDF made of scanned images with OCR off returns `no_text` and is free.
- We never get around a bot check or CAPTCHA, never log in, and refuse links to private networks, social networks, video platforms, search-result pages and AI chat apps. Your files are processed inside your own run and nothing is kept.
- OCR is English only in this version.

## Use cases

PDF to text for RAG pipelines and LLM context · invoices and receipts to text · contracts and reports to Markdown · PowerPoint and Word to text for search indexes · Excel to Markdown tables · EPUB to text · bulk document conversion by link.

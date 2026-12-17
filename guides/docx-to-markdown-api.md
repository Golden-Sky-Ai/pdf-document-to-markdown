# DOCX to Markdown API: Word, PowerPoint and Excel Through the Same Call as PDFs

You can turn a link to a Word, PowerPoint or Excel file into clean Markdown with one API call, and use the same call for PDFs. You send a list of URLs. You get back one result per file, with the Markdown, the page-by-page text, a word count and a status that says whether the file was read. This guide uses the Apify Actor `goldensky_api/pdf-document-to-markdown`, and shows curl, Python and JavaScript.

## Why this way

- **One call for every format.** The Actor reads PDF, Word `.docx`, PowerPoint `.pptx`, Excel `.xlsx`, EPUB, HTML, plain text, Markdown, CSV/TSV, and PNG and JPEG images. You do not pick a converter per file type.
- **Tables stay tables.** Word tables, Excel sheets and HTML tables come back as Markdown tables.
- **Pages for citations.** PowerPoint slides, Excel sheets and EPUB chapters are returned as pages, with speaker notes included. That gives you something to cite in a search or RAG pipeline.
- **No keys or models.** No proxy, browser, AI model or extra API key is needed, and the result is the same every time.
- **A status on every file.** A batch of 1,000 never hides a failure, and you only pay for a file that returned text.

Limits to know first: you send links, not uploads. Links to your own files on Google Drive and Dropbox work, because share links are turned into download links. Old `.doc`, `.xls` and `.ppt` files are not read (save them as `.docx`, `.xlsx`, `.pptx`), and neither are password-protected files or handwriting.

## Steps

### 1. The input

This is the exact input used for the run shown below:

```json
{
  "urls": [
    {
      "url": "https://www.irs.gov/pub/irs-pdf/f1040.pdf"
    }
  ],
  "maxOcrPages": 2
}
```

`urls` is the only required field. `maxOcrPages` caps the OCR pages read per file (default 10). To convert a Word file, put its link in `urls` instead. Other fields you may want: `includePages` (page-by-page list, on by default), `maxDocuments` (default 100 files per run), `maxFileMb` (default 30) and `timeoutSecs` (download timeout, default 60).

### 2. curl

This waits for the run and returns the results directly:

```bash
curl -X POST \
  "https://api.apify.com/v2/acts/goldensky_api~pdf-document-to-markdown/run-sync-get-dataset-items" \
  -H "Authorization: Bearer YOUR_APIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "urls": [{ "url": "https://www.irs.gov/pub/irs-pdf/f1040.pdf" }],
    "maxOcrPages": 2
  }'
```

### 3. Python (apify-client)

```python
from apify_client import ApifyClient

client = ApifyClient("YOUR_APIFY_TOKEN")

run = client.actor("goldensky_api/pdf-document-to-markdown").call(
    run_input={
        "urls": [{"url": "https://www.irs.gov/pub/irs-pdf/f1040.pdf"}],
        "maxOcrPages": 2,
    }
)

for item in client.dataset(run["defaultDatasetId"]).iterate_items():
    if item["status"] == "success":
        print(item["fileName"], item["pageCount"], item["wordCount"])
        print(item["markdown"][:200])
    else:
        print(item["url"], item["status"], item["message"])
```

### 4. JavaScript (apify-client)

```javascript
import { ApifyClient } from 'apify-client';

const client = new ApifyClient({ token: 'YOUR_APIFY_TOKEN' });

const run = await client.actor('goldensky_api/pdf-document-to-markdown').call({
  urls: [{ url: 'https://www.irs.gov/pub/irs-pdf/f1040.pdf' }],
  maxOcrPages: 2,
});

const { items } = await client.dataset(run.defaultDatasetId).listItems();
for (const item of items) {
  if (item.status === 'success') {
    console.log(item.fileName, item.pageCount, item.wordCount);
  } else {
    console.log(item.url, item.status, item.message);
  }
}
```

Always check `status` before you use `markdown`. Only `success` returns text.

## What comes back

The run above used a PDF, the IRS Form 1040, so the sample is a PDF and not a Word file. It returned one item, because one link went in. Long text is cut with `...` here:

```json
{
  "url": "https://www.irs.gov/pub/irs-pdf/f1040.pdf",
  "fileName": "f1040.pdf",
  "status": "success",
  "message": null,
  "format": "pdf",
  "pageCount": 2,
  "wordCount": 2377,
  "charCount": 10780,
  "ocrPages": 0,
  "markdown": "Form1040 2026U.S. Individual Income Tax Return\nDepartment of the Treasury\u2014Internal Revenue Service\nOMB No. 1545-0074 IRS Use Only ...",
  "pages": [
    { "pageNumber": 1, "text": "Form1040 2026U.S. Individual Income Tax Return\nDepartment of the Treasury ..." },
    { "pageNumber": 2, "text": "Form 1040 (2026) Page 2\n\nTax and\nCredits\n11b Amount from line 11a ..." }
  ],
  "truncated": false,
  "httpStatus": 200,
  "finalUrl": "https://www.irs.gov/pub/irs-pdf/f1040.pdf",
  "charged": true,
  "units": 1,
  "notes": [],
  "processedAt": "2026-12-17T04:00:36.427Z"
}
```

A Word, PowerPoint or Excel link returns a row with the same shape. `format` and `fileName` tell you which file it was, `markdown` holds the whole document, and `pages[].text` with `pageNumber` gives you the pieces to cite. `ocrPages` was 0 here because this PDF has a text layer, so no OCR ran.

One difference to know: PDF tables are returned as text lines in reading order, not rebuilt as Markdown tables. That is why the form above reads as lines. Word, Excel and HTML tables are real Markdown tables.

## Cost

From the Actor's price list: $0.003 per document on the Free and Bronze tiers, $0.0026 on Silver and $0.0021 on Gold. A scanned page adds to this: every 5 OCR pages count as one extra document, about $0.0006 a page. Failed files are free.

- **This run:** one file, 2 pages, 0 OCR pages, `units: 1`, so $0.003 at the Free/Bronze price.
- **1,000 results:** $3.00 at Free/Bronze, $2.60 at Silver, $2.10 at Gold, if every file is text and none needs OCR.

A 100-page text PDF still costs one document. You pay only for a file that returns text, so a dead link, a bot check, a timeout, a damaged or password-protected file, or an old binary Office file costs nothing, and each comes back as a row with a `status` and a `message`.

## Next

- **Feed a RAG or search index.** Read `pages[].text` with `pageNumber` so every chunk you store carries the page it came from. PowerPoint slides and Excel sheets count as pages too.
- **Call it from an AI agent.** Claude, Cursor or any MCP client can run the Actor through Apify's MCP server and read `markdown` for a whole document.

[Run it on Apify](https://apify.com/goldensky_api/pdf-document-to-markdown)

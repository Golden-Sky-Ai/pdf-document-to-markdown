# PDF to Markdown in Python

This guide converts a PDF link into Markdown text from Python, with no PDF library and no OCR engine installed on your machine. You send a URL to an Apify Actor and get back one row per file: the whole document as `markdown`, a `pages` list with a page number on each entry, and counts for pages, words and characters. The only package you need in Python is `apify-client`.

## Why this way

Local PDF-to-text code usually means choosing a parser, then adding an OCR engine for scanned pages, then keeping both working on every machine that runs your script. Here the work happens in an Apify run, and your code only sends links and reads rows.

Points from the Actor's own README:

- It makes no model calls, so the same file gives the same result every time.
- A PDF page with no text layer is read with OCR automatically, and only that page. OCR is English only.
- Every file comes back with a `status`. Check it before you use `markdown`.
- You pay only for a file that returns text. A 404, a bot check, a damaged file or a password-protected file is a free row with a `message` saying why.

One limit to know first: PDF tables come back as text lines in reading order, not rebuilt as Markdown tables. Word, Excel and HTML tables do become real Markdown tables.

## Steps

### 1. The input

This is the exact input used for the run shown below. The file is a PDF on arXiv. `maxOcrPages` caps OCR work per file at 2 pages (the default is 10).

```json
{
  "urls": [
    {
      "url": "https://arxiv.org/pdf/2005.11401"
    }
  ],
  "maxOcrPages": 2
}
```

### 2. Call it with curl

```bash
curl -X POST \
  "https://api.apify.com/v2/acts/goldensky_api~pdf-document-to-markdown/run-sync-get-dataset-items?token=YOUR_APIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"urls":[{"url":"https://arxiv.org/pdf/2005.11401"}],"maxOcrPages":2}'
```

### 3. Call it with Python

Install the client with `pip install apify-client`, then:

```python
from apify_client import ApifyClient

client = ApifyClient("YOUR_APIFY_TOKEN")

run = client.actor("goldensky_api/pdf-document-to-markdown").call(
    run_input={
        "urls": [{"url": "https://arxiv.org/pdf/2005.11401"}],
        "maxOcrPages": 2,
    }
)

for item in client.dataset(run["defaultDatasetId"]).iterate_items():
    if item["status"] != "success":
        print(item["url"], item["status"], item["message"])
        continue
    with open(item["fileName"] + ".md", "w", encoding="utf-8") as f:
        f.write(item["markdown"])
    print(item["fileName"], item["pageCount"], "pages")
```

### 4. Call it with JavaScript

Install the client with `npm install apify-client`, then:

```javascript
import { ApifyClient } from "apify-client";

const client = new ApifyClient({ token: "YOUR_APIFY_TOKEN" });

const run = await client.actor("goldensky_api/pdf-document-to-markdown").call({
  urls: [{ url: "https://arxiv.org/pdf/2005.11401" }],
  maxOcrPages: 2,
});

const { items } = await client.dataset(run.defaultDatasetId).listItems();
for (const item of items) {
  if (item.status !== "success") {
    console.log(item.url, item.status, item.message);
    continue;
  }
  console.log(item.fileName, item.pageCount, "pages");
}
```

## What comes back

The run returned one item for one PDF: a 19-page paper on arXiv, read as a PDF with no OCR needed. Long text is cut here with `...`.

```json
{
  "url": "https://arxiv.org/pdf/2005.11401",
  "fileName": "2005.11401v4.pdf",
  "status": "success",
  "message": null,
  "format": "pdf",
  "pageCount": 19,
  "wordCount": 10053,
  "charCount": 69556,
  "ocrPages": 0,
  "markdown": "Retrieval-Augmented Generation for\nKnowledge-Intensive NLP Tasks\n\nPatrick Lewis\n†‡, Ethan Perez?,\n\nAleksandra Piktus\n†, Fabio Petroni†, ...",
  "pages": [
    {
      "pageNumber": 1,
      "text": "Retrieval-Augmented Generation for\nKnowledge-Intensive NLP Tasks\n\nPatrick Lewis\n†‡, Ethan Perez?, ..."
    },
    {
      "pageNumber": 2,
      "text": "The Divine\nComedy (x) q\nQuery\nEncoder\n\nq(x)\n\nMIPS pθ\nGenerator pθ\n(Parametric)\n..."
    }
  ],
  "truncated": false,
  "httpStatus": 200,
  "finalUrl": "https://arxiv.org/pdf/2005.11401",
  "charged": true,
  "units": 1,
  "notes": [],
  "processedAt": "2026-12-14T04:00:55.492Z"
}
```

The `pages` list in this run has 19 entries, one per page; two are shown. The text of this PDF comes back as plain lines in reading order, with no `#` heading marks added. Page 2 holds a figure, and its labels come back as short text lines.

## Cost

From the README: $0.003 per document on the Free and Bronze tiers, $0.0026 on Silver and $0.0021 on Gold. Scanned pages add 1 document per 5 OCR pages, about $0.0006 a page.

- This run: 1 PDF, 0 OCR pages, `units` of 1, so $0.003.
- 1,000 results: $3.00 on Free or Bronze, $2.60 on Silver, $2.10 on Gold, if none of them need OCR.

Files that fail cost nothing. A 100-page text PDF counts as one document.

## Next

- Use `pages[].text` with `pageNumber` when you split text for search or RAG and want each chunk to point back to a page.
- Send a list of links in `urls` to convert a batch. `maxDocuments` (default 100) caps how many files one run takes, and extra files are skipped, not charged.

[Run it on Apify](https://apify.com/goldensky_api/pdf-document-to-markdown)

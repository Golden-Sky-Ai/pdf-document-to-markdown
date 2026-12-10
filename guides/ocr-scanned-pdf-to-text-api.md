# OCR Scanned PDF to Text API

This guide shows how to turn a PDF into text and Markdown with one API call, including PDFs that are scans. You send a link, you get back one row per file with the Markdown, the text of each page, and counts for pages, words and OCR pages. It runs on the Apify platform through the Actor `goldensky_api/pdf-document-to-markdown`.

## Why this way

A scanned PDF has no text layer. Each page is a picture, so a normal text extractor returns nothing. The fix is OCR, which reads the picture. OCR is slower and costs more than reading text that is already in the file.

This Actor does not OCR everything. With `"ocr": "auto"`, a PDF page that has no text layer is rendered and read with OCR, and pages that already have text are read directly. So a 100-page text PDF stays on the fast, cheap path, and a scan gets OCR only where it needs it.

Three more things that matter for a pipeline:

- You cap the OCR work per file with `maxOcrPages`, so one huge scan cannot surprise you.
- Every file gets a `status`, so a batch never hides a failure.
- Files that fail are free. You pay only for a file that returns text.

OCR is English only in this version, and handwriting is not supported.

## Steps

### 1. The input

This is the exact input used for the sample run below:

```json
{
  "urls": [
    {
      "url": "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"
    }
  ],
  "ocr": "auto",
  "maxOcrPages": 2
}
```

`urls` is required. `ocr` is `auto` (the default) or `off`. `maxOcrPages` is the most OCR pages per file (default 10).

### 2. Call it with curl

This runs the Actor and returns the dataset items in one request. Replace `YOUR_APIFY_TOKEN` with your own token.

```bash
curl -X POST \
  "https://api.apify.com/v2/acts/goldensky_api~pdf-document-to-markdown/run-sync-get-dataset-items?token=YOUR_APIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "urls": [
      { "url": "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf" }
    ],
    "ocr": "auto",
    "maxOcrPages": 2
  }'
```

For large batches, start a normal run instead and read the dataset when it finishes, because the synchronous endpoint is meant for short runs.

### 3. Call it with Python

```bash
pip install apify-client
```

```python
from apify_client import ApifyClient

client = ApifyClient("YOUR_APIFY_TOKEN")

run_input = {
    "urls": [
        {"url": "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"}
    ],
    "ocr": "auto",
    "maxOcrPages": 2,
}

run = client.actor("goldensky_api/pdf-document-to-markdown").call(run_input=run_input)

for item in client.dataset(run["defaultDatasetId"]).iterate_items():
    if item["status"] == "success":
        print(item["fileName"], item["ocrPages"], item["markdown"][:200])
    else:
        print(item["url"], item["status"], item["message"])
```

### 4. Call it with JavaScript

```bash
npm install apify-client
```

```javascript
import { ApifyClient } from 'apify-client';

const client = new ApifyClient({ token: 'YOUR_APIFY_TOKEN' });

const input = {
  urls: [
    { url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf' },
  ],
  ocr: 'auto',
  maxOcrPages: 2,
};

const run = await client.actor('goldensky_api/pdf-document-to-markdown').call(input);
const { items } = await client.dataset(run.defaultDatasetId).listItems();

for (const item of items) {
  if (item.status === 'success') {
    console.log(item.fileName, item.ocrPages, item.markdown.slice(0, 200));
  } else {
    console.log(item.url, item.status, item.message);
  }
}
```

Always check `status` before you use `markdown`.

## What comes back

The sample file is a one-page PDF, `dummy.pdf`, from the W3C. The run returned one item, shown here as it came back (only a few bookkeeping fields trimmed):

```json
{
  "url": "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
  "fileName": "dummy.pdf",
  "status": "success",
  "message": null,
  "format": "pdf",
  "pageCount": 1,
  "wordCount": 3,
  "charCount": 14,
  "ocrPages": 1,
  "markdown": "Dummy PDF file",
  "pages": [
    { "pageNumber": 1, "text": "Dummy PDF file" }
  ],
  "truncated": false,
  "httpStatus": 200,
  "charged": true,
  "units": 2
}
```

Points worth reading:

- `ocrPages` is 1: the run reported one page as read with OCR. This is a tiny test file, so it shows the fields and the billing, not a large mixed document.
- `pages` gives text per page with `pageNumber`, which you can use as a citation.
- `charged` is `true` and `units` is 2, which is explained next.

This sample has a single item, so there are no other rows to show. A failed file would come back as a row with a `status` such as `http_error`, `no_text` or `unreadable` and a `message` explaining why.

## Cost

From the README: $0.003 per document on the Free and Bronze tiers ($0.0026 Silver, $0.0021 Gold). Scanned pages add 1 document per 5 OCR pages, about $0.0006 a page.

- **This run:** `units` was 2, one for the document and one for its OCR page. At $0.003 a unit that is $0.006.
- **1,000 text PDFs (no OCR):** 1,000 units, so $3.00 on Free/Bronze, $2.60 on Silver, $2.10 on Gold. A 100-page text PDF still counts as one document.
- **1,000 scanned PDFs of 5 OCR pages or fewer each, if every one costs 2 units like this run:** 2,000 units, so $6.00 on Free/Bronze. Longer scans add 1 unit for every further 5 OCR pages.
- **Failed files:** free.

## Next

- **RAG and search:** read `pages[].text` with `pageNumber` to cite the exact page an answer came from.
- **Other file types:** the same call reads Word, PowerPoint, Excel, EPUB, HTML, CSV and PNG or JPEG images (OCR), so one pipeline can take a mixed folder of links.

[Run it on Apify](https://apify.com/goldensky_api/pdf-document-to-markdown)

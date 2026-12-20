# LangChain PDF Loader Alternative: Markdown With Page Numbers From a Hosted API

This guide shows how to feed LangChain or LlamaIndex from a hosted Apify Actor instead of a local PDF loader. You send a link to a file and get back Markdown for the whole document, plus a `pages` list where every entry carries its page number. You then turn each page into a document for your splitter or index. Nothing is installed on your machine except `apify-client`.

## Why this way

A local loader means picking a parser, adding an OCR engine for scans, and keeping both working on every machine that runs your pipeline. Here the work runs in an Apify run and your code only sends links and reads rows.

From the Actor's README:

- It calls no AI model, so the same file gives the same result every time.
- Page by page text comes with page numbers, so chunks can carry a page citation.
- A PDF page with no text layer is read with OCR automatically, and only that page. OCR is English only.
- Each file returns a `status`. Check it before you use `markdown`.
- Word, Excel and HTML tables become real Markdown tables. PDF tables are returned as text lines in reading order, not rebuilt as Markdown tables. If your tables live in PDFs, plan for that.
- It also reads `.docx`, `.pptx`, `.xlsx`, EPUB, HTML, CSV and PNG/JPEG, so one step can cover a mixed folder of links.

## Steps

### 1. The input

This is the exact input used for the run shown below. `maxOcrPages` caps OCR pages per file at 2. `ocr` was left at its default, `auto`.

```json
{
  "urls": [
    {
      "url": "https://arxiv.org/pdf/1706.03762"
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
  -d '{"urls":[{"url":"https://arxiv.org/pdf/1706.03762"}],"maxOcrPages":2}'
```

### 3. Call it from Python

```python
from apify_client import ApifyClient
from langchain_core.documents import Document

client = ApifyClient("YOUR_APIFY_TOKEN")
run = client.actor("goldensky_api/pdf-document-to-markdown").call(
    run_input={
        "urls": [{"url": "https://arxiv.org/pdf/1706.03762"}],
        "maxOcrPages": 2,
    }
)

docs = []
for item in client.dataset(run["defaultDatasetId"]).iterate_items():
    if item["status"] != "success":
        print(item["url"], item["status"], item["message"])
        continue
    for page in item["pages"]:
        docs.append(Document(
            page_content=page["text"],
            metadata={"source": item["url"], "page": page["pageNumber"]},
        ))
```

For LlamaIndex, build `llama_index.core.Document(text=page["text"], metadata=...)` in the same loop.

### 4. Call it from JavaScript

```javascript
import { ApifyClient } from "apify-client";

const client = new ApifyClient({ token: "YOUR_APIFY_TOKEN" });
const run = await client.actor("goldensky_api/pdf-document-to-markdown").call({
  urls: [{ url: "https://arxiv.org/pdf/1706.03762" }],
  maxOcrPages: 2,
});

const { items } = await client.dataset(run.defaultDatasetId).listItems();
for (const item of items) {
  if (item.status !== "success") continue;
  for (const page of item.pages) {
    console.log(item.url, page.pageNumber, page.text.length);
  }
}
```

## What comes back

The input above is a PDF (the "Attention Is All You Need" paper on arXiv). The run returned one row for it, with `status` `success`. Long text is cut with `...` here, and the `pages` list is cut to the first three of its 15 pages.

```json
{
  "url": "https://arxiv.org/pdf/1706.03762",
  "fileName": "1706.03762v7.pdf",
  "status": "success",
  "message": null,
  "format": "pdf",
  "pageCount": 15,
  "wordCount": 6102,
  "charCount": 39786,
  "ocrPages": 0,
  "markdown": "Provided proper attribution is provided, Google hereby grants permission to\nreproduce the tables and figures in this paper solely for use in journalistic or\nscholarly works.\n\nAttention Is All You Need\n\nAshish Vaswani\n...",
  "pages": [
    { "pageNumber": 1, "text": "Provided proper attribution is provided, Google hereby grants permission to\nreproduce ...\n\nAttention Is All You Need\n\nAshish Vaswani\n..." },
    { "pageNumber": 2, "text": "1 Introduction\n\nRecurrent neural networks, long short-term memory [13] and gated recurrent [7] neural networks\nin particular, ..." },
    { "pageNumber": 3, "text": "Figure 1: The Transformer - model architecture.\n\nThe Transformer follows this overall architecture using stacked self-attention and point-wise, fully\n..." }
  ],
  "truncated": false,
  "httpStatus": 200,
  "finalUrl": "https://arxiv.org/pdf/1706.03762",
  "charged": true,
  "units": 1,
  "notes": []
}
```

`pageNumber` is what you put in chunk metadata for citations. `ocrPages` was 0 because every page had a text layer.

## Cost

The README prices a document at $0.003 on the Free and Bronze plans, $0.0026 on Silver and $0.0021 on Gold. Scanned pages add one document for every 5 OCR pages. A 100-page text PDF costs one document.

- This run: one PDF, 15 pages, 0 OCR pages, `units` 1. That is $0.003 on Free or Bronze.
- 1,000 results with no OCR: $3.00 on Free or Bronze, $2.60 on Silver, $2.10 on Gold.

You pay only for a file that returns text. A 404, a bot check, a damaged or password-protected file comes back as a free row with a `message`. Prices change, so check the Store page before you budget.

## Next

- Run the same call over a mixed list of Word, PowerPoint and Excel links. Excel sheets and slides come back as pages, and their tables are real Markdown tables.
- Call the Actor from Claude, Cursor or any MCP client through Apify's MCP server. Pass `urls`, read `pages[].text` with `pageNumber` to cite the page.

[Run it on Apify](https://apify.com/goldensky_api/pdf-document-to-markdown)

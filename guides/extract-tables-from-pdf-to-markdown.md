# Extract Tables from PDF to Markdown

This guide shows how to send a PDF link to the PDF & Document to Markdown Actor on Apify and get back the text page by page, including the numbers in its tables, in a form you can turn into a Markdown table for an LLM or a spreadsheet. It also says plainly what the Actor does with PDF tables, because that is the part people usually get wrong.

## Why this way

The Actor returns one result per file, with Markdown for the whole document and a `pages` list with page numbers. It needs no proxy, no browser and no API key for a model, and it never calls a model, so the same file gives the same text every time.

One limit matters here. PDF tables come back as text lines in reading order, not as Markdown tables. Word, Excel and HTML tables become real Markdown tables, but PDF tables do not. If your table has a fixed grid, one line of text per row is enough to rebuild it with a few lines of code, and the example below does that.

## Steps

The input used for this guide, an IRS Form W-4 PDF, with OCR capped at 2 pages per file:

```json
{
  "urls": [
    { "url": "https://www.irs.gov/pub/irs-pdf/fw4.pdf" }
  ],
  "maxOcrPages": 2
}
```

Use the Actor id `goldensky_api/pdf-document-to-markdown` and your own token in place of `YOUR_APIFY_TOKEN`.

### curl

```bash
curl -X POST "https://api.apify.com/v2/acts/goldensky_api~pdf-document-to-markdown/run-sync-get-dataset-items?token=YOUR_APIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"urls":[{"url":"https://www.irs.gov/pub/irs-pdf/fw4.pdf"}],"maxOcrPages":2}'
```

### Python (apify-client)

```python
from apify_client import ApifyClient

client = ApifyClient("YOUR_APIFY_TOKEN")
run = client.actor("goldensky_api/pdf-document-to-markdown").call(run_input={
    "urls": [{"url": "https://www.irs.gov/pub/irs-pdf/fw4.pdf"}],
    "maxOcrPages": 2,
})
items = list(client.dataset(run["defaultDatasetId"]).iterate_items())
```

### JavaScript (apify-client)

```javascript
import { ApifyClient } from 'apify-client';

const client = new ApifyClient({ token: 'YOUR_APIFY_TOKEN' });
const run = await client.actor('goldensky_api/pdf-document-to-markdown').call({
  urls: [{ url: 'https://www.irs.gov/pub/irs-pdf/fw4.pdf' }],
  maxOcrPages: 2,
});
const { items } = await client.dataset(run.defaultDatasetId).listItems();
```

### Turn table lines into Markdown rows

Check `status` first. On page 5 of this PDF, each table row is one line, such as `$0 - 9,999 $0 $0 $480 ...`. In these tables a row is a label followed by 12 values, so splitting off the last 12 tokens works:

```python
import re

text = items[0]["pages"][4]["text"]
for line in text.splitlines():
    t = line.split()
    if len(t) == 15 and t[0].startswith("$") and all(re.fullmatch(r"\$?[\d,]+", x) for x in t[-12:]):
        print("| " + " ".join(t[:-12]) + " | " + " | ".join(t[-12:]) + " |")
```

Run on this sample, it found 43 rows across the three tables on that page. The first prints as `| $0 - 9,999 | $0 | $0 | $480 | $850 | $850 | $1,020 | ... |`. Add a header row and a `| --- |` line and you have a Markdown table. The rule fits this layout only, so adjust it for yours.

## What comes back

The sample is a PDF, 5 pages long, with a text layer, so no OCR was needed. This is the real item, trimmed, with `...` where text is cut:

```json
{
  "url": "https://www.irs.gov/pub/irs-pdf/fw4.pdf",
  "fileName": "fw4.pdf",
  "status": "success",
  "message": null,
  "format": "pdf",
  "pageCount": 5,
  "wordCount": 4763,
  "charCount": 25757,
  "ocrPages": 0,
  "markdown": "Form W-4\n\n2026\nEmployee’s Withholding Certificate\n\nDepartment of the Treasury\nInternal Revenue Service\nComplete Form W-4 so that your employer can withhold ...",
  "charged": true,
  "units": 1
}
```

Two entries from its `pages` list. Page 5 is where the tables are:

```json
[
  {
    "pageNumber": 4,
    "text": "Form W-4 (2026) Page 4\n\nStep 4(b) ..."
  },
  {
    "pageNumber": 5,
    "text": "Form W-4 (2026) Page 5\n\nMarried Filing Jointly or Qualifying Surviving Spouse\n\nHigher Paying Job\nAnnual Taxable ...\n$0 - 9,999 $0 $0 $480 $850 $850 $1,020 $1,020 $1,020 $1,020 $1,020 $1,020 $1,020\n$10,000 - 19,999 0 480 1,480 1,850 2,050 2,220 2,220 2,220 2,220 2,220 2,220 2,620\n..."
  }
]
```

Note the table rows on page 5: one line per row, values separated by spaces, with column headings split over several lines above them. That is what "text lines in reading order" looks like in practice.

## Cost

The price is $0.003 per document on the Free and Bronze tiers, $0.0026 on Silver and $0.0021 on Gold. A file with 100 pages still counts as one document. Scanned pages add one document per 5 OCR pages.

- This run: 1 file, 0 OCR pages, `units: 1`, so $0.003 on the Free or Bronze tier.
- 1,000 results with no OCR: $3.00 on Free or Bronze, $2.60 on Silver, $2.10 on Gold.

Only a file that returns text is charged. A bad link, a blocked download or an empty file comes back as a row with a `status` and `message`, and costs nothing.

## Next

- If your table is in a Word, Excel or HTML file, the same input works and the tables come back as real Markdown tables, with no splitting step.
- For RAG, read `pages[].text` with `pageNumber` so each chunk you store can cite its page.

[Run it on Apify](https://apify.com/goldensky_api/pdf-document-to-markdown)

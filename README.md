# Contract Review

Ask plain-English questions about a PDF contract and get answers that quote the exact clauses they rely on.

Upload a contract on the left, ask a question on the right, and the app returns:

- **An answer** based only on what the contract says
- **Citations**: the clauses that support it, with section numbers
- **Reasoning**: a sentence or two linking the citations to the answer

If the contract doesn't cover the question, the app says so instead of guessing.

The front end is plain HTML, CSS and JavaScript. It has no frameworks, no `npm` and no build step. The AI work happens in an [n8n](https://n8n.io) workflow that the app calls through a webhook.

---

## Features

- **Upload and preview the PDF.** Drag and drop it or browse for it, then read it in the built-in viewer.
- **Chat panel.** It includes suggested starter questions, and you press Enter to send (Shift + Enter adds a new line).
- **Cited answers.** Citations appear as numbered clause cards under each answer.
- **Clear "not in the contract" replies.** These are shown in muted text rather than as a confident answer.
- **Error messages.** These cover timeouts, an inactive webhook, server errors and badly formatted replies.
- **Light and dark mode.** The app follows your system setting.
- **Phone layout.** On narrow screens the two panels stack.

## Quick start

You need an n8n workflow with a Webhook trigger (see [n8n workflow requirements](#n8n-workflow-requirements)) and any way to serve static files.

```bash
git clone https://github.com/mananritwik/contract-review-app-aiclass.git
cd contract-review-app-aiclass
cp config.example.js config.js
```

Open `config.js` and paste in your webhook URL:

```js
window.CONTRACT_REVIEW_CONFIG = {
  webhookUrl: "https://YOUR-INSTANCE.app.n8n.cloud/webhook/YOUR-WEBHOOK-ID"
};
```

Serve the folder and open it in a browser:

```bash
python3 -m http.server 8777
```

Go to http://localhost:8777, upload `sample-contract.pdf` and ask a question.

> **Why a server?** Opening `index.html` directly (`file://`) mostly works. Serving over `http://` gives the page a proper origin, which makes CORS on the webhook easier to set up.

## How it works

```mermaid
sequenceDiagram
    participant U as Browser (this app)
    participant N as n8n webhook
    participant AI as Workflow (PDF text + LLM)
    U->>N: POST multipart/form-data<br/>file = contract.pdf, message = question
    N->>AI: Extract text, retrieve relevant clauses, answer
    AI-->>N: { response, citation[], reasoning }
    N-->>U: JSON reply
    U->>U: Render answer, citation cards, reasoning
```

Each time you press Send, the app uploads the contract again along with your question. Your workflow doesn't need to remember anything between requests.

### Request

`POST` to your webhook URL as `multipart/form-data`:

| Field     | Type   | Contents                     |
|-----------|--------|------------------------------|
| `file`    | binary | The uploaded PDF             |
| `message` | text   | The question the user typed  |

### Response

The webhook must return a single JSON object, with no Markdown fences and no extra text:

```json
{
  "response": "Yes. The agreement renews automatically for 12-month terms.",
  "citation": [
    "Section 3.2 Automatic Renewal: After the Initial Term, this Agreement will automatically renew for successive twelve (12) month periods..."
  ],
  "reasoning": "Section 3.2 states the renewal period and the 90-day non-renewal notice."
}
```

| Field       | Type       | Rules |
|-------------|------------|-------|
| `response`  | string     | The answer, based only on the contract. |
| `citation`  | string[]   | Each item is one relevant clause, with its section or page. Always an array; `[]` if nothing relevant was found. |
| `reasoning` | string     | One or two sentences on how the citations support the answer. |

If the contract doesn't answer the question, the webhook should return:

```json
{ "response": "This information is not mentioned in the contract.", "citation": [], "reasoning": "" }
```

The app also accepts a few common variations. It unwraps a one-item array, which is n8n's default output, turns a single citation string into a list, and drops empty citations.

## n8n workflow requirements

| Setting | Value |
|---|---|
| Webhook node → HTTP Method | `POST` |
| Webhook node → Respond | **Using "Respond to Webhook" Node**, so the app gets the final answer, not an instant acknowledgement |
| Webhook node → Options → Allowed Origins (CORS) | The origin you serve the app from, e.g. `http://localhost:8777`, or `*` |
| Binary data | The PDF arrives as binary property **`file`**. Pass it to an *Extract from File* (PDF) node |
| Question | Available as `{{ $json.body.message }}` |
| Respond to Webhook node | Respond with JSON in the shape above |

### Test URL vs production URL

| URL | When it works |
|---|---|
| `…/webhook-test/<id>` | Only right after you click **Execute workflow** in the editor. It accepts **one** request per click. |
| `…/webhook/<id>` | Whenever the workflow is **activated**. Use this one for normal use. |

## Configuration

All settings live in `config.js`, which git ignores so your webhook URL is never committed.

| Key | Required | Description |
|---|---|---|
| `webhookUrl` | Yes | Full URL of your n8n webhook |

Other settings are at the top of `script.js`:

| Constant | Default | Description |
|---|---|---|
| `REQUEST_TIMEOUT_MS` | `120000` | How long to wait for the webhook before giving up (2 minutes) |
| `NOT_FOUND_TEXT` | `"This information is not mentioned in the contract."` | The reply that gets the muted "not found" style |

## Project structure

```
contract-review-app-aiclass/
├── index.html           # Layout: contract panel + chat panel
├── style.css            # Design tokens, light/dark themes, responsive layout
├── script.js            # Upload, chat rendering, webhook call, error handling
├── config.example.js    # Template; copy to config.js
├── config.js            # Your webhook URL (git-ignored, create it yourself)
├── sample-contract.pdf  # Fictional contract for testing
└── README.md
```

## Try it with the sample contract

`sample-contract.pdf` is a **fictional** 6-page Master Services Agreement between "Northwind Analytics, Inc." and "Bluefield Retail Group LLC". It has 13 numbered sections, covering fees, renewal, data security, liability and termination.

| Question | Expected answer |
|---|---|
| Is there an auto-renewal? | Yes. It renews for 12-month terms unless notice is given 90 days before the term ends (§3.2) |
| What are the payment terms? | 45 days from the invoice date; late payments accrue 1.5% interest per month (§4.2, §4.3) |
| Can the client terminate early? | After 12 months, with 60 days' notice and a 3-month termination fee (§11.1) |
| What's the liability cap? | 12 months of fees, or 2× that for data-protection breaches (§10.2, §10.3) |
| How fast must a data breach be reported? | Within 72 hours (§6.3) |
| What's the uptime guarantee? | 99.5%, with service credits of up to 25% (§2.2) |
| Can prices go up at renewal? | By up to 7%, with 60 days' notice (§3.3) |
| Is there a non-compete clause? | **Not mentioned.** There's only a non-solicitation clause (§12). This is a good check that the model doesn't over-reach. |

## Troubleshooting

| Message in the chat | Likely cause | Fix |
|---|---|---|
| *No webhook set…* (toast) | `config.js` is missing or still has the placeholder | Copy `config.example.js` to `config.js` and add your URL |
| *Couldn't reach the review service…* | CORS isn't allowed for your origin, the network is down, or n8n returned an error without CORS headers | Set **Allowed Origins** on the Webhook node, then check the workflow's **Executions** tab |
| *…isn't listening (404)…* | You're using a `/webhook-test/` URL without clicking **Execute workflow** first | Click **Execute workflow**, then send again |
| *…isn't available (404)…* | The production workflow isn't activated | Activate the workflow in n8n |
| *…returned an error (500)…* | A node in the workflow failed | Open **Executions** in n8n to find the failing node |
| *…unexpected format…* | The reply wasn't JSON, or had no `response` string | Make sure the Respond to Webhook node returns exactly the JSON shape above |
| *…took too long…* | The workflow ran for more than 2 minutes | Speed up the workflow or raise `REQUEST_TIMEOUT_MS` |

## Privacy

The PDF preview happens entirely in your browser. When you send a question, the full PDF is uploaded to the webhook you configured. Only point the app at a workflow you trust with your contracts.

## Limitations

- PDFs only. Scanned PDFs need OCR in your workflow, because they have no text to extract.
- Each question is answered on its own. The webhook isn't sent the earlier messages in the chat.
- Answers are only as good as your workflow's text extraction and prompt. This is a prototype, not legal advice.

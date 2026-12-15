# Contract Review

Ask plain-English questions about a PDF contract and get answers that quote the exact clauses they rely on.

Upload a contract on the left, ask a question on the right, and the app returns:

- **An answer** based only on what the contract says
- **Citations**: the clauses that support it, with section numbers
- **Reasoning**: a sentence or two linking the citations to the answer

If the contract doesn't cover the question, the app says so instead of guessing.

The front end is plain HTML, CSS and JavaScript. It has no frameworks, no `npm` and no build step. The AI work happens in two [n8n](https://n8n.io) workflows that the app calls through webhooks: one indexes the contract when you upload it, the other answers each question. Feedback and chat history are stored in [Supabase](https://supabase.com).

---

## Features

- **Upload and preview the PDF.** Drag and drop it or browse for it, then read it in the built-in viewer. The PDF is sent for indexing once, right after upload; the chat unlocks when indexing succeeds.
- **Chat panel.** It includes suggested starter questions, and you press Enter to send (Shift + Enter adds a new line).
- **Cited answers.** Citations appear as numbered clause cards under each answer.
- **Clear "not in the contract" replies.** These are shown in muted text rather than as a confident answer.
- **Error messages.** These cover timeouts, an inactive webhook, server errors and badly formatted replies. If indexing fails, the app says why and lets you upload again.
- **Light and dark mode.** The app follows your system setting.
- **Phone layout.** On narrow screens the two panels stack.
- **Feedback form.** The Feedback button in the top bar opens a modal (rating 1 to 5, comment, optional name and email) with validation, loading, success and error states. Submissions go to the Supabase `feedback` table.
- **Saved chats.** Every answered question is saved to Supabase with its contract name, citations and reasoning. Saving runs after the answer is shown; if it fails, the chat carries on and the error is only logged to the console.
- **Chat history.** The **Chat history** button lists every contract with saved questions (name, number of questions, time of the last message, most recent first). Open one to read its full Q&A. Uploading a contract with the same file name brings its earlier conversation back into the chat, so history survives a reload.
- **Download Responses.** The **Download Responses** button in the chat panel header opens a dialog that shows how many responses are saved and offers **Last 5**, **Last 10**, **Last 20** or **All**. Presets larger than the saved count are disabled. Picking one downloads those responses from `chat_messages` as `config.json`, oldest question first. If nothing is saved, the dialog says so instead of downloading an empty file; if the database request fails, it shows an error and saves no file. See [Exported file](#exported-file).

## Quick start

You need two n8n workflows, each with a Webhook trigger (see [n8n workflow requirements](#n8n-workflow-requirements)) and any way to serve static files.

```bash
git clone https://github.com/mananritwik/contract-review-app-aiclass.git
cd contract-review-app-aiclass
cp config.example.js config.js
```

Open `config.js` and paste in your two webhook URLs and your Supabase project URL and **publishable** key:

```js
window.APP_CONFIG = {
  ingestWebhookUrl: "https://YOUR-INSTANCE.app.n8n.cloud/webhook/YOUR-INGEST-WEBHOOK-ID",
  chatWebhookUrl: "https://YOUR-INSTANCE.app.n8n.cloud/webhook/YOUR-CHAT-WEBHOOK-ID",
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabaseAnonKey: "sb_publishable_YOUR-PUBLISHABLE-KEY"
};
```

The app runs in the browser with no build step, so it can't read a `.env` file; `config.js` is what it loads. You can keep a `.env` with the same values as a personal reference copy. Both files are git-ignored.

Create the tables by running [`supabase/migrations/20261209044500_create_feedback_and_chat_messages.sql`](supabase/migrations/20261209044500_create_feedback_and_chat_messages.sql) in the Supabase SQL editor (or `supabase db push`). See [Supabase](#supabase).

Serve the folder and open it in a browser:

```bash
python3 -m http.server 8777
```

Go to http://localhost:8777, upload `sample-contract.pdf`, wait for **Indexed · ready for questions**, and ask a question.

> **Why a server?** Opening `index.html` directly (`file://`) mostly works. Serving over `http://` gives the page a proper origin, which makes CORS on the webhook easier to set up.

## How it works

```mermaid
sequenceDiagram
    participant U as Browser (this app)
    participant I as Ingestion webhook
    participant V as Vector store (shared, in memory)
    participant C as Chat webhook
    U->>I: On upload: POST multipart/form-data<br/>data = contract.pdf
    I->>V: Clear store, extract text, chunk, embed, insert
    I-->>U: 2xx (chat unlocks)
    U->>C: Per question: POST multipart/form-data<br/>message = question
    C->>V: Retrieve relevant clauses
    C-->>U: { response, citation[], reasoning }
    U->>U: Render answer, citation cards, reasoning
```

The contract goes to the ingestion webhook **once**, right after upload. Each question then sends only the typed message. The vector store is a single shared store that the ingestion workflow clears and rewrites on every upload, so there's no session or document ID: one contract is loaded at a time.

### Ingestion request

`POST` to `ingestWebhookUrl` as `multipart/form-data`:

| Field  | Type   | Contents         |
|--------|--------|------------------|
| `data` | binary | The uploaded PDF |

Any 2xx status counts as success; the response body is ignored. While this request is in flight the app shows **Indexing contract…** and keeps the chat disabled. If it fails, the app shows the error and an **Upload again** button.

### Chat request

`POST` to `chatWebhookUrl` as `multipart/form-data`:

| Field     | Type | Contents                    |
|-----------|------|-----------------------------|
| `message` | text | The question the user typed |

### Chat response

The chat webhook must return a single JSON object, with no Markdown fences and no extra text:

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

If the contract doesn't answer the question, the chat webhook should return:

```json
{ "response": "This information is not mentioned in the contract.", "citation": [], "reasoning": "" }
```

The app also accepts a few common variations. It unwraps a one-item array, which is n8n's default output, turns a single citation string into a list, and drops empty citations.

## n8n workflow requirements

Both workflows:

| Setting | Value |
|---|---|
| Webhook node → HTTP Method | `POST` |
| Webhook node → Options → Allowed Origins (CORS) | The origin you serve the app from, e.g. `http://localhost:8777`, or `*` |

Ingestion workflow:

| Setting | Value |
|---|---|
| Binary data | The PDF arrives as binary property **`data`**. Pass it to a PDF loader / *Extract from File* node |
| Vector store | Clear it, then insert the new contract's chunks |
| Webhook node → Respond | After indexing finishes (e.g. **When Last Node Finishes** or a Respond to Webhook node at the end), so the chat doesn't unlock before the store is ready |

Chat workflow:

| Setting | Value |
|---|---|
| Webhook node → Respond | **Using "Respond to Webhook" Node**, so the app gets the final answer, not an instant acknowledgement |
| Question | Available as `{{ $json.body.message }}` |
| Respond to Webhook node | Respond with JSON in the chat response shape above |

### Test URL vs production URL

| URL | When it works |
|---|---|
| `…/webhook-test/<id>` | Only right after you click **Execute workflow** in the editor. It accepts **one** request per click, so click it on the ingestion workflow before each upload and on the chat workflow before each question. |
| `…/webhook/<id>` | Whenever the workflow is **activated**. Use this one for normal use. |

## Configuration

All settings live in `config.js`, which git ignores so your webhook URLs are never committed.

| Key | Required | Description |
|---|---|---|
| `ingestWebhookUrl` | Yes | Full URL of the ingestion webhook (receives the PDF on upload) |
| `chatWebhookUrl` | Yes | Full URL of the chat webhook (receives each question) |
| `supabaseUrl` | For feedback and history | `https://<project-ref>.supabase.co` |
| `supabaseAnonKey` | For feedback and history | The project's **publishable** key (`sb_publishable_…`) or legacy anon key. Never a service-role or secret key |

Without the Supabase keys the chat still works; feedback shows an error and history stays empty.

Other settings are at the top of `script.js`:

| Constant | Default | Description |
|---|---|---|
| `REQUEST_TIMEOUT_MS` | `120000` | How long to wait for either webhook before giving up (2 minutes) |
| `NOT_FOUND_TEXT` | `"This information is not mentioned in the contract."` | The reply that gets the muted "not found" style |

## Supabase

Two tables and one view, created by the migration in `supabase/migrations/`. The app has no login, so the browser uses the publishable (anon) key and Row Level Security decides what it may do:

| Object | Columns | Public (anon) access |
|---|---|---|
| `feedback` | `id`, `rating` (1 to 5), `feedback`, `name`, `email`, `created_at` | **Insert only.** No read, update or delete |
| `chat_messages` | `id`, `contract_name`, `question`, `response`, `citation` (text[], nullable), `reasoning` (nullable), `created_at` | **Insert and read.** No update or delete |
| `chat_history_summary` (view) | `contract_name`, `question_count`, `last_message_at` | Read. A `security_invoker` view, so it obeys `chat_messages`' policies |

- An index on `chat_messages (contract_name, created_at)` keeps history lookups fast.
- CHECK constraints repeat the form's validation (rating range, required text, email format, length limits), so bad data is rejected even if someone skips the UI.
- The contract name is the uploaded file's name without the extension, trimmed (`Master Services Agreement.pdf` becomes `Master Services Agreement`), or `Untitled contract`.
- The app loads the latest 200 messages per contract and the 100 most recent contracts.
- **Download Responses** reads `chat_messages` with the same publishable key and read policy as Chat history. It counts the rows first (a head-only request), then fetches the newest N, 1,000 rows per request for **All**. It needs no extra table, policy or key.

The client library is `@supabase/supabase-js` 2.49.4, loaded from jsDelivr with a Subresource Integrity hash. All database calls are in `db.js`.

### Exported file

`config.json` is a JSON array covering every contract, not only the one that's open, in the order the questions were asked. Each entry has exactly four fields; `id`, `contract_name` and `created_at` are left out:

```json
[
  {
    "question": "What is the effective date?",
    "response": "April 1, 2023",
    "citation": ["Section 4.1 - Term and Effective Date"],
    "reasoning": "The effective date is stated explicitly in the retrieved clause."
  }
]
```

`citation` is always an array (`[]` when the answer had none) and `reasoning` is always a string (`""` when empty).

## Project structure

```
contract-review-app-aiclass/
├── index.html           # Layout: contract panel + chat panel
├── style.css            # Styles built only from design tokens; light/dark, responsive
├── DESIGN-SYSTEM.md     # Palette, type scale, 4px spacing grid, radius rules
├── script.js            # Upload + ingestion, chat rendering, webhook calls, error handling, chat saving/restore
├── db.js                # Supabase client and every database call (feedback, chat_messages)
├── feedback.js          # Feedback modal: validation, states, submit
├── saved-chats.js       # Chat history modal: contract list and saved conversations
├── responses-export.js  # Download Responses modal: count, presets, config.json export
├── supabase/migrations/ # SQL for the tables, index, RLS policies and history view
├── config.example.js    # Template; copy to config.js
├── config.js            # Your webhook URLs and Supabase keys (git-ignored, create it yourself)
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

| Message | Likely cause | Fix |
|---|---|---|
| *No chat webhook set…* (toast) or *No ingestion webhook set…* (under the PDF) | `config.js` is missing, uses the old `webhookUrl` key, or still has the placeholder | Copy `config.example.js` to `config.js` and add both URLs |
| *Couldn't index the contract…* (under the PDF) | The ingestion webhook failed; the rest of the message says why (404, timeout, CORS, server error) | Fix the cause, then click **Upload again** |
| *Couldn't reach the review service…* | CORS isn't allowed for your origin, the network is down, or n8n returned an error without CORS headers | Set **Allowed Origins** on the Webhook node, then check the workflow's **Executions** tab |
| *…isn't listening (404)…* | You're using a `/webhook-test/` URL without clicking **Execute workflow** first | Click **Execute workflow** on that workflow, then upload or send again |
| *…isn't available (404)…* | The production workflow isn't activated | Activate the workflow in n8n |
| *…returned an error (500)…* | A node in the workflow failed | Open **Executions** in n8n to find the failing node |
| *…unexpected format…* | The reply wasn't JSON, or had no `response` string | Make sure the Respond to Webhook node returns exactly the JSON shape above |
| *…took too long…* | The workflow ran for more than 2 minutes | Speed up the workflow or raise `REQUEST_TIMEOUT_MS` |
| *We couldn't send your feedback…* | Supabase keys missing from `config.js`, or no network | Check `supabaseUrl` and `supabaseAnonKey`; the browser console has the underlying error |
| *Couldn't load chat history* | Same as above | Same as above, then click **Try again** |
| *Couldn't load your saved responses…* or *Couldn't download your responses…* (Download Responses) | Same as above; no file is saved | Check the keys and your connection, then try again |
| Chat history or Download Responses button is missing | `supabaseUrl` or `supabaseAnonKey` isn't set in `config.js`, or a content blocker (such as Brave Shields) stopped that button's script. Each button appears only once its script runs, so a blocked script hides the button instead of leaving a dead one | Add both keys. If they're set, check the blocker's list of blocked requests and allow the page |
| Chats aren't appearing in history | Saves fail silently by design | Look for `[chat history] save failed` in the browser console |

## Privacy

The PDF preview happens entirely in your browser. When you upload a PDF, the full file is sent to the ingestion webhook you configured. Only point the app at workflows you trust with your contracts.

Questions, answers, citations and contract names are saved to Supabase, and **anyone with the publishable key can read them** (there is no login). The key ships in the page, so treat saved chats as visible to anyone who can open the app. The same applies to **Download Responses**: it exports saved responses from every contract, not only yours. Feedback is write-only for the public; read it in the Supabase dashboard.

## Limitations

- PDFs only. Scanned PDFs need OCR in your workflow, because they have no text to extract.
- Chat history is shared by everyone using the app and grouped only by contract name, so two different files with the same name share one history.
- Each question is answered on its own. The chat webhook isn't sent the earlier messages in the chat.
- One contract at a time. The vector store is shared and cleared on every upload, so two people (or two tabs) using the same workflows overwrite each other's contract.
- Answers are only as good as your workflow's text extraction and prompt. This is a prototype, not legal advice.

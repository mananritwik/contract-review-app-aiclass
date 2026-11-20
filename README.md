# Contract Review

A small browser app for asking questions about a PDF contract. Upload a contract on the left, ask a question on the right, and get an answer with the exact clauses it relies on.

Plain HTML, CSS and JavaScript. No frameworks, no build step.

## How it works

When you press Send, the app POSTs a `multipart/form-data` request to an [n8n](https://n8n.io) webhook with two fields:

| Field     | Contents                 |
|-----------|--------------------------|
| `file`    | The uploaded PDF         |
| `message` | The question you typed   |

The webhook replies with JSON in this shape:

```json
{
  "response": "Final answer based only on the contract",
  "citation": ["Exact clause text, with its section number or page"],
  "reasoning": "1–2 sentences on how the citations support the answer"
}
```

If the contract doesn't answer the question, `response` is `"This information is not mentioned in the contract."`, `citation` is `[]` and `reasoning` is `""`.

## Setup

1. Copy the config template and add your webhook URL:
   ```bash
   cp config.example.js config.js
   ```
   `config.js` is git-ignored, so your URL is never committed.
2. Serve the folder locally (any static server works):
   ```bash
   python3 -m http.server 8777
   ```
3. Open http://localhost:8777, upload `sample-contract.pdf`, and ask a question.

### n8n notes

- **Test vs production URL.** `/webhook-test/...` accepts one request each time you click *Execute workflow*. `/webhook/...` works only while the workflow is activated.
- **Respond with the JSON.** Set the Webhook node's *Respond* option to "Using 'Respond to Webhook' Node" so the app receives the final answer.
- **CORS.** If the app says it couldn't reach the service, set *Allowed Origins (CORS)* in the Webhook node to your app's origin (or `*`).

## Sample contract

`sample-contract.pdf` is a fictional 6-page Master Services Agreement for testing. Try:

- Is there an auto-renewal? (§3.2)
- What are the payment terms? (§4.2–4.3)
- Can the client terminate early? (§11.1)
- What's the liability cap? (§10.2–10.3)
- Is there a non-compete clause? (not mentioned; only non-solicitation in §12)

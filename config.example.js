// Copy this file to config.js and paste your two n8n webhook URLs below.
// config.js is git-ignored so your URLs stay private.
window.CONTRACT_REVIEW_CONFIG = {
  // Receives the PDF once, right after upload, and indexes it.
  ingestWebhookUrl: "https://YOUR-INSTANCE.app.n8n.cloud/webhook/YOUR-INGEST-WEBHOOK-ID",
  // Receives each chat message and returns { response, citation, reasoning }.
  chatWebhookUrl: "https://YOUR-INSTANCE.app.n8n.cloud/webhook/YOUR-CHAT-WEBHOOK-ID"
};

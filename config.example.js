// Copy this file to config.js and paste your two n8n webhook URLs below.
// config.js is git-ignored so your URLs stay private.
window.CONTRACT_REVIEW_CONFIG = {
  // Receives the PDF once, right after upload, and indexes it.
  ingestWebhookUrl: "https://YOUR-INSTANCE.app.n8n.cloud/webhook/YOUR-INGEST-WEBHOOK-ID",
  // Receives each chat message and returns { response, citation, reasoning }.
  chatWebhookUrl: "https://YOUR-INSTANCE.app.n8n.cloud/webhook/YOUR-CHAT-WEBHOOK-ID",
  // Supabase (feedback + chat history). Use ONLY the publishable/anon key here:
  // it is safe in the browser because Row Level Security limits what it can do.
  // Never put a service-role or secret key in this file.
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabaseAnonKey: "sb_publishable_YOUR-PUBLISHABLE-KEY"
};

(function () {
  "use strict";

  // Supabase data access for feedback and chat history.
  // Uses only the publishable (anon) key from config.js; Row Level Security
  // decides what it may do:
  //   feedback       insert only
  //   chat_messages  insert + select
  //   chat_history_summary (view over chat_messages, obeys its RLS)  select
  // All functions return Promises and reject with an Error on failure.

  var config = window.APP_CONFIG || {};
  var url = typeof config.supabaseUrl === "string" ? config.supabaseUrl.trim() : "";
  var key = typeof config.supabaseAnonKey === "string" ? config.supabaseAnonKey.trim() : "";

  var HISTORY_CONTRACT_LIMIT = 100; // contracts in the history list
  var CONVERSATION_LIMIT = 200;     // latest messages loaded per contract

  var configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) &&
    key !== "" && key.indexOf("YOUR-") === -1;

  var client = null;
  if (configured && window.supabase && typeof window.supabase.createClient === "function") {
    client = window.supabase.createClient(url, key, {
      // No login in this app: don't persist or refresh any session.
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
  }

  function requireClient() {
    if (!client) {
      return Promise.reject(new Error(configured
        ? "The Supabase library didn't load."
        : "Supabase isn't configured. Add supabaseUrl and supabaseAnonKey to config.js."));
    }
    return Promise.resolve(client);
  }

  function unwrap(result) {
    if (result.error) {
      var err = new Error(result.error.message || "Supabase request failed");
      err.code = result.error.code;
      throw err;
    }
    return result.data;
  }

  // "Master Services Agreement.pdf" -> "Master Services Agreement"
  function contractNameFromFile(fileName) {
    var name = typeof fileName === "string" ? fileName.trim() : "";
    name = name.replace(/\.[a-z0-9]{1,5}$/i, "").trim();
    return name || "Untitled contract";
  }

  function insertFeedback(entry) {
    return requireClient().then(function (db) {
      // No .select(): the public can insert feedback but not read it back.
      return db.from("feedback").insert({
        rating: entry.rating,
        feedback: entry.feedback,
        name: entry.name || null,
        email: entry.email || null
      }).then(unwrap);
    });
  }

  function saveChatMessage(row) {
    return requireClient().then(function (db) {
      var citation = Array.isArray(row.citation) && row.citation.length ? row.citation : null;
      var reasoning = typeof row.reasoning === "string" && row.reasoning.trim() ? row.reasoning : null;
      return db.from("chat_messages").insert({
        contract_name: row.contract_name,
        question: row.question,
        response: row.response,
        citation: citation,
        reasoning: reasoning
      }).then(unwrap);
    });
  }

  // [{ contract_name, question_count, last_message_at }], most recent first.
  function fetchHistorySummary() {
    return requireClient().then(function (db) {
      return db.from("chat_history_summary")
        .select("contract_name, question_count, last_message_at")
        .order("last_message_at", { ascending: false })
        .limit(HISTORY_CONTRACT_LIMIT)
        .then(unwrap);
    });
  }

  // Latest CONVERSATION_LIMIT rows for one contract, returned oldest first.
  function fetchConversation(contractName) {
    return requireClient().then(function (db) {
      return db.from("chat_messages")
        .select("id, question, response, citation, reasoning, created_at")
        .eq("contract_name", contractName)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(CONVERSATION_LIMIT)
        .then(unwrap)
        .then(function (rows) { return (rows || []).slice().reverse(); });
    });
  }

  // Number of saved responses (all contracts). Head-only request: no rows returned.
  function countResponses() {
    return requireClient().then(function (db) {
      return db.from("chat_messages")
        .select("id", { count: "exact", head: true })
        .then(function (result) {
          unwrap(result);
          return result.count || 0;
        });
    });
  }

  // The most recent `limit` saved responses (all of them when limit is null),
  // returned oldest first. Selects only the exported columns, never id.
  // Pages through the results, since the API caps rows per request.
  var EXPORT_PAGE_SIZE = 1000;

  function fetchRecentResponses(limit) {
    return requireClient().then(function (db) {
      var rows = [];
      function page(from) {
        var to = from + EXPORT_PAGE_SIZE - 1;
        if (limit != null) to = Math.min(to, limit - 1);
        return db.from("chat_messages")
          .select("question, response, citation, reasoning")
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to)
          .then(unwrap)
          .then(function (batch) {
            batch = batch || [];
            rows = rows.concat(batch);
            var wanted = limit == null ? Infinity : limit;
            if (batch.length === to - from + 1 && rows.length < wanted) return page(to + 1);
            return rows.slice().reverse();
          });
      }
      return page(0);
    });
  }

  window.ContractReviewDB = {
    countResponses: countResponses,
    fetchRecentResponses: fetchRecentResponses,
    isConfigured: function () { return !!client; },
    contractNameFromFile: contractNameFromFile,
    insertFeedback: insertFeedback,
    saveChatMessage: saveChatMessage,
    fetchHistorySummary: fetchHistorySummary,
    fetchConversation: fetchConversation,
    CONVERSATION_LIMIT: CONVERSATION_LIMIT
  };
})();

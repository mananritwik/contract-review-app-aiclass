(function () {
  "use strict";

  // Download Responses. Reads saved chats from the Supabase chat_messages
  // table (publishable key + the existing public SELECT policy) and exports
  // the most recent N as config.json, oldest question first. Only question,
  // response, citation and reasoning are exported; never id or created_at.

  var FILE_NAME = "config.json";

  var db = window.ContractReviewDB;
  var openBtn = document.getElementById("downloadBtn");
  var dialog = document.getElementById("downloadDialog");

  // Hide the entry point when there's nothing to read from.
  if (!openBtn || !dialog || typeof dialog.showModal !== "function" || !db || !db.isConfigured()) {
    return; // button stays hidden (it starts with the .hidden class)
  }
  openBtn.classList.remove("hidden");

  var countText = document.getElementById("downloadCount");
  var options = document.getElementById("downloadOptions");
  var errorBox = document.getElementById("downloadError");
  var errorText = document.getElementById("downloadErrorText");
  var presets = dialog.querySelectorAll("[data-download-limit]");

  var savedCount = 0;
  var busy = false;
  var requestId = 0; // ignores responses that arrive after the dialog closed

  function plural(n) {
    return n + (n === 1 ? " saved response" : " saved responses");
  }

  function presetLimit(btn) {
    var value = btn.getAttribute("data-download-limit");
    return value === "all" ? null : Number(value);
  }

  function setCountText(text, done) {
    countText.textContent = text;
    countText.classList.toggle("download-done", !!done);
  }

  function showError(message) {
    errorText.textContent = message;
    errorBox.classList.remove("hidden");
  }

  function hideError() {
    errorBox.classList.add("hidden");
    errorText.textContent = "";
  }

  // A preset is available only if there are at least that many responses.
  function updatePresets() {
    Array.prototype.forEach.call(presets, function (btn) {
      var limit = presetLimit(btn);
      btn.disabled = busy || (limit != null && limit > savedCount);
    });
  }

  function firstEnabledPreset() {
    return Array.prototype.find.call(presets, function (btn) { return !btn.disabled; });
  }

  // ---------- Open: count what's saved ----------
  function open() {
    var id = ++requestId;
    busy = false;
    savedCount = 0;
    hideError();
    options.classList.add("hidden");
    setCountText("Counting saved responses…");
    dialog.showModal();

    db.countResponses()
      .then(function (count) {
        if (id !== requestId) return;
        savedCount = count;
        if (!count) {
          setCountText("There are no saved responses yet. Ask a question about a contract and each answer is saved here for download.");
          return;
        }
        setCountText("You have " + plural(count) + ".");
        options.classList.remove("hidden");
        updatePresets();
        var first = firstEnabledPreset();
        if (first) first.focus();
      })
      .catch(function (err) {
        if (id !== requestId) return;
        console.warn("[download] count failed:", err && err.message);
        setCountText("");
        showError("Couldn't load your saved responses from the database. Check your connection, then close this and try again.");
      });
  }

  // ---------- Pick a preset: fetch and download ----------
  function toExportRow(row) {
    return {
      question: row.question,
      response: row.response,
      citation: Array.isArray(row.citation) ? row.citation : [],
      reasoning: typeof row.reasoning === "string" ? row.reasoning : ""
    };
  }

  function saveFile(rows) {
    var blob = new Blob([JSON.stringify(rows, null, 2) + "\n"], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = FILE_NAME;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 0);
  }

  function download(limit) {
    if (busy) return;
    var id = requestId;
    busy = true;
    hideError();
    updatePresets();
    setCountText("Preparing your download…");

    db.fetchRecentResponses(limit)
      .then(function (rows) {
        if (id !== requestId) return;
        if (!rows.length) {
          savedCount = 0;
          options.classList.add("hidden");
          setCountText("There are no saved responses to download.");
          return;
        }
        saveFile(rows.map(toExportRow));
        setCountText("Downloaded " + rows.length + (rows.length === 1 ? " response" : " responses") +
          " as " + FILE_NAME + ".", true);
      })
      .catch(function (err) {
        if (id !== requestId) return;
        console.warn("[download] fetch failed:", err && err.message);
        setCountText("You have " + plural(savedCount) + ".");
        showError("Couldn't download your responses from the database, so no file was saved. Check your connection and try again.");
      })
      .finally(function () {
        if (id !== requestId) return;
        busy = false;
        updatePresets();
      });
  }

  Array.prototype.forEach.call(presets, function (btn) {
    btn.addEventListener("click", function () {
      if (!btn.disabled) download(presetLimit(btn));
    });
  });

  // ---------- Open / close ----------
  openBtn.addEventListener("click", open);

  Array.prototype.forEach.call(dialog.querySelectorAll("[data-download-close]"), function (btn) {
    btn.addEventListener("click", function () { dialog.close(); });
  });

  dialog.addEventListener("click", function (e) {
    if (e.target === dialog) dialog.close();
  });

  dialog.addEventListener("close", function () {
    // The close event is async: if the dialog was already reopened, don't
    // cancel the new count.
    if (dialog.open) return;
    requestId++;
    busy = false;
    openBtn.focus();
  });
})();

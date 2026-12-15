(function () {
  "use strict";

  // Two n8n webhooks:
  // - INGEST_URL receives the PDF once, right after upload, and indexes it
  //   into a single shared vector store (cleared on every upload).
  // - CHAT_URL receives just the typed message and returns
  //   { response, citation: [], reasoning }.
  // The URLs live in config.js (kept out of git, but downloaded by every
  // visitor, so not secret). See config.example.js.
  var config = window.APP_CONFIG || {};

  function readUrl(value) {
    return typeof value === "string" ? value.trim() : "";
  }
  function isUsableUrl(url) {
    return /^https?:\/\//.test(url) && url.indexOf("YOUR-") === -1;
  }

  var INGEST_URL = readUrl(config.ingestWebhookUrl);
  var CHAT_URL = readUrl(config.chatWebhookUrl);
  var HAS_INGEST = isUsableUrl(INGEST_URL);
  var HAS_CHAT = isUsableUrl(CHAT_URL);

  var REQUEST_TIMEOUT_MS = 120000;
  var NOT_FOUND_TEXT = "This information is not mentioned in the contract.";

  // ---------- Elements ----------
  var contractPanel = document.getElementById("contractPanel");
  var dropzone = document.getElementById("dropzone");
  var fileInput = document.getElementById("fileInput");
  var browseBtn = document.getElementById("browseBtn");
  var replaceBtn = document.getElementById("replaceBtn");
  var removeBtn = document.getElementById("removeBtn");
  var fileActions = document.getElementById("fileActions");
  var viewer = document.getElementById("viewer");
  var pdfFrame = document.getElementById("pdfFrame");
  var fileName = document.getElementById("fileName");
  var fileSize = document.getElementById("fileSize");
  var ingestStatus = document.getElementById("ingestStatus");

  var messages = document.getElementById("messages");
  var suggestions = document.getElementById("suggestions");
  var chatForm = document.getElementById("chatForm");
  var chatInput = document.getElementById("chatInput");
  var sendBtn = document.getElementById("sendBtn");
  var toast = document.getElementById("toast");

  var currentFile = null;
  var currentUrl = null;
  var toastTimer = null;
  var waiting = false;
  // True once the ingestion webhook has indexed the current PDF.
  // The chat stays disabled until then.
  var ready = false;
  // Bumped on every upload or removal, so a slow ingestion response for an
  // older file can't mark a newer one as ready.
  var ingestId = 0;
  // In-flight requests, aborted when the contract is replaced or removed.
  var ingestController = null;
  var chatController = null;

  // ---------- Helpers ----------
  function showToast(text) {
    toast.textContent = text;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove("show");
    }, 3200);
  }

  function formatSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function scrollToBottom() {
    messages.scrollTop = messages.scrollHeight;
  }

  // ---------- File upload ----------
  function loadFile(file) {
    if (!file) return;

    var isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      showToast("That file isn't a PDF. Please upload a .pdf contract.");
      return;
    }

    // The review service keeps one shared index and rebuilds it on every upload.
    // A second upload while the first is still indexing could leave the wrong
    // contract in the index, so wait for the current one to finish.
    if (isIndexing()) {
      showToast("Wait for the current contract to finish indexing, then replace it.");
      return;
    }

    abortChat();
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentFile = file;
    currentUrl = URL.createObjectURL(file);

    pdfFrame.src = currentUrl;
    pdfFrame.title = "Contract PDF preview: " + file.name;
    fileName.textContent = file.name;
    fileName.title = file.name;
    fileSize.textContent = formatSize(file.size);

    dropzone.classList.add("hidden");
    viewer.classList.remove("hidden");
    fileActions.classList.remove("hidden");

    // Each contract has its own thread: start fresh, then bring back any
    // earlier conversation saved for a contract with this name.
    resetThread();
    restoreHistory(currentContractName());

    ingest(file);
  }

  function clearFile() {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = null;
    currentFile = null;
    pdfFrame.removeAttribute("src");
    pdfFrame.title = "Contract PDF preview";
    fileInput.value = "";

    abortIngest();
    abortChat();
    ingestId++;
    ready = false;
    setIngestStatus(null);
    updateChatState();

    viewer.classList.add("hidden");
    fileActions.classList.add("hidden");
    dropzone.classList.remove("hidden");
  }

  // ---------- Ingestion ----------
  // state: "pending" | "ready" | "error" | null (hidden)
  function setIngestStatus(state, text) {
    ingestStatus.className = "ingest-status" + (state ? " " + state : " hidden");
    ingestStatus.textContent = "";
    if (!state) return;

    ingestStatus.appendChild(el("span", "ingest-text", text));
    if (state === "error") {
      var again = el("button", "btn btn-ghost ingest-retry", "Upload again");
      again.type = "button";
      again.addEventListener("click", openPicker);
      ingestStatus.appendChild(again);
    }
  }

  // Sends the PDF to the ingestion webhook. The chat unlocks only on success.
  function ingest(file) {
    var id = ++ingestId;
    ready = false;

    if (!HAS_INGEST) {
      setIngestStatus("error", "No ingestion webhook set. Add ingestWebhookUrl to config.js (see config.example.js).");
      updateChatState();
      return;
    }

    setIngestStatus("pending", "Indexing contract…");
    updateChatState();

    var form = new FormData();
    form.append("data", file, file.name);

    abortIngest();
    ingestController = typeof AbortController !== "undefined" ? new AbortController() : null;

    postForm(INGEST_URL, form, ingestController)
      .then(function () {
        if (id !== ingestId) return;
        ingestController = null;
        ready = true;
        setIngestStatus("ready", "Indexed · ready for questions");
        updateChatState();
        chatInput.focus();
      })
      .catch(function (err) {
        if (id !== ingestId) return;
        ingestController = null;
        setIngestStatus("error", ingestErrorMessage(err));
        updateChatState();
      });
  }

  function isIndexing() {
    return ingestStatus.classList.contains("pending");
  }

  function abortIngest() {
    if (ingestController) ingestController.abort();
    ingestController = null;
  }

  function abortChat() {
    if (chatController) chatController.abort();
    chatController = null;
  }

  function openPicker() {
    fileInput.click();
  }

  browseBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    openPicker();
  });
  // Clicking anywhere in the drop area also opens the picker (mouse convenience;
  // keyboard and screen reader users get the real "Browse files" button).
  dropzone.addEventListener("click", openPicker);
  replaceBtn.addEventListener("click", openPicker);
  removeBtn.addEventListener("click", clearFile);

  fileInput.addEventListener("change", function () {
    loadFile(fileInput.files[0]);
    // Reset so picking the same file again (e.g. after a failed ingestion)
    // still fires "change".
    fileInput.value = "";
  });

  // Drag & drop anywhere on the contract panel
  var dragDepth = 0;

  contractPanel.addEventListener("dragenter", function (e) {
    e.preventDefault();
    dragDepth++;
    contractPanel.classList.add("dragover");
  });
  contractPanel.addEventListener("dragover", function (e) {
    e.preventDefault();
  });
  contractPanel.addEventListener("dragleave", function () {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) contractPanel.classList.remove("dragover");
  });
  contractPanel.addEventListener("drop", function (e) {
    e.preventDefault();
    dragDepth = 0;
    contractPanel.classList.remove("dragover");
    var files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length) loadFile(files[0]);
  });

  // Stop the browser from opening a PDF dropped outside the panel
  window.addEventListener("dragover", function (e) { e.preventDefault(); });
  window.addEventListener("drop", function (e) { e.preventDefault(); });

  // ---------- Chat rendering ----------
  // container defaults to the live thread; the history panel passes its own.
  function addRow(role, container) {
    var target = container || messages;
    var row = el("div", "message " + role);
    if (role === "assistant") {
      var avatar = el("div", "avatar", "AI");
      avatar.setAttribute("aria-hidden", "true");
      row.appendChild(avatar);
    }
    var bubble = el("div", "bubble");
    row.appendChild(bubble);
    target.appendChild(row);
    if (target === messages) scrollToBottom();
    return bubble;
  }

  function addUserMessage(text) {
    addRow("user").textContent = text;
  }

  function addTyping() {
    var bubble = addRow("assistant");
    var dots = el("span", "typing");
    dots.appendChild(el("span", "sr-only", "Assistant is typing"));
    dots.appendChild(el("span"));
    dots.appendChild(el("span"));
    dots.appendChild(el("span"));
    bubble.appendChild(dots);
    return bubble;
  }

  // Scrolls only the live thread, never the history panel's container.
  function scrollIfLive(bubble) {
    if (messages.contains(bubble)) scrollToBottom();
  }

  function renderAnswer(bubble, data) {
    bubble.textContent = "";
    bubble.classList.add("rich");

    var answer = el("p", "answer", data.response);
    if (data.response === NOT_FOUND_TEXT) answer.classList.add("not-found");
    bubble.appendChild(answer);

    var hasCitations = data.citation.length > 0;
    var hasReasoning = data.reasoning !== "";
    if (!hasCitations && !hasReasoning) {
      scrollIfLive(bubble);
      return;
    }

    var sources = el("div", "sources");

    if (hasCitations) {
      sources.appendChild(
        el("div", "sources-label", data.citation.length === 1 ? "Citation" : "Citations")
      );
      var list = el("ol", "citations");
      data.citation.forEach(function (c) {
        list.appendChild(el("li", "citation", c));
      });
      sources.appendChild(list);
    }

    if (hasReasoning) {
      var reasoning = el("div", "reasoning");
      reasoning.appendChild(el("span", "reasoning-label", "Reasoning"));
      reasoning.appendChild(el("span", "reasoning-text", data.reasoning));
      sources.appendChild(reasoning);
    }

    bubble.appendChild(sources);
    scrollIfLive(bubble);
  }

  function renderError(bubble, text) {
    bubble.textContent = text;
    bubble.classList.add("error");
    scrollToBottom();
  }

  // ---------- Webhook ----------
  // Turns whatever the webhook returned into { response, citation, reasoning },
  // or throws if it doesn't have that shape.
  function normalizeResult(raw) {
    var data = raw;
    // n8n can return the JSON double-encoded as a string
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch (e) { throw new Error("bad-shape"); }
    }
    // n8n sometimes wraps items in an array
    if (Array.isArray(data)) data = data[0];
    if (!data || typeof data !== "object" || typeof data.response !== "string" ||
        data.response.trim() === "") {
      throw new Error("bad-shape");
    }

    var citation = data.citation;
    if (typeof citation === "string") citation = citation ? [citation] : [];
    if (!Array.isArray(citation)) citation = [];
    citation = citation
      .filter(function (c) { return c != null && String(c).trim() !== ""; })
      .map(function (c) { return String(c).trim(); });

    return {
      response: data.response.trim(),
      citation: citation,
      reasoning: typeof data.reasoning === "string" ? data.reasoning.trim() : ""
    };
  }

  // POSTs multipart form-data with a timeout. Resolves with the response body
  // text, or rejects with Error("http") (with .status) / AbortError / network error.
  // Pass a controller to be able to cancel the request from outside.
  function postForm(url, form, controller) {
    if (controller === undefined) {
      controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    }
    var timer = controller
      ? setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS)
      : null;

    return fetch(url, {
      method: "POST",
      body: form,
      signal: controller ? controller.signal : undefined
    })
      .then(function (res) {
        return res.text().then(function (body) {
          if (!res.ok) {
            var err = new Error("http");
            err.status = res.status;
            throw err;
          }
          return body;
        });
      })
      .finally(function () {
        if (timer) clearTimeout(timer);
      });
  }

  // Sends only the message. The contract is already in the vector store.
  function askWebhook(message, controller) {
    var form = new FormData();
    form.append("message", message);

    return postForm(CHAT_URL, form, controller).then(function (body) {
      var parsed;
      try {
        parsed = JSON.parse(body);
      } catch (e) {
        throw new Error("bad-shape");
      }
      return normalizeResult(parsed);
    });
  }

  function ingestErrorMessage(err) {
    var prefix = "Couldn't index the contract. ";
    if (err && err.name === "AbortError") {
      return prefix + "Indexing took too long. Please upload it again.";
    }
    if (err && err.message === "http") {
      if (err.status === 404 && /\/webhook-test\//.test(INGEST_URL)) {
        return prefix + "The ingestion workflow isn't listening (404). In n8n, click “Execute workflow” on the ingestion workflow, then upload again.";
      }
      if (err.status === 404) {
        return prefix + "The ingestion workflow isn't available (404). Make sure it's activated in n8n, then upload again.";
      }
      return prefix + "The ingestion service returned an error (" + err.status + "). Please upload again.";
    }
    return prefix + "Check your internet connection, or the webhook's CORS settings in n8n, then upload again.";
  }

  function errorMessage(err) {
    if (err && err.name === "AbortError") {
      return "The contract review took too long to respond. Please try again.";
    }
    if (err && err.message === "http") {
      if (err.status === 404 && /\/webhook-test\//.test(CHAT_URL)) {
        return "The review service isn't listening (404). In n8n, click “Execute workflow” on the canvas, then send your question again. The test URL only accepts one question per click.";
      }
      if (err.status === 404) {
        return "The review service isn't available (404). Make sure the workflow is activated in n8n, then try again.";
      }
      return "The review service returned an error (" + err.status + "). Please try again.";
    }
    if (err && err.message === "bad-shape") {
      return "The review service sent back a response in an unexpected format, so it couldn't be shown.";
    }
    return "Couldn't reach the review service. Check your internet connection, or the webhook's CORS settings in n8n.";
  }

  // ---------- Sending ----------
  function send(text) {
    text = text.trim();
    if (!text || waiting) return;

    if (!HAS_CHAT) {
      showToast("No chat webhook set. Copy config.example.js to config.js and add your n8n webhook URLs.");
      return;
    }

    if (!ready) {
      showToast(currentFile
        ? "The contract is still being indexed. Ask again once it's ready."
        : "Upload a contract first, then ask your question.");
      return;
    }

    addUserMessage(text);
    chatInput.value = "";
    autoResize();
    suggestions.classList.add("hidden");

    waiting = true;
    updateSendState();
    var bubble = addTyping();

    // Captured now, so a Replace mid-request can't file the answer under another contract.
    var contractName = currentContractName();
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    chatController = controller;

    askWebhook(text, controller)
      .then(function (data) {
        renderAnswer(bubble, data);
        saveTurn(contractName, text, data);
      })
      .catch(function (err) {
        // Cancelled because the contract was replaced or removed. Replace clears
        // the thread; Remove keeps it, so swap the typing dots for a note.
        if (controller && controller.signal.aborted && chatController !== controller) {
          if (messages.contains(bubble)) {
            renderError(bubble, "Not answered: the contract was removed before a reply arrived.");
          }
          return;
        }
        renderError(bubble, errorMessage(err));
      })
      .finally(function () {
        if (chatController === controller) chatController = null;
        waiting = false;
        updateSendState();
        if (ready) chatInput.focus();
      });
  }

  function autoResize() {
    chatInput.style.height = "auto";
    chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + "px";
  }

  function updateSendState() {
    sendBtn.disabled = waiting || !ready || chatInput.value.trim() === "";
  }

  // Locks the input and suggestion chips until the current PDF is indexed.
  function updateChatState() {
    chatInput.disabled = !ready;
    replaceBtn.disabled = isIndexing();
    if (ready) {
      chatInput.placeholder = "Ask a question about the contract…";
    } else if (currentFile && ingestStatus.classList.contains("error")) {
      chatInput.placeholder = "Upload the contract again to start asking questions";
    } else if (currentFile) {
      chatInput.placeholder = "Waiting for the contract to be indexed…";
    } else {
      chatInput.placeholder = "Upload a contract to start asking questions";
    }
    Array.prototype.forEach.call(suggestions.querySelectorAll(".chip"), function (chip) {
      chip.disabled = !ready;
    });
    updateSendState();
  }

  chatForm.addEventListener("submit", function (e) {
    e.preventDefault();
    send(chatInput.value);
  });

  chatInput.addEventListener("input", function () {
    autoResize();
    updateSendState();
  });

  chatInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(chatInput.value);
    }
  });

  suggestions.addEventListener("click", function (e) {
    var chip = e.target.closest(".chip");
    if (chip && !chip.disabled) send(chip.textContent);
  });


  // ---------- Supabase: saving and restoring chats ----------
  // Lives outside the webhook code above: none of it changes what is sent to n8n.
  var db = window.ContractReviewDB || null;
  var restoreId = 0;
  var welcomeRow = messages.querySelector(".message");

  function currentContractName() {
    var name = db ? db.contractNameFromFile(currentFile && currentFile.name)
      : ((currentFile && currentFile.name) || "Untitled contract");
    // Matches the database limit, so long names still save and restore.
    return name.slice(0, 255);
  }

  // Fire-and-forget. Runs after the answer is on screen; a failure is only logged.
  // Saves go through a queue so rows reach the database (and get created_at)
  // in the order the questions were asked, even if one request is slow.
  var saveQueue = Promise.resolve();

  function saveTurn(contractName, question, data) {
    if (!db) return;
    var row = {
      contract_name: contractName.slice(0, 255),
      question: question.slice(0, 10000),
      response: data.response,
      citation: data.citation,
      reasoning: data.reasoning
    };
    saveQueue = saveQueue.then(function () {
      return db.saveChatMessage(row).then(function () {
        document.dispatchEvent(new CustomEvent("chat-saved", { detail: { contract_name: contractName } }));
      });
    }).catch(function (err) {
      console.warn("[chat history] save failed:", err && err.message);
    });
  }

  // One saved row -> a question bubble and an answer bubble, exactly like a live turn.
  function renderSavedTurn(container, row) {
    addRow("user", container).textContent = row.question;
    renderAnswer(addRow("assistant", container), {
      response: row.response || "",
      citation: Array.isArray(row.citation) ? row.citation : [],
      reasoning: row.reasoning || ""
    });
  }

  function resetThread() {
    restoreId++;
    Array.prototype.slice.call(messages.children).forEach(function (child) {
      if (child !== welcomeRow) messages.removeChild(child);
    });
    suggestions.classList.remove("hidden");
  }

  // Earlier turns go in a block right after the welcome message, so they stay
  // above any new questions even if the fetch finishes late.
  function restoreHistory(contractName) {
    if (!db || !db.isConfigured()) return;
    var id = ++restoreId;
    var block = el("div", "restored");
    var status = el("div", "restored-status", "Loading earlier conversation…");
    status.setAttribute("role", "status");
    block.appendChild(status);
    welcomeRow.insertAdjacentElement("afterend", block);

    db.fetchConversation(contractName)
      .then(function (rows) {
        if (id !== restoreId) return;
        if (!rows.length) {
          block.remove();
          return;
        }
        // Don't have screen readers read out every restored turn.
        messages.setAttribute("aria-live", "off");
        block.textContent = "";
        var label = rows.length + (rows.length === 1 ? " earlier question" : " earlier questions");
        if (rows.length >= db.CONVERSATION_LIMIT) label = "Latest " + rows.length + " earlier questions";
        block.appendChild(el("div", "thread-divider", label));
        rows.forEach(function (row) { renderSavedTurn(block, row); });
        block.appendChild(el("div", "thread-divider", "New questions"));
        suggestions.classList.add("hidden");
        scrollToBottom();
        setTimeout(function () { messages.setAttribute("aria-live", "polite"); }, 0);
      })
      .catch(function (err) {
        if (id !== restoreId) return;
        console.warn("[chat history] restore failed:", err && err.message);
        status.textContent = "";
        status.appendChild(el("span", null, "Couldn't load the earlier conversation for this contract."));
        var retry = el("button", "btn btn-ghost", "Retry");
        retry.type = "button";
        retry.addEventListener("click", function () {
          block.remove();
          restoreHistory(contractName);
        });
        status.appendChild(retry);
        status.classList.add("error");
      });
  }

  // Used by saved-chats.js to render a saved conversation with the same components.
  window.ContractReviewChat = {
    renderSavedTurn: renderSavedTurn,
    el: el,
    currentContractName: function () { return currentFile ? currentContractName() : null; }
  };

  updateChatState();
})();

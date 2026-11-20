(function () {
  "use strict";

  // n8n webhook that receives the contract + question and returns
  // { response, citation: [], reasoning }.
  // The webhook URL lives in config.js (not committed). See config.example.js.
  var config = window.CONTRACT_REVIEW_CONFIG || {};
  var WEBHOOK_URL = typeof config.webhookUrl === "string" ? config.webhookUrl.trim() : "";
  var HAS_WEBHOOK = /^https?:\/\//.test(WEBHOOK_URL) && WEBHOOK_URL.indexOf("YOUR-") === -1;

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

    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentFile = file;
    currentUrl = URL.createObjectURL(file);

    pdfFrame.src = currentUrl;
    fileName.textContent = file.name;
    fileName.title = file.name;
    fileSize.textContent = formatSize(file.size);

    dropzone.classList.add("hidden");
    viewer.classList.remove("hidden");
    fileActions.classList.remove("hidden");
  }

  function clearFile() {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = null;
    currentFile = null;
    pdfFrame.removeAttribute("src");
    fileInput.value = "";

    viewer.classList.add("hidden");
    fileActions.classList.add("hidden");
    dropzone.classList.remove("hidden");
  }

  function openPicker() {
    fileInput.click();
  }

  browseBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    openPicker();
  });
  dropzone.addEventListener("click", openPicker);
  dropzone.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openPicker();
    }
  });
  replaceBtn.addEventListener("click", openPicker);
  removeBtn.addEventListener("click", clearFile);

  fileInput.addEventListener("change", function () {
    loadFile(fileInput.files[0]);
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
  function addRow(role) {
    var row = el("div", "message " + role);
    if (role === "assistant") {
      var avatar = el("div", "avatar", "AI");
      avatar.setAttribute("aria-hidden", "true");
      row.appendChild(avatar);
    }
    var bubble = el("div", "bubble");
    row.appendChild(bubble);
    messages.appendChild(row);
    scrollToBottom();
    return bubble;
  }

  function addUserMessage(text) {
    addRow("user").textContent = text;
  }

  function addTyping() {
    var bubble = addRow("assistant");
    var dots = el("span", "typing");
    dots.appendChild(el("span"));
    dots.appendChild(el("span"));
    dots.appendChild(el("span"));
    bubble.appendChild(dots);
    return bubble;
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
      scrollToBottom();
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
    scrollToBottom();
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
    if (typeof data === "string") data = JSON.parse(data);
    // n8n sometimes wraps items in an array
    if (Array.isArray(data)) data = data[0];
    if (!data || typeof data !== "object" || typeof data.response !== "string") {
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

  function askWebhook(file, message) {
    var form = new FormData();
    form.append("file", file, file.name);
    form.append("message", message);

    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS)
      : null;

    return fetch(WEBHOOK_URL, {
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
          var parsed;
          try {
            parsed = JSON.parse(body);
          } catch (e) {
            throw new Error("bad-shape");
          }
          return normalizeResult(parsed);
        });
      })
      .finally(function () {
        if (timer) clearTimeout(timer);
      });
  }

  function errorMessage(err) {
    if (err && err.name === "AbortError") {
      return "The contract review took too long to respond. Please try again.";
    }
    if (err && err.message === "http") {
      if (err.status === 404 && /\/webhook-test\//.test(WEBHOOK_URL)) {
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

    if (!HAS_WEBHOOK) {
      showToast("No webhook set. Copy config.example.js to config.js and add your n8n webhook URL.");
      return;
    }

    if (!currentFile) {
      showToast("Upload a contract first, then ask your question.");
      return;
    }

    addUserMessage(text);
    chatInput.value = "";
    autoResize();
    suggestions.classList.add("hidden");

    waiting = true;
    updateSendState();
    var bubble = addTyping();

    askWebhook(currentFile, text)
      .then(function (data) {
        renderAnswer(bubble, data);
      })
      .catch(function (err) {
        renderError(bubble, errorMessage(err));
      })
      .finally(function () {
        waiting = false;
        updateSendState();
        chatInput.focus();
      });
  }

  function autoResize() {
    chatInput.style.height = "auto";
    chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + "px";
  }

  function updateSendState() {
    sendBtn.disabled = waiting || chatInput.value.trim() === "";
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
    if (chip) send(chip.textContent);
  });
})();

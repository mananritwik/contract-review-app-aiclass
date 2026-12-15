(function () {
  "use strict";

  // Chat history panel. Lists contracts that have saved conversations
  // (Supabase view chat_history_summary) and opens one contract's Q&A
  // (chat_messages), rendered with the live chat's own components.
  // Read-only: uses the public SELECT policy on chat_messages.

  var db = window.ContractReviewDB;
  var chat = window.ContractReviewChat;

  var openBtn = document.getElementById("historyBtn");
  var dialog = document.getElementById("historyDialog");
  var title = document.getElementById("historyTitle");
  var backBtn = document.getElementById("historyBack");
  var stateBox = document.getElementById("historyState");
  var listView = document.getElementById("historyListView");
  var list = document.getElementById("historyList");
  var threadView = document.getElementById("historyThreadView");
  var threadMeta = document.getElementById("historyThreadMeta");
  var thread = document.getElementById("historyThread");

  // Hide the entry point when there's nothing to show: no <dialog> support,
  // or Supabase isn't set up in config.js.
  if (!dialog || typeof dialog.showModal !== "function" || !db || !chat || !db.isConfigured()) {
    return; // button stays hidden (it starts with the .hidden class)
  }
  openBtn.classList.remove("hidden");

  var view = "list";          // "list" | "thread"
  var openContract = null;    // contract shown in thread view
  var requestId = 0;          // ignores responses that arrive after the view changed
  var lastFocusedItem = null;

  // ---------- Helpers ----------
  var el = chat.el;

  var timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  var dateFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  var dateYearFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

  function formatWhen(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var now = new Date();
    var yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    var sameDay = function (a, b) { return a.toDateString() === b.toDateString(); };
    if (sameDay(d, now)) return "Today, " + timeFmt.format(d);
    if (sameDay(d, yesterday)) return "Yesterday, " + timeFmt.format(d);
    var date = d.getFullYear() === now.getFullYear() ? dateFmt.format(d) : dateYearFmt.format(d);
    return date + ", " + timeFmt.format(d);
  }

  // "Today, 9:05 PM" | "Today, 9:05 PM to 9:40 PM" | "Dec 2, 4:10 PM to Today, 9:05 PM"
  function formatRange(fromIso, toIso) {
    var from = formatWhen(fromIso);
    var to = formatWhen(toIso);
    if (from === to) return from;
    if (new Date(fromIso).toDateString() === new Date(toIso).toDateString()) {
      return from + " to " + timeFmt.format(new Date(toIso));
    }
    return from + " to " + to;
  }

  function plural(n, word) {
    return n + " " + word + (n === 1 ? "" : "s");
  }

  // ---------- States ----------
  function showOnly(node) {
    [stateBox, listView, threadView].forEach(function (n) { n.classList.toggle("hidden", n !== node); });
  }

  function showLoading(label) {
    stateBox.className = "modal-body history-state loading";
    stateBox.textContent = "";
    stateBox.removeAttribute("role");
    stateBox.setAttribute("aria-busy", "true");
    stateBox.appendChild(el("span", "sr-only", label));
    for (var i = 0; i < 3; i++) {
      var row = el("div", "skeleton-row");
      row.setAttribute("aria-hidden", "true");
      row.appendChild(el("div", "skeleton skeleton-icon"));
      var lines = el("div", "skeleton-lines");
      lines.appendChild(el("div", "skeleton skeleton-line"));
      lines.appendChild(el("div", "skeleton skeleton-line short"));
      row.appendChild(lines);
      stateBox.appendChild(row);
    }
    showOnly(stateBox);
  }

  function showMessage(kind, heading, text, action) {
    stateBox.className = "modal-body history-state " + kind;
    stateBox.removeAttribute("aria-busy");
    stateBox.textContent = "";
    var icon = el("div", "dropzone-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = kind === "error"
      ? '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>'
      : '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
    stateBox.appendChild(icon);
    stateBox.appendChild(el("h3", "history-state-title", heading));
    stateBox.appendChild(el("p", "history-state-text", text));
    if (action) {
      var btn = el("button", "btn " + (action.primary ? "btn-primary" : "btn-secondary"), action.label);
      btn.type = "button";
      btn.addEventListener("click", action.run);
      stateBox.appendChild(btn);
    }
    stateBox.setAttribute("role", kind === "error" ? "alert" : "status");
    showOnly(stateBox);
  }

  function setHeader(text, showBack) {
    title.textContent = text;
    title.title = showBack ? text : "";
    backBtn.classList.toggle("hidden", !showBack);
  }

  // ---------- List view ----------
  // quiet: refresh in place (after a background save) without moving focus.
  function loadList(quiet) {
    quiet = quiet === true;
    view = "list";
    openContract = null;
    setHeader("Chat history", false);
    var id = ++requestId;
    if (!quiet) showLoading("Loading chat history");

    db.fetchHistorySummary()
      .then(function (rows) {
        if (id !== requestId) return;
        if (!rows || !rows.length) {
          showMessage("empty", "No chat history yet",
            "Upload a contract and ask a question. Each answered question is saved here, grouped by contract.");
          return;
        }
        renderList(rows, quiet);
      })
      .catch(function (err) {
        if (id !== requestId) return;
        console.warn("[chat history] list failed:", err && err.message);
        showMessage("error", "Couldn't load chat history",
          "Check your internet connection and try again.",
          { label: "Try again", primary: true, run: function () { loadList(); } });
      });
  }

  function renderList(rows, quiet) {
    var hadFocus = list.contains(document.activeElement);
    var focusedContract = hadFocus && document.activeElement.dataset ? document.activeElement.dataset.contract : null;
    list.textContent = "";
    var current = chat.currentContractName();
    rows.forEach(function (row) {
      var li = el("li");
      var item = el("button", "history-item");
      item.type = "button";
      item.dataset.contract = row.contract_name;

      var tile = el("span", "file-icon", "PDF");
      tile.setAttribute("aria-hidden", "true");
      item.appendChild(tile);

      var main = el("span", "history-item-main");
      var name = el("span", "history-item-name", row.contract_name);
      name.title = row.contract_name;
      main.appendChild(name);
      main.appendChild(el("span", "history-item-meta",
        plural(row.question_count, "question") + " · Last message " + formatWhen(row.last_message_at)));
      item.appendChild(main);

      if (current && current === row.contract_name) item.appendChild(el("span", "badge", "Open now"));

      var chevron = el("span", "history-item-chevron");
      chevron.setAttribute("aria-hidden", "true");
      chevron.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>';
      item.appendChild(chevron);

      item.addEventListener("click", function () {
        lastFocusedItem = row.contract_name;
        loadThread(row.contract_name);
      });
      li.appendChild(item);
      list.appendChild(li);
    });
    showOnly(listView);

    // A background refresh keeps focus where it was (or leaves it alone).
    if (quiet) {
      var same = focusedContract && list.querySelector('[data-contract="' + cssEscape(focusedContract) + '"]');
      if (same) same.focus();
      return;
    }
    // Coming back from a conversation: return focus to the row that opened it.
    var target = lastFocusedItem && list.querySelector('[data-contract="' + cssEscape(lastFocusedItem) + '"]');
    (target || list.querySelector(".history-item")).focus();
  }

  function cssEscape(value) {
    return window.CSS && CSS.escape ? CSS.escape(value) : value.replace(/["\\]/g, "\\$&");
  }

  // ---------- Thread view ----------
  // quiet: refresh in place (after a background save) without moving focus.
  function loadThread(contractName, quiet) {
    quiet = quiet === true;
    view = "thread";
    openContract = contractName;
    setHeader(contractName, true);
    var id = ++requestId;
    if (!quiet) {
      showLoading("Loading conversation");
      backBtn.focus();
    }

    db.fetchConversation(contractName)
      .then(function (rows) {
        if (id !== requestId) return;
        if (!rows.length) {
          showMessage("empty", "No messages for this contract",
            "This conversation may have been removed.",
            { label: "Back to all contracts", run: function () { loadList(); } });
          return;
        }
        thread.textContent = "";
        rows.forEach(function (row) { chat.renderSavedTurn(thread, row); });
        var meta = plural(rows.length, "question") + " · " +
          formatRange(rows[0].created_at, rows[rows.length - 1].created_at);
        if (rows.length >= db.CONVERSATION_LIMIT) meta = "Latest " + meta;
        threadMeta.textContent = meta;
        showOnly(threadView);
        if (!quiet) dialog.scrollTop = 0;
      })
      .catch(function (err) {
        if (id !== requestId) return;
        console.warn("[chat history] conversation failed:", err && err.message);
        showMessage("error", "Couldn't load this conversation",
          "Check your internet connection and try again.",
          { label: "Try again", primary: true, run: function () { loadThread(contractName); } });
      });
  }

  // ---------- Open / close ----------
  openBtn.addEventListener("click", function () {
    lastFocusedItem = null;
    dialog.showModal();
    loadList(); // always refetch, so newly saved questions show up
  });

  backBtn.addEventListener("click", function () { loadList(); });

  Array.prototype.forEach.call(dialog.querySelectorAll("[data-history-close]"), function (btn) {
    btn.addEventListener("click", function () { dialog.close(); });
  });

  dialog.addEventListener("click", function (e) {
    if (e.target === dialog) dialog.close();
  });

  dialog.addEventListener("close", function () {
    requestId++;
    openBtn.focus();
  });

  // A question was saved while the panel is open: refresh what's on screen.
  document.addEventListener("chat-saved", function (e) {
    if (!dialog.open) return;
    if (view === "list") loadList(true);
    else if (openContract === e.detail.contract_name) loadThread(openContract, true);
  });
})();

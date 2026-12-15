(function () {
  "use strict";

  // Feedback form. Submits to the Supabase `feedback` table through db.js
  // (publishable key + insert-only RLS policy). Input is validated here first;
  // the table's CHECK constraints reject anything that slips past.

  var COMMENT_MAX = 2000;
  var NAME_MAX = 100;
  var EMAIL_MAX = 254;
  var EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function submitFeedback(payload) {
    var db = window.ContractReviewDB;
    if (!db) return Promise.reject(new Error("unavailable"));
    return db.insertFeedback(payload);
  }

  function friendlySubmitError(err) {
    // Don't show raw database messages to the user; log them for debugging.
    console.warn("[feedback] submit failed:", err && err.message);
    return "We couldn't send your feedback. Check your connection and try again.";
  }

  // ---------- Elements ----------
  var openBtn = document.getElementById("feedbackBtn");
  var dialog = document.getElementById("feedbackDialog");
  var form = document.getElementById("feedbackForm");
  var success = document.getElementById("feedbackSuccess");
  var againBtn = document.getElementById("feedbackAgain");
  var submitBtn = document.getElementById("feedbackSubmit");
  var submitLabel = document.getElementById("feedbackSubmitLabel");
  var spinner = submitBtn.querySelector(".btn-spinner");
  var formError = document.getElementById("feedbackError");
  var formErrorText = document.getElementById("feedbackErrorText");

  var ratingField = document.getElementById("ratingField");
  var ratingInputs = form.querySelectorAll('input[name="rating"]');
  var ratingError = document.getElementById("ratingError");
  var comment = document.getElementById("feedbackComment");
  var commentError = document.getElementById("commentError");
  var commentMeta = document.getElementById("commentMeta");
  var nameInput = document.getElementById("feedbackName");
  var nameError = document.getElementById("nameError");
  var email = document.getElementById("feedbackEmail");
  var emailError = document.getElementById("emailError");

  var submitting = false;
  // Errors show only after the first submit attempt (or blur), then update live.
  var attempted = false;

  if (!dialog || typeof dialog.showModal !== "function") {
    // Very old browsers without <dialog>: hide the entry point rather than break.
    return; // button stays hidden (it starts with the .hidden class)
  }
  openBtn.classList.remove("hidden");

  // ---------- Validation ----------
  function selectedRating() {
    for (var i = 0; i < ratingInputs.length; i++) {
      if (ratingInputs[i].checked) return Number(ratingInputs[i].value);
    }
    return null;
  }

  function setFieldError(target, errorNode, message) {
    errorNode.textContent = message || "";
    if (message) target.setAttribute("aria-invalid", "true");
    else target.removeAttribute("aria-invalid");
  }

  function validate() {
    var errors = {};
    var rating = selectedRating();
    if (!(rating >= 1 && rating <= 5)) errors.rating = "Choose a rating from 1 to 5.";

    var text = comment.value.trim();
    if (!text) errors.comment = "Please enter your feedback.";
    else if (text.length > COMMENT_MAX) errors.comment = "Keep feedback under " + COMMENT_MAX + " characters.";

    if (nameInput.value.trim().length > NAME_MAX) errors.name = "Keep your name under " + NAME_MAX + " characters.";

    var mail = email.value.trim();
    if (mail && (mail.length > EMAIL_MAX || !EMAIL_PATTERN.test(mail))) errors.email = "Enter a valid email, or leave it blank.";

    return errors;
  }

  function showErrors(errors) {
    setFieldError(ratingField, ratingError, errors.rating);
    setFieldError(comment, commentError, errors.comment);
    setFieldError(nameInput, nameError, errors.name);
    setFieldError(email, emailError, errors.email);
  }

  function focusFirstInvalid(errors) {
    if (errors.rating) (form.querySelector('input[name="rating"]:checked') || ratingInputs[0]).focus();
    else if (errors.comment) comment.focus();
    else if (errors.name) nameInput.focus();
    else if (errors.email) email.focus();
  }

  function updateCount() {
    commentMeta.textContent = comment.value.length + " / " + COMMENT_MAX;
  }

  // ---------- States ----------
  function setSubmitting(on) {
    submitting = on;
    form.setAttribute("aria-busy", on ? "true" : "false");
    submitBtn.disabled = on;
    spinner.classList.toggle("hidden", !on);
    submitLabel.textContent = on ? "Sending…" : "Submit feedback";
    // Text fields go read-only (they keep focus and stay readable); radios and
    // buttons have no read-only state, so they are disabled.
    Array.prototype.forEach.call(form.elements, function (field) {
      if (field === submitBtn || field.tagName === "FIELDSET") return;
      if (field.tagName === "TEXTAREA" || (field.tagName === "INPUT" && field.type !== "radio")) {
        field.readOnly = on;
      } else {
        field.disabled = on;
      }
    });
  }

  function showFormError(message) {
    formErrorText.textContent = message;
    formError.classList.remove("hidden");
  }

  function hideFormError() {
    formError.classList.add("hidden");
    formErrorText.textContent = "";
  }

  function resetForm() {
    form.reset();
    attempted = false;
    showErrors({});
    hideFormError();
    updateCount();
    setSubmitting(false);
    form.classList.remove("hidden");
    success.classList.add("hidden");
  }

  function showSuccess() {
    form.classList.add("hidden");
    success.classList.remove("hidden");
    success.querySelector(".btn-primary").focus();
  }

  // ---------- Open / close ----------
  function open() {
    // Start fresh unless the user left a draft (and no success screen is showing).
    if (!success.classList.contains("hidden")) resetForm();
    dialog.showModal();
    (form.querySelector('input[name="rating"]:checked') || ratingInputs[0]).focus();
  }

  function close() {
    if (submitting) return; // don't lose an in-flight submission
    dialog.close();
  }

  openBtn.addEventListener("click", open);

  Array.prototype.forEach.call(dialog.querySelectorAll("[data-feedback-close]"), function (btn) {
    btn.addEventListener("click", close);
  });

  // Esc fires "cancel": block it while sending.
  dialog.addEventListener("cancel", function (e) {
    if (submitting) e.preventDefault();
  });

  // Click on the backdrop closes the dialog.
  dialog.addEventListener("click", function (e) {
    if (e.target === dialog) close();
  });

  dialog.addEventListener("close", function () {
    // After a successful send, the next open starts clean.
    if (!success.classList.contains("hidden")) resetForm();
    openBtn.focus();
  });

  againBtn.addEventListener("click", function () {
    resetForm();
    ratingInputs[0].focus();
  });

  // ---------- Live validation ----------
  function revalidate() {
    if (attempted) showErrors(validate());
  }

  Array.prototype.forEach.call(ratingInputs, function (input) {
    input.addEventListener("change", function () {
      if (attempted || ratingError.textContent) showErrors(validate());
    });
  });

  comment.addEventListener("input", function () {
    updateCount();
    revalidate();
  });

  email.addEventListener("input", revalidate);
  email.addEventListener("blur", function () {
    // Flag a bad email as soon as the user leaves the field.
    var errors = validate();
    setFieldError(email, emailError, errors.email);
  });

  // ---------- Submit ----------
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (submitting) return; // duplicate-submit guard (also covers Enter key)

    attempted = true;
    hideFormError();
    var errors = validate();
    showErrors(errors);
    if (Object.keys(errors).length) {
      focusFirstInvalid(errors);
      return;
    }

    var payload = {
      rating: selectedRating(),
      feedback: comment.value.trim(),
      name: nameInput.value.trim() || null,
      email: email.value.trim() || null
    };

    setSubmitting(true);
    submitFeedback(payload)
      .then(function () {
        setSubmitting(false);
        showSuccess();
      })
      .catch(function (err) {
        setSubmitting(false);
        showFormError(friendlySubmitError(err));
        submitBtn.focus();
      });
  });

  updateCount();
})();

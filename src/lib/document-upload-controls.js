function fileInput(form) {
  return form.querySelector("[data-document-file]");
}

function updateRemoveButton(form) {
  form.querySelector("[data-remove-document]").hidden = !fileInput(form).files.length;
}

function clearUploadError(form) {
  const error = form.querySelector(".statement-upload-error");
  error.textContent = "";
  error.hidden = true;
}

export function resetDocumentUploadControl(form) {
  fileInput(form).value = "";
  updateRemoveButton(form);
  clearUploadError(form);
}

export function setDocumentUploadBusy(form, busy) {
  fileInput(form).disabled = busy;
  form.querySelector("[data-remove-document]").disabled = busy;
}

export function initializeDocumentUploadControls() {
  document.addEventListener("change", (event) => {
    if (!event.target.matches("[data-document-file]")) return;
    const form = event.target.form;
    updateRemoveButton(form);
    clearUploadError(form);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-document]");
    if (!button || button.disabled) return;
    const form = button.form;
    resetDocumentUploadControl(form);
    fileInput(form).focus();
  });
}

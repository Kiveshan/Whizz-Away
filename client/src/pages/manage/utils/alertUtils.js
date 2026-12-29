import Swal from 'sweetalert2';

// Custom Confirm Dialog
export const showConfirmDialog = async (title, text, confirmButtonText = "Yes, delete it!", options = {}) => {
  const result = await Swal.fire({
    title,
    ...(options?.html ? { html: text } : { text }),
    icon: 'warning',
    showCancelButton: true,
    reverseButtons: true,
    confirmButtonColor: '#d33',
    cancelButtonColor: '#3085d6',
    confirmButtonText,
    cancelButtonText: options?.cancelButtonText || 'Cancel',
    focusCancel: Boolean(options?.focusCancel),
    customClass: {
      popup: 'custom-swal-popup',
      title: 'custom-swal-title',
      content: 'custom-swal-content',
      confirmButton: 'custom-swal-confirm',
      cancelButton: 'custom-swal-cancel',
    },
  });
  return result.isConfirmed;
};

// Asked on save when a route looks like a misspelling of an existing one.
// `pairs` is [{ typed, existing }] of route names. Resolves true only if the user
// says they are different routes; "Go back" has the focus, so pressing Enter
// without reading does not save.
export const confirmDifferentRoutes = (pairs) => {
  // Built as elements, not an HTML string, so route names can't inject markup.
  const body = document.createElement('div');
  const line = (label, value) => {
    const row = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = `${label}: `;
    row.append(strong, value);
    return row;
  };
  pairs.forEach(({ typed, existing }) => {
    const block = document.createElement('div');
    block.style.cssText = 'text-align:left;margin-bottom:12px;overflow-wrap:anywhere;';
    block.append(line('You typed', typed), line('Already exists', existing));
    body.append(block);
  });
  const note = document.createElement('div');
  note.textContent = 'If this is a spelling mistake, go back and fix it. Saving it will leave you with two versions of the same route.';
  body.append(note);

  return showConfirmDialog(
    pairs.length === 1 ? 'Is this a different route?' : 'Are these different routes?',
    body,
    pairs.length === 1 ? "Yes, it's different - save" : "Yes, they're different - save",
    { html: true, cancelButtonText: 'Go back', focusCancel: true },
  );
};

// Custom Alert
export const showAlert = (title, text, icon = 'success') => {
  return Swal.fire({
    title,
    text,
    icon,
    confirmButtonColor: '#3085d6',
    customClass: {
      popup: 'custom-swal-popup',
      title: 'custom-swal-title',
      content: 'custom-swal-content',
      confirmButton: 'custom-swal-confirm',
    },
  });
};
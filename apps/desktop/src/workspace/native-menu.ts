const editable =
  'textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], input:not([type="button"], [type="checkbox"], [type="color"], [type="file"], [type="radio"], [type="range"], [type="submit"])';

export function keepsNativeMenu(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  if (target.closest(editable) || target instanceof HTMLImageElement)
    return true;
  const selection = window.getSelection();
  return Boolean(
    selection &&
    !selection.isCollapsed &&
    selection.toString().trim() &&
    selection.containsNode(target, true),
  );
}

export function quietNativeMenu() {
  window.addEventListener("contextmenu", (event) => {
    if (!keepsNativeMenu(event.target)) event.preventDefault();
  });
}

export type EditTarget = Readonly<{
  field: HTMLInputElement | HTMLTextAreaElement | null;
  range: Range | null;
  selected: boolean;
}>;
export type EditCommand =
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "delete"
  | "select-all";

const isField = (
  element: Element | null,
): element is HTMLInputElement | HTMLTextAreaElement =>
  element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement;

export function editTarget(): EditTarget {
  const active = document.activeElement;
  if (isField(active))
    return {
      field: active,
      range: null,
      selected: active.selectionStart !== active.selectionEnd,
    };
  const selection = getSelection();
  const range =
    selection && !selection.isCollapsed && selection.rangeCount
      ? selection.getRangeAt(0).cloneRange()
      : null;
  return {
    field: range
      ? null
      : document.querySelector<HTMLTextAreaElement>(".gx-composer textarea"),
    range,
    selected: range !== null,
  };
}

function restore({ field, range }: EditTarget) {
  if (field) field.focus({ preventScroll: true });
  else if (range) {
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}

async function paste(field: HTMLInputElement | HTMLTextAreaElement) {
  const data = new DataTransfer();
  for (const item of await navigator.clipboard.read()) {
    const image = item.types.find((type) => type.startsWith("image/"));
    if (item.types.includes("text/plain"))
      data.setData(
        "text/plain",
        await (await item.getType("text/plain")).text(),
      );
    else if (image)
      data.items.add(
        new File([await item.getType(image)], `image.${image.slice(6)}`, {
          type: image,
        }),
      );
  }
  field.focus({ preventScroll: true });
  const proceed = field.dispatchEvent(
    new ClipboardEvent("paste", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    }),
  );
  const text = data.getData("text/plain");
  if (proceed && text) document.execCommand("insertText", false, text);
}

export async function edit(command: EditCommand, target: EditTarget) {
  restore(target);
  if (command === "paste") {
    if (target.field) await paste(target.field);
    return;
  }
  if (command === "select-all" && !target.field?.value) {
    const thread = document.querySelector(".gx-main .gx-scroll");
    if (thread) getSelection()?.selectAllChildren(thread);
    return;
  }
  document.execCommand(
    command === "select-all"
      ? "selectAll"
      : command === "delete"
        ? "forwardDelete"
        : command,
  );
}

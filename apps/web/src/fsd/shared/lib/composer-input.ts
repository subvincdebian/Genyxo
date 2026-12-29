export const setFieldText = (field: HTMLTextAreaElement, text: string) =>
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, text);

export const writeInto = (field: HTMLTextAreaElement, text: string) => {
  setFieldText(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
};

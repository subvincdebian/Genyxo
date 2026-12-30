export class Parts {
  private id = -1;
  private text = "";

  take(message: Record<string, unknown>): Record<string, unknown> | null {
    if (message.kind !== "part") return message;
    if (message.id !== this.id) {
      this.id = Number(message.id);
      this.text = "";
    }
    this.text += String(message.text);
    if (message.last !== true) return null;
    const { text } = this;
    this.id = -1;
    this.text = "";
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  }
}

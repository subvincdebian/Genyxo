import { decodeEntities } from "../common/html-text";

const LEAD = /^[ \t>*+\-\d.)]*$/;
const FENCE = /^([ \t>*+\-\d.)]*(?:`{3,}|~{3,}))(.*)$/;
const PARTIAL_FENCE = /^[ \t>*+\-\d.)]*(?:`+|~+)$/;
const MAX_HELD = 400;

export class ModelText {
  private held = "";
  private passing = false;

  constructor(
    private readonly write: (text: string) => Promise<boolean>,
    private readonly allowed: readonly string[] = ["next"],
  ) {}

  async push(token: string): Promise<boolean> {
    const lines = token.split("\n");
    let out = "";
    lines.forEach((part, index) => {
      const last = index === lines.length - 1;
      if (this.passing) out += part;
      else {
        this.held += part;
        if (last && this.mayBeCard()) return;
        out += this.release();
        this.passing = true;
      }
      if (last) return;
      out += "\n";
      this.passing = false;
    });
    return out ? this.write(out) : true;
  }

  async end(): Promise<boolean> {
    const rest = this.release();
    return rest ? this.write(rest) : true;
  }

  private mayBeCard() {
    if (this.held.length > MAX_HELD) return false;
    return (
      LEAD.test(this.held) ||
      PARTIAL_FENCE.test(this.held) ||
      FENCE.test(this.held)
    );
  }

  private release() {
    const line = this.held;
    this.held = "";
    const fence = FENCE.exec(line);
    if (!fence) return line;
    const info = decodeEntities(fence[2].replace(/\\/g, ""))
      .trim()
      .toLowerCase();
    const kind = /^genyxo-([a-z-]*)/.exec(info)?.[1];
    if (kind === undefined || this.allowed.includes(kind)) return line;
    return `${fence[1]}text`;
  }
}

import { SafeImage } from "@/shared/ui/SafeImage";
import styles from "./ModelLogo.module.css";
const FAMILIES: readonly [RegExp, string, boolean][] = [
  [/gemini|google/, "models/gemini.svg", false],
  [/claude|anthropic/, "models/claude-ai.svg", false],
  [/gpt|openai|o[134]-/, "models/openai.svg", true],
  [/deepseek/, "models/deepseek.svg", false],
  [/mistral|mixtral/, "models/mistral.svg", false],
  [/grok|xai/, "models/grok.svg", true],
  [/qwen|alibaba/, "models/qwen.svg", true],
  [/llama|meta/, "models/meta.svg", false],
  [/nemotron|nvidia/, "models/nvidia-nemotron.svg", false],
  [/flux|black-forest/, "flux-mark.svg", true],
  [/lucid|phoenix|leonardo/, "leonardo-mark.png", false],
];

export function ModelLogo({ model }: { model: string }) {
  const name = model.toLowerCase();
  const family = FAMILIES.find(([pattern]) => pattern.test(name));
  return family ? (
    <SafeImage
      className={`${styles.logo} ${family[2] ? styles.mono : ""}`}
      src={`/images/${family[1]}`}
      alt=""
      width="22"
      height="22"
    />
  ) : (
    <span className={styles.fallback} aria-hidden="true">
      {model
        .replace(/^AI:\s*/i, "")
        .slice(0, 1)
        .toUpperCase()}
    </span>
  );
}

import { SafeImage } from "@/shared/ui/SafeImage";
// Official brand logos for the plugin catalog, served from /images/plugins.
// Sources: theSVG (@thesvg/icons, MIT) and each brand's own site icon for
// Xmind, Mobbin, Higgsfield, Kiwi.com, Tally, Jotform,
// Fireflies, CoinGecko and Prime Radiant (Superpowers). Logos that are
// dark glyphs have a "-light" file for light tiles; the main file is drawn
// light-on-dark. Trademarks belong to their owners.
type Logo = { ext: "svg" | "png"; light?: boolean };

const LOGOS: Record<string, Logo> = {
  airtable: { ext: "svg" },
  "apple-music": { ext: "svg" },
  atlassian: { ext: "svg" },
  binance: { ext: "svg" },
  bybit: { ext: "svg", light: true },
  calendly: { ext: "svg" },
  canva: { ext: "svg" },
  clickup: { ext: "svg" },
  cloudflare: { ext: "svg" },
  coda: { ext: "svg" },
  coingecko: { ext: "png" },
  coinmarketcap: { ext: "svg", light: true },
  context7: { ext: "svg" },
  dropbox: { ext: "svg" },
  exa: { ext: "svg" },
  figma: { ext: "svg" },
  firecrawl: { ext: "svg" },
  fireflies: { ext: "png" },
  github: { ext: "svg", light: true },
  gitlab: { ext: "svg" },
  gmail: { ext: "svg" },
  "google-calendar": { ext: "svg" },
  "google-drive": { ext: "svg" },
  higgsfield: { ext: "png" },
  "hugging-face": { ext: "svg" },
  jotform: { ext: "png" },
  kahoot: { ext: "svg" },
  kiwi: { ext: "png" },
  linear: { ext: "svg" },
  linkedin: { ext: "svg" },
  lovable: { ext: "svg" },
  mailchimp: { ext: "svg", light: true },
  make: { ext: "svg", light: true },
  malwarebytes: { ext: "svg" },
  "microsoft-teams": { ext: "svg" },
  miro: { ext: "svg" },
  mobbin: { ext: "svg" },
  monday: { ext: "svg" },
  "mongodb-atlas": { ext: "svg" },
  namecheap: { ext: "svg" },
  neon: { ext: "svg" },
  netlify: { ext: "svg" },
  notion: { ext: "svg" },
  "outlook-calendar": { ext: "svg" },
  "outlook-email": { ext: "svg" },
  paypal: { ext: "svg" },
  posthog: { ext: "svg" },
  railway: { ext: "svg", light: true },
  render: { ext: "svg", light: true },
  resend: { ext: "svg", light: true },
  sentry: { ext: "svg", light: true },
  shopify: { ext: "svg" },
  slack: { ext: "svg" },
  spotify: { ext: "svg" },
  "stack-overflow": { ext: "svg" },
  stripe: { ext: "svg" },
  supabase: { ext: "svg" },
  superpowers: { ext: "svg", light: true },
  tally: { ext: "svg", light: true },
  todoist: { ext: "svg" },
  tripo: { ext: "svg", light: true },
  trivago: { ext: "svg" },
  vercel: { ext: "svg", light: true },
  webflow: { ext: "svg" },
  wix: { ext: "svg" },
  "wordpress-com": { ext: "svg" },
  xmind: { ext: "png" },
  zapier: { ext: "svg" },
  zoom: { ext: "png" },
};

/** A plugin's brand logo sized to fit inside a rounded tile. */
export function PluginLogo({ id, size = 24 }: { id: string; size?: number }) {
  const logo = LOGOS[id];
  if (!logo)
    return <svg className="gx-plugin-logo" data-plugin={id} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5M13.3 5.5l-2.6 13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>;
  const source = `/images/plugins/${id}`;
  const image = (src: string, className: string) => <SafeImage className={`gx-plugin-logo ${className}`} data-plugin={id} src={src} width={size} height={size} alt="" aria-hidden="true" decoding="async" draggable={false} />;
  return logo.light
    ? <>{image(`${source}.${logo.ext}`, "gx-logo-on-dark")}{image(`${source}-light.${logo.ext}`, "gx-logo-on-light")}</>
    : image(`${source}.${logo.ext}`, "");
}

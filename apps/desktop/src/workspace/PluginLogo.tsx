import { Icon } from "./ui";

const files: Record<string, string> = import.meta.glob(
  "../../../web/public/images/plugins/*.{svg,png}",
  { eager: true, query: "?url", import: "default" },
);
const logos = new Map(
  Object.entries(files).map(([path, url]) => [
    path.slice(path.lastIndexOf("/") + 1, path.lastIndexOf(".")),
    url,
  ]),
);

export function PluginLogo({ id }: { id: string }) {
  const dark = logos.get(id);
  const light = logos.get(`${id}-light`);
  if (!dark) return <Icon name="code" />;
  return (
    <>
      <img
        className={light ? "px-logo is-on-dark" : "px-logo"}
        src={dark}
        alt=""
        draggable={false}
      />
      {light && (
        <img
          className="px-logo is-on-light"
          src={light}
          alt=""
          draggable={false}
        />
      )}
    </>
  );
}

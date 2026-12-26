type Bar = Readonly<{ id: string; name: string; text: string; value: number }>;

export function Bars({
  label,
  items,
}: {
  label: string;
  items: readonly Bar[];
}) {
  const peak = Math.max(...items.map(({ value }) => value), 0);
  if (!peak) return null;
  return (
    <figure className="gx-chart">
      <div className="gx-bars" role="img" aria-label={label}>
        {items.map((item) => (
          <span key={item.id} data-tip={`${item.name}: ${item.text}`}>
            <i
              data-empty={item.value === 0 || undefined}
              style={{ height: `${Math.max(2, (item.value / peak) * 100)}%` }}
            />
          </span>
        ))}
      </div>
      <figcaption>
        <span>{items[0].name}</span>
        <span>{items.at(-1)?.name}</span>
      </figcaption>
    </figure>
  );
}

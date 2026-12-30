const KEY = "genyxo.panel.temporary.v1";
const lockOf = (id: number) => `genyxo-temporary-${id}`;

type Shelf = Pick<Storage, "getItem" | "setItem">;
type Locks = Readonly<{
  request: (
    name: string,
    options: Readonly<{ ifAvailable: boolean }>,
    work: (lock: unknown) => Promise<void>,
  ) => Promise<unknown>;
}>;

export class TemporaryChats {
  private readonly keys = new Set<string>();
  private readonly releases = new Map<number, () => void>();
  private readonly shelf: Shelf;
  private readonly locks: Locks;
  private readonly remove: (id: number) => Promise<unknown>;

  constructor(
    shelf: Shelf,
    locks: Locks,
    remove: (id: number) => Promise<unknown>,
  ) {
    this.shelf = shelf;
    this.locks = locks;
    this.remove = remove;
  }

  readonly has = (key: string) => this.keys.has(key);

  mark(key: string, on: boolean) {
    if (on) this.keys.add(key);
    else this.keys.delete(key);
  }

  hold(id: number) {
    if (this.releases.has(id)) return;
    this.save([...this.list().filter((item) => item !== id), id]);
    this.releases.set(id, () => {});
    void this.locks.request(
      lockOf(id),
      { ifAvailable: false },
      () => new Promise((resolve) => this.releases.set(id, resolve)),
    );
  }

  async drop(id: number) {
    await this.remove(id);
    this.save(this.list().filter((item) => item !== id));
    this.releases.get(id)?.();
    this.releases.delete(id);
  }

  async sweep() {
    for (const id of this.list())
      await this.locks.request(
        lockOf(id),
        { ifAvailable: true },
        async (lock) => {
          if (lock) await this.drop(id).catch(() => undefined);
        },
      );
  }

  private list(): readonly number[] {
    try {
      const saved: unknown = JSON.parse(this.shelf.getItem(KEY) ?? "[]");
      return Array.isArray(saved) ? saved.filter(Number.isSafeInteger) : [];
    } catch {
      return [];
    }
  }

  private save(list: readonly number[]) {
    this.shelf.setItem(KEY, JSON.stringify(list));
  }
}

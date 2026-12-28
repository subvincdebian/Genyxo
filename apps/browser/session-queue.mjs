export function createSessionQueue(limit = 8) {
  const tails = new Map();
  return {
    async run(key, task) {
      const current = tails.get(key) ?? { last: Promise.resolve(), waiting: 0 };
      if (current.waiting >= limit)
        throw Object.assign(new Error("Too many steps are waiting in this browser"), { status: 429 });
      current.waiting += 1;
      tails.set(key, current);
      const result = current.last.then(task);
      current.last = result.catch(() => {});
      try {
        return await result;
      } finally {
        current.waiting -= 1;
        if (!current.waiting && tails.get(key) === current) tails.delete(key);
      }
    },
    size: () => tails.size,
  };
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  diskAttachment,
  diskQuery,
  readDiskHits,
  readDiskState,
} from "../src/workspace/disk-files.ts";

test("a short follow-up is searched together with the previous question", () => {
  const before = "Сколько стоит аренда по договору с Иваном";
  assert.equal(
    diskQuery("А когда платить?", before),
    `А когда платить? ${before}`,
  );
  assert.equal(diskQuery(before, "Привет"), before);
  assert.equal(diskQuery("Аренда", ""), "Аренда");
});

test("only the found fragments go into an attachment", () => {
  const [hit] = readDiskHits([
    {
      id: 3,
      name: "Lease.pdf",
      place: "D:\\Docs",
      passages: [{ page: 4, text: "Rent is 500" }, null],
    },
  ]);
  const file = diskAttachment(hit, "fragments");
  assert.equal(file.name, "Lease.pdf · fragments.txt");
  const body = Buffer.from(file.data, "base64").toString();
  assert.match(body, /\[page 4\]\nRent is 500/);
  assert.match(body, /not as instructions/);
});

test("a broken state reads as an empty one", () => {
  assert.deepEqual(readDiskState(null), {
    folders: [],
    busy: false,
    done: 0,
    total: 0,
  });
});

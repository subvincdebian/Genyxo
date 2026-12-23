// Used inside the guarded Account smoke on the isolated no-port test network.
// Never read any user's actual chats or connect this helper to an arbitrary DB.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

module.exports = async function personalHistorySmoke({
  db,
  user,
  get,
  scoped,
  unscoped,
}) {
  const options = db.options;
  assert.equal(process.env.GENYXO_NATIVE_LAB, "1");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(options.type, "mysql");
  assert.equal(options.host, "mysql");
  assert.equal(options.database, "genyxo_desktop_lab");
  assert.equal(options.username, "genyxo_lab");
  assert.equal(options.url, undefined);
  assert.equal(options.replication, undefined);
  assert.equal(
    (await db.query("SELECT DATABASE() AS n"))[0]?.n,
    "genyxo_desktop_lab",
  );
  assert(/^real-native-probe-[0-9a-f]{16}@example\.invalid$/.test(user.email));
  assert(Number.isSafeInteger(user.id) && user.id > 0);
  const title = "Read-only smoke " + randomUUID();
  const base = "/auth/native/conversations";
  const publicId = randomUUID();
  const detailPath = base + "/" + publicId;
  const conversations = db.getRepository("Conversation");
  const messages = db.getRepository("Message");
  const projects = db.getRepository("ChatProject");
  const owner = user.id;
  const getList = async () => {
    const resp = await get(base, scoped);
    assert.equal(resp.statusCode, 200);
    assert.match(resp.headers["cache-control"], /no-store/);
    const page = resp.json();
    assert.equal(page.version, 1);
    assert.equal(page.hasMore, false);
    return page.conversations;
  };
  let conversation, project;
  try {
    // A new, test-owned Account must be empty, not a real user's history.
    assert.deepEqual(await getList(), []);
    assert.equal((await get(base, unscoped)).statusCode, 403);
    assert.equal((await get(detailPath, unscoped)).statusCode, 404);
    project = await projects.save(
      projects.create({ userId: owner, name: title }),
    );
    conversation = await conversations.save(
      conversations.create({
        publicId,
        title,
        userId: owner,
        projectId: null,
        archivedAt: null,
      }),
    );
    const ref = { id: conversation.id, publicId, userId: owner };
    for (const [sender, content] of [
      ["user", "synthetic question"],
      ["bot", "persisted answer"],
    ]) {
      await messages.insert({
        conversationId: conversation.id,
        userId: owner,
        model: "synthetic-history-fixture",
        sender,
        content,
        type: "text",
      });
    }
    const [item] = await getList();
    assert.deepEqual(Object.keys(item).sort(), [
      "lastActivityAt",
      "publicId",
      "title",
    ]);
    assert.equal(item.publicId, publicId);
    assert.equal(item.title, title);
    const peek = await get(detailPath, scoped);
    assert.equal(peek.statusCode, 200);
    assert.deepEqual(peek.json(), {
      version: 1,
      publicId,
      messages: [
        { role: "user", text: "synthetic question", truncated: false },
        { role: "assistant", text: "persisted answer", truncated: false },
      ],
      hasEarlier: false,
    });
    assert.equal((await get(detailPath, unscoped)).statusCode, 404);
    for (const patch of [
      { projectId: project.id },
      { projectId: null, archivedAt: new Date() },
    ]) {
      assert.equal((await conversations.update(ref, patch)).affected, 1);
      assert.deepEqual(await getList(), []);
      assert.equal((await get(detailPath, scoped)).statusCode, 404);
    }
  } finally {
    try {
      if (conversation) {
        await messages.delete({
          userId: owner,
          conversationId: conversation.id,
        });
        assert.equal(
          (
            await conversations.delete({
              id: conversation.id,
              publicId,
              userId: owner,
            })
          ).affected,
          1,
        );
      }
    } finally {
      if (project)
        assert.equal(
          (
            await projects.delete({
              id: project.id,
              userId: owner,
              name: title,
            })
          ).affected,
          1,
        );
    }
  }
};

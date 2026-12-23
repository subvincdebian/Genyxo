// From the repository root: node docs/desktop/fixtures/verify-audit.mjs
// Read-only and dependency-free. Never evaluate or import the preview code.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const headers = [
  "ID",
  "Раздел",
  "Группа",
  "Настройка макета",
  "Статус",
  "Реальный источник или граница (ключи в settings-audit.md)",
  "Область",
  "Владелец контракта (роль)",
  "Проверка прав",
  "Стоимость и последствия",
  "Фаза допуска, не обещание",
  "Зависимость и частный критерий",
  "Проверка отказа/регрессии (план)",
  "Блокировка и fallback",
];
const statuses = new Set([
  "API в коде",
  "локальный план",
  "переход",
  "пробел",
  "частично",
  "запрет",
]);

function csv(text) {
  let rest = text.replace(/^\uFEFF/u, "");
  const rows = [];
  const field = /^(?:"((?:[^"]|"")*)"|([^",\r\n]*))(?=,|\r?\n|$)/u;
  while (rest.length) {
    const row = [];
    for (;;) {
      const match = field.exec(rest);
      assert.ok(
        match,
        `invalid CSV at record ${rows.length + 1}, field ${row.length + 1}`,
      );
      row.push(
        match[1] !== undefined ? match[1].replaceAll('""', '"') : match[2],
      );
      rest = rest.slice(match[0].length);
      if (!rest.startsWith(",")) break;
      rest = rest.slice(1);
    }
    if (rest.length) {
      const ending = /^\r?\n/u.exec(rest);
      assert.ok(
        ending,
        `invalid CSV record separator after record ${rows.length + 1}`,
      );
      rest = rest.slice(ending[0].length);
    }
    rows.push(row);
  }
  return rows;
}

// Only this project's data declaration grammar is interpreted. Anything new
// (functions, expressions, non-JSON string escapes, new spreads) is an error.
function reader(source, offset = 0) {
  const tokenPattern =
    /"(?:[^"\\\r\n]|\\.)*"|[A-Za-z_$][\w$]*|\d+|\.\.\.|===|!==|./suy;
  const trivia = /(?:\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)*/uy;
  let pos = offset;
  const peek = () => {
    trivia.lastIndex = pos;
    trivia.exec(source);
    tokenPattern.lastIndex = trivia.lastIndex;
    const token = tokenPattern.exec(source);
    return token
      ? { text: token[0], at: token.index, end: tokenPattern.lastIndex }
      : null;
  };
  const take = (expected) => {
    const token = peek();
    assert.ok(token, `unexpected end of JavaScript at offset ${pos}`);
    assert.ok(
      expected === undefined || token.text === expected,
      `expected ${expected}, got ${token.text} at offset ${token.at}`,
    );
    pos = token.end;
    return token.text;
  };
  return { peek, take };
}

function readLiteral(source, name, env = {}) {
  const pattern = new RegExp(`^const\\s+${name}\\s*=\\s*`, "mu");
  const declaration = pattern.exec(source);
  assert.ok(declaration, `preview variable ${name} missing`);
  const { peek, take } = reader(
    source,
    declaration.index + declaration[0].length,
  );
  const next = () => peek()?.text;
  const readItems = (end, item) => {
    for (;;) {
      if (next() === end) {
        take(end);
        return;
      }
      item();
      if (next() !== end) take(",");
    }
  };
  const value = () => {
    const token = take();
    if (token.startsWith('"')) return JSON.parse(token);
    if (token === "true" || token === "false") return token === "true";
    if (token === "[") {
      const items = [];
      readItems("]", () => {
        if (next() !== "...") {
          items.push(value());
          return;
        }
        for (const part of ["...", "Object", ".", "keys", "(", "profiles", ")"])
          take(part);
        assert.ok(env.profiles, `profiles not available while reading ${name}`);
        items.push(...Object.keys(env.profiles));
      });
      return items;
    }
    if (token === "{") {
      const result = Object.create(null);
      readItems("}", () => {
        const prop = take();
        assert.match(
          prop,
          /^(?:"|[A-Za-z_$][\w$]*$)/u,
          `object key in ${name}`,
        );
        const key = prop.startsWith('"') ? JSON.parse(prop) : prop;
        assert.ok(
          !Object.hasOwn(result, key),
          `duplicate object key ${key} in ${name}`,
        );
        take(":");
        result[key] = value();
      });
      return result;
    }
    if (token === "limits") {
      take("[");
      const index = take();
      assert.match(index, /^\d+$/u, "limit label index");
      take("]");
      assert.ok(
        Object.hasOwn(env.limits ?? {}, index),
        `unknown limit label limits[${index}]`,
      );
      return env.limits[Number(index)];
    }
    if (token === "models" && Array.isArray(env.models)) return env.models;
    throw new Error(`unsupported settings expression ${token} in ${name}`);
  };

  const result = value();
  take(";");
  return result;
}

function projectSettings(source, chat) {
  const profiles = readLiteral(source, "profiles");
  const limits = readLiteral(source, "limits");
  const models = readLiteral(chat, "models");
  const sections = readLiteral(source, "prefSections", {
    profiles,
    limits,
    models,
  });
  // If the preview no longer projects section/group/item order this way, do
  // not keep passing by reading old constants alone. Update this oracle.
  const projection = source.match(
    /^const prefRows\s*=([\s\S]*?)^const valueOfPref\s*=/mu,
  )?.[1];
  const expected = `
    prefSections.flatMap(([name, , groups], section) =>
      Object.entries(groups).flatMap(([group, items]) =>
        items.map(([label, type, desc = ""]) => {
          const initial = Array.isArray(type) ? type[0] : typeof type === "boolean" ? type : type.slice(1);
          prefValues.set(label, initial);
          return { name, section, group, label, type, desc };
        }),
      ),
    );
  `;
  assert.equal(
    projection?.replace(/\s+/gu, ""),
    expected.replace(/\s+/gu, ""),
    "preview prefRows projection changed; reassess its audit mapping",
  );
  assert.equal(sections.length, 13, "S45–S57 must have 13 sections");
  const sectionNames = new Set();
  const labels = new Set();
  const named = (value) => typeof value === "string" && value.trim().length > 0;
  return sections.flatMap(([section, , groups], index) => {
    assert.ok(
      named(section) && !sectionNames.has(section),
      `duplicate or empty preview section: ${section}`,
    );
    sectionNames.add(section);
    let ordinal = 0;
    return Object.entries(groups).flatMap(([group, items]) => {
      assert.ok(
        named(group) && Array.isArray(items) && items.length,
        `invalid preview group in ${section}`,
      );
      return items.map(([label]) => {
        assert.ok(
          named(label) && !labels.has(label),
          `duplicate or empty preview setting: ${section} / ${group} / ${label}`,
        );
        labels.add(label);
        return [
          `S${45 + index}.${String(++ordinal).padStart(2, "0")}`,
          section,
          group,
          label,
        ];
      });
    });
  });
}

function verifySettings() {
  const [header, ...rows] = csv(read("../settings-matrix.csv"));
  assert.deepEqual(header, headers, "settings audit headers and order changed");
  const expected = projectSettings(
    read("../preview/settings.js"),
    read("../preview/chat.js"),
  );
  assert.equal(
    expected.length,
    181,
    "preview setting count differs from P00 baseline",
  );
  const ids = new Set();
  const tuples = new Set();
  rows.forEach((row, index) => {
    const line = index + 2;
    assert.equal(
      row.length,
      headers.length,
      `audit record ${line} has wrong field count`,
    );
    row.forEach((value, column) =>
      assert.ok(
        value.trim(),
        `empty audit field ${headers[column]} in record ${line}`,
      ),
    );
    const tuple = JSON.stringify(row.slice(1, 4));
    assert.ok(!ids.has(row[0]), `duplicate audit ID: ${row[0]}`);
    assert.ok(!tuples.has(tuple), `duplicate audit setting: ${tuple}`);
    ids.add(row[0]);
    tuples.add(tuple);
    assert.ok(
      statuses.has(row[4]),
      `unknown audit status for ${row[0]}: ${row[4]}`,
    );
    assert.ok(expected[index], `extra audit row: ${row[0]}`);
    assert.deepEqual(
      row.slice(0, 4),
      expected[index],
      `preview and audit differ at record ${line}`,
    );
  });
  assert.equal(
    rows.length,
    expected.length,
    `missing audit rows: ${expected
      .slice(rows.length)
      .map((row) => row[0])
      .join(", ")}`,
  );
  return rows.length;
}

function verifyActions() {
  const run = read("../preview/chat.js").match(
    /^function run\(action\) \{\r?\n([\s\S]*?)^\}/mu,
  )?.[1];
  assert.ok(run, "preview run(action) dispatch not found");
  const { peek, take } = reader(run);
  const tokens = [];
  while (peek()) tokens.push(take());
  assert.ok(
    !tokens.includes("`"),
    "preview action scanner needs template literal support",
  );
  const source = new Set();
  const name = (token) => {
    assert.match(
      token ?? "",
      /^"[A-Za-z][\w:-]*"$/u,
      `nonliteral action key: ${token}`,
    );
    return JSON.parse(token);
  };
  const includes = ["includes", "(", "key"];
  for (let i = 0; i < tokens.length; i++) {
    if (
      ["key", "action"].includes(tokens[i]) &&
      ["===", "!=="].includes(tokens[i + 1])
    ) {
      source.add(name(tokens[i + 2]));
    }
    if (
      tokens[i] === "action" &&
      tokens[i + 1] === "." &&
      tokens[i + 2] === "startsWith"
    ) {
      assert.equal(tokens[i + 3], "(");
      assert.equal(tokens[i + 5], ")");
      source.add(name(tokens[i + 4]));
    }
    if (
      tokens[i] === "." &&
      includes.every((token, offset) => tokens[i + 1 + offset] === token)
    ) {
      assert.equal(
        tokens[i - 1],
        "]",
        "literal action list required before includes(key)",
      );
      const open = tokens.lastIndexOf("[", i - 1);
      assert.ok(open >= 0);
      for (let item = open + 1; item < i - 1; item += 2) {
        source.add(name(tokens[item]));
        if (item + 1 < i - 1) assert.equal(tokens[item + 1], ",");
      }
    }
  }
  const audit = read("../capabilities.md").match(
    /^## Сверка действий макета\s*$([\s\S]*?)(?=^## |$(?![\s\S]))/mu,
  )?.[1];
  assert.ok(audit, "capabilities action audit missing");
  const seen = new Set();
  for (const line of audit
    .split(/\r?\n/u)
    .filter((line) => line.startsWith("| "))) {
    const [, actions, evidence, access] = line.split("|");
    if (!actions.includes("`")) continue;
    assert.ok(
      evidence?.trim() && access?.trim(),
      `missing source or access/fallback for ${actions.trim()}`,
    );
    for (const [, action] of actions.matchAll(/\x60([A-Za-z][\w:-]*)\x60/gu)) {
      assert.ok(!seen.has(action), `duplicate capability action: ${action}`);
      seen.add(action);
    }
  }
  const missing = [...source].filter((action) => !seen.has(action)).sort();
  const extra = [...seen].filter((action) => !source.has(action)).sort();
  assert.ok(
    !missing.length && !extra.length,
    `action audit differs (${source.size} source / ${seen.size} audit); missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"}`,
  );
  return source.size;
}

const settings = verifySettings();
const actions = verifyActions();
console.log(
  `P00 audit verified: ${settings} settings (every field present, exact preview identities/order); ${actions} explicit dispatch keys/prefixes.`,
);

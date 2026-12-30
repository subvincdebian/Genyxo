import ts from "typescript";
import { posix as path } from "node:path";

const literal = (node) =>
  node && ts.isStringLiteralLike(node) ? node.text : undefined;
function decorators(node) {
  return (ts.getDecorators(node) ?? []).flatMap(({ expression: expr }) =>
    ts.isCallExpression(expr)
      ? [[expr.expression.getText(), expr.arguments[0]]]
      : [],
  );
}
function label(node) {
  if (!node) return "<module>";
  if (ts.isClassLike(node)) return node.name?.text;
  if (ts.isConstructorDeclaration(node)) return "constructor";
  if (node.name && ts.isIdentifier(node.name)) return node.name.text;
  if (node.parent && ts.isVariableDeclaration(node.parent))
    return node.parent.name.getText();
}
function symbol(node) {
  const parts = [];
  for (let n = node; n; n = n.parent) {
    if (ts.isFunctionLike(n) || ts.isClassLike(n)) {
      const name = label(n);
      if (name) parts.unshift(name);
    }
  }
  return parts.join(".") || "<module>";
}
function routePath(node) {
  if (!node) return "";
  if (ts.isObjectLiteralExpression(node))
    return literal(property(node, "path"));
  return literal(node);
}
function property(node, key) {
  return node && ts.isObjectLiteralExpression(node)
    ? node.properties.find(
        (p) =>
          ts.isPropertyAssignment(p) &&
          p.name.getText().replace(/['"]/g, "") === key,
      )?.initializer
    : undefined;
}
function request(node) {
  const name = node.expression.getText().split(".").at(-1);
  if (!["fetch", "apiSchemaFetch", "request"].includes(name)) return;
  const [arg, options] = node.arguments;
  let url = literal(arg);
  if (arg && ts.isTemplateExpression(arg)) {
    url = arg.head.text;
    for (const part of arg.templateSpans) {
      url +=
        (part.expression.getText() === "API_BASE_URL" ? "/api" : ":param") +
        part.literal.text;
    }
  }
  if (!url?.startsWith("/") || url.startsWith("//")) return;
  const method =
    name === "apiSchemaFetch" ? options : property(options, "method");
  if (method && !literal(method)) return;
  return {
    method: (literal(method) ?? "GET").toUpperCase(),
    path: url.split(/[?#]/)[0],
  };
}

// Only project sources participate. Never resolve dependencies via local build outputs.
export function indexSources(sources, packages) {
  const imports = [],
    calls = [],
    routes = [],
    requests = [],
    tables = [],
    relations = [],
    unresolved = [];
  const files = [...sources.keys()].sort();
  const scriptFiles = files.filter((f) => /\.[cm]?[jt]sx?$/.test(f));
  const names = new Set(scriptFiles);
  const modules = new Map(packages.map((p) => [p.name, p.dir]));
  const options = {
    allowJs: true,
    noLib: true,
    types: [],
    target: ts.ScriptTarget.Latest,
    jsx: ts.JsxEmit.Preserve,
    experimentalDecorators: true,
  };
  const host = ts.createCompilerHost(options);
  host.useCaseSensitiveFileNames = () => true;
  host.getCanonicalFileName = (f) => f;
  host.getCurrentDirectory = () => "/";
  host.getSourceFile = (f, version) =>
    names.has(f)
      ? ts.createSourceFile(f, sources.get(f), version, true)
      : undefined;
  host.resolveModuleNames = (specifiers, file) =>
    specifiers.map((spec) => {
      file = file.replace(/^\//, "");
      const pkg = spec.split("/").slice(0, 2).join("/");
      const dir = modules.get(pkg);
      let base;
      if (spec.startsWith("."))
        base = path.join(path.dirname(file), spec.replace(/\?[a-z]+$/, ""));
      else if (spec.startsWith("@/") && file.startsWith("apps/web/"))
        base = "apps/web/src/fsd/" + spec.slice(2);
      else if (dir)
        base = dir + "/src/" + (spec.slice(pkg.length + 1) || "index");
      else return;
      if (/\.(css|scss|json|svg|png|webp|woff2?)$/.test(base)) return;
      const stem = base.replace(/\.[cm]?js$/, "");
      const target = [
        base,
        ...[
          ".ts",
          ".tsx",
          ".js",
          ".jsx",
          ".mjs",
          ".cjs",
          ".mts",
          ".cts",
        ].flatMap((ext) => [stem + ext, stem + "/index" + ext]),
      ].find((f) => names.has(f));
      if (base === "apps/web/types/api-schema") return;
      if (!target) {
        unresolved.push({ file, spec });
        return;
      }
      return { resolvedFileName: target };
    });
  const program = ts.createProgram(scriptFiles, options, host);
  const checker = program.getTypeChecker();
  for (const source of program.getSourceFiles()) {
    const file = source.fileName;
    if (source.parseDiagnostics.length) throw Error("Cannot parse " + file);
    const line = (n) =>
      source.getLineAndCharacterOfPosition(n.getStart()).line + 1;
    function visit(node) {
      if (
        ts.isImportDeclaration(node) ||
        ts.isExportDeclaration(node) ||
        ts.isImportEqualsDeclaration(node) ||
        (ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            node.expression.getText() === "require"))
      ) {
        const spec = ts.isImportEqualsDeclaration(node)
          ? node.moduleReference.expression
          : (node.moduleSpecifier ?? node.arguments?.[0]);
        if (literal(spec)) {
          const resolved = host.resolveModuleNames([spec.text], file)[0];
          if (resolved) {
            const clause = node.importClause;
            const bindings = clause?.namedBindings ?? node.exportClause;
            const typesOnly = Boolean(
              node.isTypeOnly ||
              clause?.isTypeOnly ||
              (!clause?.name &&
                bindings?.elements?.length &&
                bindings.elements.every((e) => e.isTypeOnly)),
            );
            imports.push({
              from: file,
              to: resolved.resolvedFileName,
              line: line(node),
              typesOnly,
            });
          }
        }
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const decl = checker.getResolvedSignature(node)?.declaration;
        if (
          decl &&
          ts.isFunctionLike(decl) &&
          decl.body &&
          names.has(decl.getSourceFile().fileName)
        ) {
          calls.push({
            from: file,
            caller: symbol(node),
            line: line(node),
            to: decl.getSourceFile().fileName,
            callee: symbol(decl),
          });
        }
        if (ts.isCallExpression(node)) {
          const req = request(node);
          if (req) requests.push({ file, line: line(node), ...req });
        }
      }
      if (ts.isClassDeclaration(node)) {
        for (const [kind, arg] of decorators(node)) {
          if (kind === "Controller" && routePath(arg) !== undefined) {
            for (const member of node.members)
              for (const [verb, value] of decorators(member)) {
                if (
                  ![
                    "Get",
                    "Post",
                    "Patch",
                    "Put",
                    "Delete",
                    "Sse",
                    "Options",
                    "Head",
                    "All",
                  ].includes(verb) ||
                  routePath(value) === undefined
                )
                  continue;
                routes.push({
                  file,
                  line: line(member),
                  handler: symbol(member),
                  method: verb === "Sse" ? "GET" : verb.toUpperCase(),
                  path:
                    "/" +
                    [routePath(arg), routePath(value)]
                      .join("/")
                      .split("/")
                      .filter(Boolean)
                      .join("/"),
                });
              }
          }
          if (kind === "Entity") {
            const entity = node.name.text;
            const table =
              literal(arg) ??
              literal(property(arg, "name")) ??
              entity.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
            tables.push({ file, entity, table, line: line(node) });
            for (const m of node.members)
              for (const [type, target] of decorators(m)) {
                if (
                  ![
                    "ManyToOne",
                    "OneToMany",
                    "OneToOne",
                    "ManyToMany",
                  ].includes(type)
                )
                  continue;
                const other =
                  target && ts.isArrowFunction(target)
                    ? target.body.getText()
                    : literal(target);
                if (other)
                  relations.push({
                    entity,
                    field: m.name.getText(),
                    type,
                    target: other,
                  });
              }
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  for (const file of files) {
    const code = sources.get(file);
    if (file.endsWith(".go")) {
      for (const m of code.matchAll(
        /\.HandleFunc\("([A-Z]+) (\/[^"]*)",\s*([\w.]+)/g,
      ))
        routes.push({
          file,
          line: code.slice(0, m.index).split("\n").length,
          method: m[1],
          path: m[2],
          handler: m[3],
        });
      for (const m of code.matchAll(
        /"github\.com\/genyxo\/([\w-]+)\/(internal\/[\w/-]+)"/g,
      )) {
        for (const to of files.filter(
          (f) =>
            path.dirname(f) === "apps/" + m[1] + "/" + m[2] &&
            f.endsWith(".go"),
        ))
          imports.push({
            from: file,
            to,
            line: code.slice(0, m.index).split("\n").length,
          });
      }
    }
    if (file.endsWith(".py"))
      for (const m of code.matchAll(/^\s*(?:from|import) +(\w+)/gm)) {
        const to = path.join(path.dirname(file), m[1] + ".py");
        if (sources.has(to))
          imports.push({
            from: file,
            to,
            line: code.slice(0, m.index).split("\n").length,
          });
      }
  }
  const api = [];
  for (const req of requests) {
    const parts = req.path.replace(/^\/api(?=\/)/, "").split("/");
    const matches = routes.filter((route) => {
      if (route.method !== req.method && route.method !== "ALL") return false;
      const pattern = route.path.split("/");
      return (
        pattern.length === parts.length &&
        pattern.every(
          (p, i) => p === parts[i] || (/^:|^\{/.test(p) && parts[i]),
        )
      );
    });
    for (const match of matches)
      api.push({
        from: req.file,
        line: req.line,
        to: match.file,
        method: req.method,
        path: match.path,
        handler: match.handler,
      });
  }
  const unique = new Map(unresolved.map((x) => [x.file + " " + x.spec, x]));
  return {
    files,
    imports,
    calls,
    routes,
    requests,
    api,
    tables,
    relations,
    unresolved: [...unique.values()],
  };
}

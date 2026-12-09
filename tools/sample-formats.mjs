// One generator per sample format: realistic tokens (keywords, strings,
// numbers, punctuation) to stress the colored display, cheap to produce.

const pick = (list, index) => list[index % list.length];
const noise = () => Math.random().toString(36).slice(2);

function log(state) {
  state.line++;
  const level = pick(["INFO", "WARN", "ERROR", "DEBUG"], state.line - 1);
  const time = new Date(1700000000000 + state.line * 137).toISOString();
  return `${time} [${level}] worker#${state.line % 32} processed event id=${state.line} payload=${noise()} status=ok\n`;
}

function ndjson(state) {
  state.line++;
  const record = {
    id: state.line,
    ts: 1700000000 + state.line,
    user: `user_${state.line % 10000}`,
    action: pick(["login", "logout", "click", "view", "buy"], state.line),
    ok: state.line % 7 !== 0,
    score: Math.round(Math.random() * 10000) / 100,
    tags: ["alpha", "beta", "gamma"].slice(0, (state.line % 3) + 1),
  };
  return `${JSON.stringify(record)}\n`;
}

/** A valid JSON array: opened first, closed once the target size is near. */
function makeJson() {
  let first = true;
  let closed = false;
  return (state) => {
    if (state.line === 0) {
      state.line++;
      return "[\n";
    }
    if (state.written >= state.target * 0.99) {
      if (closed) return null;
      closed = true;
      return "\n]\n";
    }
    const separator = first ? "  " : ",\n  ";
    first = false;
    state.line++;
    const item = {
      id: state.line,
      name: `item_${state.line}`,
      active: state.line % 2 === 0,
      weight: Math.round(Math.random() * 1e6) / 1000,
      meta: { created: 1700000000 + state.line, kind: "sample" },
    };
    return separator + JSON.stringify(item);
  };
}

function delimited(header, row) {
  return (state) => {
    state.line++;
    return state.line === 1 ? header : row(state.line);
  };
}

const csv = delimited("id,user,event,score,timestamp,country,ok\n", (n) => {
  const country = pick(["FR", "US", "DE", "JP", "BR", "IN"], n);
  const score = (Math.random() * 100).toFixed(2);
  return `${n},user_${n % 10000},${pick(["view", "click", "buy"], n)},${score},${1700000000 + n},${country},${n % 5 !== 0}\n`;
});

const tsv = delimited("id\tuser\tevent\tscore\ttimestamp\tcountry\n", (n) => {
  const score = (Math.random() * 100).toFixed(2);
  return `${n}\tuser_${n % 10000}\t${pick(["view", "click", "buy"], n)}\t${score}\t${1700000000 + n}\tFR\n`;
});

function variants(build) {
  return (state) => {
    state.line++;
    const options = build(state.line);
    return pick(options, state.line);
  };
}

const js = variants((n) => [
  `function handler${n}(req, res) { return res.json({ ok: true, id: ${n} }); }\n`,
  `const value${n} = { name: "item_${n}", price: ${(Math.random() * 1000).toFixed(2)}, active: true };\n`,
  `// TODO(${n}): refactor this branch once API v${n % 10} ships.\n`,
  `if (${n} % 7 === 0) { console.log("multiple of 7:", ${n}); } else { /* skip */ }\n`,
  `class Widget${n} extends BaseWidget { render() { return \`<div id="w-${n}">${n}</div>\`; } }\n`,
]);

const ts = variants((n) => [
  `interface User${n} { id: number; name: string; active?: boolean; tags: ReadonlyArray<string>; }\n`,
  `export const compute${n} = <T extends number>(x: T): T => (x * ${n}) as T;\n`,
  `type Result${n}<T> = { ok: true; value: T } | { ok: false; error: string };\n`,
  `async function fetchItem${n}(id: number): Promise<User${n} | null> { return null; }\n`,
  `// @ts-ignore intentional in line ${n}\n`,
]);

const py = variants((n) => [
  `def handler_${n}(request, response):\n    return {"ok": True, "id": ${n}}\n`,
  `class Widget${n}(BaseWidget):\n    name = "widget_${n}"\n    def render(self):\n        return f"<div>{self.name}</div>"\n`,
  `# TODO(${n}): tune the threshold for batch ${n % 100}\n`,
  `value_${n} = [${n}, ${n + 1}, ${n * 2}]  # generated\n`,
]);

function txt(state) {
  state.line++;
  return `Lorem ipsum dolor sit amet ${state.line} ${noise()} consectetur adipiscing elit.\n`;
}

const fixed = (next) => () => next;

/** Format name → file extension and a factory of its chunk generator. */
export const formats = {
  log: { ext: "log", makeNext: fixed(log) },
  json: { ext: "json", makeNext: makeJson },
  ndjson: { ext: "ndjson", makeNext: fixed(ndjson) },
  csv: { ext: "csv", makeNext: fixed(csv) },
  tsv: { ext: "tsv", makeNext: fixed(tsv) },
  js: { ext: "js", makeNext: fixed(js) },
  ts: { ext: "ts", makeNext: fixed(ts) },
  py: { ext: "py", makeNext: fixed(py) },
  txt: { ext: "txt", makeNext: fixed(txt) },
};

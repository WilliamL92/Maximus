#!/usr/bin/env node
import config from "../quality/config.mjs";

const standard = [
  "Engineering standard — CLAUDE.md, identical in the desktop, backend and mobile repos:",
  "  1. Hexagonal: domain ← application (use cases, ports, state) ← adapters / ui; a composition root wires them.",
  "  2. OOP: ports are interfaces; adapters, repositories, gateways, use cases are classes with injected deps; named patterns.",
  "  3. camelCase variables, functions, methods; PascalCase classes, interfaces, types, enums.",
  "  4. ≤ 150 lines per source file, tests included.",
  "  5. Comments only for a non-obvious why; never commented-out code.",
  "  6. No dead code.  7. DRY + KISS.",
  "  8. 80/20 tests: ≥ 80 % lines, ≥ 70 % branches on domain + application.",
  "  9. Latest stable versions.  10. Security gates block.  11. An ADR for every rule or architecture change.",
  `Hooks re-check each edit and the session's files before you stop. Definition of done: ${config.fullCheck}`,
  "",
  `${config.repoName} rules:`,
  ...config.repoRules.map((rule, index) => `  ${index + 1}. ${rule}`),
];

process.stdout.write(`${standard.join("\n")}\n`);

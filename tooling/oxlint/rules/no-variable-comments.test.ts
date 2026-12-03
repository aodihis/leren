import { RuleTester } from "oxlint/plugins-dev";

import { noVariableCommentsRule } from "./no-variable-comments.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });
const variable = { messageId: "variable" };
const property = { messageId: "property" };

tester.run("rules/no-variable-comments", noVariableCommentsRule, {
  valid: [
    "const a = 1;",
    "/** Adds numbers. */\nfunction add(a: number, b: number) { return a + b; }",
    "/** Adds one. */\nexport const addOne = (a: number) => a + 1;",
    "/** Adds one. */\nconst addOne = function (a: number) { return a + 1; };",
    "/** A user. */\nconst User = class {};",
    "/** A user. */\ntype User = { name: string };",
    "/** A user. */\ninterface User { name: string }",
    "type Action = {\n  /** Runs the action. */\n  run: () => void;\n};",
    "type Action = {\n  /** Runs the action. */\n  run?: (() => void) | undefined;\n};",
    "/* oxlint-disable no-console */\nconst a = 1;",
    "/** The rules of a template. */\n\nexport const a = 1;",
  ],
  invalid: [
    { code: "/** The limit. */\nconst a = 1;", errors: [variable] },
    { code: "/** The limit. */\nexport const a = 1;", errors: [variable] },
    { code: "/** The count. */\nlet a = 1;", errors: [variable] },
    { code: "/** The limit. */\nconst a = 1, run = () => a;", errors: [variable] },
    {
      code: "function f() {\n  /** The limit. */\n  const a = 1;\n  return a;\n}",
      errors: [variable],
    },
    { code: "type User = {\n  /** The name. */\n  name: string;\n};", errors: [property] },
    { code: "export interface User {\n  /** The name. */\n  name: string;\n}", errors: [property] },
    {
      code: "type User = {\n  /** The name. */\n  name: string | (() => string);\n};",
      errors: [property],
    },
  ],
});

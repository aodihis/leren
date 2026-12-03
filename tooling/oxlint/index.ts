import { eslintCompatPlugin } from "@oxlint/plugins";

import { maxJsdocWordsRule } from "./rules/max-jsdoc-words.ts";
import { noArrayFilterMapRule } from "./rules/no-array-filter-map.ts";
import { noChainedTypeAssertionsRule } from "./rules/no-chained-type-assertions.ts";
import { noConditionalEmptyObjectSpreadRule } from "./rules/no-conditional-empty-object-spread.ts";
import { noImplicitStateRule } from "./rules/no-implicit-state.ts";
import { noInlineCommentsRule } from "./rules/no-inline-comments.ts";
import { noVariableCommentsRule } from "./rules/no-variable-comments.ts";
import { requireReadableSpacingRule } from "./rules/require-readable-spacing.ts";

const antiSlopPlugin = eslintCompatPlugin({
  meta: { name: "rules" },
  rules: {
    "max-jsdoc-words": maxJsdocWordsRule,
    "no-array-filter-map": noArrayFilterMapRule,
    "no-chained-type-assertions": noChainedTypeAssertionsRule,
    "no-conditional-empty-object-spread": noConditionalEmptyObjectSpreadRule,
    "no-implicit-state": noImplicitStateRule,
    "no-inline-comments": noInlineCommentsRule,
    "no-variable-comments": noVariableCommentsRule,
    "require-readable-spacing": requireReadableSpacingRule,
  },
});

export default antiSlopPlugin;

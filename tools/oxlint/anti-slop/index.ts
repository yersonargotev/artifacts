import { eslintCompatPlugin } from "@oxlint/plugins";

import { noBufferOrCryptoSubtleRule } from "./rules/no-buffer-or-crypto-subtle.ts";
import { noChainedTypeAssertionsRule } from "./rules/no-chained-type-assertions.ts";
import { noReflectApplyRule } from "./rules/no-reflect-apply.ts";
import { noReflectGetRule } from "./rules/no-reflect-get.ts";

const antiSlopPlugin = eslintCompatPlugin({
  meta: { name: "anti-slop" },
  rules: {
    "no-buffer-or-crypto-subtle": noBufferOrCryptoSubtleRule,
    "no-chained-type-assertions": noChainedTypeAssertionsRule,
    "no-reflect-apply": noReflectApplyRule,
    "no-reflect-get": noReflectGetRule,
  },
});

export default antiSlopPlugin;

import js from "@eslint/js";
import globals from "globals";

const browserFiles = [
  "site/*.{js,mjs}",
  "runtime/chatgpt/ui/*.mjs",
  "packages/openquantum-web-*/client*.js",
  "runtime/openquantum/web-*/client*.js",
  "src/settings/codex/credential-ui.mjs",
];

export default [
  {
    ignores: [
      ".openquantum/**",
      "coverage/**",
      "node_modules/**",
      "dist/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
    },
    rules: {
      "no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          caughtErrors: "none",
        },
      ],
    },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    ignores: browserFiles,
    languageOptions: { globals: globals.node },
  },
  {
    files: browserFiles,
    languageOptions: { globals: globals.browser },
  },
  {
    // These callbacks are serialized by the Node test and evaluated in Chromium.
    files: ["tests/settings-browser.test.mjs"],
    languageOptions: {
      globals: { document: "readonly", getComputedStyle: "readonly", innerWidth: "readonly", NodeFilter: "readonly" },
    },
  },
  {
    files: ["**/*.mjs"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "BinaryExpression[operator=/^[!=]==?$/]"
          + " > CallExpression[callee.object.name='path'][callee.property.name='resolve'][arguments.length=1]"
          + " > MemberExpression[object.object.name='process'][object.property.name='argv'][property.value=1]",
        message: "path.resolve(process.argv[1]) preserves symlinks. Use isMainModule(import.meta.url) for CLI entry checks.",
      }],
    },
  },
];

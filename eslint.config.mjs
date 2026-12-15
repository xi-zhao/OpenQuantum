import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: [
      ".openquantum/**",
      "build/**",
      "coverage/**",
      "dist/**",
      "node_modules/**",
      "outputs/**",
      "results/**",
      "temp/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
      },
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

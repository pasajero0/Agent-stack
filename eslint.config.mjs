// Measure of function complexity for src. It replaces scripts/complexity.mjs.
// It is not a style gate: only the metric rules below. Known violations live in
// eslint-suppressions.json (ESLint's own bulk suppressions). What ESLint really checks:
// it fails when a rule has more violations in a file than the count stored there.
// A function that grows, or one violation swapped for another in the same file, does not fail.
// A renamed file shows its old violations as new.
import tseslint from "typescript-eslint";
import sonarjs from "eslint-plugin-sonarjs";

export default [
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "templates/**",
      "tests/**",
      "scripts/**",
      "evals/**",
      ".claude/**",
    ],
  },
  {
    files: ["src/**/*.ts"],
    languageOptions: { parser: tseslint.parser },
    linterOptions: { noInlineConfig: true },
    plugins: { sonarjs },
    rules: {
      complexity: ["error", 10],
      "sonarjs/cognitive-complexity": ["error", 15],
      "max-depth": ["error", 4],
      "max-params": ["error", 4],
      "max-lines-per-function": ["error", { max: 60, skipBlankLines: true, skipComments: true }],
      "max-nested-callbacks": ["error", 3],
      "max-lines": ["error", { max: 400, skipBlankLines: true, skipComments: true }],
    },
  },
];

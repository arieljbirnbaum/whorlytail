import { defineConfig } from "eslint/config";
import pluginVue from "eslint-plugin-vue";
import tseslint from "typescript-eslint";
import vueParser from "vue-eslint-parser";

const defaultParameterMessage =
  "Default parameter values are banned; pass every argument explicitly.";
const optionalParameterMessage =
  "Optional parameters are banned; pass every argument explicitly.";

const signatureParamParents =
  ":matches(FunctionDeclaration, FunctionExpression, ArrowFunctionExpression, TSEmptyBodyFunctionExpression, TSDeclareFunction, TSFunctionType, TSMethodSignature, TSCallSignatureDeclaration, TSConstructSignatureDeclaration, TSConstructorType, TSAbstractMethodDefinition)";

const standardsRestrictedSyntax = [
  {
    selector: `${signatureParamParents} > AssignmentPattern`,
    message: defaultParameterMessage,
  },
  {
    selector: `${signatureParamParents} > ObjectPattern AssignmentPattern`,
    message: defaultParameterMessage,
  },
  {
    selector: `${signatureParamParents} > ArrayPattern AssignmentPattern`,
    message: defaultParameterMessage,
  },
  {
    selector: `${signatureParamParents} > :matches(Identifier, ObjectPattern, ArrayPattern)[optional=true]`,
    message: optionalParameterMessage,
  },
  {
    selector: "TSParameterProperty > Identifier[optional=true]",
    message: optionalParameterMessage,
  },
  {
    selector: "TSParameterProperty > AssignmentPattern",
    message: defaultParameterMessage,
  },
];

const standardsRules = {
  "@typescript-eslint/consistent-type-assertions": [
    "error",
    { assertionStyle: "never" },
  ],
  "@typescript-eslint/no-explicit-any": "error",
  "@typescript-eslint/no-non-null-assertion": "error",
  "no-restricted-syntax": ["error", ...standardsRestrictedSyntax],
};

export default defineConfig(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "package-lock.json",
      "storybook-static/**",
      "src/design/**",
    ],
  },
  {
    files: ["**/*.{ts,mts,cts}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        sourceType: "module",
        ecmaVersion: "latest",
      },
    },
    plugins: {
      "@typescript-eslint": tseslint.plugin,
    },
    rules: standardsRules,
  },
  {
    files: ["**/*.vue"],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: [".vue"],
        sourceType: "module",
        ecmaVersion: "latest",
      },
    },
    plugins: {
      "@typescript-eslint": tseslint.plugin,
      vue: pluginVue,
    },
    processor: pluginVue.processors[".vue"],
    rules: {
      ...standardsRules,
      "vue/no-restricted-syntax": ["error", ...standardsRestrictedSyntax],
    },
  },
);

import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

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
      "dist-preview/**",
      "node_modules/**",
      "package-lock.json",
      "coverage/**",
    ],
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        sourceType: "module",
        ecmaVersion: "latest",
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      "@typescript-eslint": tseslint.plugin,
    },
    rules: standardsRules,
  },
);

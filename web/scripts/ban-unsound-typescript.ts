#!/usr/bin/env node
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const trees = [path.join(root, "src"), path.join(root, "tests")];
const rootFiles = [
  path.join(root, "vite.config.ts"),
  path.join(root, "playwright.config.ts"),
];
const typescriptExtensions = new Set([".ts", ".tsx", ".mts", ".cts"]);

export type UnsoundFinding = {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly kind: string;
};

export function findUnsoundConstructs(
  sourceText: string,
  fileName: string,
): UnsoundFinding[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const findings: UnsoundFinding[] = [];
  visit(sourceFile, sourceFile, findings);
  return findings;
}

function visit(
  node: ts.Node,
  sourceFile: ts.SourceFile,
  findings: UnsoundFinding[],
): void {
  if (ts.isAsExpression(node)) {
    if (!isAsConst(node)) {
      findings.push(locate(sourceFile, node, "`as` assertion"));
    }
  } else if (ts.isTypeAssertionExpression(node)) {
    findings.push(locate(sourceFile, node, "angle-bracket type assertion"));
  } else if (ts.isNonNullExpression(node)) {
    findings.push(locate(sourceFile, node, "non-null assertion"));
  } else if (node.kind === ts.SyntaxKind.AnyKeyword) {
    findings.push(locate(sourceFile, node, "`any` type"));
  }
  ts.forEachChild(node, (child) => visit(child, sourceFile, findings));
}

function isAsConst(node: ts.AsExpression): boolean {
  return (
    ts.isTypeReferenceNode(node.type) &&
    ts.isIdentifier(node.type.typeName) &&
    node.type.typeName.text === "const"
  );
}

function locate(
  sourceFile: ts.SourceFile,
  node: ts.Node,
  kind: string,
): UnsoundFinding {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  return {
    file: sourceFile.fileName,
    line: line + 1,
    column: character + 1,
    kind,
  };
}

function isTypeScriptFileName(fileName: string): boolean {
  return typescriptExtensions.has(path.extname(fileName));
}

async function listTypeScriptFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listTypeScriptFiles(fullPath)));
      continue;
    }
    if (entry.isFile() && isTypeScriptFileName(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

async function main(): Promise<void> {
  const files: string[] = [];
  for (const tree of trees) {
    files.push(...(await listTypeScriptFiles(tree)));
  }
  for (const filePath of rootFiles) {
    const info = await stat(filePath);
    if (info.isFile()) files.push(filePath);
  }

  const findings: UnsoundFinding[] = [];
  for (const filePath of files) {
    const sourceText = await readFile(filePath, "utf8");
    findings.push(...findUnsoundConstructs(sourceText, filePath));
  }

  if (findings.length > 0) {
    for (const finding of findings) {
      console.error(
        `${path.relative(root, finding.file)}:${finding.line}:${finding.column}: ${finding.kind}`,
      );
    }
    console.error(
      `ban-unsound-typescript: ${findings.length} unsound construct(s) under web/src, web/tests, and root config`,
    );
    process.exit(1);
  }
}

const isCli = process.argv[1] === fileURLToPath(import.meta.url);
if (isCli) {
  await main();
}

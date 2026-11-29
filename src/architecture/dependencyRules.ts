import { readdirSync, readFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import * as ts from 'typescript'

export interface DependencySourceFile {
  path: string
  source: string
}

export interface DependencyViolation {
  source: string
  target: string
  kind: 'core-to-app' | 'core-to-feature' | 'feature-to-sibling' | 'app-to-feature-internal' | 'feature-to-app'
  specifier: string
}

const APP_INTEGRATION_SEAMS = new Set([
  'src/app/settings/SettingsContext.tsx',
  'src/app/layout/PageLayoutContext.tsx',
  'src/app/layout/Overlay.tsx',
])

/** Scan production TypeScript source for the repository's documented boundaries. */
export function scanSourceDependencies(sourceRoot: string): DependencyViolation[] {
  const files: DependencySourceFile[] = []

  function visit(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.normalize(path.join(directory.replace(/\\/g, '/'), entry.name))
      if (entry.isDirectory()) {
        visit(entryPath)
        continue
      }
      if (!/\.tsx?$/.test(entry.name) || /\.(?:test|spec)\.[^.]+$/.test(entry.name)) continue
      files.push({
        path: path.normalize(`src/${path.relative(sourceRoot.replace(/\\/g, '/'), entryPath)}`),
        source: readFileSync(entryPath, 'utf8'),
      })
    }
  }

  visit(sourceRoot)
  return findDependencyViolations(files)
}

export function findDependencyViolations(files: readonly DependencySourceFile[]): DependencyViolation[] {
  const violations: DependencyViolation[] = []
  for (const file of files) {
    const sourcePath = normalizeSourcePath(file.path)
    const sourceFeature = featureFromPath(sourcePath)
    const sourceLayer = layerFromPath(sourcePath)

    for (const specifier of extractImportSpecifiers(file.source, sourcePath)) {
      const targetPath = resolveImportPath(sourcePath, specifier)
      const targetLayer = layerFromPath(targetPath)

      if (sourcePath.startsWith('src/core/') && targetLayer === 'app') {
        violations.push({ source: sourcePath, target: targetPath, kind: 'core-to-app', specifier })
      } else if (sourcePath.startsWith('src/core/') && targetLayer === 'feature') {
        violations.push({ source: sourcePath, target: targetPath, kind: 'core-to-feature', specifier })
      } else if (sourceLayer === 'app' && targetLayer === 'feature' && !isFeaturePublicRoot(targetPath)) {
        violations.push({ source: sourcePath, target: targetPath, kind: 'app-to-feature-internal', specifier })
      } else if (sourceFeature && targetLayer === 'app' && !APP_INTEGRATION_SEAMS.has(targetPath)) {
        violations.push({ source: sourcePath, target: targetPath, kind: 'feature-to-app', specifier })
      } else if (sourceFeature && targetLayer === 'feature') {
        const targetFeature = featureFromPath(targetPath)
        if (targetFeature && targetFeature !== sourceFeature && !isDocumentedFeatureAllowance(sourceFeature, targetFeature, targetPath)) {
          violations.push({ source: sourcePath, target: targetPath, kind: 'feature-to-sibling', specifier })
        }
      }
    }
  }
  return violations
}

function extractImportSpecifiers(source: string, sourcePath: string): string[] {
  const scriptKind = sourcePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sourceFile = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true, scriptKind)
  const specifiers: string[] = []

  function addModuleSpecifier(node: ts.Expression | undefined): void {
    if (node && ts.isStringLiteralLike(node)) specifiers.push(node.text)
  }

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      addModuleSpecifier(node.moduleSpecifier)
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length >= 1) {
      addModuleSpecifier(node.arguments[0])
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      addModuleSpecifier(node.argument.literal as ts.Expression)
    }
    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return specifiers
}

function resolveImportPath(sourcePath: string, specifier: string): string {
  if (specifier.startsWith('@/')) return normalizeModulePath(`src/${specifier.slice(2)}`)
  if (specifier.startsWith('.')) {
    const sourceDirectory = path.dirname(sourcePath)
    return normalizeModulePath(path.join(sourceDirectory, specifier))
  }
  return specifier
}

function normalizeModulePath(value: string): string {
  const normalized = normalizeSourcePath(value)
  return normalized.replace(/\.(?:tsx?|jsx?)$/, '').replace(/\/index$/, '').replace(/\/+$/, '')
}

function normalizeSourcePath(value: string): string {
  return path.normalize(value.replace(/\\/g, '/')).replace(/^\.\//, '')
}

function layerFromPath(value: string): 'app' | 'feature' | 'other' {
  if (value.startsWith('src/app/')) return 'app'
  if (value.startsWith('src/features/')) return 'feature'
  return 'other'
}

function featureFromPath(value: string): string | null {
  return value.match(/^src\/features\/([^/]+)(?:\/|$)/)?.[1] ?? null
}

function isFeaturePublicRoot(targetPath: string): boolean {
  const feature = featureFromPath(targetPath)
  return feature !== null && targetPath === `src/features/${feature}`
}

function isDocumentedFeatureAllowance(sourceFeature: string, targetFeature: string, targetPath: string): boolean {
  return sourceFeature === 'pi' && targetFeature === 'major-system' && isFeaturePublicRoot(targetPath)
}

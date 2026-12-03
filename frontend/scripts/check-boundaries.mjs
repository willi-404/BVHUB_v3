import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve, sep } from "node:path"

const root = resolve("src")
const files = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const path = join(directory, entry.name)
  return entry.isDirectory() ? files(path) : /\.(ts|tsx)$/.test(path) ? [path] : []
})

const violations = []
for (const file of files(root)) {
  const source = readFileSync(file, "utf8")
  for (const [, imported] of source.matchAll(/\b(?:from\s*|import\s*\(|import\s*)["'](\.[^"']+)["']/g)) {
    const target = resolve(dirname(file), imported)
    const isFeature = file.includes(`${sep}features${sep}`)
    const isApp = file.includes(`${sep}app${sep}`)
    if ((isFeature || isApp) && target.includes(`${sep}pages${sep}`)) violations.push(`${file}: depends on pages: ${imported}`)
    if (isFeature && target.includes(`${sep}app${sep}components${sep}`) && !target.includes(`${sep}app${sep}components${sep}ui${sep}`)) violations.push(`${file}: depends on app business component: ${imported}`)
  }
}
if (violations.length) {
  process.stderr.write(`${violations.join("\n")}\n`)
  process.exitCode = 1
}

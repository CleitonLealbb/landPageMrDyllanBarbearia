import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

// The public /api/debug route exposed database host, counts, deployment branch
// and raw errors without authentication. It must not come back in any form.
const roots = ["src/app", "app", "src/pages", "pages"]
const extensions = ["ts", "tsx", "js", "jsx", "mjs"]
function files(directory: string): string[] {
  if (!existsSync(directory)) return []
  return readdirSync(directory).flatMap(name => {
    const full = path.join(directory, name)
    return statSync(full).isDirectory() ? files(full) : [full]
  })
}
describe("GET /api/debug does not exist", () => {
  it("has no App Router or Pages Router handler", () => {
    const candidates = roots.flatMap(root => [
      ...extensions.map(ext => path.join(root, "api", "debug", `route.${ext}`)),
      ...extensions.map(ext => path.join(root, "api", "debug", `index.${ext}`)),
      ...extensions.map(ext => path.join(root, "api", `debug.${ext}`)),
    ])
    expect(candidates.filter(file => existsSync(file))).toEqual([])
    expect(existsSync(path.join("src", "app", "api", "debug"))).toBe(false)
  })
  it("is not captured by a catch-all API or root segment", () => {
    for (const directory of ["src/app", "src/app/api"]) {
      const segments = existsSync(directory) ? readdirSync(directory) : []
      expect(segments.filter(name => /^\[\[?\.\.\./.test(name)), directory).toEqual([])
    }
  })
  it("no route handler reports database host, environment presence or raw diagnostics", () => {
    const handlers = files("src/app").filter(file => /[\\/]route\.(ts|js)$/.test(file))
    expect(handlers.length).toBeGreaterThan(0)
    const leaking = handlers.filter(file => /new URL\(\s*(databaseUrl|process\.env\.DATABASE_URL)|hasDatabaseUrl|hasJwtSecret|VERCEL_GIT_COMMIT_REF/.test(readFileSync(file, "utf8")))
    expect(leaking).toEqual([])
  })
})

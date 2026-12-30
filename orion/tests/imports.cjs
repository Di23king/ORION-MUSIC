const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const source = path.resolve(__dirname, '../src')
const extensions = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx']
const priority = (script) => extensions.indexOf(path.extname(script))
const scripts = fs
  .readdirSync(source, { recursive: true })
  .filter((f) => priority(f) >= 0)
  .sort((a, b) => priority(a) - priority(b))
const stem = (file) => file.slice(0, -path.extname(file).length).toLowerCase()
const byName = new Map()
for (const script of scripts) {
  const name = stem(script)
  byName.set(name, [...(byName.get(name) || []), script])
}
// Test the imports actually used. Older installations can still have unused files.
for (const script of scripts) {
  const body = fs.readFileSync(path.join(source, script), 'utf8')
  for (const [, specifier] of body.matchAll(/(?:from|import)\s*['"](\.\.?\/[^'"]+)['"]/g)) {
    if (path.extname(specifier)) continue
    const name = path.join(path.dirname(script), specifier)
    const matches = byName.get(name.toLowerCase()) ?? []
    const exact = matches.find((file) => file.slice(0, -path.extname(file).length) === name)
    assert.ok(exact, `${script}: missing module ${specifier}`)
    assert.equal(matches[0], exact, `${script}: ${specifier} resolves to ${matches[0]} on Windows`)
  }
}
console.log('Case-insensitive import checks passed')

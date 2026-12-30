const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const files = ['orion', 'orion/embed', 'orion/tests', 'orion/tests/live', 'packaging'].flatMap((dir) =>
  fs
    .readdirSync(dir)
    .filter((name) => /\.(c?js)$/.test(name) && !name.includes('before-'))
    .map((name) => dir + '/' + name),
)
for (const file of files) execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' })
console.log('JavaScript OK · ' + files.length + ' files')

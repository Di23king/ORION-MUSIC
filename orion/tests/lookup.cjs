const assert = require('node:assert/strict')
const { inspectCloud, searchUrl } = require('../cloud.cjs')
const { diagnosis } = require('../connection.cjs')
async function run() {
  const { plan, emptyReason, textSearch } = await import('../src/lookup.ts')
  const { chooseSound } = await import('../src/ranking.ts')
  const song = { artist: 'Artist', title: 'Lost in the rain', duration: 211 }
  const source = {
    kind: 'track',
    id: '123',
    streamable: true,
    sharing: 'public',
    public: true,
    policy: 'ALLOW',
    state: 'finished',
    embeddable_by: 'all',
    duration: 211000,
    title: 'Lost in the Rain [Official Audio]',
    user: { username: 'Artist' },
  }
  const variants = [
    {},
    { policy: 'BLOCK' },
    { policy: 'SNIP', duration: 30000 },
    { embeddable_by: 'me' },
    { public: false },
    { title: '' },
  ]
  function fixture(rows) {
    return inspectCloud(rows)
  }
  const full = fixture(variants.map((v, i) => ({ data: { ...source, id: String(i + 1), ...v } })))
  assert.equal(full.hits.length, 1)
  assert.deepEqual(full.stats, {
    total: 6,
    available: 1,
    blocked: 1,
    preview: 1,
    embedding: 1,
    private: 1,
    incomplete: 1,
  })
  assert.equal(chooseSound(song, full.hits)?.cloud, '1')
  assert.equal(chooseSound(song, [{ ...full.hits[0], title: 'Lost in the rain (Remix)' }]), undefined)
  assert.equal(
    chooseSound(song, [{ ...full.hits[0], title: 'Lost in the rain', artist: 'Other' }]),
    undefined,
  )
  const summary = {
    kind: 'track',
    id: 10,
    title: 'Lost in the rain',
    user: source.user,
    sharing: 'public',
    full_duration: 211000,
  }
  const partial = fixture([
    summary,
    { ...summary, id: 11, duration: '30000' },
    { ...summary, id: 12, streamable: false },
    { ...summary, id: 13, embeddable_by: 'none' },
    { ...summary, id: 14, sharing: 'private' },
  ])
  assert.equal(chooseSound(song, partial.hits)?.cloud, '10')
  assert.deepEqual(partial.stats, {
    total: 5,
    available: 1,
    blocked: 1,
    embedding: 1,
    preview: 1,
    private: 1,
    incomplete: 0,
  })
  const compact = { id: '21', title: 'Artist - Lost in the Rain', duration: '211000' }
  assert.equal(chooseSound(song, fixture([compact]).hits)?.cloud, '21')
  assert.equal(fixture([{ ...compact, private: true }]).stats.private, 1)
  const empty = fixture([])
  assert.equal(emptyReason([empty.stats]).phase, 'empty')
  assert.equal(emptyReason([full.stats]).phase, 'mismatch')
  for (const v of variants.slice(1))
    assert.equal(emptyReason([fixture([{ ...source, ...v }]).stats]).phase, 'unavailable')
  assert.equal(plan(song).length, 3)
  assert.equal(plan(song)[2].general, true)
  assert.equal(new URL(searchUrl('Платина', true)).pathname, '/tracks')
  const calls = []
  global.window = {
    orion: {
      searchPage: async (q, general) => {
        calls.push(general)
        return general ? full : empty
      },
    },
  }
  assert.deepEqual((await textSearch('Artist')).hits, full.hits)
  assert.deepEqual(calls, [false, true])
  const report = diagnosis({ phase: 'mismatch', pages: [full.stats], candidates: 0, attempts: 0 }).join(' ')
  assert.match(report, /допущено 1/)
  assert.match(report, /запрет потока 1/)
  assert.ok(!report.includes(source.title))
  assert.ok(
    !diagnosis({ phase: 'privateWords', pages: [{ total: 'privateWords' }] })
      .join('')
      .includes('privateWords'),
  )
  console.log('Search fallback, recording metadata, restrictions and private diagnostics passed.')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})

const assert = require('node:assert/strict')
;(async () => {
  const { isAlternate } = await import('../src/music.ts')
  for (const phrase of [
    'Трек (Ремикс)',
    'Song - Type Beat',
    'SLOWED + Reverb',
    'Новый тайп-бит',
    'abc [Mashup]',
    'name,artist (Free Beat)',
    'Song (NAZAAR REMIX)',
    'Название - DnB Edit',
    'Альбом [RMX]',
  ])
    assert.ok(isAlternate({ title: phrase }), phrase)
  for (const phrase of [
    'Time (Original Mix)',
    'Heartbeat',
    'Beat It',
    'Сбит с ног',
    'Альбом',
    'Supermassive Black Hole',
    'Твоё имя',
  ])
    assert.ok(!isAlternate({ title: phrase }), phrase)
  assert.ok(!isAlternate({ title: 'Type beat', local: true }))
  assert.ok(isAlternate({ title: 'Original', remix: true }))
  console.log('Filters passed')
})()

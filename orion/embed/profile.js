// Read the public list supplied by the official profile widget. Never request playback.
const handle = new URLSearchParams(location.search).get('artist')
const album = new URLSearchParams(location.search).get('album')
const importing = !!album && new URLSearchParams(location.search).has('import')
const publish = (rows) => parent.postMessage({ profile: handle, rows }, '*')
if (!/^[a-z0-9_-]{2,100}$/.test(handle) || (album && !/^[a-z0-9-]{1,140}$/.test(album)) || !window.SC?.Widget)
  publish([])
else {
  const iframe = document.createElement('iframe')
  iframe.title = 'SoundCloud'
  iframe.src =
    'https://w.soundcloud.com/player/?' +
    new URLSearchParams({
      url: 'https://soundcloud.com/' + handle + (album ? '/sets/' + album : ''),
      auto_play: 'false',
      show_comments: 'false',
      single_active: 'false',
    })
  document.body.append(iframe)
  const w = SC.Widget(iframe)
  w.bind(SC.Widget.Events.ERROR, () => publish([]))
  w.bind(SC.Widget.Events.READY, () => {
    w.getSounds((sounds) => {
      if (!Array.isArray(sounds)) return publish([])
      const rows = []
      for (const s of sounds.slice(0, importing ? 10000 : 60)) {
        if (
          !s ||
          s.sharing === 'private' ||
          s.secret_token ||
          s.public === false ||
          !s.title ||
          !s.duration ||
          !/^[1-9]\d{0,14}$/.test(String(s.id)) ||
          !s.user ||
          (!importing && s.user.permalink !== handle)
        )
          continue
        rows.push({
          cloud: String(s.id),
          restriction:
            s.policy === 'SNIP' || s.access === 'preview' || s.duration + 2500 < s.full_duration
              ? 'preview'
              : s.policy === 'BLOCK' ||
                  s.access === 'blocked' ||
                  s.streamable === false ||
                  (s.embeddable_by && s.embeddable_by !== 'all')
                ? 'blocked'
                : undefined,
          isrc: s.publisher_metadata?.isrc || s.isrc,
          title: s.title,
          artist: s.user.username,
          permalink: s.permalink_url,
          duration: Math.round((s.full_duration || s.duration) / 1000),
          official: s.user.verified === true,
          avatar: s.user.avatar_url,
          cover: s.artwork_url,
        })
      }
      publish(rows)
    })
  })
}

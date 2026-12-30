const id = new URLSearchParams(location.search).get('id')
const post = (event, extras = {}) => parent.postMessage({ orionSound: id, event, ...extras }, '*')
if (!/^[1-9]\d{0,14}$/.test(id)) {
  post('service')
} else {
  const iframe = document.createElement('iframe')
  const params = new URLSearchParams({
    url: 'https://api.soundcloud.com/tracks/' + id,
    single_active: 'false',
    auto_play: 'false',
    color: '#805cce',
    show_artwork: 'false',
    show_user: 'true',
    show_comments: 'false',
    show_reposts: 'false',
  })
  iframe.title = 'SoundCloud'
  iframe.allow = 'autoplay; encrypted-media'
  iframe.src = 'https://w.soundcloud.com/player/?' + params
  document.body.append(iframe)
  // Start loading the widget document and the official control library in parallel.
  const library = document.createElement('script')
  library.src = 'https://w.soundcloud.com/player/api.js'
  library.onerror = () => post('service')
  library.onload = () => {
    if (!window.SC?.Widget) return post('service')
    attach(iframe)
  }
  document.head.append(library)
}
function attach(iframe) {
  const w = SC.Widget(iframe),
    events = SC.Widget.Events
  let ready = false
  const getTime = () => w.getDuration((ms) => post('duration', { value: ms / 1000 }))
  w.bind(events.READY, () => {
    ready = true
    let confirmed = false,
      duration
    const notify = () => {
      if (confirmed && duration !== undefined) post('ready', { value: duration })
    }
    w.getDuration((ms) => {
      duration = ms / 1000
      notify()
    })
    w.getCurrentSound((s) => {
      if (
        !s ||
        String(s.id) !== id ||
        s.policy === 'BLOCK' ||
        s.policy === 'SNIP' ||
        s.access === 'blocked' ||
        s.access === 'preview' ||
        s.streamable === false ||
        (s.embeddable_by && s.embeddable_by !== 'all') ||
        s.sharing === 'private' ||
        (s.duration && s.full_duration > s.duration + 2500)
      ) {
        post('unavailable', {
          value: !s
            ? 'missing'
            : String(s.id) !== id
              ? 'id'
              : s.policy === 'SNIP' || s.access === 'preview' || s.full_duration > s.duration + 2500
                ? 'preview'
                : s.policy === 'BLOCK' || s.access === 'blocked'
                  ? 'blocked'
                  : 'restricted',
        })
        return
      }
      post('metadata', {
        uploader: s.user?.username,
        artwork: s.artwork_url,
        verified: s.user?.verified === true,
        avatar: s.user?.avatar_url,
        link: s.permalink_url,
      })
      confirmed = true
      notify()
    })
  })
  w.bind(events.ERROR, () => {
    post('error')
  })
  w.bind(events.PLAY, () => {
    post('play')
    getTime()
  })
  w.bind(events.PAUSE, () => post('pause'))
  w.bind(events.FINISH, () => post('end'))
  w.bind(events.PLAY_PROGRESS, (e) => {
    post('progress', { value: e.currentPosition / 1000 })
  })
  w.bind(events.SEEK, (e) => post('seek', { value: e.currentPosition / 1000 }))
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.orionSound !== id) return

    if (!ready) return
    const { action, value } = e.data
    if (action === 'play') {
      w.play()
    }
    if (action === 'pause') w.pause()
    if (action === 'volume' && Number.isFinite(value)) w.setVolume(Math.max(0, Math.min(100, value * 100)))
    if (action === 'seek' && Number.isFinite(value)) w.seekTo(Math.max(0, Math.round(value * 1000)))
  })
}

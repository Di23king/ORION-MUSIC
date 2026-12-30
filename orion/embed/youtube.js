let cueing = false
let id = new URLSearchParams(location.search).get('id')
const post = (event, value) => parent.postMessage({ orionSound: id, event, value }, '*')
let player,
  level,
  changedAt = 0
window.addEventListener(
  'error',
  (e) => {
    if (e.target?.tagName === 'SCRIPT') post('error', 'api')
  },
  true,
)
// Start the visible embed in parallel with the IFrame API, then attach its controls.
if (/^[\w-]{11}$/.test(id)) {
  const iframe = document.createElement('iframe')
  iframe.id = 'video'
  iframe.title = 'YouTube'
  iframe.allow = 'autoplay; encrypted-media; fullscreen'
  iframe.src =
    'https://www.youtube.com/embed/' +
    id +
    '?enablejsapi=1&playsinline=1&controls=1&autoplay=0&origin=' +
    encodeURIComponent(location.origin)
  document.getElementById('video').replaceWith(iframe)
}
window.onYouTubeIframeAPIReady = () => {
  post('api')
  if (!/^[\w-]{11}$/.test(id)) return
  player = new window.YT.Player('video', {
    width: '100%',
    height: '100%',
    videoId: id,
    playerVars: { playsinline: 1, autoplay: 0, controls: 1 },
    events: {
      onReady: () => post('ready', player.getDuration() || undefined),
      onPlaybackRateChange: (e) => post('rate', e.data),
      onError: (e) => post('error', e.data),
      onStateChange: (e) => {
        if (cueing) {
          if (e.data === 5 && player.getVideoData()?.video_id === id) {
            cueing = false
            post('ready', player.getDuration() || undefined)
          }
          return
        }
        if (e.data === 0) post('end')
        if (e.data === 1) {
          post('duration', player.getDuration())
          post('play')
        }
        if (e.data === 2) post('pause')
      },
    },
  })
}
addEventListener('message', (e) => {
  if (e.source !== parent || e.data?.orionSound !== id || !player) return
  const { action, value } = e.data
  if (action === 'cue' && typeof value === 'string' && /^[\w-]{11}$/.test(value)) {
    cueing = true
    id = value
    level = undefined
    player.cueVideoById(id)
    return
  }
  if (action === 'rate' && Number.isFinite(value)) {
    const rates = player.getAvailablePlaybackRates()
    const nearest = rates.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a), 1)
    player.setPlaybackRate(nearest)
  }
  if (action === 'play') player.playVideo()
  if (action === 'pause') player.pauseVideo()
  if (action === 'seek' && Number.isFinite(value)) player.seekTo(value, true)
  if (action === 'volume' && Number.isFinite(value)) {
    level = Math.round(value * 100)
    changedAt = Date.now()
    player.setVolume(level)
    if (value > 0) player.unMute()
    else player.mute()
  }
})
setInterval(() => {
  if (cueing) return
  if (level !== undefined && Date.now() - changedAt > 750 && player?.getVolume) {
    const value = player.isMuted() ? 0 : player.getVolume()
    if (Number.isFinite(value) && level !== value) {
      level = value
      post('volume', value / 100)
    }
  }
  if (player?.getPlayerState?.() === 1) post('progress', player.getCurrentTime())
}, 180)

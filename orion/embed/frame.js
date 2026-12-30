// The isolated frame delegates all media handling and controls to YouTube.
const params = new URLSearchParams(location.search)
const video = params.get('v')
const id = 'yt:' + video
const post = (event, extras = {}) => parent.postMessage({ orionSound: id, event, ...extras }, '*')
let player
let ready = false
let started = false
let timer
const status = () => {
  if (!ready) return
  const duration = player.getDuration(),
    position = player.getCurrentTime()
  if (duration > 0) post('duration', { value: duration })
  if (player.getPlayerState() === 1 && position > 0) post('progress', { value: position })
}
window.onYouTubeIframeAPIReady = () => {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(video)) return
  player = new YT.Player('player', {
    videoId: video,
    width: '100%',
    height: '100%',
    playerVars: { playsinline: 1, controls: 1, autoplay: 0, rel: 0, hl: 'ru' },
    events: {
      onReady() {
        ready = true
        post('ready')
        status()
      },
      onStateChange(e) {
        if (!ready) return
        clearInterval(timer)
        if (e.data === 1) {
          started = true
          post('play')
          timer = setInterval(status, 350)
        } else if (e.data === 2) post('pause')
        else if (e.data === 0 && started) {
          started = false
          post('end')
        } else if (e.data === 3) post('buffer')
        status()
      },
      onError(e) {
        clearInterval(timer)
        post('error', { code: Number(e.data) })
      },
      onAutoplayBlocked() {
        post('blocked')
      },
    },
  })
}
addEventListener('message', (e) => {
  if (e.source !== parent || !ready || e.data?.orionSound !== id) return
  const { action, value } = e.data
  if (action === 'play') player.playVideo()
  if (action === 'pause') player.pauseVideo()
  if (action === 'seek' && Number.isFinite(value)) player.seekTo(Math.max(0, value), true)
  if (action === 'volume' && Number.isFinite(value)) {
    const level = Math.round(Math.max(0, Math.min(1, value)) * 100)
    player.setVolume(level)
    if (level > 0) player.unMute()
    else player.mute()
  }
})

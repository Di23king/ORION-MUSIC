// Establish connections from the same embedded context as the widget.
// No track, user data or media URL is sent.
for (const host of [
  'api-widget.soundcloud.com',
  'playback.media-streaming.soundcloud.cloud',
  'www.youtube.com',
]) {
  fetch('https://' + host + '/', {
    method: 'HEAD',
    mode: 'no-cors',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => {})
}

// The app's little sounds, made with WebAudio (no sound files): a tick when a queued video finishes, a chime
// when the queue is done, a rising figure when the cloud GPU is up and a falling one when it shuts down.
// Every call is safe to make anywhere: audio that can't start (no device, autoplay rules) stays silent.
let ctx = null
const audio = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)())

function note(f, at, len, vol = 0.25, type = 'sine') {
  const c = audio()
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = type
  o.frequency.value = f
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(vol, at + 0.03)
  g.gain.exponentialRampToValueAtTime(0.0001, at + len)
  o.connect(g).connect(c.destination)
  o.start(at)
  o.stop(at + len + 0.05)
}

const play = (notes) => {
  try {
    const c = audio()
    if (c.state === 'suspended') c.resume().catch(() => {})
    for (const [f, at, len, vol, type] of notes) note(f, c.currentTime + at, len, vol, type)
  } catch {}
}

// one queued video finished: a short, soft blip
export const tick = () => play([[880, 0, 0.12, 0.18]])

// a queued shot failed: a low, short buzz — distinct from the finished tick
export const failNote = () => play([[196, 0, 0.28, 0.22, 'square'], [147, 0.16, 0.34, 'square']])

// the queue is done: the two-note chime the overnight queue always had
export const chime = () => play([[660, 0, 0.35], [880, 0.22, 0.6]])

// the cloud GPU is up and ComfyUI answers: a rising figure
export const gpuReady = () => play([[523, 0, 0.18], [659, 0.14, 0.18], [784, 0.28, 0.4]])

// the cloud GPU shut down: the same figure, falling
export const gpuOff = () => play([[784, 0, 0.18], [659, 0.14, 0.18], [523, 0.28, 0.4]])

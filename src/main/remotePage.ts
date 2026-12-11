// The page a phone opens to control PrompterBar. Plain HTML, no outside files.
export const remotePage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="theme-color" content="#111">
<title>PrompterBar remote</title>
<style>
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  body{margin:0;font:16px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#111;color:#eee;padding:16px;padding-bottom:40px;user-select:none}
  h1{font-size:15px;font-weight:600;margin:0 0 4px;color:#aaa}
  .title{font-size:18px;font-weight:600;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .bar{height:6px;background:#333;border-radius:3px;overflow:hidden;margin:8px 0 14px}
  .bar i{display:block;height:100%;background:#f5c542;width:0}
  .status{font-size:13px;color:#aaa;margin-bottom:14px;min-height:18px}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
  button{border:0;border-radius:14px;background:#222;color:#eee;font-size:22px;padding:18px 0;touch-action:manipulation}
  button:active{background:#3a3a3a}
  button.big{grid-column:span 3;font-size:30px;padding:28px 0;background:#f5c542;color:#111;font-weight:700}
  button small{display:block;font-size:11px;color:#999;margin-top:4px}
  button.big small{color:#333}
  .msg{display:flex;gap:8px;margin-top:18px}
  .msg input{flex:1;border-radius:12px;border:1px solid #333;background:#1b1b1b;color:#eee;padding:12px;font-size:16px}
  .msg button{font-size:15px;padding:0 16px}
  .err{color:#ff8a80;font-size:13px;margin-top:10px;min-height:16px}
</style>
</head>
<body>
<h1>PrompterBar remote</h1>
<div class="title" id="title" dir="auto">Connecting…</div>
<div class="bar"><i id="prog"></i></div>
<div class="status" id="status"></div>
<div class="grid">
  <button class="big" data-a="toggle-play" id="play">▶<small>Play / pause</small></button>
  <button data-a="slower">−<small>Slower</small></button>
  <button data-a="restart">↺<small>Start over</small></button>
  <button data-a="faster">+<small>Faster</small></button>
  <button data-a="prev-mark">⤒<small>Back</small></button>
  <button data-a="nudge-up">▲<small>Nudge up</small></button>
  <button data-a="next-mark">⤓<small>Next</small></button>
  <button data-a="font-down">A−<small>Smaller</small></button>
  <button data-a="nudge-down">▼<small>Nudge down</small></button>
  <button data-a="font-up">A+<small>Bigger</small></button>
</div>
<form class="msg" id="form">
  <input id="text" dir="auto" maxlength="280" placeholder="Send a note to the screen" autocomplete="off">
  <button type="submit">Send</button>
</form>
<div class="err" id="err"></div>
<script>
const k = new URLSearchParams(location.search).get('k') || ''
const $ = (id) => document.getElementById(id)
const err = (t) => { $('err').textContent = t || '' }
async function cmd(a) {
  if (navigator.vibrate) navigator.vibrate(15)
  try {
    const r = await fetch('/cmd?a=' + a + '&k=' + k, { method: 'POST' })
    err(r.ok ? '' : 'Could not reach PrompterBar.')
  } catch { err('Could not reach PrompterBar. Is it still open?') }
  setTimeout(poll, 150)
}
document.querySelectorAll('button[data-a]').forEach((b) => b.addEventListener('click', () => cmd(b.dataset.a)))
$('form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const t = $('text').value.trim()
  if (!t) return
  try {
    await fetch('/message?k=' + k, { method: 'POST', body: t })
    $('text').value = ''
    err('')
  } catch { err('Could not send.') }
})
async function poll() {
  try {
    const r = await fetch('/state?k=' + k)
    if (!r.ok) { err('This link has expired. Scan the QR code again.'); return }
    const s = await r.json()
    $('title').textContent = s.title || 'PrompterBar'
    $('prog').style.width = Math.round((s.progress || 0) * 100) + '%'
    $('play').firstChild.textContent = s.playing ? '❚❚' : '▶'
    $('status').textContent = s.mode === 'prompt'
      ? (s.playing ? 'Playing' : 'Paused') + (s.scrollMode === 'voice' ? ' · following your voice' : ' · speed ' + s.speed)
      : 'Editing. Press play to start prompting.'
    err('')
  } catch { err('Could not reach PrompterBar. Is it still open?') }
}
poll()
setInterval(poll, 1500)
</script>
</body>
</html>`

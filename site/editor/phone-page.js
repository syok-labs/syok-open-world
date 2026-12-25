// The phone's page: after one tap, send which way the phone points (and how far a finger has slid) to the editor, at most 30 times a second.
// It needs the same Syok account as the editor. The connection is opened only by window.SyokOpenWorldBridge.
import { checkRoom, checkToPhone } from './src/livemsg.mjs';
const $ = (id) => document.getElementById(id);
const bridge = window.SyokOpenWorldBridge;
const code = /^#c=([A-Z0-9]{6,16})$/.exec(location.hash)?.[1] ?? null;
const say = (text) => { $('phone-status').textContent = text; };
let room = null, angles = null, f = 0, r = 0, sent = '', recording = false, running = false;

const screenAngle = () => Number(screen.orientation?.angle ?? window.orientation ?? 0) || 0;
function onTurn(e) {
  if (![e.alpha, e.beta, e.gamma].every(Number.isFinite)) return;
  angles = { a: e.alpha, b: e.beta, g: e.gamma };
  document.body.dataset.sensor = 'true';
}
function tick() {
  if (!room || !angles) return;
  const m = { k: 'pose', ...angles, s: screenAngle(), f: Math.round(f * 100) / 100, r: Math.round(r * 100) / 100 };
  const key = JSON.stringify(m);
  if (key !== sent && room.send({ m })) sent = key;
}
function show() {
  $('phone-record').textContent = recording ? 'Stop' : 'Record';
  $('phone-record').dataset.on = String(recording);
  $('phone-controls').hidden = !running;
  $('phone-start').hidden = running;
}
function lost(message) { room?.close(); room = null; running = false; recording = false; show(); say(message); }

async function start() {
  if (!code) { say('This link is not right. Open the code shown on your computer again.'); return; }
  if (!bridge.signedIn()) { $('phone-signin').href = bridge.signInUrl(location.pathname + location.hash); $('phone-signin').hidden = false; say('Sign in with the same account as on your computer.'); return; }
  try {
    const Sensor = window.DeviceOrientationEvent;
    if (!Sensor) { say('This device cannot tell which way it is pointing.'); return; }
    if (typeof Sensor.requestPermission === 'function' && (await Sensor.requestPermission()) !== 'granted') { say('Motion access was not allowed. Allow it, then tap Start again.'); return; }
    say('Connecting...');
    const t = await bridge.api('/v1/owlive/ticket', { method: 'POST', body: JSON.stringify({ code, role: 'phone' }) });
    room = bridge.openLive({ code, ticket: t.ticket, onClose: () => lost('The connection was lost. Tap Start to try again.'),
      onMessage: (v) => {
        if (checkRoom(v)) return;
        if (v.t === 'hello') { running = true; sent = ''; show(); say(v.owner ? 'Connected. Turn your phone to turn the camera.' : 'Connected. Waiting for the editor...'); }
        else if (v.t === 'owner') { sent = ''; say(v.online ? 'The editor is back.' : 'The editor is away.'); }
        else if (v.t === 'closed') lost(v.reason === 'sign_in' ? 'Sign in with the same account as on your computer.' : 'The link has ended. Make a new one on your computer.');
        else if (v.t === 'msg' && !checkToPhone(v.m)) { recording = v.m.recording; show(); say(v.m.text.slice(0, 300)); }
      } });
    if (!room) { say('Your own Worker is not set up yet. Open the editor on your computer and sign in once.'); return; }
    window.addEventListener('deviceorientation', onTurn);
  } catch (e) { lost(e.status === 404 ? 'The link has ended. Make a new one on your computer.' : e.message); }
}

// a finger on the pad: up is forward, right is right; 100 points of screen = one metre
let at = null;
const pad = $('phone-pad');
pad.addEventListener('pointerdown', (e) => { at = [e.clientX, e.clientY]; pad.setPointerCapture(e.pointerId); });
pad.addEventListener('pointermove', (e) => {
  if (!at) return;
  r = Math.min(50, Math.max(-50, r + (e.clientX - at[0]) / 100));
  f = Math.min(50, Math.max(-50, f - (e.clientY - at[1]) / 100));
  at = [e.clientX, e.clientY];
});
for (const type of ['pointerup', 'pointercancel']) pad.addEventListener(type, () => { at = null; });
$('phone-start').addEventListener('click', start);
$('phone-record').addEventListener('click', () => room?.send({ m: { k: 'rec', on: !recording } }));
$('phone-centre').addEventListener('click', () => { f = 0; r = 0; tick(); room?.send({ m: { k: 'recenter' } }); });
setInterval(tick, 1000 / 30);
show();
say(code ? 'Tap Start, then allow motion if asked.' : 'This link is not right. Open the code shown on your computer again.');

import { TetraStackGame, FIELD_W, FIELD_H, CELL } from './game.js';
import { drawField, drawMiniPiece } from './render.js';

const game = new TetraStackGame(onChange);
window.__tsDebug = game; // devtoolsから状態確認する用(ゲームプレイには影響しない)

const canvas = document.getElementById('gameCanvas');
canvas.width = FIELD_W;
canvas.height = FIELD_H;
const ctx = canvas.getContext('2d');

const holdCanvas = document.getElementById('holdCanvas');
const nextCanvas = document.getElementById('nextCanvas');
const holdCtx = holdCanvas.getContext('2d');
const nextCtx = nextCanvas.getContext('2d');

const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlaySub = document.getElementById('overlaySub');
const resultStats = document.getElementById('resultStats');
const resultScoreVal = document.getElementById('resultScoreVal');
const resultBestVal = document.getElementById('resultBestVal');
const scoreVal = document.getElementById('scoreVal');
const bestVal = document.getElementById('bestVal');
const levelVal = document.getElementById('levelVal');
const linesVal = document.getElementById('linesVal');
const btnPause = document.getElementById('btnPause');
const btnSound = document.getElementById('btnSound');
const btnHold = document.getElementById('btnHold');
const btnInfo = document.getElementById('btnInfo');
const infoOverlay = document.getElementById('infoOverlay');
const btnInfoClose = document.getElementById('btnInfoClose');
const btnRotate = document.getElementById('btnRotate');
const btnLeft = document.getElementById('btnLeft');
const btnRight = document.getElementById('btnRight');
const btnDown = document.getElementById('btnDown');
const btnDrop = document.getElementById('btnDrop');

let audioCtx = null;
function beep(freq, durationMs, type = 'square', gainVal = 0.05) {
  if (!game.soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = gainVal;
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + durationMs / 1000);
    osc.stop(audioCtx.currentTime + durationMs / 1000);
  } catch (_) { /* no-op */ }
}

function playMoveSound() { beep(220, 25, 'square', 0.02); }
function playRotateSound() { beep(340, 35, 'square', 0.025); }
function playLockSound() { beep(160, 70, 'square', 0.03); }
function playHoldSound() { beep(500, 60, 'triangle', 0.03); }
function playLineClearSound(count) {
  const freqs = [523.25, 659.25, 783.99, 1046.5]; // ド・ミ・ソ・高ド(消したライン数が多いほど上の音も鳴らす)
  for (let i = 0; i < count; i++) {
    setTimeout(() => beep(freqs[i], 140, 'triangle', 0.07), i * 70);
  }
}
function playGameOverSound() {
  beep(300, 160, 'sawtooth', 0.05);
  setTimeout(() => beep(220, 160, 'sawtooth', 0.05), 150);
  setTimeout(() => beep(140, 320, 'sawtooth', 0.06), 300);
}

function updateHud() {
  scoreVal.textContent = String(game.score);
  bestVal.textContent = String(game.highScore);
  levelVal.textContent = String(game.level);
  linesVal.textContent = String(game.lines);
}

const OVERLAY_TEXT = {
  idle: ['TETRA STACK', 'タップしてスタート'],
  ready: ['GET READY', ''],
  paused: ['PAUSE', 'タップで再開'],
  gameover: ['GAME OVER', ''],
};

let lastGameOverWasNewBest = false;

function updateOverlay() {
  if (game.phase === 'playing') {
    overlay.classList.add('hidden');
    overlayTitle.classList.remove('celebrate');
    return;
  }
  overlay.classList.remove('hidden');
  const [title, sub] = OVERLAY_TEXT[game.phase] || OVERLAY_TEXT.idle;
  const isNewBest = game.phase === 'gameover' && lastGameOverWasNewBest;
  overlayTitle.textContent = game.phase === 'ready' ? `HI-SCORE ${game.highScore}` : (isNewBest ? 'NEW BEST!!' : title);
  overlayTitle.classList.toggle('celebrate', isNewBest);
  resultStats.classList.toggle('hidden', game.phase !== 'gameover');
  if (game.phase === 'gameover') {
    resultScoreVal.textContent = String(game.score);
    resultBestVal.textContent = String(game.highScore);
    overlaySub.textContent = 'タップしてもう一度';
  } else {
    overlaySub.textContent = sub;
  }
}

function tryAdvance() {
  if (!game.active || game.phase === 'gameover') { game.start(); return true; }
  if (game.phase === 'paused') { game.resume(); return true; }
  return false;
}

// --- ライン消去の一瞬だけ、消える前の盤面を白く光らせてから詰め直す見た目を再現する ---
// ロジック(game.js)は即座に最終状態まで計算するので、ここでは「消去前のスナップショット」を
// 一定時間フラッシュ表示してから、通常描画(消去済みの盤面)に切り替える。
const CLEAR_FLASH_MS = 220;
const LOCK_FLASH_MS = 140;
let clearAnim = null;
let lockFlash = null;
let lastSeenLockSeq = 0;

function onChange(g) {
  updateHud();
  drawMiniPiece(holdCtx, 56, g.holdType);
  drawMiniPiece(nextCtx, 56, g.nextType);

  if (g.events.includes('move')) playMoveSound();
  if (g.events.includes('rotate')) playRotateSound();
  if (g.events.includes('hold')) playHoldSound();
  if (g.events.includes('gameover')) {
    lastGameOverWasNewBest = g.score > 0 && g.score === g.highScore;
    playGameOverSound();
  }

  if (g.lockSeq !== lastSeenLockSeq) {
    lastSeenLockSeq = g.lockSeq;
    if (g.lastClearedRows.length) {
      clearAnim = { board: g.lastClearedSnapshot, rows: new Set(g.lastClearedRows), t: 0, duration: CLEAR_FLASH_MS };
      playLineClearSound(g.lastClearedRows.length);
      if (g.lastClearedRows.length === 4) beep(1318.5, 260, 'triangle', 0.08);
    } else if (g.lastLockedCells.length) {
      lockFlash = { cells: g.lastLockedCells, t: 0, duration: LOCK_FLASH_MS };
      playLockSound();
    }
  }

  updateOverlay();
}

// --- 入力: 矢印キー/ボタン/盤面スワイプ。左右・ソフトドロップは長押しで自動リピートする ---
function makeRepeatAction(action, delay = 160, interval = 45) {
  let timeoutId = null;
  function tick() { action(); timeoutId = setTimeout(tick, interval); }
  return {
    press() { action(); timeoutId = setTimeout(tick, delay); },
    release() { if (timeoutId) { clearTimeout(timeoutId); timeoutId = null; } },
  };
}

const leftRepeat = makeRepeatAction(() => game.moveLeft());
const rightRepeat = makeRepeatAction(() => game.moveRight());
const downRepeat = makeRepeatAction(() => game.softDrop());

function bindHoldButton(el, repeater) {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (tryAdvance()) return; repeater.press(); });
  el.addEventListener('pointerup', () => repeater.release());
  el.addEventListener('pointerleave', () => repeater.release());
  el.addEventListener('pointercancel', () => repeater.release());
}
bindHoldButton(btnLeft, leftRepeat);
bindHoldButton(btnRight, rightRepeat);
bindHoldButton(btnDown, downRepeat);

btnRotate.addEventListener('pointerdown', (e) => { e.preventDefault(); if (tryAdvance()) return; game.rotateCW(); });
btnDrop.addEventListener('pointerdown', (e) => { e.preventDefault(); if (tryAdvance()) return; game.hardDrop(); });
btnHold.addEventListener('click', () => { if (tryAdvance()) return; game.holdPiece(); });
overlay.addEventListener('click', () => { tryAdvance(); });
btnPause.addEventListener('click', () => { game.togglePause(); });
btnSound.addEventListener('click', () => {
  game.toggleSound();
  btnSound.textContent = game.soundOn ? '♪ SOUND' : '♪ MUTE';
});
btnInfo.addEventListener('click', () => { infoOverlay.classList.remove('hidden'); });
btnInfoClose.addEventListener('click', () => { infoOverlay.classList.add('hidden'); });
infoOverlay.addEventListener('click', (e) => {
  if (e.target === infoOverlay) infoOverlay.classList.add('hidden');
});

// --- 盤面のタップ/スワイプ操作: タップ=回転、下スワイプ=ハードドロップ、上スワイプ=ホールド ---
let touchStart = null;
canvas.addEventListener('pointerdown', (e) => {
  if (tryAdvance()) return;
  touchStart = { x: e.clientX, y: e.clientY, t: performance.now() };
});
canvas.addEventListener('pointerup', (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x;
  const dy = e.clientY - touchStart.y;
  const adx = Math.abs(dx), ady = Math.abs(dy);
  touchStart = null;
  if (adx < 12 && ady < 12) { game.rotateCW(); return; }
  if (ady > adx) {
    if (dy > 32) { game.hardDrop(); return; }
    if (dy < -32) { game.holdPiece(); return; }
  } else if (adx > 24) {
    if (dx > 0) game.moveRight(); else game.moveLeft();
  }
});

window.addEventListener('keydown', (e) => {
  if (tryAdvance()) return;
  if (e.repeat) return;
  switch (e.key) {
    case 'ArrowLeft': leftRepeat.press(); break;
    case 'ArrowRight': rightRepeat.press(); break;
    case 'ArrowDown': downRepeat.press(); break;
    case 'ArrowUp': case 'x': case 'X': game.rotateCW(); break;
    case 'z': case 'Z': game.rotateCCW(); break;
    case ' ': e.preventDefault(); game.hardDrop(); break;
    case 'c': case 'C': case 'Shift': game.holdPiece(); break;
    case 'p': case 'P': game.togglePause(); break;
    default: break;
  }
});
window.addEventListener('keyup', (e) => {
  switch (e.key) {
    case 'ArrowLeft': leftRepeat.release(); break;
    case 'ArrowRight': rightRepeat.release(); break;
    case 'ArrowDown': downRepeat.release(); break;
    default: break;
  }
});

// --- 描画ループ ---
let lastT = null;
function loop(t) {
  if (lastT === null) lastT = t;
  const dtMs = Math.min(t - lastT, 50);
  lastT = t;

  game.update(dtMs);

  if (clearAnim) {
    clearAnim.t += dtMs;
    const p = Math.min(1, clearAnim.t / clearAnim.duration);
    clearAnim.flash = 1 - p;
    drawField(ctx, game, clearAnim);
    if (clearAnim.t >= clearAnim.duration) clearAnim = null;
  } else if (lockFlash) {
    lockFlash.t += dtMs;
    const p = Math.min(1, lockFlash.t / lockFlash.duration);
    const flash = 1 - p;
    drawField(ctx, game, null);
    ctx.save();
    for (const cell of lockFlash.cells) {
      ctx.globalAlpha = flash * 0.7;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cell.col * CELL, cell.row * CELL, CELL, CELL);
    }
    ctx.restore();
    if (lockFlash.t >= lockFlash.duration) lockFlash = null;
  } else {
    drawField(ctx, game, null);
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

updateHud();
updateOverlay();

if ('serviceWorker' in navigator) {
  let reloadedForUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadedForUpdate) return;
    reloadedForUpdate = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

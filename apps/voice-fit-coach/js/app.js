import { EXERCISES } from './exercises.js';
import { WorkoutSession } from './workout.js';
import { voice } from './voice.js';
import { bgm } from './bgm.js';

window.__vfcDebug = { voice, bgm }; // devtoolsから状態確認する用(操作には影響しない)

const TEMPO_MULTIPLIER = { slow: 1.3, normal: 1, fast: 0.75 };

// ===== 応援・掛け声のバリエーション =====
const MID_ENCOURAGEMENTS = [
  'いいですね、その調子!',
  'ナイスファイト!',
  'あと少し、頑張りましょう',
  'いい感じです!',
  'その調子で続けましょう',
  'もうひと踏ん張り!',
  '素晴らしい、そのまま継続!',
  '呼吸を忘れずに!',
  'フォーム、きれいですよ',
  'あきらめずいきましょう',
  '順調です、続けましょう',
  'いいペースです!',
];
const REST_START_PHRASES = ['休憩しましょう', '少し休みましょう', 'ひと息入れましょう', 'ここで休憩です'];
const REST_MID_PHRASES = [
  '肩の力を抜いて、リラックス',
  '水分補給も忘れずに',
  '深呼吸してリセットしましょう',
  'もうすぐ次のセットです',
  'いいペースですよ',
];

const _lastPhrase = {};
function pickPhrase(pool, key) {
  const candidates = pool.length > 1 ? pool.filter((p) => p !== _lastPhrase[key]) : pool;
  const choice = candidates[Math.floor(Math.random() * candidates.length)];
  _lastPhrase[key] = choice;
  return choice;
}

const BOUNDS = {
  sets: { min: 1, max: 6, step: 1 },
  durationSec: { min: 10, max: 90, step: 5 },
  reps: { min: 5, max: 30, step: 1 },
  restSec: { min: 0, max: 60, step: 5 },
};

const RING_CIRCUMFERENCE = 2 * Math.PI * 104;

// --- DOM参照 ---
const el = {
  btnBack: document.getElementById('btnBack'),
  btnVoiceToggle: document.getElementById('btnVoiceToggle'),
  topbarTitle: document.getElementById('topbarTitle'),

  screenList: document.getElementById('screenList'),
  exerciseGrid: document.getElementById('exerciseGrid'),

  screenDetail: document.getElementById('screenDetail'),
  detailPose: document.getElementById('detailPose'),
  detailIcon: document.getElementById('detailIcon'),
  detailTitle: document.getElementById('detailTitle'),
  detailTag: document.getElementById('detailTag'),
  detailDesc: document.getElementById('detailDesc'),
  detailNote: document.getElementById('detailNote'),
  labelMain: document.getElementById('labelMain'),
  valSets: document.getElementById('valSets'),
  valMain: document.getElementById('valMain'),
  valRest: document.getElementById('valRest'),
  rowTempo: document.getElementById('rowTempo'),
  tempoToggle: document.getElementById('tempoToggle'),
  btnStart: document.getElementById('btnStart'),

  screenSession: document.getElementById('screenSession'),
  sessionExerciseName: document.getElementById('sessionExerciseName'),
  sessionSetLabel: document.getElementById('sessionSetLabel'),
  phaseLabel: document.getElementById('phaseLabel'),
  ringFill: document.getElementById('ringFill'),
  ringNumber: document.getElementById('ringNumber'),
  ringSub: document.getElementById('ringSub'),
  sessionPoseThumb: document.getElementById('sessionPoseThumb'),
  nextHint: document.getElementById('nextHint'),
  prepCue: document.getElementById('prepCue'),
  btnSkipCue: document.getElementById('btnSkipCue'),
  btnPause: document.getElementById('btnPause'),
  btnStop: document.getElementById('btnStop'),

  screenDone: document.getElementById('screenDone'),
  doneSets: document.getElementById('doneSets'),
  doneMain: document.getElementById('doneMain'),
  doneMainLabel: document.getElementById('doneMainLabel'),
  btnRestart: document.getElementById('btnRestart'),
  btnBackToList: document.getElementById('btnBackToList'),

  unsupportedToast: document.getElementById('unsupportedToast'),

  btnVoiceSettings: document.getElementById('btnVoiceSettings'),
  voiceSettingsOverlay: document.getElementById('voiceSettingsOverlay'),
  switchVoiceEnabled: document.getElementById('switchVoiceEnabled'),
  voiceSelect: document.getElementById('voiceSelect'),
  rateToggle: document.getElementById('rateToggle'),
  btnPreviewVoice: document.getElementById('btnPreviewVoice'),
  btnCloseVoiceSettings: document.getElementById('btnCloseVoiceSettings'),
  switchBgmEnabled: document.getElementById('switchBgmEnabled'),
  bgmVolume: document.getElementById('bgmVolume'),
};

el.ringFill.style.strokeDasharray = String(RING_CIRCUMFERENCE);

// --- 状態 ---
let currentExercise = null;
let settings = null;
let session = null;
let loopId = null;
let lastTs = 0;
let isPreparing = false;
let isPaused = false;
let wakeLock = null;

// ===== 設定の読み書き =====
function settingsKey(id) {
  return `voiceFitCoach.settings.${id}`;
}

function defaultSettings(exercise) {
  const s = {
    sets: exercise.defaultSets,
    restSec: exercise.defaultRestSec,
    tempoPreset: 'normal',
  };
  if (exercise.type === 'time') s.durationSec = exercise.defaultDurationSec;
  else s.reps = exercise.defaultReps;
  return s;
}

function loadSettings(exercise) {
  try {
    const raw = localStorage.getItem(settingsKey(exercise.id));
    if (!raw) return defaultSettings(exercise);
    const parsed = JSON.parse(raw);
    return { ...defaultSettings(exercise), ...parsed };
  } catch {
    return defaultSettings(exercise);
  }
}

function saveSettings(exercise, s) {
  localStorage.setItem(settingsKey(exercise.id), JSON.stringify(s));
}

// ===== 画面切り替え =====
function showScreen(name) {
  for (const s of [el.screenList, el.screenDetail, el.screenSession, el.screenDone]) {
    s.classList.add('hidden');
  }
  const map = {
    list: el.screenList,
    detail: el.screenDetail,
    session: el.screenSession,
    done: el.screenDone,
  };
  map[name].classList.remove('hidden');
  el.btnBack.classList.toggle('ghost', name === 'list');
  el.topbarTitle.textContent = name === 'list' ? 'VOICE FIT COACH' : (currentExercise ? currentExercise.name : 'VOICE FIT COACH');
}

// ===== 一覧画面 =====
function renderExerciseList() {
  el.exerciseGrid.innerHTML = '';
  for (const ex of EXERCISES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'exercise-card';
    btn.innerHTML = `
      <div class="icon">${ex.icon}</div>
      <div class="meta">
        <div class="title">${ex.name}</div>
        <div class="desc">${ex.description}</div>
      </div>
      <span class="tag">${ex.category}</span>
    `;
    btn.addEventListener('click', () => openDetail(ex));
    el.exerciseGrid.appendChild(btn);
  }
}

// ===== 詳細・設定画面 =====
function openDetail(exercise) {
  currentExercise = exercise;
  settings = loadSettings(exercise);

  el.detailPose.src = `icons/poses/${exercise.id}.svg`;
  el.detailPose.alt = `${exercise.name}の姿勢イメージ`;
  el.detailIcon.textContent = exercise.icon;
  el.detailTitle.textContent = exercise.name;
  el.detailTag.textContent = exercise.category;
  el.detailDesc.textContent = exercise.description;
  if (exercise.note) {
    el.detailNote.textContent = `💡 ${exercise.note}`;
    el.detailNote.classList.remove('hidden');
  } else {
    el.detailNote.classList.add('hidden');
  }

  el.labelMain.textContent = exercise.type === 'time' ? '秒数' : '回数';
  el.rowTempo.classList.toggle('hidden', exercise.type !== 'reps');

  renderDetailValues();
  showScreen('detail');
}

function renderDetailValues() {
  el.valSets.textContent = `${settings.sets} セット`;
  if (currentExercise.type === 'time') {
    el.valMain.textContent = `${settings.durationSec} 秒`;
  } else {
    el.valMain.textContent = `${settings.reps} 回`;
  }
  el.valRest.textContent = settings.restSec === 0 ? 'なし' : `${settings.restSec} 秒`;

  for (const b of el.tempoToggle.querySelectorAll('button')) {
    b.classList.toggle('active', b.dataset.tempo === settings.tempoPreset);
  }
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

el.tempoToggle.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-tempo]');
  if (!btn) return;
  settings.tempoPreset = btn.dataset.tempo;
  saveSettings(currentExercise, settings);
  renderDetailValues();
});

document.querySelectorAll('[data-step]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.step;
    const dir = Number(btn.dataset.dir);
    if (key === 'sets') {
      settings.sets = clamp(settings.sets + dir * BOUNDS.sets.step, BOUNDS.sets.min, BOUNDS.sets.max);
    } else if (key === 'main') {
      if (currentExercise.type === 'time') {
        settings.durationSec = clamp(settings.durationSec + dir * BOUNDS.durationSec.step, BOUNDS.durationSec.min, BOUNDS.durationSec.max);
      } else {
        settings.reps = clamp(settings.reps + dir * BOUNDS.reps.step, BOUNDS.reps.min, BOUNDS.reps.max);
      }
    } else if (key === 'rest') {
      settings.restSec = clamp(settings.restSec + dir * BOUNDS.restSec.step, BOUNDS.restSec.min, BOUNDS.restSec.max);
    }
    saveSettings(currentExercise, settings);
    renderDetailValues();
  });
});

el.btnStart.addEventListener('click', () => startFlow());

// ===== セッション開始(音声案内 -> カウントダウン -> 本編) =====
function buildSession() {
  const tempoMs = currentExercise.tempoMs
    ? Math.round(currentExercise.tempoMs * TEMPO_MULTIPLIER[settings.tempoPreset])
    : undefined;
  return new WorkoutSession({
    type: currentExercise.type,
    durationSec: settings.durationSec,
    reps: settings.reps,
    tempoMs,
    sets: settings.sets,
    restSec: settings.restSec,
  });
}

function startFlow() {
  session = buildSession();
  isPaused = false;
  showScreen('session');
  requestWakeLock();
  bgm.start();

  el.sessionExerciseName.textContent = currentExercise.name;
  el.sessionSetLabel.textContent = `全 ${settings.sets} セット`;
  el.sessionPoseThumb.src = `icons/poses/${currentExercise.id}.svg`;
  el.sessionPoseThumb.alt = `${currentExercise.name}の姿勢イメージ`;
  el.btnPause.textContent = '一時停止';
  el.btnPause.disabled = false;
  el.btnStop.disabled = false;

  el.phaseLabel.textContent = '準備中';
  el.phaseLabel.dataset.phase = 'preparing';
  el.ringNumber.textContent = '🎧';
  el.ringSub.textContent = '';
  el.nextHint.textContent = '';
  el.ringFill.style.strokeDashoffset = String(RING_CIRCUMFERENCE);

  el.prepCue.textContent = currentExercise.cue;
  el.prepCue.classList.remove('hidden');
  el.btnSkipCue.classList.remove('hidden');

  isPreparing = true;
  voice.speak(currentExercise.cue, { interrupt: true, onend: () => finishPreparing() });
}

function finishPreparing() {
  if (!isPreparing) return;
  isPreparing = false;
  el.prepCue.classList.add('hidden');
  el.btnSkipCue.classList.add('hidden');
  beginEngine();
}

el.btnSkipCue.addEventListener('click', () => {
  voice.stop();
  finishPreparing();
});

function beginEngine() {
  const events = session.start();
  handleEvents(events);
  renderSessionUI();
  lastTs = performance.now();
  loopId = setInterval(loopTick, 100);
}

function loopTick() {
  if (isPaused || !session || session.phase === 'done') return;
  const now = performance.now();
  const delta = now - lastTs;
  lastTs = now;
  const events = session.tick(delta);
  handleEvents(events);
  renderSessionUI();
}

// ===== イベント -> 音声・バイブ =====
function handleEvents(events) {
  for (const ev of events) {
    switch (ev.type) {
      case 'readyCountdown':
        if (ev.remaining >= 1) {
          voice.speak(String(ev.remaining), { interrupt: true, rate: 1.1 });
          buzz(15);
        }
        break;
      case 'phaseStart':
        if (ev.phase === 'work') {
          const msg = ev.totalSets > 1 ? `${ev.set}セット目、スタート` : 'スタート';
          voice.speak(msg, { rate: 1.05 });
          buzz(60);
        } else if (ev.phase === 'rest') {
          voice.speak(pickPhrase(REST_START_PHRASES, 'rest'), {});
        }
        break;
      case 'workTick':
        if (ev.remaining >= 1 && ev.remaining <= 5) {
          voice.speak(String(ev.remaining), { interrupt: true, rate: 1.1 });
          buzz(15);
        } else if (
          ev.duration > 10
          && ev.remaining > 5
          && (ev.remaining === Math.ceil(ev.duration / 3) || ev.remaining === Math.ceil((ev.duration * 2) / 3))
        ) {
          voice.speak(pickPhrase(MID_ENCOURAGEMENTS, 'mid'), {});
        }
        break;
      case 'repTick':
        voice.speak(String(ev.rep), { interrupt: true, rate: 1.1 });
        buzz(25);
        if (
          ev.target >= 8
          && ev.rep >= 2
          && ev.rep < ev.target
          && (ev.rep === Math.round(ev.target / 3) || ev.rep === Math.round((ev.target * 2) / 3))
        ) {
          voice.speak(pickPhrase(MID_ENCOURAGEMENTS, 'mid'), {});
        }
        break;
      case 'restTick':
        if (ev.remaining >= 1 && ev.remaining <= 3) {
          voice.speak(String(ev.remaining), { interrupt: true, rate: 1.1 });
          buzz(15);
        } else if (ev.duration >= 15 && ev.remaining === Math.ceil(ev.duration / 2)) {
          voice.speak(pickPhrase(REST_MID_PHRASES, 'restMid'), {});
        }
        break;
      case 'setComplete':
        if (ev.set < ev.totalSets) voice.speak(`${ev.set}セット目、終了です`, {});
        break;
      case 'complete':
        voice.speak('トレーニング終了です。お疲れ様でした!', { rate: 1 });
        setTimeout(finishSession, 400);
        break;
    }
  }
}

function buzz(ms) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

// ===== 運動中の画面更新 =====
function renderSessionUI() {
  if (!session || session.phase === 'idle' || session.phase === 'done') return;

  el.sessionSetLabel.textContent = `${session.currentSet} / ${session.totalSets} セット`;

  const fraction = session.phaseDurationMs > 0
    ? Math.min(1, session.phaseElapsedMs / session.phaseDurationMs)
    : 0;
  el.ringFill.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - fraction));

  const remainingMs = Math.max(0, session.phaseDurationMs - session.phaseElapsedMs);
  const remainingSec = Math.ceil(remainingMs / 1000);

  if (session.phase === 'ready') {
    el.phaseLabel.textContent = 'まもなく開始';
    el.phaseLabel.dataset.phase = 'ready';
    el.ringNumber.textContent = remainingSec > 0 ? String(remainingSec) : '';
    el.ringSub.textContent = '秒後にスタート';
    el.nextHint.textContent = '';
  } else if (session.phase === 'work') {
    el.phaseLabel.textContent = '運動中';
    el.phaseLabel.dataset.phase = 'work';
    if (currentExercise.type === 'time') {
      el.ringNumber.textContent = String(remainingSec);
      el.ringSub.textContent = '秒';
    } else {
      el.ringNumber.textContent = String(session.currentRep);
      el.ringSub.textContent = `/ ${session.targetReps} 回`;
    }
    el.nextHint.textContent = currentExercise.note || '';
  } else if (session.phase === 'rest') {
    el.phaseLabel.textContent = '休憩中';
    el.phaseLabel.dataset.phase = 'rest';
    el.ringNumber.textContent = String(remainingSec);
    el.ringSub.textContent = '秒';
    el.nextHint.textContent = `次: ${session.currentSet + 1} セット目`;
  }
}

// ===== 一時停止・中断 =====
el.btnPause.addEventListener('click', () => {
  if (!session || session.phase === 'done') return;
  isPaused = !isPaused;
  if (isPaused) {
    session.pause();
    voice.stop();
    bgm.pause();
    el.btnPause.textContent = '再開';
  } else {
    session.resume();
    lastTs = performance.now();
    bgm.resume();
    el.btnPause.textContent = '一時停止';
  }
});

el.btnStop.addEventListener('click', () => {
  if (!confirm('トレーニングを中断しますか?')) return;
  stopLoop();
  voice.stop();
  bgm.stop();
  releaseWakeLock();
  showScreen('detail');
});

function stopLoop() {
  if (loopId) {
    clearInterval(loopId);
    loopId = null;
  }
  if (session) session.stop();
}

function finishSession() {
  const lastSettings = { ...settings };
  stopLoop();
  releaseWakeLock();
  bgm.stop();

  el.doneSets.textContent = String(lastSettings.sets);
  if (currentExercise.type === 'time') {
    el.doneMain.textContent = String(lastSettings.durationSec * lastSettings.sets);
    el.doneMainLabel.textContent = '合計運動秒数';
  } else {
    el.doneMain.textContent = String(lastSettings.reps * lastSettings.sets);
    el.doneMainLabel.textContent = '合計回数';
  }
  showScreen('done');
}

el.btnRestart.addEventListener('click', () => startFlow());
el.btnBackToList.addEventListener('click', () => showScreen('list'));

// ===== 戻る導線 =====
el.btnBack.addEventListener('click', () => {
  const visible = [el.screenDetail, el.screenSession, el.screenDone].find((s) => !s.classList.contains('hidden'));
  if (visible === el.screenSession) {
    el.btnStop.click();
    return;
  }
  showScreen('list');
});

// ===== 音声オン・オフ =====
function syncVoiceButton() {
  el.btnVoiceToggle.textContent = voice.isEnabled() ? '🔊' : '🔇';
}
el.btnVoiceToggle.addEventListener('click', () => {
  voice.setEnabled(!voice.isEnabled());
  syncVoiceButton();
});
syncVoiceButton();

if (!voice.isSupported()) {
  el.unsupportedToast.classList.remove('hidden');
  el.btnVoiceToggle.disabled = true;
  el.btnVoiceSettings.disabled = true;
  setTimeout(() => el.unsupportedToast.classList.add('hidden'), 6000);
}

// ===== 音声設定モーダル(声の種類・速さ) =====
function populateVoiceSelect() {
  const voices = voice.listVoices();
  const current = voice.getVoiceURI();
  el.voiceSelect.innerHTML = '';

  const autoOpt = document.createElement('option');
  autoOpt.value = '';
  autoOpt.textContent = '自動選択';
  el.voiceSelect.appendChild(autoOpt);

  for (const v of voices) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = v.name;
    el.voiceSelect.appendChild(opt);
  }
  el.voiceSelect.value = current && voices.some((v) => v.voiceURI === current) ? current : '';
}

function syncVoiceSettingsUI() {
  el.switchVoiceEnabled.classList.toggle('on', voice.isEnabled());
  const rate = voice.getRate();
  for (const b of el.rateToggle.querySelectorAll('button')) {
    b.classList.toggle('active', Number(b.dataset.rate) === rate);
  }
  el.switchBgmEnabled.classList.toggle('on', bgm.isEnabled());
  el.bgmVolume.value = String(Math.round(bgm.getVolume() * 100));
  el.bgmVolume.disabled = !bgm.isSupported();
  el.switchBgmEnabled.disabled = !bgm.isSupported();
}

el.btnVoiceSettings.addEventListener('click', () => {
  populateVoiceSelect();
  syncVoiceSettingsUI();
  el.voiceSettingsOverlay.classList.remove('hidden');
});
el.btnCloseVoiceSettings.addEventListener('click', () => {
  voice.stop();
  el.voiceSettingsOverlay.classList.add('hidden');
});

el.switchVoiceEnabled.addEventListener('click', () => {
  voice.setEnabled(!voice.isEnabled());
  syncVoiceButton();
  syncVoiceSettingsUI();
});

el.voiceSelect.addEventListener('change', () => {
  voice.setVoiceURI(el.voiceSelect.value || null);
});

el.rateToggle.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-rate]');
  if (!btn) return;
  voice.setRate(Number(btn.dataset.rate));
  syncVoiceSettingsUI();
});

el.btnPreviewVoice.addEventListener('click', () => {
  voice.speak('これくらいの速さと声でカウントします。', { interrupt: true });
});

el.switchBgmEnabled.addEventListener('click', () => {
  bgm.setEnabled(!bgm.isEnabled());
  syncVoiceSettingsUI();
});

el.bgmVolume.addEventListener('input', () => {
  bgm.setVolume(Number(el.bgmVolume.value) / 100);
});

if (voice.isSupported()) {
  window.speechSynthesis.addEventListener('voiceschanged', () => {
    if (!el.voiceSettingsOverlay.classList.contains('hidden')) populateVoiceSelect();
  });
}

// ===== 画面スリープ防止 =====
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    wakeLock = null;
  }
}
function releaseWakeLock() {
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session && session.phase !== 'done' && !isPaused) {
    requestWakeLock();
  }
});

// ===== PWA登録 =====
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// ===== 初期化 =====
renderExerciseList();
showScreen('list');

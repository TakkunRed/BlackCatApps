// Web Audio API でその場で音を生成するBGM(外部音源ファイルは一切使わない)。
// 低いドローン音 + ペンタトニックスケールのゆったりしたベル風アルペジオのループで、
// 音声ガイドの邪魔にならない程度の控えめな音量を基本とする。

const KEY_ENABLED = 'voiceFitCoach.bgmEnabled';
const KEY_VOLUME = 'voiceFitCoach.bgmVolume'; // 0.0〜1.0

// Aマイナーペンタトニック(A3 C4 D4 E4 G4 A4): 順不同に鳴らしても不協和になりにくい
const SCALE = [220.0, 261.63, 293.66, 329.63, 392.0, 440.0];
const MASTER_SCALE = 0.5; // ユーザー音量(0〜1)に掛けるベースの大きさ
const FADE_SEC = 0.35;

function loadEnabled() {
  const v = localStorage.getItem(KEY_ENABLED);
  return v === null ? true : v === 'true';
}

function loadVolume() {
  const v = parseFloat(localStorage.getItem(KEY_VOLUME));
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.4;
}

class BgmController {
  constructor() {
    this._supported = typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
    this._enabled = loadEnabled();
    this._volume = loadVolume();
    this._ctx = null;
    this._master = null;
    this._droneOsc = null;
    this._timer = null;
    this._playing = false;
  }

  isSupported() {
    return this._supported;
  }

  isEnabled() {
    return this._enabled;
  }

  setEnabled(enabled) {
    this._enabled = !!enabled;
    localStorage.setItem(KEY_ENABLED, String(this._enabled));
    if (!this._enabled) this.stop();
  }

  getVolume() {
    return this._volume;
  }

  setVolume(volume) {
    this._volume = Math.min(1, Math.max(0, volume));
    localStorage.setItem(KEY_VOLUME, String(this._volume));
    if (this._master) {
      this._master.gain.setTargetAtTime(this._volume * MASTER_SCALE, this._ctx.currentTime, 0.1);
    }
  }

  _ensureContext() {
    if (!this._ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this._ctx = new Ctx();
      this._master = this._ctx.createGain();
      this._master.gain.value = 0;
      this._master.connect(this._ctx.destination);
    }
    if (this._ctx.state === 'suspended') this._ctx.resume();
  }

  /** ユーザー操作(スタートボタン押下など)の中で呼ぶこと。 */
  start() {
    if (!this._supported || !this._enabled || this._playing) return;
    this._ensureContext();
    this._playing = true;
    this._master.gain.cancelScheduledValues(this._ctx.currentTime);
    this._master.gain.setTargetAtTime(this._volume * MASTER_SCALE, this._ctx.currentTime, FADE_SEC / 2);
    this._startDrone();
    this._scheduleNotes();
  }

  /** フェードアウトしてから発音を止める(AudioContext自体は保持)。 */
  stop() {
    if (!this._playing) return;
    this._playing = false;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (this._ctx && this._master) {
      this._master.gain.cancelScheduledValues(this._ctx.currentTime);
      this._master.gain.setTargetAtTime(0, this._ctx.currentTime, FADE_SEC / 2);
    }
    if (this._droneOsc) {
      const osc = this._droneOsc;
      this._droneOsc = null;
      try {
        osc.stop(this._ctx.currentTime + FADE_SEC * 2);
      } catch {
        /* 既に停止済みの場合は無視 */
      }
    }
  }

  /** 一時停止: ループはそのまま、音だけ即座にミュートする。 */
  pause() {
    if (this._ctx && this._master) {
      this._master.gain.setTargetAtTime(0, this._ctx.currentTime, 0.05);
    }
    if (this._ctx) this._ctx.suspend();
  }

  resume() {
    if (!this._playing || !this._ctx) return;
    this._ctx.resume();
    this._master.gain.setTargetAtTime(this._volume * MASTER_SCALE, this._ctx.currentTime, FADE_SEC / 2);
  }

  _startDrone() {
    const ctx = this._ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 110; // A2
    const g = ctx.createGain();
    g.gain.value = 0.12;
    osc.connect(g).connect(this._master);
    osc.start();
    this._droneOsc = osc;
  }

  _playNote(freq, time, dur = 1.6) {
    const ctx = this._ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(0.35, time + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0003, time + dur);
    osc.connect(g).connect(this._master);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  _scheduleNotes() {
    if (!this._playing) return;
    const now = this._ctx.currentTime;
    const note = SCALE[Math.floor(Math.random() * SCALE.length)];
    this._playNote(note, now + 0.02);
    const nextDelayMs = 900 + Math.random() * 600; // 0.9〜1.5秒間隔のゆったりしたアルペジオ
    this._timer = setTimeout(() => this._scheduleNotes(), nextDelayMs);
  }
}

export const bgm = new BgmController();

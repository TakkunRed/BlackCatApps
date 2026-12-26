// Web Speech API (SpeechSynthesis) を使った日本語音声読み上げのラッパー。
// 端末が音声合成に対応していない場合は黙ってno-opになり、呼び出し側は
// isSupported() を見て画面表示のみのフォールバックに切り替えられる。

const KEY_ENABLED = 'voiceFitCoach.voiceEnabled';
const KEY_VOICE_URI = 'voiceFitCoach.voiceURI';
const KEY_RATE = 'voiceFitCoach.rate';

const MIN_RATE = 0.75;
const MAX_RATE = 1.5;
const DEFAULT_RATE = 1;

function loadEnabled() {
  const v = localStorage.getItem(KEY_ENABLED);
  return v === null ? true : v === 'true';
}

function loadRate() {
  const v = parseFloat(localStorage.getItem(KEY_RATE));
  return Number.isFinite(v) ? Math.min(MAX_RATE, Math.max(MIN_RATE, v)) : DEFAULT_RATE;
}

class VoiceController {
  constructor() {
    this._supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    this._enabled = loadEnabled();
    this._rate = loadRate();
    this._voiceURI = localStorage.getItem(KEY_VOICE_URI) || null;
    this._voice = null;

    if (this._supported) {
      this._resolveVoice();
      // Chrome系はvoiceschangedが非同期で発火してから声一覧が揃うことが多い
      window.speechSynthesis.addEventListener('voiceschanged', () => this._resolveVoice());
    }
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

  /** 日本語音声の一覧(見つからない場合は利用可能な全音声)を返す。 */
  listVoices() {
    if (!this._supported) return [];
    const voices = window.speechSynthesis.getVoices();
    const ja = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('ja'));
    return ja.length > 0 ? ja : voices;
  }

  getVoiceURI() {
    return this._voiceURI;
  }

  /** @param {string|null} uri nullで自動選択に戻す */
  setVoiceURI(uri) {
    this._voiceURI = uri || null;
    if (this._voiceURI) localStorage.setItem(KEY_VOICE_URI, this._voiceURI);
    else localStorage.removeItem(KEY_VOICE_URI);
    this._resolveVoice();
  }

  getRate() {
    return this._rate;
  }

  /** @param {number} rate 0.75〜1.5 の範囲にクランプされる */
  setRate(rate) {
    this._rate = Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
    localStorage.setItem(KEY_RATE, String(this._rate));
  }

  _resolveVoice() {
    const voices = window.speechSynthesis.getVoices();
    const byURI = this._voiceURI && voices.find((v) => v.voiceURI === this._voiceURI);
    this._voice = byURI
      || voices.find((v) => v.lang === 'ja-JP')
      || voices.find((v) => v.lang && v.lang.startsWith('ja'))
      || null;
  }

  /**
   * @param {string} text
   * @param {object} [opts]
   * @param {boolean} [opts.interrupt=false] 既存の読み上げを打ち切って即座に話す
   *   (false の場合はブラウザの発話キューに積まれ、順番に再生される)
   * @param {number} [opts.rate=1] ユーザーが設定した速度に対する倍率
   * @param {number} [opts.pitch=1]
   * @param {() => void} [opts.onend]
   */
  speak(text, opts = {}) {
    const { interrupt = false, rate = 1, pitch = 1, onend } = opts;
    if (!this._supported || !this._enabled || !text) {
      if (onend) onend();
      return;
    }
    if (interrupt) window.speechSynthesis.cancel();

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ja-JP';
    utter.rate = Math.min(2, Math.max(0.5, rate * this._rate));
    utter.pitch = pitch;
    if (this._voice) utter.voice = this._voice;
    if (onend) {
      utter.addEventListener('end', onend, { once: true });
      // 合成エンジンが無音で失敗するケースでも先に進めるようフォールバック
      utter.addEventListener('error', onend, { once: true });
    }
    window.speechSynthesis.speak(utter);
  }

  stop() {
    if (this._supported) window.speechSynthesis.cancel();
  }
}

export const voice = new VoiceController();

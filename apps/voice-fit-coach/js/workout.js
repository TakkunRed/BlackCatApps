// ワークアウトのロジック(描画・音声・DOMに依存しない純粋な状態machine)。
// 呼び出し側は tick(deltaMs) を好きな間隔で呼び、戻り値のイベント配列を見て
// 画面更新・音声読み上げなどの演出を行う(tetra-stack/mega-mergeと同じ設計方針)。
//
// phase: 'idle' -> 'ready' -> 'work' -> ('rest' -> 'work')* -> 'done'

const READY_MS = 3000;

export class WorkoutSession {
  /**
   * @param {object} config
   * @param {'time'|'reps'} config.type
   * @param {number} [config.durationSec] type==='time' のとき、1セットのキープ秒数
   * @param {number} [config.reps] type==='reps' のとき、1セットの回数
   * @param {number} [config.tempoMs] type==='reps' のとき、1回あたりの間隔(ms)
   * @param {number} config.sets 総セット数
   * @param {number} config.restSec セット間の休憩秒数
   */
  constructor(config) {
    this.type = config.type;
    this.durationSec = config.durationSec || 0;
    this.targetReps = config.reps || 0;
    this.tempoMs = config.tempoMs || 1500;
    this.totalSets = Math.max(1, config.sets | 0);
    this.restSec = Math.max(0, config.restSec | 0);

    this.phase = 'idle';
    this.currentSet = 0;
    this.currentRep = 0;
    this.phaseElapsedMs = 0;
    this.phaseDurationMs = 0;
    this.running = false;

    this._lastEmittedSecond = -1;
    this._events = [];
  }

  start() {
    this.currentSet = 1;
    this.running = true;
    this._enterPhase('ready');
    return this._drain();
  }

  pause() {
    this.running = false;
  }

  resume() {
    if (this.phase !== 'done') this.running = true;
  }

  stop() {
    this.phase = 'done';
    this.running = false;
  }

  tick(deltaMs) {
    if (!this.running || this.phase === 'done' || deltaMs <= 0) return this._drain();
    this.phaseElapsedMs += deltaMs;

    if (this.phase === 'ready') {
      this._tickCountdown('readyCountdown');
      if (this.phaseElapsedMs >= this.phaseDurationMs) this._enterPhase('work');
    } else if (this.phase === 'work' && this.type === 'time') {
      this._tickCountdown('workTick', { duration: this.durationSec });
      if (this.phaseElapsedMs >= this.phaseDurationMs) this._completeSet();
    } else if (this.phase === 'work' && this.type === 'reps') {
      const repsDone = Math.min(this.targetReps, Math.floor(this.phaseElapsedMs / this.tempoMs));
      while (this.currentRep < repsDone) {
        this.currentRep++;
        this._events.push({ type: 'repTick', rep: this.currentRep, target: this.targetReps });
      }
      if (this.phaseElapsedMs >= this.phaseDurationMs) this._completeSet();
    } else if (this.phase === 'rest') {
      this._tickCountdown('restTick', { duration: this.restSec });
      if (this.phaseElapsedMs >= this.phaseDurationMs) {
        this.currentSet++;
        this._enterPhase('work');
      }
    }

    return this._drain();
  }

  // 残り秒数が切り替わるたびに1回だけイベントを出す(countdown系の共通処理)。
  _tickCountdown(eventType, extra) {
    const remainingMs = Math.max(0, this.phaseDurationMs - this.phaseElapsedMs);
    const remainingSec = Math.ceil(remainingMs / 1000);
    if (remainingSec !== this._lastEmittedSecond) {
      this._lastEmittedSecond = remainingSec;
      this._events.push({ type: eventType, remaining: remainingSec, ...extra });
    }
  }

  _enterPhase(phase) {
    this.phase = phase;
    this.phaseElapsedMs = 0;
    this.currentRep = 0;
    this._lastEmittedSecond = -1;

    if (phase === 'ready') this.phaseDurationMs = READY_MS;
    else if (phase === 'work') {
      this.phaseDurationMs = this.type === 'time'
        ? this.durationSec * 1000
        : this.targetReps * this.tempoMs;
    } else if (phase === 'rest') this.phaseDurationMs = this.restSec * 1000;
    else this.phaseDurationMs = 0;

    this._events.push({
      type: 'phaseStart',
      phase,
      set: this.currentSet,
      totalSets: this.totalSets,
    });
  }

  _completeSet() {
    this._events.push({ type: 'setComplete', set: this.currentSet, totalSets: this.totalSets });
    if (this.currentSet >= this.totalSets) {
      this.phase = 'done';
      this.running = false;
      this._events.push({ type: 'complete' });
    } else if (this.restSec > 0) {
      this._enterPhase('rest');
    } else {
      this.currentSet++;
      this._enterPhase('work');
    }
  }

  _drain() {
    const events = this._events;
    this._events = [];
    return events;
  }
}

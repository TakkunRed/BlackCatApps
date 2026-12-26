const { WorkoutSession } = await import('../js/workout.js');

function assert(cond, label) {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${label}`);
}

function assertDeepEqual(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) console.log(`  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  assert(ok, label);
}

function runAll(session, stepMs, maxSteps = 10000) {
  const events = [...session.start()];
  for (let i = 0; i < maxSteps && session.phase !== 'done'; i++) {
    events.push(...session.tick(stepMs));
  }
  return events;
}

// --- time-type: 1セットのみなら休憩なしで直接completeする ---
{
  const s = new WorkoutSession({ type: 'time', durationSec: 3, sets: 1, restSec: 20 });
  const events = runAll(s, 250);

  assert(s.phase === 'done', 'time-type 1セットはreadyとwork後にdoneになる');
  const phases = events.filter((e) => e.type === 'phaseStart').map((e) => e.phase);
  assertDeepEqual(phases, ['ready', 'work'], 'phaseStartはready->workの順のみ(restなし)');
  assert(!events.some((e) => e.type === 'phaseStart' && e.phase === 'rest'), '最終セットの後にrestは入らない');
  assert(events.some((e) => e.type === 'complete'), 'complete イベントが発火する');

  const workTicks = events.filter((e) => e.type === 'workTick').map((e) => e.remaining);
  assertDeepEqual(workTicks, [3, 2, 1, 0], '残り秒数は3,2,1,0の順で重複なく降順に出る');
}

// --- time-type: 複数セットの間にrestフェーズが挟まる ---
{
  const s = new WorkoutSession({ type: 'time', durationSec: 2, sets: 2, restSec: 2 });
  const events = runAll(s, 100);

  const phases = events.filter((e) => e.type === 'phaseStart').map((e) => e.phase);
  assertDeepEqual(phases, ['ready', 'work', 'rest', 'work'], '2セット目の前にrestが挟まる');

  const setCompletes = events.filter((e) => e.type === 'setComplete').map((e) => e.set);
  assertDeepEqual(setCompletes, [1, 2], 'setCompleteが1,2の順で発火する');
}

// --- reps-type: targetまで1回ずつ順番にカウントする ---
{
  const s = new WorkoutSession({ type: 'reps', reps: 5, tempoMs: 500, sets: 1, restSec: 10 });
  const events = runAll(s, 500);

  const reps = events.filter((e) => e.type === 'repTick').map((e) => e.rep);
  assertDeepEqual(reps, [1, 2, 3, 4, 5], '1から5まで欠けなく順番にカウントされる');
  assert(events.some((e) => e.type === 'complete'), 'reps-typeでもcompleteが発火する');
}

// --- reps-type: 大きなdeltaでも途中の回数を飛ばさない(タブ非アクティブ等を想定) ---
{
  const s = new WorkoutSession({ type: 'reps', reps: 6, tempoMs: 200, sets: 1, restSec: 5 });
  s.start();
  s.tick(3000); // ready(3秒)を消化してwork開始
  const events = s.tick(6 * 200 + 50);
  const reps = events.filter((e) => e.type === 'repTick').map((e) => e.rep);
  assertDeepEqual(reps, [1, 2, 3, 4, 5, 6], '大きなdeltaでも1〜6が欠けずに出る');
}

// --- restSec === 0 ならrestフェーズ自体を挟まない ---
{
  const s = new WorkoutSession({ type: 'time', durationSec: 1, sets: 2, restSec: 0 });
  const events = runAll(s, 100);
  const phases = events.filter((e) => e.type === 'phaseStart').map((e) => e.phase);
  assertDeepEqual(phases, ['ready', 'work', 'work'], 'restSec=0のときrestフェーズが存在しない');
}

// --- pause/resume: 一時停止中は進行せず、再開すると続きから進む ---
{
  const s = new WorkoutSession({ type: 'time', durationSec: 5, sets: 1, restSec: 0 });
  s.start();
  s.tick(3000); // ready(3秒)を消化してwork開始直後
  assert(s.phase === 'work', '3秒経過でreadyからworkへ遷移する');

  s.pause();
  const duringPause = s.tick(2000);
  assertDeepEqual(duringPause, [], 'pause中はtickしてもイベントが発生しない');
  assert(s.phaseElapsedMs === 0, 'pause中は経過時間が進まない');

  s.resume();
  s.tick(5000);
  assert(s.phase === 'done', 'resume後に残りの時間が経過するとdoneになる');
}

// --- stop(): 即座にdone扱いにする ---
{
  const s = new WorkoutSession({ type: 'reps', reps: 10, tempoMs: 1000, sets: 3, restSec: 10 });
  s.start();
  s.tick(500);
  s.stop();
  assert(s.phase === 'done', 'stop()直後にphaseがdoneになる');
  assert(s.running === false, 'stop()後はrunningがfalseになる');
  assertDeepEqual(s.tick(1000), [], 'done後のtickは何もイベントを出さない');
}

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
}

const {
  TetraStackGame, BOARD_ROWS, BOARD_COLS,
  pieceCells, collides, ghostDropRow, findFullRows, clearRows, emptyBoard,
} = await import('../js/game.js');

function assert(cond, label) {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${label}`);
}

// --- 純粋関数: ピース形状・回転 ---
{
  for (const type of ['I', 'O', 'T', 'S', 'Z', 'J', 'L']) {
    for (let rot = 0; rot < 4; rot++) {
      assert(pieceCells(type, rot).length === 4, `${type} rotation ${rot} always has 4 cells`);
    }
  }
}

// --- 純粋関数: 衝突判定 ---
{
  const board = emptyBoard();
  assert(!collides(board, 'O', 0, 0, 4), 'O piece at a normal spawn position does not collide on an empty board');
  assert(collides(board, 'O', 0, 0, -1), 'colliding with the left wall is detected');
  assert(collides(board, 'O', 0, 0, BOARD_COLS - 1), 'colliding with the right wall is detected');
  assert(collides(board, 'O', 0, BOARD_ROWS - 1, 4), 'colliding with the floor is detected');
  assert(!collides(board, 'T', 0, -1, 4), 'rows above the visible board are treated as open space');

  const withBlock = emptyBoard();
  withBlock[5][4] = 'I';
  assert(collides(withBlock, 'O', 0, 4, 4), 'overlapping a locked block is detected');
}

// --- 純粋関数: ゴーストピース(落下予測位置) ---
{
  const board = emptyBoard();
  const landingRow = ghostDropRow(board, 'O', 0, 0, 4);
  assert(landingRow === BOARD_ROWS - 2, `O piece on an empty board lands on the floor (got row ${landingRow})`);
}

// --- 純粋関数: ライン消去 ---
{
  let board = emptyBoard();
  for (let c = 0; c < BOARD_COLS; c++) board[BOARD_ROWS - 1][c] = 'I';
  board[BOARD_ROWS - 2][0] = 'T'; // 2段目は1マスだけ埋まっている(消えない)
  const full = findFullRows(board);
  assert(full.length === 1 && full[0] === BOARD_ROWS - 1, 'only the fully-filled bottom row is detected');
  board = clearRows(board, full);
  assert(board.length === BOARD_ROWS, 'clearRows keeps the board height constant');
  assert(board[0].every((v) => v === 0), 'a fresh empty row is unshifted onto the top');
  assert(board[BOARD_ROWS - 1][0] === 'T', 'the row above the cleared one shifts down to the bottom');
}

// --- ゲーム本体: 初期状態 ---
{
  const g = new TetraStackGame(() => {});
  g.start({ skipReady: true });
  assert(g.phase === 'playing', 'start({skipReady:true}) goes straight to playing');
  assert(g.board.length === BOARD_ROWS && g.board[0].length === BOARD_COLS, `the board is ${BOARD_COLS}x${BOARD_ROWS}`);
  assert(g.board.flat().every((v) => v === 0), 'the board starts empty (the falling piece is not baked into it yet)');
  assert(g.piece && g.nextType, 'a current piece and a next piece are ready immediately');
  assert(g.score === 0 && g.lines === 0 && g.level === 1, 'score/lines start at 0, level starts at 1');
  g.quit();
}

// --- 移動: 壁の外には出られない ---
{
  const g = new TetraStackGame(() => {});
  g.start({ skipReady: true });
  g.piece = { type: 'O', rot: 0, row: 0, col: 0 };
  g.moveLeft();
  assert(g.piece.col === 0, 'moveLeft is blocked at the left wall');
  g.piece.col = BOARD_COLS - 2;
  g.moveRight();
  assert(g.piece.col === BOARD_COLS - 2, 'moveRight is blocked at the right wall');
  g.quit();
}

// --- ハードドロップ: 即座に着地して盤面に書き込まれる ---
{
  const g = new TetraStackGame(() => {});
  g.start({ skipReady: true });
  g.piece = { type: 'O', rot: 0, row: 0, col: 4 };
  g.hardDrop();
  const filled = g.board.flat().filter((v) => v).length;
  assert(filled === 4, `hardDrop locks all 4 cells of the piece onto the board (got ${filled})`);
  assert(g.board[BOARD_ROWS - 1][4] === 'O' && g.board[BOARD_ROWS - 1][5] === 'O', 'the O piece settles flush with the floor');
  assert(g.lockSeq === 1, 'lockSeq increments once per lock (used by the renderer to detect new locks)');
  g.quit();
}

// --- ライン消去: 1行揃うと消えてスコア・ライン数が増える ---
{
  const g = new TetraStackGame(() => {});
  g.start({ skipReady: true });
  for (let c = 0; c < BOARD_COLS; c++) g.board[BOARD_ROWS - 1][c] = 'I';
  for (let c = 4; c < 8; c++) g.board[BOARD_ROWS - 1][c] = 0; // 横向きIピースの4マス分だけ空けておく
  // 横向きIピースは4マス全部が同じ相対行にあるので、ぴったり最下段だけを埋めて他の行に残骸を残さない
  g.piece = { type: 'I', rot: 0, row: BOARD_ROWS - 2, col: 4 };
  g.hardDrop();
  assert(g.lines === 1, `clearing one row increments lines (got ${g.lines})`);
  assert(g.score === 100, `a single-line clear at level 1 scores 100 (got ${g.score})`);
  assert(g.board[BOARD_ROWS - 1].every((v) => v === 0), 'the cleared row is gone and a fresh row drops in from the top');
  g.quit();
}

// --- ホールド: 1回使うと、次に盤面へ置くまで再使用できない ---
{
  const g = new TetraStackGame(() => {});
  g.start({ skipReady: true });
  g.piece = { type: 'T', rot: 0, row: 0, col: 3 };
  g.holdPiece();
  assert(g.holdType === 'T', 'the current piece type moves into the hold slot');
  assert(g.canHold === false, 'holding again before the next lock is blocked');
  const pieceAfterFirstHold = g.piece.type;
  g.holdPiece(); // canHold===false のため何も起きないはず
  assert(g.piece.type === pieceAfterFirstHold, 'calling holdPiece again before a lock has no effect');
  g.quit();
}

// --- ゲームオーバー: 新しいピースの出現位置が塞がっていたら即終了 ---
{
  const g = new TetraStackGame(() => {});
  g.start({ skipReady: true });
  // どのピース種も出現時は列3〜6のどこかに相対row1のセルを必ず持つため、行を完全に埋めず
  // (完全に埋めると即座にライン消去されて詰まりが解消されてしまう)列3〜6だけ塞いでおく。
  for (let c = 3; c <= 6; c++) g.board[1][c] = 'I';
  g.piece = { type: 'O', rot: 0, row: 10, col: 4 };
  g.hardDrop(); // 無関係な位置に着地させてロックし、次のピースをスポーンさせる
  assert(g.phase === 'gameover', 'spawning into an already-occupied spawn row ends the game');
  g.quit();
}

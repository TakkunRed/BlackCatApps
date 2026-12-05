// TETRA STACK - ゲームロジック本体(描画・DOM非依存、update(dt)で駆動する純粋なゲームステート)
// 落ちてくる7種類のテトロミノを操作して積み上げ、横一列を揃えてラインを消すオリジナル実装の
// 落ち物パズル。特定の既存ゲームの移植ではなく、このジャンルで広く使われる一般的なルール
// (7種ブロック・7-bagランダム・レベルで加速・ホールド・ネクスト表示)を自前で実装したもの。
//
// 回転方式は正式なSRS(壁蹴りテーブル)ではなく、各ピースをNxNの箱に収めて
// (r, c) -> (c, N-1-r) で90度回転させる簡易方式。壁や他ブロックに重なる場合は
// 左右・上下に少しずらす簡易な壁蹴り(kicks配列)だけを試す。

export const BOARD_COLS = 10;
export const BOARD_ROWS = 20;
export const CELL = 18;
export const FIELD_W = BOARD_COLS * CELL;
export const FIELD_H = BOARD_ROWS * CELL;

const HIGH_SCORE_KEY = 'tetraStack.highScore';
const READY_SCREEN_MS = 900;
const LOCK_DELAY_MS = 500;
const MAX_LOCK_RESETS = 15;
const GRAVITY_BASE_MS = 800;
const LINE_SCORES = [0, 100, 300, 500, 800]; // index = 同時に消えたライン数
const COMBO_BONUS = 50;
const SOFT_DROP_SCORE = 1;
const HARD_DROP_SCORE = 2;

// 各ピースをNxNの箱の中での(row, col)占有セルとして定義する(回転0の形)。
const PIECE_DEFS = {
  I: { n: 4, cells: [[1, 0], [1, 1], [1, 2], [1, 3]] },
  O: { n: 2, cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
  T: { n: 3, cells: [[0, 1], [1, 0], [1, 1], [1, 2]] },
  S: { n: 3, cells: [[0, 1], [0, 2], [1, 0], [1, 1]] },
  Z: { n: 3, cells: [[0, 0], [0, 1], [1, 1], [1, 2]] },
  J: { n: 3, cells: [[0, 0], [1, 0], [1, 1], [1, 2]] },
  L: { n: 3, cells: [[0, 2], [1, 0], [1, 1], [1, 2]] },
};

export const PIECE_COLORS = {
  I: 'hsl(189, 94%, 52%)',
  O: 'hsl(48, 96%, 58%)',
  T: 'hsl(258, 90%, 71%)',
  S: 'hsl(142, 70%, 48%)',
  Z: 'hsl(351, 83%, 60%)',
  J: 'hsl(217, 91%, 60%)',
  L: 'hsl(28, 92%, 58%)',
};

function rotateCellsCW(cells, n) {
  return cells.map(([r, c]) => [c, n - 1 - r]);
}

export const PIECE_N = {};
export const PIECE_ROTATIONS = {};
for (const [type, def] of Object.entries(PIECE_DEFS)) {
  const rotations = [def.cells];
  for (let i = 1; i < 4; i++) rotations.push(rotateCellsCW(rotations[i - 1], def.n));
  PIECE_ROTATIONS[type] = rotations;
  PIECE_N[type] = def.n;
}

export function pieceCells(type, rot) {
  return PIECE_ROTATIONS[type][((rot % 4) + 4) % 4];
}

export function emptyBoard(rows = BOARD_ROWS, cols = BOARD_COLS) {
  return Array.from({ length: rows }, () => Array(cols).fill(0));
}

function cloneBoard(board) {
  return board.map((row) => [...row]);
}

export function collides(board, type, rot, row, col, rows = BOARD_ROWS, cols = BOARD_COLS) {
  for (const [r, c] of pieceCells(type, rot)) {
    const br = row + r;
    const bc = col + c;
    if (bc < 0 || bc >= cols || br >= rows) return true;
    if (br < 0) continue; // 盤面より上は空間として扱う(スポーン直後は一部上にはみ出す)
    if (board[br][bc]) return true;
  }
  return false;
}

export function ghostDropRow(board, type, rot, row, col, rows = BOARD_ROWS, cols = BOARD_COLS) {
  let r = row;
  while (!collides(board, type, rot, r + 1, col, rows, cols)) r++;
  return r;
}

export function findFullRows(board, rows = BOARD_ROWS, cols = BOARD_COLS) {
  const full = [];
  for (let r = 0; r < rows; r++) {
    let isFull = true;
    for (let c = 0; c < cols; c++) if (!board[r][c]) { isFull = false; break; }
    if (isFull) full.push(r);
  }
  return full;
}

export function clearRows(board, rowsToClear, rows = BOARD_ROWS, cols = BOARD_COLS) {
  const keep = board.filter((_, i) => !rowsToClear.includes(i));
  const refill = Array.from({ length: rowsToClear.length }, () => Array(cols).fill(0));
  return [...refill, ...keep];
}

function computeGravityIntervalMs(level) {
  const ms = GRAVITY_BASE_MS * Math.pow(0.86, level - 1);
  return Math.max(90, Math.round(ms));
}

function shuffledBag() {
  const bag = Object.keys(PIECE_DEFS);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

// 回転時に試す簡易壁蹴り(水平方向を優先し、だめなら上下にも少しずらす)
const ROTATE_KICKS = [[0, 0], [0, -1], [0, 1], [0, -2], [0, 2], [-1, 0], [1, 0]];

class TetraStackGame {
  constructor(onChange) {
    this.onChange = onChange || (() => {});
    this.soundOn = true;
    this.highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
    this._readyTimer = null;
    this.events = [];
    this.lockSeq = 0;
    this.reset();
  }

  reset() {
    this.active = false;
    this.phase = 'idle'; // idle | ready | playing | paused | gameover
    this._clearReadyTimer();
    this.board = emptyBoard();
    this.score = 0;
    this.level = 1;
    this.lines = 0;
    this.combo = -1;
    this.holdType = null;
    this.canHold = true;
    this.events = [];
    this.lastClearedRows = [];
    this.lastClearedSnapshot = null;
    this.lastLockedCells = [];
    this._bag = [];
    this.nextType = this._nextFromBag();
    this._spawnNext();
    this._gravityInterval = computeGravityIntervalMs(this.level);
    this._gravityAcc = 0;
    this._lockTimer = 0;
    this._lockResetCount = 0;
  }

  _nextFromBag() {
    if (!this._bag.length) this._bag = shuffledBag();
    return this._bag.pop();
  }

  _makePiece(type) {
    const n = PIECE_N[type];
    return { type, rot: 0, row: 0, col: Math.floor((BOARD_COLS - n) / 2) };
  }

  _spawnNext() {
    const type = this.nextType;
    this.piece = this._makePiece(type);
    this.nextType = this._nextFromBag();
  }

  start({ skipReady = false } = {}) {
    this.reset();
    this.active = true;
    if (skipReady) {
      this.phase = 'playing';
      this._emit();
      return;
    }
    this.phase = 'ready';
    this._emit();
    this._readyTimer = setTimeout(() => {
      this._readyTimer = null;
      this.phase = 'playing';
      this._emit();
    }, READY_SCREEN_MS);
  }

  quit() {
    this._clearReadyTimer();
    this.active = false;
    this.phase = 'idle';
    this._emit();
  }

  pause() {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this._emit();
  }

  resume() {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this._emit();
  }

  togglePause() {
    if (this.phase === 'playing') this.pause();
    else if (this.phase === 'paused') this.resume();
  }

  toggleSound() {
    this.soundOn = !this.soundOn;
    this._emit();
  }

  _clearReadyTimer() {
    if (this._readyTimer) { clearTimeout(this._readyTimer); this._readyTimer = null; }
  }

  _isGrounded() {
    const p = this.piece;
    return collides(this.board, p.type, p.rot, p.row + 1, p.col);
  }

  // 接地中に移動・回転に成功したら、少しだけ着地猶予(lock delay)を延長する。
  // 自由落下中(接地していない)はここでは何もしない: 重力の蓄積時間まで毎回リセットすると、
  // 移動・回転を連打し続けるだけで落下が無期限に止まってしまうため。
  // 無限に粘れないよう、延長できる回数には上限を設ける。
  _onSuccessfulAction() {
    if (this._isGrounded() && this._lockResetCount < MAX_LOCK_RESETS) {
      this._lockTimer = 0;
      this._lockResetCount += 1;
    }
  }

  moveLeft() { this._tryMove(0, -1); }
  moveRight() { this._tryMove(0, 1); }

  _tryMove(dr, dc) {
    if (this.phase !== 'playing') return false;
    const p = this.piece;
    const nr = p.row + dr, nc = p.col + dc;
    if (collides(this.board, p.type, p.rot, nr, nc)) return false;
    p.row = nr; p.col = nc;
    this._onSuccessfulAction();
    this.events.push('move');
    this._emit();
    return true;
  }

  // 自動落下とは別に、プレイヤー操作で1段下げる(成功ごとに加点)。
  softDrop() {
    if (this.phase !== 'playing') return;
    const moved = this._tryMove(1, 0);
    if (moved) {
      this.score += SOFT_DROP_SCORE;
      this.events.push('softDrop');
      this._emit();
    }
  }

  hardDrop() {
    if (this.phase !== 'playing') return;
    const p = this.piece;
    const dest = ghostDropRow(this.board, p.type, p.rot, p.row, p.col);
    const dist = dest - p.row;
    p.row = dest;
    this.score += dist * HARD_DROP_SCORE;
    this.events.push('hardDrop');
    this._lockPiece();
  }

  rotateCW() { this._tryRotate(1); }
  rotateCCW() { this._tryRotate(-1); }

  _tryRotate(dir) {
    if (this.phase !== 'playing') return false;
    const p = this.piece;
    const newRot = ((p.rot + dir) % 4 + 4) % 4;
    for (const [dr, dc] of ROTATE_KICKS) {
      const nr = p.row + dr, nc = p.col + dc;
      if (!collides(this.board, p.type, newRot, nr, nc)) {
        p.rot = newRot; p.row = nr; p.col = nc;
        this._onSuccessfulAction();
        this.events.push('rotate');
        this._emit();
        return true;
      }
    }
    return false;
  }

  holdPiece() {
    if (this.phase !== 'playing' || !this.canHold) return;
    const current = this.piece.type;
    if (this.holdType == null) {
      this.holdType = current;
      this._spawnNext();
    } else {
      const swapped = this.holdType;
      this.holdType = current;
      this.piece = this._makePiece(swapped);
    }
    this.canHold = false;
    this._gravityAcc = 0;
    this._lockTimer = 0;
    this._lockResetCount = 0;
    this.events.push('hold');
    if (collides(this.board, this.piece.type, this.piece.rot, this.piece.row, this.piece.col)) {
      this._gameOver();
    }
    this._emit();
  }

  // 毎フレーム呼ぶ。自動落下(重力)と、接地中の着地猶予タイマーを進める。
  update(dtMs) {
    if (this.phase !== 'playing') return;
    this._gravityAcc += dtMs;
    let moved = false;
    while (this._gravityAcc >= this._gravityInterval) {
      this._gravityAcc -= this._gravityInterval;
      if (!collides(this.board, this.piece.type, this.piece.rot, this.piece.row + 1, this.piece.col)) {
        this.piece.row += 1;
        moved = true;
      }
    }
    if (moved) { this.events.push('gravity'); this._emit(); }

    if (this._isGrounded()) {
      this._lockTimer += dtMs;
      if (this._lockTimer >= LOCK_DELAY_MS) this._lockPiece();
    } else {
      this._lockTimer = 0;
    }
  }

  _lockPiece() {
    const p = this.piece;
    const lockedCells = [];
    for (const [r, c] of pieceCells(p.type, p.rot)) {
      const br = p.row + r, bc = p.col + c;
      if (br < 0) continue;
      this.board[br][bc] = p.type;
      lockedCells.push({ row: br, col: bc });
    }
    this.lastLockedCells = lockedCells;

    const fullRows = findFullRows(this.board);
    if (fullRows.length) {
      this.lastClearedSnapshot = cloneBoard(this.board);
      this.lastClearedRows = fullRows;
      this.board = clearRows(this.board, fullRows);
      this.lines += fullRows.length;
      const newLevel = Math.floor(this.lines / 10) + 1;
      if (newLevel !== this.level) { this.level = newLevel; this._gravityInterval = computeGravityIntervalMs(this.level); }
      this.combo += 1;
      let gained = LINE_SCORES[fullRows.length] * this.level;
      if (this.combo > 0) gained += COMBO_BONUS * this.combo * this.level;
      this.score += gained;
      this.events.push('lineClear');
      if (fullRows.length === 4) this.events.push('tetris');
    } else {
      this.lastClearedRows = [];
      this.lastClearedSnapshot = null;
      this.combo = -1;
    }

    this._saveHighScoreIfRecord();

    this.lockSeq += 1;
    this.canHold = true;
    this._gravityAcc = 0;
    this._lockTimer = 0;
    this._lockResetCount = 0;
    this._spawnNext();

    if (collides(this.board, this.piece.type, this.piece.rot, this.piece.row, this.piece.col)) {
      this._gameOver();
    }
    this._emit();
  }

  _gameOver() {
    this.phase = 'gameover';
    this.events.push('gameover');
    this._saveHighScoreIfRecord();
  }

  _saveHighScoreIfRecord() {
    if (this.score > this.highScore) {
      this.highScore = this.score;
      localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore));
    }
  }

  _emit() {
    this.onChange(this);
    this.events = [];
  }
}

export { TetraStackGame };

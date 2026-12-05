import {
  BOARD_COLS, BOARD_ROWS, CELL, FIELD_W, FIELD_H,
  PIECE_COLORS, pieceCells, ghostDropRow,
} from './game.js';

const COLORS = {
  bg: '#05080a',
  gridLine: 'rgba(255, 255, 255, 0.045)',
  ghostStroke: 'rgba(255, 255, 255, 0.4)',
  flash: '#ffffff',
};

function adjustLightness(hslStr, delta) {
  const m = hslStr.match(/^hsl\(([\d.]+),\s*([\d.]+)%,\s*([\d.]+)%\)$/);
  if (!m) return hslStr;
  const [, h, s, l] = m;
  const newL = Math.max(0, Math.min(100, Number(l) + delta));
  return `hsl(${h}, ${s}%, ${newL}%)`;
}

// 1ブロックを描画する。縦グラデーション+縁取り+角丸で立体感を付け、flashで白く発光させられる。
function drawBlock(ctx, x, y, size, type, { alpha = 1, flash = 0 } = {}) {
  const base = PIECE_COLORS[type];
  const pad = 1;
  const w = size - pad * 2, h = size - pad * 2;
  const dx = x + pad, dy = y + pad;
  const r = Math.min(4, w * 0.2);

  const path = new Path2D();
  if (path.roundRect) path.roundRect(dx, dy, w, h, r);
  else path.rect(dx, dy, w, h);

  ctx.save();
  ctx.globalAlpha = alpha;
  const grad = ctx.createLinearGradient(dx, dy, dx, dy + h);
  grad.addColorStop(0, adjustLightness(base, 14));
  grad.addColorStop(1, adjustLightness(base, -10));
  ctx.fillStyle = grad;
  ctx.fill(path);
  ctx.lineWidth = Math.max(1, w * 0.06);
  ctx.strokeStyle = adjustLightness(base, -26);
  ctx.stroke(path);

  if (flash > 0) {
    ctx.globalAlpha = alpha * flash;
    ctx.fillStyle = COLORS.flash;
    ctx.fill(path);
  }
  ctx.restore();
}

function drawGhostBlock(ctx, x, y, size, type) {
  const pad = 1.5;
  const w = size - pad * 2, h = size - pad * 2;
  const dx = x + pad, dy = y + pad;
  const r = Math.min(4, w * 0.2);
  const path = new Path2D();
  if (path.roundRect) path.roundRect(dx, dy, w, h, r);
  else path.rect(dx, dy, w, h);
  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PIECE_COLORS[type];
  ctx.globalAlpha = 0.55;
  ctx.stroke(path);
  ctx.restore();
}

function drawGridLines(ctx) {
  ctx.save();
  ctx.strokeStyle = COLORS.gridLine;
  ctx.lineWidth = 1;
  for (let c = 1; c < BOARD_COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * CELL, 0);
    ctx.lineTo(c * CELL, FIELD_H);
    ctx.stroke();
  }
  for (let r = 1; r < BOARD_ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * CELL);
    ctx.lineTo(FIELD_W, r * CELL);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} g ゲームステート
 * @param {object} [clearAnim] ライン消去の一瞬だけ、消える前の盤面を白く光らせて見せるための上書き情報
 *   - board: 消去前(詰め直し前)の盤面スナップショット
 *   - rows: Set<number> 光らせる行番号
 *   - flash: 0..1 発光の強さ
 */
function drawField(ctx, g, clearAnim) {
  ctx.clearRect(0, 0, FIELD_W, FIELD_H);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, FIELD_W, FIELD_H);
  if (!g.active) return;

  drawGridLines(ctx);

  const board = (clearAnim && clearAnim.board) || g.board;
  const flashRows = clearAnim ? clearAnim.rows : null;

  for (let row = 0; row < BOARD_ROWS; row++) {
    for (let col = 0; col < BOARD_COLS; col++) {
      const v = board[row][col];
      if (!v) continue;
      const flash = flashRows && flashRows.has(row) ? clearAnim.flash : 0;
      drawBlock(ctx, col * CELL, row * CELL, CELL, v, { flash });
    }
  }

  // 消去演出中は、まだ盤面に書き込まれたばかりの現在ピース込みのスナップショットを表示するだけで
  // 十分なので、落下中ピース・ゴーストは重ねて描かない(重複して見えるのを防ぐ)。
  if (!clearAnim && g.piece && (g.phase === 'playing' || g.phase === 'paused')) {
    const p = g.piece;
    const ghostRow = ghostDropRow(g.board, p.type, p.rot, p.row, p.col);
    if (ghostRow !== p.row) {
      for (const [r, c] of pieceCells(p.type, p.rot)) {
        const br = ghostRow + r, bc = p.col + c;
        if (br < 0) continue;
        drawGhostBlock(ctx, bc * CELL, br * CELL, CELL, p.type);
      }
    }
    for (const [r, c] of pieceCells(p.type, p.rot)) {
      const br = p.row + r, bc = p.col + c;
      if (br < 0) continue;
      drawBlock(ctx, bc * CELL, br * CELL, CELL, p.type);
    }
  }
}

// HOLD/NEXTのミニプレビュー用。小さな正方形キャンバスの中央にピースを1個だけ描く。
function drawMiniPiece(ctx, canvasSize, type) {
  ctx.clearRect(0, 0, canvasSize, canvasSize);
  if (!type) return;
  const cells = pieceCells(type, 0);
  const minR = Math.min(...cells.map((c) => c[0]));
  const maxR = Math.max(...cells.map((c) => c[0]));
  const minC = Math.min(...cells.map((c) => c[1]));
  const maxC = Math.max(...cells.map((c) => c[1]));
  const spanR = maxR - minR + 1, spanC = maxC - minC + 1;
  const miniCell = Math.floor((canvasSize - 8) / Math.max(spanR, spanC));
  const offX = (canvasSize - spanC * miniCell) / 2;
  const offY = (canvasSize - spanR * miniCell) / 2;
  for (const [r, c] of cells) {
    drawBlock(ctx, offX + (c - minC) * miniCell, offY + (r - minR) * miniCell, miniCell, type);
  }
}

export { drawField, drawMiniPiece, COLORS };

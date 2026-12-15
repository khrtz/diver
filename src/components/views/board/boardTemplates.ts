/**
 * Board templates — pre-built clusters of frames + sticky notes for common
 * collaborative patterns (kanban, brainstorm, retro). Each generator
 * produces a list of annotations anchored at a world-space origin so the
 * canvas can drop them at the user's click point.
 */
import {
  type Annotation,
  type FrameAnnotation,
  type StickyAnnotation,
  type StickyShape,
  newId,
  DEFAULT_STICKY_COLORS,
} from "./boardModel";

export type TemplateKind =
  | "kanban"
  | "brainstorm"
  | "retro"
  | "moodboard"
  | "characterBible"
  | "characterTurnaround"
  | "characterMood"
  | "characterSilhouette"
  | "characterAnatomy"
  | "characterOutfit"
  | "characterColor";

interface BuildOpts {
  /** Top-left world coord of the template. */
  origin: { x: number; y: number };
  /** Z-order base — frames at base, stickies at base+10. */
  zBase: number;
}

const STICKY_W = 200;
const STICKY_H = 160;
const GAP = 24;
const COL_W = STICKY_W + GAP * 2;
const HEADER_H = 60;

function mkSticky(
  x: number,
  y: number,
  text: string,
  color: string,
  z: number,
  shape: StickyShape = "square",
  parentId: string | null = null,
): StickyAnnotation {
  return {
    id: newId(),
    kind: "sticky",
    x,
    y,
    width: STICKY_W,
    height: STICKY_H,
    rotation: 0,
    zOrder: z,
    parentId,
    text,
    color,
    fontSize: 16,
    fontFamily: "sans",
    shape,
    tilt: (Math.random() - 0.5) * 4,
  };
}

function mkFrame(
  x: number,
  y: number,
  w: number,
  h: number,
  name: string,
  z: number,
  fill = "rgba(255,255,255,0.02)",
): FrameAnnotation {
  return {
    id: newId(),
    kind: "frame",
    x,
    y,
    width: w,
    height: h,
    rotation: 0,
    zOrder: z,
    parentId: null,
    name,
    fill,
    stroke: "rgba(255,255,255,0.18)",
  };
}

export function buildTemplate(
  kind: TemplateKind,
  opts: BuildOpts,
): Annotation[] {
  const { origin, zBase } = opts;
  switch (kind) {
    case "kanban":
      return kanban(origin, zBase);
    case "brainstorm":
      return brainstorm(origin, zBase);
    case "retro":
      return retro(origin, zBase);
    case "moodboard":
      return moodboard(origin, zBase);
    case "characterBible":
      return characterBible(origin, zBase);
    case "characterTurnaround":
      return characterTurnaround(origin, zBase);
    case "characterMood":
      return characterMood(origin, zBase);
    case "characterSilhouette":
      return characterSilhouette(origin, zBase);
    case "characterAnatomy":
      return characterAnatomy(origin, zBase);
    case "characterOutfit":
      return characterOutfit(origin, zBase);
    case "characterColor":
      return characterColor(origin, zBase);
  }
}

function kanban(o: { x: number; y: number }, zBase: number): Annotation[] {
  const cols = [
    { name: "📋 Backlog", color: DEFAULT_STICKY_COLORS[10] },
    { name: "🛠 In Progress", color: DEFAULT_STICKY_COLORS[6] },
    { name: "👀 Review", color: DEFAULT_STICKY_COLORS[5] },
    { name: "✅ Done", color: DEFAULT_STICKY_COLORS[7] },
  ];
  const rowsPerCol = 3;
  const colH = HEADER_H + rowsPerCol * (STICKY_H + GAP) + GAP;
  const out: Annotation[] = [];
  cols.forEach((c, i) => {
    const x = o.x + i * (COL_W + GAP);
    const frame = mkFrame(x, o.y, COL_W, colH, c.name, zBase);
    out.push(frame);
    for (let r = 0; r < rowsPerCol; r++) {
      out.push(
        mkSticky(
          x + GAP,
          o.y + HEADER_H + r * (STICKY_H + GAP),
          "",
          c.color,
          zBase + 10 + i * 10 + r,
          "square",
          frame.id,
        ),
      );
    }
  });
  return out;
}

function brainstorm(
  o: { x: number; y: number },
  zBase: number,
): Annotation[] {
  const out: Annotation[] = [];
  // Center: title sticky (cloud shape).
  const cx = o.x + 360;
  const cy = o.y + 240;
  const center = mkSticky(
    cx - 120,
    cy - 90,
    "テーマ",
    DEFAULT_STICKY_COLORS[3],
    zBase + 100,
    "cloud",
  );
  center.fontSize = 22;
  center.bold = true;
  out.push(center);
  // 6 satellite stickies in a ring.
  const R = 280;
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI * 2 * i) / 6 - Math.PI / 2;
    const sx = cx + Math.cos(ang) * R - STICKY_W / 2;
    const sy = cy + Math.sin(ang) * R - STICKY_H / 2;
    out.push(
      mkSticky(
        sx,
        sy,
        "",
        DEFAULT_STICKY_COLORS[i % DEFAULT_STICKY_COLORS.length],
        zBase + 10 + i,
      ),
    );
  }
  return out;
}

function retro(o: { x: number; y: number }, zBase: number): Annotation[] {
  const out: Annotation[] = [];
  // 4 quadrants — Stop / Start / Continue / More of.
  const quadrants = [
    { name: "⛔ やめる", color: DEFAULT_STICKY_COLORS[2] },
    { name: "✨ はじめる", color: DEFAULT_STICKY_COLORS[7] },
    { name: "▶ つづける", color: DEFAULT_STICKY_COLORS[6] },
    { name: "🔝 もっと", color: DEFAULT_STICKY_COLORS[0] },
  ];
  const qW = COL_W * 2;
  const qH = HEADER_H + 2 * (STICKY_H + GAP) + GAP;
  quadrants.forEach((q, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = o.x + col * (qW + GAP);
    const y = o.y + row * (qH + GAP);
    const frame = mkFrame(x, y, qW, qH, q.name, zBase);
    out.push(frame);
    for (let n = 0; n < 2; n++) {
      out.push(
        mkSticky(
          x + GAP + n * (STICKY_W + GAP),
          y + HEADER_H,
          "",
          q.color,
          zBase + 10 + i * 10 + n,
          "square",
          frame.id,
        ),
      );
    }
  });
  return out;
}

function moodboard(o: { x: number; y: number }, zBase: number): Annotation[] {
  const out: Annotation[] = [];
  // A central title frame and a few descriptive stickies in different
  // shapes/fonts — useful for visual research boards.
  const w = 1200;
  const h = 800;
  const frame = mkFrame(
    o.x,
    o.y,
    w,
    h,
    "🎨 Moodboard",
    zBase,
    "rgba(20, 20, 26, 0.5)",
  );
  out.push(frame);
  const palette = [
    DEFAULT_STICKY_COLORS[0],
    DEFAULT_STICKY_COLORS[2],
    DEFAULT_STICKY_COLORS[4],
    DEFAULT_STICKY_COLORS[6],
  ];
  const labels = ["雰囲気", "色", "質感", "参考"];
  for (let i = 0; i < 4; i++) {
    const sx = o.x + 80 + i * (STICKY_W + 60);
    out.push({
      ...mkSticky(
        sx,
        o.y + h - STICKY_H - 60,
        labels[i],
        palette[i],
        zBase + 10 + i,
        "wide",
        frame.id,
      ),
      fontFamily: "handwritten",
      fontSize: 24,
      bold: true,
    });
  }
  return out;
}

/**
 * Character Bible — single-board comprehensive layout based on the
 * Japanese 12-item character settings template (アトムストーリー), plus
 * dedicated zones for reference imagery, palette swatches, and a
 * turnaround placeholder. Lays everything out in three rows so the
 * user can read the bible top-to-bottom without zooming.
 *
 * Each settings field is a sticky note color-coded by category:
 *   yellow = 確定設定, sky = 設計判断, mint = 制約, peach = 派生, dark = NG.
 * The user replaces the placeholder text and drags reference images
 * into the labeled frames.
 */
function characterBible(
  o: { x: number; y: number },
  zBase: number,
): Annotation[] {
  const out: Annotation[] = [];
  const W_FRAME = 760;
  const STICKY = 220;
  const ROW_GAP = 60;

  // Row 1 — Identity (4 stickies wide)
  const identityFrame = mkFrame(
    o.x,
    o.y,
    W_FRAME * 1.5,
    320,
    "🪪 アイデンティティ",
    zBase,
    "rgba(253, 224, 71, 0.04)",
  );
  out.push(identityFrame);
  const identity: Array<[string, string, StickyShape]> = [
    [
      "名前",
      "アリス・グレイヴ\nニックネーム/別名/通り名も",
      "square",
    ],
    [
      "肩書き / 役割",
      "物語上の機能 (主人公 / 旧友 / 第3章で離反 等)",
      "square",
    ],
    [
      "年齢 / 体格 / 性別",
      "見た目年齢と実年齢、身長/体重、性別",
      "square",
    ],
    [
      "ターゲット層 / 媒体",
      "誰が見るキャラか + どこで使うか (ゲーム / SNS / 印刷)",
      "wide",
    ],
  ];
  identity.forEach(([title, body, shape], i) => {
    const sx = o.x + 24 + i * (STICKY + 24);
    const sy = o.y + 60;
    const s = mkSticky(
      sx,
      sy,
      `[${title}]\n${body}`,
      DEFAULT_STICKY_COLORS[0], // yellow = 確定設定
      zBase + 10 + i,
      shape,
      identityFrame.id,
    );
    s.fontSize = 14;
    s.bold = false;
    out.push(s);
  });

  // Row 2 — Persona (worldview + personality + appeal)
  const row2Y = o.y + 320 + ROW_GAP;
  const personaFrame = mkFrame(
    o.x,
    row2Y,
    W_FRAME * 1.5,
    340,
    "💭 ペルソナ / 物語",
    zBase,
    "rgba(186, 230, 253, 0.04)",
  );
  out.push(personaFrame);
  const persona: Array<[string, string, string]> = [
    [
      "世界観 / 時代",
      "中世ヨーロッパ風 / SF / 現代…\n世界の物理法則 / 文明レベル",
      DEFAULT_STICKY_COLORS[6], // sky
    ],
    [
      "バックストーリー",
      "出自 → 転機 → 物語直前まで\n一行ログラインも",
      DEFAULT_STICKY_COLORS[6],
    ],
    [
      "性格 / 内面",
      "気質、口癖、価値観、wounds/goals/needs",
      DEFAULT_STICKY_COLORS[6],
    ],
    [
      "魅力ポイント",
      "共感を生む特性 (努力家 / 静かな強さ / etc.)",
      DEFAULT_STICKY_COLORS[7], // mint
    ],
    [
      "差別化ポイント",
      "似たキャラと何が違うか、コア要素",
      DEFAULT_STICKY_COLORS[7],
    ],
  ];
  persona.forEach(([title, body, color], i) => {
    const sx = o.x + 24 + i * (STICKY + 24);
    const sy = row2Y + 60;
    const s = mkSticky(
      sx,
      sy,
      `[${title}]\n${body}`,
      color,
      zBase + 30 + i,
      "square",
      personaFrame.id,
    );
    s.fontSize = 14;
    out.push(s);
  });

  // Row 3 — Visual + reference frame + palette + NG
  const row3Y = row2Y + 340 + ROW_GAP;

  const visualFrame = mkFrame(
    o.x,
    row3Y,
    760,
    400,
    "👤 ビジュアル参考 — ここにムード/解剖/衣装画像をドロップ",
    zBase,
    "rgba(255, 255, 255, 0.02)",
  );
  out.push(visualFrame);

  const paletteFrame = mkFrame(
    o.x + 800,
    row3Y,
    360,
    400,
    "🎨 配色 (3 色基調)",
    zBase,
    "rgba(167, 139, 250, 0.04)",
  );
  out.push(paletteFrame);
  // Three swatch placeholders inside the palette frame.
  const swatchColors = ["#5b6f8c", "#cdb380", "#8b3a3a"];
  swatchColors.forEach((c, i) => {
    out.push({
      id: newId(),
      kind: "rect",
      x: o.x + 820 + i * 110,
      y: row3Y + 80,
      width: 90,
      height: 280,
      rotation: 0,
      zOrder: zBase + 60 + i,
      parentId: paletteFrame.id,
      fill: c,
      stroke: "rgba(255,255,255,0.2)",
      strokeWidth: 1,
      text: c.toUpperCase(),
      textColor: "#ffffff",
    });
  });

  const ngFrame = mkFrame(
    o.x + 1200,
    row3Y,
    360,
    400,
    "⛔ 使わない設定 (NG)",
    zBase,
    "rgba(255, 83, 113, 0.05)",
  );
  out.push(ngFrame);
  const ngStickies = [
    "戦闘能力に偏重して見せない",
    "笑顔多用しない (静かさが武器)",
    "派手な装飾品は避ける",
    "原色系のメインカラーは使わない",
  ];
  ngStickies.forEach((text, i) => {
    const s = mkSticky(
      o.x + 1220,
      row3Y + 60 + i * 80,
      text,
      DEFAULT_STICKY_COLORS[11], // dark
      zBase + 70 + i,
      "wide",
      ngFrame.id,
    );
    s.fontSize = 13;
    s.fontFamily = "sans";
    out.push(s);
  });

  // Row 4 — Operations (rights / variants / notes)
  const row4Y = row3Y + 400 + ROW_GAP;
  const opsFrame = mkFrame(
    o.x,
    row4Y,
    W_FRAME * 1.5,
    220,
    "📋 運用 / 権利 / 派生",
    zBase,
    "rgba(255, 255, 255, 0.02)",
  );
  out.push(opsFrame);
  const ops: Array<[string, string]> = [
    [
      "運用体制",
      "更新担当 / レビュー頻度 / 承認フロー",
    ],
    [
      "権利関係",
      "著作権の所属 / 二次利用範囲 / 商用 OK 範囲",
    ],
    [
      "媒体別展開",
      "SNS用 / 印刷用 / ゲーム内 のサイズ・ポーズ違い",
    ],
    [
      "メモ / 課題",
      "未確定事項、レビュー待ち、参考にした作品",
    ],
  ];
  ops.forEach(([title, body], i) => {
    const sx = o.x + 24 + i * (STICKY + 24);
    const sy = row4Y + 50;
    const s = mkSticky(
      sx,
      sy,
      `[${title}]\n${body}`,
      DEFAULT_STICKY_COLORS[10], // stone
      zBase + 90 + i,
      "square",
      opsFrame.id,
    );
    s.fontSize = 13;
    s.height = 140;
    out.push(s);
  });

  // Title banner — sits above row 1 as the bible's name.
  const title: Annotation = {
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 64,
    width: 800,
    height: 48,
    rotation: 0,
    zOrder: zBase + 200,
    parentId: null,
    text: "Character Bible — [キャラ名を入力]",
    fontSize: 32,
    color: "#ededee",
    align: "left",
    bold: true,
  };
  out.push(title);

  return out;
}

/**
 * Character Turnaround — full model sheet, animation-studio standard.
 * Section layout (top to bottom):
 *
 *   1. 4-view turnaround  — Front / 3-4 / Side / Back at 8H ruler
 *   2. Color callout       — hex codes the user can click-to-copy
 *   3. Expression sheet    — 8 emotion slots
 *   4. Hand poses          — 6 standard hand poses
 *   5. Action poses        — 4 dynamic poses
 *   6. Costume variants    — Casual / Formal / Battle / Other
 *   7. Detail close-ups    — Face / Hair / Hands / Equipment
 *   8. Scale & comparison  — 6ft figure outline next to character
 *   9. Production checklist
 */
function characterTurnaround(
  o: { x: number; y: number },
  zBase: number,
): Annotation[] {
  const out: Annotation[] = [];
  const VIEW_W = 280;
  const VIEW_H = 560;
  const GAP = 24;

  // ---------- Section 1 — 4-view turnaround
  const turnY = o.y;
  const titles = [
    { label: "Front 0°", desc: "正面 — 顔の左右対称、装備の左右割" },
    { label: "3/4 45°", desc: "斜め — シルエットと立体感を確認" },
    { label: "Side 90°", desc: "横 — 鼻先〜後頭部、姿勢、装備の厚み" },
    { label: "Back 180°", desc: "後ろ — 髪・装備の背面、留め具" },
  ];
  titles.forEach(({ label, desc }, i) => {
    const fx = o.x + i * (VIEW_W + GAP);
    const f = mkFrame(
      fx,
      turnY,
      VIEW_W,
      VIEW_H,
      `${label} — ${desc}`,
      zBase + i,
      "rgba(255,255,255,0.025)",
    );
    out.push(f);
  });

  // 8H proportions ruler over the turnaround row.
  const totalW = titles.length * (VIEW_W + GAP) - GAP;
  const headDivisions = 8;
  const headLabels = [
    "0H — 頭頂",
    "1H — 顎",
    "2H — 胸",
    "3H — みぞおち",
    "4H — 股下",
    "5H — 腿中央",
    "6H — 膝",
    "7H — 脛中央",
    "8H — 足底",
  ];
  for (let i = 0; i <= headDivisions; i++) {
    const ly = turnY + (i * VIEW_H) / headDivisions;
    out.push({
      id: newId(),
      kind: "arrow",
      x: o.x - 24,
      y: ly,
      width: totalW + 48,
      height: 0,
      rotation: 0,
      zOrder: zBase + 50,
      parentId: null,
      stroke: "rgba(92,200,255,0.18)",
      strokeWidth: 1,
      endHead: "none",
    });
    out.push({
      id: newId(),
      kind: "text",
      x: o.x - 100,
      y: ly - 8,
      width: 70,
      height: 18,
      rotation: 0,
      zOrder: zBase + 51,
      parentId: null,
      text: headLabels[i] ?? `${i}H`,
      fontSize: 10,
      color: "rgba(92,200,255,0.7)",
      align: "right",
    });
  }

  // Color callout (right of turnaround). Hex chips render via
  // renderRichText so each line is click-to-copy.
  const calloutX = o.x + totalW + 48;
  const callout = mkSticky(
    calloutX,
    turnY,
    [
      "[色指定]",
      "",
      "肌    #f5d6b8",
      "髪    #2a2a3a",
      "目    #4a6b8a",
      "唇    #b8745c",
      "",
      "服 主  #5b6f8c",
      "服 副  #cdb380",
      "アクセント #8b3a3a",
      "革   #3a2a1f",
      "金属  #c4a560",
      "",
      "光下  #fff8e6",
      "影下  #1a1f2e",
      "",
      "🎯 hex をクリックでコピー",
    ].join("\n"),
    "#fde68a",
    zBase + 100,
    "tall",
    null,
  );
  callout.fontFamily = "mono";
  callout.fontSize = 13;
  callout.width = 240;
  callout.height = VIEW_H;
  out.push(callout);

  // ---------- Section 2 — Expression sheet
  const exprY = turnY + VIEW_H + 90;
  const exprFrame = mkFrame(
    o.x,
    exprY,
    totalW,
    260,
    "😊 表情シート — 8 種の感情で同じキャラがどう見えるか",
    zBase + 200,
    "rgba(253, 224, 71, 0.04)",
  );
  out.push(exprFrame);
  const expressions = [
    { e: "😊", l: "デフォルト" },
    { e: "😄", l: "喜び・笑顔" },
    { e: "😢", l: "悲しみ" },
    { e: "😠", l: "怒り" },
    { e: "😲", l: "驚き" },
    { e: "🥺", l: "懇願" },
    { e: "😏", l: "余裕" },
    { e: "🤔", l: "思考中" },
  ];
  const exprCellW = (totalW - 32) / 8;
  expressions.forEach((ex, i) => {
    const ex0 = o.x + 16 + i * exprCellW;
    out.push({
      id: newId(),
      kind: "rect",
      x: ex0 + 4,
      y: exprY + 50,
      width: exprCellW - 8,
      height: 160,
      rotation: 0,
      zOrder: zBase + 201 + i,
      parentId: exprFrame.id,
      fill: "rgba(255,255,255,0.03)",
      stroke: "rgba(255,255,255,0.15)",
      strokeWidth: 1,
    });
    out.push({
      id: newId(),
      kind: "stamp",
      x: ex0 + (exprCellW - 8) / 2 - 16,
      y: exprY + 215,
      width: 32,
      height: 32,
      rotation: 0,
      zOrder: zBase + 220 + i,
      parentId: exprFrame.id,
      emoji: ex.e,
    });
    out.push({
      id: newId(),
      kind: "text",
      x: ex0,
      y: exprY + 220,
      width: exprCellW,
      height: 16,
      rotation: 0,
      zOrder: zBase + 230 + i,
      parentId: exprFrame.id,
      text: ex.l,
      fontSize: 10,
      color: "rgba(255,255,255,0.55)",
      align: "center",
    });
  });

  // ---------- Section 3 — Hand poses
  const handY = exprY + 260 + 40;
  const handFrame = mkFrame(
    o.x,
    handY,
    totalW * 0.5 - 12,
    240,
    "✋ 手のポーズ — 6 種",
    zBase + 300,
    "rgba(186, 230, 253, 0.04)",
  );
  out.push(handFrame);
  const hands = [
    "握り",
    "開き",
    "ピース",
    "指差し",
    "把持",
    "リラックス",
  ];
  const handW = (totalW * 0.5 - 12 - 32) / 6;
  hands.forEach((label, i) => {
    const hx = o.x + 16 + i * handW;
    out.push({
      id: newId(),
      kind: "rect",
      x: hx + 2,
      y: handY + 50,
      width: handW - 4,
      height: 140,
      rotation: 0,
      zOrder: zBase + 301 + i,
      parentId: handFrame.id,
      fill: "rgba(255,255,255,0.03)",
      stroke: "rgba(255,255,255,0.15)",
      strokeWidth: 1,
    });
    out.push({
      id: newId(),
      kind: "text",
      x: hx,
      y: handY + 195,
      width: handW,
      height: 16,
      rotation: 0,
      zOrder: zBase + 320 + i,
      parentId: handFrame.id,
      text: label,
      fontSize: 10,
      color: "rgba(255,255,255,0.55)",
      align: "center",
    });
  });

  // ---------- Section 4 — Action poses
  const actionFrame = mkFrame(
    o.x + totalW * 0.5 + 12,
    handY,
    totalW * 0.5 - 12,
    240,
    "💥 アクションポーズ — 動きの幅を見せる",
    zBase + 400,
    "rgba(255, 83, 113, 0.04)",
  );
  out.push(actionFrame);
  const actions = [
    "戦闘構え",
    "走る",
    "ジャンプ",
    "決めポーズ",
  ];
  const actW = (totalW * 0.5 - 12 - 32) / 4;
  actions.forEach((label, i) => {
    const ax = o.x + totalW * 0.5 + 12 + 16 + i * actW;
    out.push({
      id: newId(),
      kind: "rect",
      x: ax + 4,
      y: handY + 50,
      width: actW - 8,
      height: 140,
      rotation: 0,
      zOrder: zBase + 401 + i,
      parentId: actionFrame.id,
      fill: "rgba(255,255,255,0.03)",
      stroke: "rgba(255,83,113,0.25)",
      strokeWidth: 1,
    });
    out.push({
      id: newId(),
      kind: "text",
      x: ax,
      y: handY + 195,
      width: actW,
      height: 16,
      rotation: 0,
      zOrder: zBase + 420 + i,
      parentId: actionFrame.id,
      text: label,
      fontSize: 10,
      color: "rgba(255,255,255,0.55)",
      align: "center",
    });
  });

  // ---------- Section 5 — Costume variants
  const costumeY = handY + 240 + 40;
  const costumeFrame = mkFrame(
    o.x,
    costumeY,
    totalW,
    320,
    "👗 衣装バリエーション — シーンと状況の差分",
    zBase + 500,
    "rgba(167, 139, 250, 0.04)",
  );
  out.push(costumeFrame);
  const costumes = [
    {
      label: "デフォルト",
      desc: "本編の通常装。最も使用頻度の高い見た目",
    },
    {
      label: "カジュアル / 私服",
      desc: "戦闘外の日常着。性格が出る",
    },
    {
      label: "フォーマル / 礼装",
      desc: "式典・社交。階級・出自が出る",
    },
    {
      label: "戦闘 / バトル装備",
      desc: "全装備のっけ。実用とシルエットの両立",
    },
  ];
  const costW = (totalW - 80) / 4;
  costumes.forEach((c, i) => {
    const cx = o.x + 20 + i * (costW + 20);
    out.push({
      id: newId(),
      kind: "rect",
      x: cx,
      y: costumeY + 50,
      width: costW,
      height: 200,
      rotation: 0,
      zOrder: zBase + 501 + i * 3,
      parentId: costumeFrame.id,
      fill: "rgba(255,255,255,0.03)",
      stroke: "rgba(167,139,250,0.3)",
      strokeWidth: 1,
    });
    out.push({
      id: newId(),
      kind: "text",
      x: cx,
      y: costumeY + 256,
      width: costW,
      height: 18,
      rotation: 0,
      zOrder: zBase + 502 + i * 3,
      parentId: costumeFrame.id,
      text: c.label,
      fontSize: 12,
      color: "#ededee",
      align: "center",
      bold: true,
    });
    out.push({
      id: newId(),
      kind: "text",
      x: cx + 8,
      y: costumeY + 278,
      width: costW - 16,
      height: 32,
      rotation: 0,
      zOrder: zBase + 503 + i * 3,
      parentId: costumeFrame.id,
      text: c.desc,
      fontSize: 10,
      color: "rgba(255,255,255,0.55)",
      align: "center",
    });
  });

  // ---------- Section 6 — Detail close-ups
  const detailY = costumeY + 320 + 40;
  const detailFrame = mkFrame(
    o.x,
    detailY,
    totalW * 0.65,
    240,
    "🔍 ディテール接写 — 細部の解像",
    zBase + 600,
    "rgba(187, 247, 208, 0.04)",
  );
  out.push(detailFrame);
  const details = [
    "顔・目元",
    "髪のディテール",
    "手・指輪・装飾",
    "武器・装備の質感",
  ];
  const detW = (totalW * 0.65 - 80) / 4;
  details.forEach((label, i) => {
    const dx = o.x + 20 + i * (detW + 20);
    out.push({
      id: newId(),
      kind: "rect",
      x: dx,
      y: detailY + 50,
      width: detW,
      height: 150,
      rotation: 0,
      zOrder: zBase + 601 + i,
      parentId: detailFrame.id,
      fill: "rgba(255,255,255,0.03)",
      stroke: "rgba(187,247,208,0.3)",
      strokeWidth: 1,
    });
    out.push({
      id: newId(),
      kind: "text",
      x: dx,
      y: detailY + 207,
      width: detW,
      height: 16,
      rotation: 0,
      zOrder: zBase + 620 + i,
      parentId: detailFrame.id,
      text: label,
      fontSize: 10,
      color: "rgba(255,255,255,0.55)",
      align: "center",
    });
  });

  // ---------- Section 7 — Scale comparison
  const scaleFrame = mkFrame(
    o.x + totalW * 0.65 + 24,
    detailY,
    totalW * 0.35 - 24,
    240,
    "📏 スケール比較",
    zBase + 700,
    "rgba(253, 224, 71, 0.04)",
  );
  out.push(scaleFrame);
  // Reference figure outline (180cm = 6ft tall)
  const refX = o.x + totalW * 0.65 + 60;
  out.push({
    id: newId(),
    kind: "rect",
    x: refX,
    y: detailY + 50,
    width: 60,
    height: 180,
    rotation: 0,
    zOrder: zBase + 701,
    parentId: scaleFrame.id,
    fill: "rgba(255,255,255,0.04)",
    stroke: "rgba(255,255,255,0.4)",
    strokeWidth: 1,
    text: "標準\n180cm",
    textColor: "rgba(255,255,255,0.55)",
  });
  out.push({
    id: newId(),
    kind: "rect",
    x: refX + 90,
    y: detailY + 70,
    width: 60,
    height: 160,
    rotation: 0,
    zOrder: zBase + 702,
    parentId: scaleFrame.id,
    fill: "rgba(253,224,71,0.1)",
    stroke: "rgba(253,224,71,0.5)",
    strokeWidth: 1,
    text: "本キャラ\n身長は?",
    textColor: "#fde68a",
  });

  // ---------- Section 8 — Production checklist
  const checkY = detailY + 240 + 40;
  const checkFrame = mkFrame(
    o.x,
    checkY,
    totalW,
    180,
    "✅ 制作チェックリスト",
    zBase + 800,
    "rgba(255, 255, 255, 0.02)",
  );
  out.push(checkFrame);
  const checks = [
    "[ ] 4 アングル全て揃った",
    "[ ] 表情 8 種完成",
    "[ ] 衣装 4 種完成",
    "[ ] 色指定 hex 確定",
    "[ ] 比率 8H 守れてる",
    "[ ] 左右対称 (装備の左右割を含む)",
    "[ ] 接写ディテール作成",
    "[ ] アニメ chips に共有",
    "[ ] 関係者承認",
    "[ ] アーカイブ (.diver-board)",
  ];
  const checkColW = (totalW - 80) / 2;
  checks.forEach((text, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    out.push({
      id: newId(),
      kind: "text",
      x: o.x + 24 + col * (checkColW + 32),
      y: checkY + 50 + row * 24,
      width: checkColW,
      height: 22,
      rotation: 0,
      zOrder: zBase + 801 + i,
      parentId: checkFrame.id,
      text,
      fontSize: 13,
      color: "rgba(255,255,255,0.75)",
      align: "left",
    });
  });

  // ---------- Title
  const title: Annotation = {
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 80,
    width: 1000,
    height: 56,
    rotation: 0,
    zOrder: zBase + 900,
    parentId: null,
    text: "Turnaround Model Sheet — [キャラ名]",
    fontSize: 36,
    color: "#ededee",
    align: "left",
    bold: true,
  };
  out.push(title);

  // Subtitle / instructions
  const subtitle: Annotation = {
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 24,
    width: 1000,
    height: 18,
    rotation: 0,
    zOrder: zBase + 901,
    parentId: null,
    text: "アニメ・ゲーム制作標準。各枠に画像をドロップ／hex はクリックでコピー／チェックリストは [x] でチェック",
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    align: "left",
  };
  out.push(subtitle);

  return out;
}

// ============================================================
// Phase-specific board templates — used by characterPipeline
// ============================================================

/**
 * Mood / Atmosphere phase. Pre-builds five labeled reference zones,
 * a worldbuilding sticky cluster, an inspiration list, and an NG zone.
 */
function characterMood(
  o: { x: number; y: number },
  zBase: number,
): Annotation[] {
  const out: Annotation[] = [];
  const ZONE_W = 360;
  const ZONE_H = 360;
  const GAP = 24;

  // Title
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 80,
    width: 1000,
    height: 48,
    rotation: 0,
    zOrder: zBase + 900,
    parentId: null,
    text: "01 — Mood / Atmosphere",
    fontSize: 32,
    color: "#ededee",
    align: "left",
    bold: true,
  });
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 28,
    width: 1000,
    height: 20,
    rotation: 0,
    zOrder: zBase + 901,
    parentId: null,
    text: "序盤・抽象的に。Tatiana Naji 流: ここではリファレンスを敢えて避ける選択肢もアリ",
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    align: "left",
  });

  // Five reference zones in a row
  const zones = [
    { label: "🏰 時代 / 場所", color: "rgba(186, 230, 253, 0.05)", stroke: "rgba(186,230,253,0.3)" },
    { label: "🌅 雰囲気 / トーン", color: "rgba(253, 224, 71, 0.05)", stroke: "rgba(253,224,71,0.3)" },
    { label: "🏛️ 文化的参照", color: "rgba(167, 139, 250, 0.05)", stroke: "rgba(167,139,250,0.3)" },
    { label: "🌧️ 天候 / 季節", color: "rgba(187, 247, 208, 0.05)", stroke: "rgba(187,247,208,0.3)" },
    { label: "💔 感情の核", color: "rgba(252, 165, 165, 0.05)", stroke: "rgba(252,165,165,0.3)" },
  ];
  zones.forEach((z, i) => {
    out.push(
      mkFrame(
        o.x + i * (ZONE_W + GAP),
        o.y,
        ZONE_W,
        ZONE_H,
        z.label,
        zBase + 10 + i,
        z.color,
      ),
    );
  });

  // Worldbuilding stickies row
  const wbY = o.y + ZONE_H + 60;
  const wbFrame = mkFrame(
    o.x,
    wbY,
    (ZONE_W + GAP) * 5 - GAP,
    260,
    "📖 世界観メモ — ここに言葉で書く",
    zBase + 100,
    "rgba(255,255,255,0.02)",
  );
  out.push(wbFrame);
  const wbItems: Array<[string, string]> = [
    ["時代背景", "西暦 / ファンタジー暦 / ポスト終末\n物理法則は現実通りか?"],
    ["技術レベル", "中世 / 蒸気 / 現代 / SF\n本キャラはその中でどの位置?"],
    ["社会構造", "王制 / 共和 / 部族\n本キャラの所属階級・出自"],
    ["気候・地理", "故郷の地理\nそれが体格・服装に与えた影響"],
    ["神話・宗教", "信仰の有無\nシンボルが本キャラに刻まれているか"],
  ];
  wbItems.forEach(([title, body], i) => {
    const sx = o.x + 24 + i * (ZONE_W + GAP - 30);
    const s = mkSticky(
      sx,
      wbY + 50,
      `[${title}]\n\n${body}`,
      DEFAULT_STICKY_COLORS[6],
      zBase + 101 + i,
      "wide",
      wbFrame.id,
    );
    s.fontSize = 12;
    s.width = 280;
    s.height = 180;
    out.push(s);
  });

  // Inspiration sources
  const inspY = wbY + 260 + 40;
  const inspFrame = mkFrame(
    o.x,
    inspY,
    (ZONE_W + GAP) * 3 - GAP,
    220,
    "🎬 インスピレーション源 — 作品名・アーティスト名",
    zBase + 200,
    "rgba(244, 114, 182, 0.04)",
  );
  out.push(inspFrame);
  const inspKinds = [
    "📚 文学 / 漫画\n例:『ベルセルク』『ヴィンランド・サガ』",
    "🎬 映画 / アニメ\n例: ジブリ全般、Arcane、SHADOW…",
    "🎨 アーティスト / 画集\n例: Frazetta, Greg Rutkowski, 寺田克也",
  ];
  inspKinds.forEach((text, i) => {
    const ix = o.x + 24 + i * (ZONE_W + GAP);
    const s = mkSticky(
      ix,
      inspY + 60,
      text,
      DEFAULT_STICKY_COLORS[3],
      zBase + 201 + i,
      "wide",
      inspFrame.id,
    );
    s.fontSize = 12;
    s.width = ZONE_W - 16;
    s.height = 130;
    out.push(s);
  });

  // NG zone
  const ngFrame = mkFrame(
    o.x + (ZONE_W + GAP) * 3,
    inspY,
    (ZONE_W + GAP) * 2 - GAP,
    220,
    "⛔ ムード NG — このキャラに合わない雰囲気",
    zBase + 300,
    "rgba(255, 83, 113, 0.05)",
  );
  out.push(ngFrame);
  const ngItems = [
    "明るすぎる / 楽観的",
    "派手 / 装飾過剰",
    "現代的すぎる",
    "コミカル / キッチュ",
  ];
  ngItems.forEach((text, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    out.push(
      mkSticky(
        o.x + (ZONE_W + GAP) * 3 + 20 + col * 280,
        inspY + 60 + row * 70,
        text,
        DEFAULT_STICKY_COLORS[11],
        zBase + 301 + i,
        "wide",
        ngFrame.id,
      ),
    );
  });

  return out;
}

/**
 * Silhouette exploration phase. 3×3 grid of silhouette test slots,
 * favorite frame, iteration log, and pose vocabulary.
 */
function characterSilhouette(
  o: { x: number; y: number },
  zBase: number,
): Annotation[] {
  const out: Annotation[] = [];
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 80,
    width: 1000,
    height: 48,
    rotation: 0,
    zOrder: zBase + 900,
    parentId: null,
    text: "02 — Silhouette",
    fontSize: 32,
    color: "#ededee",
    align: "left",
    bold: true,
  });
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 28,
    width: 1000,
    height: 20,
    rotation: 0,
    zOrder: zBase + 901,
    parentId: null,
    text: "Pose と posture が key — 黒く塗りつぶしてシルエットだけで読めるかテスト",
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    align: "left",
  });

  // 3×3 silhouette test grid
  const CELL = 200;
  const GAP = 16;
  const gridFrame = mkFrame(
    o.x,
    o.y,
    CELL * 3 + GAP * 2 + 40,
    CELL * 3 + GAP * 2 + 60,
    "🖤 シルエットテスト — 黒で塗って読めるか",
    zBase + 100,
    "rgba(255,255,255,0.02)",
  );
  out.push(gridFrame);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const i = r * 3 + c;
      out.push({
        id: newId(),
        kind: "rect",
        x: o.x + 20 + c * (CELL + GAP),
        y: o.y + 50 + r * (CELL + GAP),
        width: CELL,
        height: CELL,
        rotation: 0,
        zOrder: zBase + 101 + i,
        parentId: gridFrame.id,
        fill: "rgba(0,0,0,0.6)",
        stroke: "rgba(255,255,255,0.15)",
        strokeWidth: 1,
        text: `${i + 1}`,
        textColor: "rgba(255,255,255,0.3)",
      });
    }
  }

  // Favorite frame
  const favX = o.x + CELL * 3 + GAP * 2 + 80;
  const favFrame = mkFrame(
    favX,
    o.y,
    CELL * 1.6,
    CELL * 1.6,
    "⭐ 今のお気に入り",
    zBase + 200,
    "rgba(253, 224, 71, 0.06)",
  );
  out.push(favFrame);

  // Pose vocabulary sticky
  const vocabY = o.y + CELL * 1.6 + 40;
  const vocab = mkSticky(
    favX,
    vocabY,
    [
      "📚 ポーズ語彙",
      "",
      "**S字曲線** — 流麗",
      "**コントラポスト** — 片足重心",
      "**T字** — 中立 / モデルシート用",
      "**前傾** — 攻撃的 / 意思強",
      "**後傾** — 余裕 / 傲慢",
      "**腰据え** — 防御 / どっしり",
      "**ねじれ** — 動的 / バランス",
    ].join("\n"),
    DEFAULT_STICKY_COLORS[6],
    zBase + 300,
    "tall",
    null,
  );
  vocab.fontFamily = "sans";
  vocab.fontSize = 13;
  vocab.width = CELL * 1.6;
  vocab.height = 280;
  out.push(vocab);

  // Iteration log
  const logFrame = mkFrame(
    o.x,
    o.y + CELL * 3 + GAP * 2 + 100,
    CELL * 5,
    180,
    "📝 イテレーション履歴",
    zBase + 400,
    "rgba(255,255,255,0.02)",
  );
  out.push(logFrame);
  const log = mkSticky(
    o.x + 20,
    o.y + CELL * 3 + GAP * 2 + 130,
    [
      "v1 — 標準体型 / 武器なし",
      "v2 — 大剣を背負わせて全体重量感を上げた",
      "v3 — マントを足してシルエットを縦に伸ばした ← 今ここ",
      "v4 — ?",
    ].join("\n\n"),
    DEFAULT_STICKY_COLORS[4],
    zBase + 401,
    "wide",
    logFrame.id,
  );
  log.fontSize = 13;
  log.width = CELL * 5 - 40;
  log.height = 120;
  out.push(log);

  return out;
}

/**
 * Anatomy / structure phase. Head height ruler, body construction,
 * hand/foot detail zones, fabric folds reference.
 */
function characterAnatomy(
  o: { x: number; y: number },
  zBase: number,
): Annotation[] {
  const out: Annotation[] = [];
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 80,
    width: 1000,
    height: 48,
    rotation: 0,
    zOrder: zBase + 900,
    parentId: null,
    text: "03 — Anatomy / Structure",
    fontSize: 32,
    color: "#ededee",
    align: "left",
    bold: true,
  });
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 28,
    width: 1000,
    height: 20,
    rotation: 0,
    zOrder: zBase + 901,
    parentId: null,
    text: "体型・骨格・手足・布のシワ — Pablander 流に色分けで管理",
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    align: "left",
  });

  // Body proportions chart with head heights
  const bodyFrame = mkFrame(
    o.x,
    o.y,
    320,
    640,
    "📐 体型 / 比率 (Head Heights)",
    zBase + 100,
    "rgba(186, 230, 253, 0.04)",
  );
  out.push(bodyFrame);
  const proportions = [
    "8H — リアル・ヒロイック",
    "7H — リアル成人",
    "6H — 軽デフォルメ",
    "5H — ライトコミカル",
    "4H — chibi 手前",
    "3H — chibi",
    "2H — 超 SD",
  ];
  proportions.forEach((text, i) => {
    out.push({
      id: newId(),
      kind: "text",
      x: o.x + 16,
      y: o.y + 60 + i * 24,
      width: 280,
      height: 20,
      rotation: 0,
      zOrder: zBase + 101 + i,
      parentId: bodyFrame.id,
      text,
      fontSize: 13,
      color: "rgba(255,255,255,0.7)",
      align: "left",
    });
  });
  out.push(
    mkSticky(
      o.x + 16,
      o.y + 260,
      "[本キャラ] — 何 H?\n例: 7.5H (やや成人寄り)",
      DEFAULT_STICKY_COLORS[6],
      zBase + 110,
      "wide",
      bodyFrame.id,
    ),
  );
  // Reference image zone
  out.push({
    id: newId(),
    kind: "rect",
    x: o.x + 20,
    y: o.y + 380,
    width: 280,
    height: 240,
    rotation: 0,
    zOrder: zBase + 120,
    parentId: bodyFrame.id,
    fill: "rgba(255,255,255,0.03)",
    stroke: "rgba(186,230,253,0.3)",
    strokeWidth: 1,
    text: "↓ ここに体型参考をドロップ",
    textColor: "rgba(255,255,255,0.4)",
  });

  // Head construction (Loomis)
  const headFrame = mkFrame(
    o.x + 360,
    o.y,
    320,
    400,
    "👤 頭部構築 (Loomis 法)",
    zBase + 200,
    "rgba(253, 224, 71, 0.04)",
  );
  out.push(headFrame);
  out.push(
    mkSticky(
      o.x + 380,
      o.y + 60,
      [
        "[Loomis 構築の覚え書き]",
        "",
        "1. 球体 (頭蓋)",
        "2. 横を切り落とし → 平面化",
        "3. 顎を球の下から 1/3 で配置",
        "4. 眉ライン: 頭高の半分",
        "5. 鼻先: 眉と顎の中間",
        "6. 唇: 鼻と顎の 1/3",
        "7. 耳: 眉〜鼻先の高さ",
      ].join("\n"),
      DEFAULT_STICKY_COLORS[0],
      zBase + 201,
      "tall",
      headFrame.id,
    ),
  );

  // Fabric folds reference
  const foldsFrame = mkFrame(
    o.x + 720,
    o.y,
    320,
    400,
    "🧵 布のシワ参考",
    zBase + 300,
    "rgba(187, 247, 208, 0.04)",
  );
  out.push(foldsFrame);
  out.push(
    mkSticky(
      o.x + 740,
      o.y + 60,
      [
        "[シワの 7 種]",
        "",
        "1. パイプ (Pipe)",
        "2. ジグザグ (Zigzag)",
        "3. らせん (Spiral)",
        "4. 半ロック (Half-lock)",
        "5. ドロップ (Drop)",
        "6. 落下 (Falling)",
        "7. ぶら下がり (Inert)",
      ].join("\n"),
      DEFAULT_STICKY_COLORS[7],
      zBase + 301,
      "tall",
      foldsFrame.id,
    ),
  );

  // Hands & feet
  const handsFrame = mkFrame(
    o.x + 360,
    o.y + 440,
    340,
    200,
    "✋ 手 (構造 + 比率)",
    zBase + 400,
    "rgba(167, 139, 250, 0.04)",
  );
  out.push(handsFrame);
  const feetFrame = mkFrame(
    o.x + 720,
    o.y + 440,
    320,
    200,
    "👣 足 (アーチ + 角度)",
    zBase + 500,
    "rgba(252, 165, 165, 0.04)",
  );
  out.push(feetFrame);

  return out;
}

/**
 * Outfit / props phase. Zone-by-zone outfit checklist, materials,
 * accessories grid, and a per-piece color callout.
 */
function characterOutfit(
  o: { x: number; y: number },
  zBase: number,
): Annotation[] {
  const out: Annotation[] = [];
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 80,
    width: 1000,
    height: 48,
    rotation: 0,
    zOrder: zBase + 900,
    parentId: null,
    text: "04 — Outfit / Props",
    fontSize: 32,
    color: "#ededee",
    align: "left",
    bold: true,
  });
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 28,
    width: 1000,
    height: 20,
    rotation: 0,
    zOrder: zBase + 901,
    parentId: null,
    text: "Pin で Always-on-top にして塗り作業中ずっと見える状態に",
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    align: "left",
  });

  // Zone-by-zone checklist
  const zoneFrame = mkFrame(
    o.x,
    o.y,
    400,
    600,
    "👕 ゾーン別 — 部位ごとに何を着ているか",
    zBase + 100,
    "rgba(186, 230, 253, 0.04)",
  );
  out.push(zoneFrame);
  const zones = [
    ["頭", "兜 / 帽子 / 髪飾り / マスク"],
    ["首", "首輪 / ネックレス / マフラー"],
    ["上半身", "シャツ / インナー / 鎧 / 上着"],
    ["腕", "手袋 / 腕輪 / 指輪 / 籠手"],
    ["腰", "ベルト / サッシュ / ホルスター"],
    ["下半身", "パンツ / スカート / 防具"],
    ["足", "靴 / ブーツ / すね当て / 靴下"],
    ["背中", "マント / リュック / 翼"],
    ["武器・道具", "メイン / サブ / 投擲 / 工具"],
  ];
  zones.forEach(([zone, opts], i) => {
    out.push(
      mkSticky(
        o.x + 16,
        o.y + 60 + i * 60,
        `[${zone}]  ${opts}`,
        DEFAULT_STICKY_COLORS[i % DEFAULT_STICKY_COLORS.length],
        zBase + 101 + i,
        "wide",
        zoneFrame.id,
      ),
    );
  });

  // Materials
  const matFrame = mkFrame(
    o.x + 440,
    o.y,
    320,
    280,
    "🪡 素材 / 質感",
    zBase + 200,
    "rgba(253, 224, 71, 0.04)",
  );
  out.push(matFrame);
  out.push(
    mkSticky(
      o.x + 460,
      o.y + 60,
      [
        "**布** — リネン / 絹 / 革",
        "**金属** — 黒鉄 / 銀 / 真鍮",
        "**木** — オーク / 桜",
        "**毛皮** — 狼 / 熊",
        "**石** — 黒曜石 / ルビー",
        "**特殊** — 魔石 / 機械パーツ",
      ].join("\n\n"),
      DEFAULT_STICKY_COLORS[0],
      zBase + 201,
      "tall",
      matFrame.id,
    ),
  );

  // Wear & tear
  const wearFrame = mkFrame(
    o.x + 440,
    o.y + 320,
    320,
    280,
    "🩹 摩耗 / ダメージ",
    zBase + 300,
    "rgba(252, 165, 165, 0.04)",
  );
  out.push(wearFrame);
  out.push(
    mkSticky(
      o.x + 460,
      o.y + 380,
      [
        "[level 1] 新品同様",
        "[level 2] 軽い汚れ",
        "[level 3] **本キャラ標準** — 使用感",
        "[level 4] 戦闘後 — 血・破れ",
        "[level 5] ボロボロ",
      ].join("\n\n"),
      DEFAULT_STICKY_COLORS[2],
      zBase + 301,
      "tall",
      wearFrame.id,
    ),
  );

  // Per-piece color callouts
  const colorFrame = mkFrame(
    o.x + 800,
    o.y,
    340,
    600,
    "🎨 部位別 色指定",
    zBase + 400,
    "rgba(167, 139, 250, 0.04)",
  );
  out.push(colorFrame);
  out.push(
    mkSticky(
      o.x + 820,
      o.y + 60,
      [
        "[頭]    #2a2a3a (黒髪)",
        "[首]    #c4a560 (金鎖)",
        "[上半身] #5b6f8c (紺布)",
        "[鎧]    #1a1f2e (鋼黒)",
        "[腕]    #3a2a1f (革茶)",
        "[腰]    #8b3a3a (赤帯)",
        "[下半身] #2a2a3a (黒)",
        "[靴]    #3a2a1f (革茶)",
        "[マント] #5b6f8c (紺)",
        "[武器]  #c4a560 (金装飾)",
        "",
        "🎯 hex クリックでコピー",
      ].join("\n"),
      DEFAULT_STICKY_COLORS[0],
      zBase + 401,
      "tall",
      colorFrame.id,
    ),
  );

  return out;
}

/**
 * Color phase. Hero 3-color palette, lighting variants, mood palettes,
 * color theory cheatsheet.
 */
function characterColor(
  o: { x: number; y: number },
  zBase: number,
): Annotation[] {
  const out: Annotation[] = [];
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 80,
    width: 1000,
    height: 48,
    rotation: 0,
    zOrder: zBase + 900,
    parentId: null,
    text: "05 — Color",
    fontSize: 32,
    color: "#ededee",
    align: "left",
    bold: true,
  });
  out.push({
    id: newId(),
    kind: "text",
    x: o.x,
    y: o.y - 28,
    width: 1000,
    height: 20,
    rotation: 0,
    zOrder: zBase + 901,
    parentId: null,
    text: "Tatiana Naji 流: 三色基調 → そこから複雑化。色相を絞ると印象が強くなる",
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    align: "left",
  });

  // Hero 3-color palette (large swatches)
  const heroFrame = mkFrame(
    o.x,
    o.y,
    600,
    260,
    "🎨 ヒーロー 3 色",
    zBase + 100,
    "rgba(255,255,255,0.02)",
  );
  out.push(heroFrame);
  const heroColors = [
    { c: "#5b6f8c", l: "Primary 主色 (60%)" },
    { c: "#cdb380", l: "Secondary 副色 (30%)" },
    { c: "#8b3a3a", l: "Accent 差し色 (10%)" },
  ];
  heroColors.forEach((hc, i) => {
    const sx = o.x + 24 + i * 192;
    out.push({
      id: newId(),
      kind: "rect",
      x: sx,
      y: o.y + 60,
      width: 176,
      height: 140,
      rotation: 0,
      zOrder: zBase + 101 + i,
      parentId: heroFrame.id,
      fill: hc.c,
      stroke: "rgba(255,255,255,0.15)",
      strokeWidth: 1,
    });
    out.push({
      id: newId(),
      kind: "text",
      x: sx,
      y: o.y + 210,
      width: 176,
      height: 20,
      rotation: 0,
      zOrder: zBase + 110 + i,
      parentId: heroFrame.id,
      text: hc.l,
      fontSize: 12,
      color: "rgba(255,255,255,0.65)",
      align: "center",
    });
    out.push({
      id: newId(),
      kind: "text",
      x: sx,
      y: o.y + 232,
      width: 176,
      height: 16,
      rotation: 0,
      zOrder: zBase + 120 + i,
      parentId: heroFrame.id,
      text: hc.c,
      fontSize: 11,
      color: "rgba(255,255,255,0.45)",
      align: "center",
    });
  });

  // Body-part palettes (skin/hair/eyes)
  const bodyPaletteFrame = mkFrame(
    o.x + 640,
    o.y,
    400,
    260,
    "👤 身体部位の色",
    zBase + 200,
    "rgba(253, 224, 71, 0.04)",
  );
  out.push(bodyPaletteFrame);
  const bodyParts = [
    { p: "肌", c: "#f5d6b8" },
    { p: "髪", c: "#2a2a3a" },
    { p: "瞳", c: "#4a6b8a" },
    { p: "唇", c: "#b8745c" },
    { p: "爪", c: "#e8c2a8" },
    { p: "傷跡", c: "#9a5a4a" },
  ];
  bodyParts.forEach((bp, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const sx = o.x + 660 + col * 110;
    const sy = o.y + 70 + row * 90;
    out.push({
      id: newId(),
      kind: "rect",
      x: sx,
      y: sy,
      width: 90,
      height: 60,
      rotation: 0,
      zOrder: zBase + 201 + i,
      parentId: bodyPaletteFrame.id,
      fill: bp.c,
      stroke: "rgba(255,255,255,0.15)",
      strokeWidth: 1,
    });
    out.push({
      id: newId(),
      kind: "text",
      x: sx,
      y: sy + 64,
      width: 90,
      height: 16,
      rotation: 0,
      zOrder: zBase + 220 + i,
      parentId: bodyPaletteFrame.id,
      text: `${bp.p} ${bp.c}`,
      fontSize: 10,
      color: "rgba(255,255,255,0.6)",
      align: "center",
    });
  });

  // Lighting variants
  const lightFrame = mkFrame(
    o.x,
    o.y + 300,
    1040,
    220,
    "💡 ライティング別の見え方",
    zBase + 300,
    "rgba(187, 247, 208, 0.04)",
  );
  out.push(lightFrame);
  const lightings = [
    { name: "🌅 朝日", warm: "#fff8e6", cool: "#a8b8d8" },
    { name: "☀️ 昼", warm: "#ffffff", cool: "#cccccc" },
    { name: "🌇 夕日", warm: "#ffb87a", cool: "#5a3a5a" },
    { name: "🌙 夜", warm: "#3a4a6a", cool: "#0a0a18" },
    { name: "🔥 焚火", warm: "#ff8844", cool: "#3a1a0a" },
  ];
  lightings.forEach((l, i) => {
    const lx = o.x + 24 + i * 200;
    out.push({
      id: newId(),
      kind: "text",
      x: lx,
      y: o.y + 350,
      width: 180,
      height: 18,
      rotation: 0,
      zOrder: zBase + 301 + i,
      parentId: lightFrame.id,
      text: l.name,
      fontSize: 13,
      color: "#ededee",
      align: "left",
      bold: true,
    });
    out.push({
      id: newId(),
      kind: "rect",
      x: lx,
      y: o.y + 374,
      width: 88,
      height: 60,
      rotation: 0,
      zOrder: zBase + 320 + i,
      parentId: lightFrame.id,
      fill: l.warm,
      stroke: "rgba(255,255,255,0.15)",
      strokeWidth: 1,
      text: "光",
      textColor: "rgba(0,0,0,0.5)",
    });
    out.push({
      id: newId(),
      kind: "rect",
      x: lx + 96,
      y: o.y + 374,
      width: 88,
      height: 60,
      rotation: 0,
      zOrder: zBase + 340 + i,
      parentId: lightFrame.id,
      fill: l.cool,
      stroke: "rgba(255,255,255,0.15)",
      strokeWidth: 1,
      text: "影",
      textColor: "rgba(255,255,255,0.7)",
    });
    out.push({
      id: newId(),
      kind: "text",
      x: lx,
      y: o.y + 440,
      width: 184,
      height: 14,
      rotation: 0,
      zOrder: zBase + 360 + i,
      parentId: lightFrame.id,
      text: `${l.warm} / ${l.cool}`,
      fontSize: 9,
      color: "rgba(255,255,255,0.45)",
      align: "left",
    });
  });

  // Color theory cheatsheet
  const theoryFrame = mkFrame(
    o.x,
    o.y + 540,
    1040,
    200,
    "📚 配色理論メモ",
    zBase + 400,
    "rgba(167, 139, 250, 0.04)",
  );
  out.push(theoryFrame);
  out.push(
    mkSticky(
      o.x + 24,
      o.y + 600,
      [
        "**60-30-10** 法則 — 主色 60% / 副色 30% / 差し色 10%",
        "**補色** — 主色の対面 (cool 主 → warm アクセント)",
        "**類似色** — 主色±30° の隣接 (穏やか)",
        "**三角配色** — 120° 等間隔 (バランス良)",
      ].join("\n\n"),
      DEFAULT_STICKY_COLORS[5],
      zBase + 401,
      "wide",
      theoryFrame.id,
    ),
  );
  out.push(
    mkSticky(
      o.x + 540,
      o.y + 600,
      [
        "**彩度を絞る** → 一点だけ強くすると視線が集まる",
        "**価値 (明度) は色相より重要** — 白黒で読めるか確認",
        "**肌の隣の色** が顔の印象を支配する",
        "**金属は環境色を反射** する — ベタ塗り NG",
      ].join("\n\n"),
      DEFAULT_STICKY_COLORS[5],
      zBase + 410,
      "wide",
      theoryFrame.id,
    ),
  );

  return out;
}

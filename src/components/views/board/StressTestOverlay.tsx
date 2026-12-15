import { useEffect, useRef, useState } from "react";
import { X, Play, Square as StopIcon } from "lucide-react";
import { useStore } from "../../../store";
import { api, setItemAlias, clearItemAlias } from "../../../api";
import type { BoardItem, Item } from "../../../types";
import BoardCanvas from "./BoardCanvas";

interface Props {
  /** Closes the overlay. */
  onClose: () => void;
}

const PRESETS = [100, 500, 1000, 5000, 10000, 25000, 50000];

/**
 * Real-board stress test. Renders the actual `<BoardCanvas>` filled with N
 * synthetic placements pointing at real library images. The user pans /
 * zooms the live board with the same gestures they'd use day-to-day; an
 * always-on FPS counter measures the result.
 *
 * Placements are kept in local state and never persisted to the DB — the
 * stress overlay uses a fake boardId outside the real range so the meta
 * hook returns empty annotations and there's no chance of corrupting an
 * existing board.
 */
const STRESS_BOARD_ID = -999_999;

export default function StressTestOverlay({ onClose }: Props) {
  const activeLibraryId = useStore((s) => s.activeLibraryId);
  const [n, setN] = useState(1000);
  const [pool, setPool] = useState<{
    items: Item[];
    avgWidth: number;
    avgHeight: number;
  }>({ items: [], avgWidth: 0, avgHeight: 0 });
  const [poolLoading, setPoolLoading] = useState(false);
  const [running, setRunning] = useState(false);
  // Manual by default — the user wants to drive pan/zoom themselves and
  // see how the board feels. Auto-pilot is opt-in for hands-free FPS
  // measurement.
  const [auto, setAuto] = useState(false);
  const [placements, setPlacements] = useState<BoardItem[]>([]);

  // Pull a deep slice of the active library on open. Sorted by area so
  // high-resolution images come first — this matters because our stress
  // panel happily includes 4K-and-up files and we want to know whether
  // the real BoardCanvas can handle them.
  useEffect(() => {
    let alive = true;
    setPoolLoading(true);
    void (async () => {
      try {
        const all = await api.queryItems({
          libraryId: activeLibraryId,
          kind: "image",
          limit: 5000,
        });
        if (!alive) return;
        const withDim = all
          .filter((it) => (it.width ?? 0) > 0 && (it.height ?? 0) > 0)
          .sort(
            (a, b) =>
              (b.width ?? 0) * (b.height ?? 0) -
              (a.width ?? 0) * (a.height ?? 0),
          );
        const pick = withDim.length > 0 ? withDim : all;
        let sw = 0;
        let sh = 0;
        let cnt = 0;
        for (const it of pick.slice(0, 200)) {
          if (it.width && it.height) {
            sw += it.width;
            sh += it.height;
            cnt++;
          }
        }
        setPool({
          items: pick,
          avgWidth: cnt ? Math.round(sw / cnt) : 0,
          avgHeight: cnt ? Math.round(sh / cnt) : 0,
        });
      } catch (e) {
        console.error("stress: failed to load library pool", e);
      } finally {
        if (alive) setPoolLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [activeLibraryId]);

  // Materialize N synthetic placements when the user hits start.
  // - Items cycled via seeded random so layouts are reproducible.
  // - Real-world board feel: tiles at varying sizes (240–480), random
  //   rotation in ±10°, scattered positions on a wide canvas.
  // - We keep BoardItem ids unique by treating each tile as its own
  //   itemId via modulo of the pool — but BoardItem's primary key is
  //   (board_id, item_id), so duplicates would collapse. Instead we
  //   use FAKE itemIds offset so each tile renders independently. The
  //   real Item record we hand to BoardCanvas points at the actual
  //   library image, just keyed under an alias.
  const buildPlacements = (): {
    placements: BoardItem[];
    itemMap: Item[];
  } => {
    if (pool.items.length === 0) return { placements: [], itemMap: [] };
    const rand = makeRand(n + 99991);
    const cols = Math.ceil(Math.sqrt(n));
    const STRIDE = 320;
    const placements: BoardItem[] = [];
    const itemMap: Item[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < n; i++) {
      const realItem = pool.items[Math.floor(rand() * pool.items.length)];
      // Alias: re-use realItem.id offset by tile index so each tile is
      // its own placement. We surface a synthetic Item record under that
      // aliased id so BoardCanvas can resolve it — BoardCanvas builds
      // an itemMap from the items array.
      const aliasId = realItem.id * 100000 + i;
      const c = i % cols;
      const r = Math.floor(i / cols);
      const sz = 240 + Math.round(rand() * 240);
      const ratio =
        realItem.height && realItem.width
          ? realItem.height / realItem.width
          : 1;
      const w = sz;
      const h = Math.round(sz * ratio);
      placements.push({
        boardId: STRESS_BOARD_ID,
        itemId: aliasId,
        x: c * STRIDE + (rand() - 0.5) * 60,
        y: r * STRIDE + (rand() - 0.5) * 60,
        width: w,
        height: h,
        rotation: (rand() - 0.5) * 18,
        zOrder: i,
      });
      // Synthetic Item that mirrors the real one but under the aliased id.
      // BoardCanvas only needs id / kind / width / height + filePath
      // (resolved via fileSrcForItem which does a Tauri command) — but
      // we override fileSrc resolution by patching the global cache,
      // since fileSrcForItem hits the real itemId only.
      // Simpler: keep the real id and accept duplicates. BoardItem PK
      // is (boardId, itemId) so one boardId+oneItemId = one placement.
      // Cap N to pool.items.length when in this mode? No — the user
      // wants to see thousands of tiles. Use the alias approach but
      // keep the real id mapping for asset resolution.
      if (!seen.has(aliasId)) {
        seen.add(aliasId);
        itemMap.push({ ...realItem, id: aliasId, _aliasOf: realItem.id } as Item & { _aliasOf: number });
      }
    }
    return { placements, itemMap };
  };

  const start = () => {
    if (running) return;
    if (pool.items.length === 0) return;
    const built = buildPlacements();
    setPlacements(built.placements);
    setRunning(true);
    setItemAlias(
      Object.fromEntries(
        built.itemMap.map((it) => [
          it.id,
          (it as Item & { _aliasOf: number })._aliasOf,
        ]),
      ),
    );
    // Also publish the alias items into the global store so BoardCanvas
    // (which reads items from useStore) can find them. We restore on
    // stop.
    const prev = useStore.getState().items;
    useStore.setState({
      items: [...prev, ...built.itemMap],
      boardItems: built.placements,
    });
    prevItemsRef.current = prev;
  };

  const prevItemsRef = useRef<Item[] | null>(null);

  const stop = () => {
    setRunning(false);
    setPlacements([]);
    clearItemAlias();
    if (prevItemsRef.current) {
      useStore.setState({ items: prevItemsRef.current });
      prevItemsRef.current = null;
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-black/85 backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-black/60 px-4 py-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-white/55">
          実ボード ストレステスト
        </span>
        <div className="flex items-center gap-1">
          {PRESETS.map((p) => (
            <button
              key={p}
              onClick={() => setN(p)}
              disabled={running}
              className={`rounded-md border px-2 py-0.5 text-[11px] tabular-nums transition ${
                n === p
                  ? "border-[var(--accent)] bg-[var(--accent)]/20 text-white"
                  : "border-white/10 text-white/70 hover:bg-white/10"
              }`}
            >
              {p.toLocaleString()}
            </button>
          ))}
        </div>
        {running ? (
          <button
            onClick={stop}
            className="ml-2 inline-flex items-center gap-1 rounded-md bg-[var(--danger)] px-2.5 py-1 text-[11px] font-medium text-white"
          >
            <StopIcon size={11} />
            停止
          </button>
        ) : (
          <button
            onClick={start}
            disabled={poolLoading || pool.items.length === 0}
            className="ml-2 inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50"
          >
            <Play size={11} />
            {poolLoading ? "ライブラリ読込中…" : "計測開始"}
          </button>
        )}
        <span className="font-mono text-[10px] text-white/55">
          {poolLoading
            ? "—"
            : pool.items.length === 0
            ? "ライブラリに画像なし"
            : `pool: ${pool.items.length.toLocaleString()} 枚 · 平均 ${pool.avgWidth}×${pool.avgHeight}`}
        </span>
        <label className="inline-flex items-center gap-1 text-[10px] text-white/65">
          <input
            type="checkbox"
            checked={auto}
            disabled={running}
            onChange={(e) => setAuto(e.target.checked)}
            className="accent-[var(--accent)]"
          />
          自動操縦 (ゆっくり pan + ズーム)
        </label>
        <span className="ml-auto text-[10px] text-white/45">
          {auto
            ? "自動: 約 14s 周期で 0.5×〜1.8× を行き来"
            : "手動: 普段通り pan/zoom してください"}
        </span>
        <button
          onClick={onClose}
          className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
          title="閉じる"
        >
          <X size={14} />
        </button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        {running ? (
          <>
            <BoardCanvas
              boardId={STRESS_BOARD_ID}
              items={
                prevItemsRef.current
                  ? // Only the alias items — drop the real boards' items
                    // so BoardCanvas isn't asked to render thousands of
                    // unrelated rows.
                    useStore
                      .getState()
                      .items.filter((it) => it.id >= 100000)
                  : []
              }
              placements={placements}
              onPlacementsChange={setPlacements}
              onRemoveSelected={() => {
                /* no-op — stress mode never persists */
              }}
              autoPilot={auto}
            />
            <FpsCounter />
          </>
        ) : (
          <div className="grid h-full place-items-center text-[12px] text-white/55">
            <div className="text-center">
              <div className="mb-2 font-mono">
                {n.toLocaleString()} 枚の合成プレースメントを実 BoardCanvas
                に投入し、live で FPS を計測します。
              </div>
              <div className="text-[10.5px] text-white/40">
                ・ pool の画像をランダム割当
                <br />
                ・ サイズ 240–480px、回転 ±10°、位置にジッタ
                <br />
                ・ 計測中は普段通り pan / zoom してください
                <br />
                ・ 停止すると合成データは破棄、保存はされません
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FpsCounter() {
  const [fps, setFps] = useState(0);
  const [low, setLow] = useState(60);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const ring: number[] = new Array(60).fill(16.67);
    let idx = 0;
    let lastEmit = last;
    let runMin = Infinity;
    const loop = (now: number) => {
      const dt = now - last;
      last = now;
      ring[idx % ring.length] = dt;
      idx++;
      if (now - lastEmit >= 100) {
        lastEmit = now;
        const samples = ring.slice(0, Math.min(idx, ring.length));
        const avg =
          samples.reduce((s, x) => s + x, 0) / Math.max(1, samples.length);
        const f = 1000 / Math.max(0.0001, avg);
        setFps(f);
        if (f < runMin) {
          runMin = f;
          setLow(f);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const color =
    fps >= 58
      ? "text-[var(--accent)]"
      : fps >= 30
      ? "text-yellow-400"
      : "text-[var(--danger)]";
  return (
    <div className="pointer-events-none absolute right-3 top-3 z-[210] flex flex-col gap-0.5 rounded-md border border-white/15 bg-black/75 px-3 py-1.5 font-mono shadow-2xl backdrop-blur">
      <div className="flex items-baseline gap-1.5">
        <span className="text-[8px] uppercase tracking-widest text-white/40">
          live
        </span>
        <span className={`text-[18px] font-semibold tabular-nums ${color}`}>
          {fps.toFixed(1)}
        </span>
        <span className="text-[9px] text-white/40">fps</span>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="text-[8px] uppercase tracking-widest text-white/40">
          min
        </span>
        <span
          className={`text-[11px] tabular-nums ${
            low < 30 ? "text-[var(--danger)]" : "text-white/65"
          }`}
        >
          {low === Infinity ? "—" : low.toFixed(1)}
        </span>
      </div>
    </div>
  );
}

function makeRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

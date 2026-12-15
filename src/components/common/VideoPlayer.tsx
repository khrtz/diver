import { useCallback, useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Repeat,
  ChevronsLeft,
  ChevronsRight,
  Minimize2,
} from "lucide-react";
import { cn } from "../../lib/utils";

const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
const FRAME_STEP = 1 / 30; // assume 30fps; close enough for scrubbing
const VOLUME_KEY = "imagebox.video.volume";
const MUTED_KEY = "imagebox.video.muted";
const LOOP_KEY = "imagebox.video.loop";

function loadFloat(key: string, fallback: number) {
  const v = parseFloat(localStorage.getItem(key) ?? "");
  return Number.isFinite(v) ? v : fallback;
}
function loadBool(key: string, fallback: boolean) {
  const v = localStorage.getItem(key);
  return v == null ? fallback : v === "true";
}

interface Props {
  src: string;
  /** Stable per-item key — used to reset state when switching to a new video. */
  itemKey: number | string;
  autoPlay?: boolean;
  className?: string;
  /** When true, fills the parent and lets the video set its own aspect. */
  fill?: boolean;
}

export default function VideoPlayer({
  src,
  itemKey,
  autoPlay = true,
  className,
  fill = false,
}: Props) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState(() => loadFloat(VOLUME_KEY, 1));
  const [muted, setMuted] = useState(() => loadBool(MUTED_KEY, false));
  const [loop, setLoop] = useState(() => loadBool(LOOP_KEY, false));
  const [rate, setRate] = useState(1);
  const [hover, setHover] = useState(false);
  const [scrubPreview, setScrubPreview] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  /** Intrinsic aspect of the loaded video, used to constrain the frame box so
   * controls track the actual video edges (matters for portrait videos). */
  const [aspect, setAspect] = useState<number | null>(null);
  // Wheel-zoom + drag-pan, mirroring the image preview UX.
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const panStart = useRef<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );
  const dragMoved = useRef(false);
  const hideTimer = useRef<number | null>(null);

  // Reset state when the video changes.
  useEffect(() => {
    setTime(0);
    setDuration(0);
    setPlaying(false);
    setRate(1);
    setAspect(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [itemKey]);

  // Persist volume / mute / loop.
  useEffect(() => {
    localStorage.setItem(VOLUME_KEY, String(volume));
  }, [volume]);
  useEffect(() => {
    localStorage.setItem(MUTED_KEY, String(muted));
  }, [muted]);
  useEffect(() => {
    localStorage.setItem(LOOP_KEY, String(loop));
  }, [loop]);

  // Apply settings to the element.
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    v.loop = loop;
    v.playbackRate = rate;
  }, [volume, muted, loop, rate]);

  // Auto-hide controls during playback.
  const showControls = useCallback(() => {
    setHover(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setHover(false), 2200);
  }, []);

  // Sync to fullscreen state.
  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Keyboard shortcuts when video container is focused / hovered.
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      // Only respond when our wrapper is active or in fullscreen.
      const wrap = wrapRef.current;
      if (!wrap) return;
      const inside = wrap.contains(target ?? wrap) || document.fullscreenElement === wrap;
      if (!inside) return;
      if (e.key === " " || e.key === "k" || e.key === "K") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" || e.key === "j" || e.key === "J") {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - (e.shiftKey ? 10 : 5));
      } else if (e.key === "ArrowRight" || e.key === "l" || e.key === "L") {
        e.preventDefault();
        v.currentTime = Math.min(v.duration || 0, v.currentTime + (e.shiftKey ? 10 : 5));
      } else if (e.key === ",") {
        e.preventDefault();
        v.pause();
        v.currentTime = Math.max(0, v.currentTime - FRAME_STEP);
      } else if (e.key === ".") {
        e.preventDefault();
        v.pause();
        v.currentTime = Math.min(v.duration || 0, v.currentTime + FRAME_STEP);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        setMuted((m) => !m);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setVolume((vol) => Math.min(1, vol + 0.05));
        setMuted(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setVolume((vol) => Math.max(0, vol - 0.05));
      } else if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        const pct = Number(e.key) / 10;
        v.currentTime = (v.duration || 0) * pct;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePlay = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const toggleFullscreen = async () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (document.fullscreenElement === wrap) await document.exitFullscreen();
    else await wrap.requestFullscreen().catch(() => {});
  };

  const seekTo = (pct: number) => {
    const v = ref.current;
    if (!v || !duration) return;
    v.currentTime = Math.max(0, Math.min(duration, duration * pct));
  };

  // Constrain an inner frame to the video's intrinsic aspect so the controls
  // overlay sits flush with the visible video edges instead of stretching
  // across letterbox bars (matters for portrait videos in a wide container).
  // - fill: width 100% drives sizing; max-height clamps + aspect-ratio reshapes
  //   to keep the box exactly the video's aspect (no auto/auto so flex
  //   children don't collapse to 0).
  // - non-fill (DetailPanel embed): same width 100% pattern, no max-height.
  // Falls back to 16/9 before the metadata load fires so the box has a height.
  const frameStyle: React.CSSProperties = fill
    ? {
        aspectRatio: `${aspect ?? 16 / 9}`,
        width: "100%",
        height: "100%",
        maxWidth: "100%",
        maxHeight: "100%",
      }
    : {
        width: "100%",
        aspectRatio: `${aspect ?? 16 / 9}`,
      };

  return (
    <div
      ref={wrapRef}
      tabIndex={-1}
      data-video-player
      onMouseMove={showControls}
      onMouseEnter={() => {
        // Take focus so keyboard shortcuts route here while the cursor is on
        // the video. Restored on mouseleave so app-level keys resume.
        wrapRef.current?.focus({ preventScroll: true });
        showControls();
      }}
      onMouseLeave={() => {
        setHover(false);
        // Don't blur if the user explicitly clicked something inside (focus is
        // already inside the wrapper); only release ambient hover-focus.
        const ae = document.activeElement;
        if (ae === wrapRef.current) wrapRef.current?.blur();
      }}
      className={cn(
        "group/vp bg-black outline-none",
        fill ? "flex h-full w-full items-center justify-center" : "block",
        fullscreen && "h-screen w-screen",
        className,
      )}
    >
      {/* Aspect-constrained frame: video + overlays live inside this so the
       * controls track the visible video edges, not the surrounding letterbox. */}
      <div
        className="relative overflow-hidden"
        style={frameStyle}
        onWheel={(e) => {
          // Wheel zoom matches the image preview UX. Anchored to mouse cursor.
          if (!fill) return;
          e.preventDefault();
          const factor = -e.deltaY > 0 ? 1.12 : 1 / 1.12;
          setZoom((z) => Math.max(1, Math.min(8, z * factor)));
          if (zoom * factor <= 1) setPan({ x: 0, y: 0 });
        }}
      >
      <video
        ref={ref}
        src={src}
        autoPlay={autoPlay}
        playsInline
        onMouseDown={(e) => {
          if (zoom > 1 && fill) {
            // Begin pan; suppress click→play so dragging doesn't toggle.
            setPanning(true);
            panStart.current = {
              x: e.clientX,
              y: e.clientY,
              px: pan.x,
              py: pan.y,
            };
            dragMoved.current = false;
          }
        }}
        onMouseMove={(e) => {
          if (!panning || !panStart.current) return;
          const dx = e.clientX - panStart.current.x;
          const dy = e.clientY - panStart.current.y;
          if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved.current = true;
          setPan({
            x: panStart.current.px + dx,
            y: panStart.current.py + dy,
          });
        }}
        onMouseUp={() => {
          setPanning(false);
          panStart.current = null;
        }}
        onMouseLeave={() => {
          setPanning(false);
          panStart.current = null;
        }}
        onClick={() => {
          if (dragMoved.current) {
            dragMoved.current = false;
            return;
          }
          togglePlay();
        }}
        onDoubleClick={toggleFullscreen}
        onPlay={() => {
          setPlaying(true);
          showControls();
        }}
        onPause={() => {
          setPlaying(false);
          showControls();
        }}
        onLoadedMetadata={(e) => {
          const v = e.target as HTMLVideoElement;
          setDuration(v.duration);
          if (v.videoWidth > 0 && v.videoHeight > 0) {
            setAspect(v.videoWidth / v.videoHeight);
          }
        }}
        onTimeUpdate={(e) => setTime((e.target as HTMLVideoElement).currentTime)}
        onRateChange={(e) => setRate((e.target as HTMLVideoElement).playbackRate)}
        className={cn(
          "block h-full w-full object-contain",
          zoom > 1 ? (panning ? "cursor-grabbing" : "cursor-grab") : "cursor-pointer",
        )}
        style={
          zoom === 1 && pan.x === 0 && pan.y === 0
            ? undefined
            : {
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "center center",
                transition: panning ? "none" : "transform 0.12s ease-out",
              }
        }
      />

      {/* Big play button overlay when paused */}
      {!playing && (
        <button
          onClick={togglePlay}
          aria-label="play"
          className="absolute inset-0 grid place-items-center bg-black/0 transition hover:bg-black/20"
        >
          <span className="grid size-16 place-items-center rounded-full bg-black/55 text-white shadow-2xl backdrop-blur-md">
            <Play size={26} className="translate-x-[2px]" />
          </span>
        </button>
      )}

      {/* Controls overlay */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2 pt-6 transition-opacity",
          hover || !playing ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        {/* Scrubber */}
        <Scrubber
          time={time}
          duration={duration}
          onSeek={seekTo}
          onPreview={setScrubPreview}
        />

        <div className="flex items-center gap-2 text-white/90">
          <button
            onClick={togglePlay}
            className="rounded p-1 hover:bg-white/10"
            aria-label={playing ? "pause" : "play"}
            title={playing ? "Pause (Space)" : "Play (Space)"}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button
            onClick={() => {
              const v = ref.current;
              if (!v) return;
              v.currentTime = Math.max(0, v.currentTime - 5);
            }}
            className="rounded p-1 hover:bg-white/10"
            title="− 5s (J)"
          >
            <ChevronsLeft size={15} />
          </button>
          <button
            onClick={() => {
              const v = ref.current;
              if (!v) return;
              v.currentTime = Math.min(v.duration || 0, v.currentTime + 5);
            }}
            className="rounded p-1 hover:bg-white/10"
            title="+ 5s (L)"
          >
            <ChevronsRight size={15} />
          </button>

          <span className="ml-1 font-mono text-[11px] tabular-nums text-white/80">
            {formatTime(scrubPreview ?? time)} / {formatTime(duration)}
          </span>

          {fill && zoom > 1 && (
            <button
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="ml-1 inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-[2px] text-[10.5px] tabular-nums text-white hover:bg-white/15"
              title="リセット"
            >
              <Minimize2 size={10} />
              {Math.round(zoom * 100)}%
            </button>
          )}

          <div className="ml-auto flex items-center gap-1.5">
            {/* Volume */}
            <div className="group/v relative flex items-center">
              <button
                onClick={() => setMuted((m) => !m)}
                className="rounded p-1 hover:bg-white/10"
                title="Mute (M)"
              >
                {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
              <div className="ml-0.5 hidden w-16 items-center group-hover/v:flex">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    setVolume(parseFloat(e.target.value));
                    if (muted && parseFloat(e.target.value) > 0) setMuted(false);
                  }}
                  className="h-1 w-full accent-[var(--accent)]"
                />
              </div>
            </div>

            {/* Speed */}
            <div className="relative">
              <select
                value={rate}
                onChange={(e) => setRate(parseFloat(e.target.value))}
                className="cursor-pointer rounded bg-white/10 px-1.5 py-[2px] text-[10.5px] tabular-nums text-white hover:bg-white/15 focus:outline-none"
                title="Playback speed"
              >
                {PLAYBACK_RATES.map((r) => (
                  <option key={r} value={r} className="bg-zinc-900">
                    {r}×
                  </option>
                ))}
              </select>
            </div>

            {/* Loop */}
            <button
              onClick={() => setLoop((l) => !l)}
              className={cn(
                "rounded p-1 hover:bg-white/10",
                loop && "text-[var(--accent)]",
              )}
              title="Loop"
            >
              <Repeat size={14} />
            </button>

            {/* Fullscreen */}
            <button
              onClick={toggleFullscreen}
              className="rounded p-1 hover:bg-white/10"
              title="Fullscreen (F)"
            >
              {fullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
            </button>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

function Scrubber({
  time,
  duration,
  onSeek,
  onPreview,
}: {
  time: number;
  duration: number;
  onSeek: (pct: number) => void;
  onPreview: (t: number | null) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const pctFromEvent = (e: PointerEvent | React.PointerEvent) => {
    const el = ref.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = (e as PointerEvent).clientX - rect.left;
    return Math.max(0, Math.min(1, x / rect.width));
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const p = pctFromEvent(e);
      onSeek(p);
      onPreview(p * duration);
    };
    const onUp = () => {
      setDragging(false);
      onPreview(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragging, duration, onSeek, onPreview]);

  const progress = duration > 0 ? time / duration : 0;

  return (
    <div
      ref={ref}
      className="group relative h-3 cursor-pointer"
      onPointerDown={(e) => {
        setDragging(true);
        const p = pctFromEvent(e);
        onSeek(p);
        onPreview(p * duration);
      }}
      onPointerMove={(e) => {
        if (dragging) return;
        const p = pctFromEvent(e);
        onPreview(p * duration);
      }}
      onPointerLeave={() => {
        if (!dragging) onPreview(null);
      }}
    >
      <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-white/20" />
      <div
        className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[var(--accent)]"
        style={{ width: `${progress * 100}%` }}
      />
      <div
        className="absolute top-1/2 size-3 -translate-y-1/2 rounded-full bg-white shadow opacity-0 transition group-hover:opacity-100"
        style={{ left: `calc(${progress * 100}% - 6px)`, opacity: dragging ? 1 : undefined }}
      />
    </div>
  );
}

function formatTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const total = Math.floor(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

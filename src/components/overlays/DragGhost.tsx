import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Layers } from "lucide-react";
import { useStore } from "../../store";

/**
 * Floating count badge that follows the cursor while the user is dragging
 * a multi-selection. Listens to native dragstart/dragend events at the
 * document level and pulls the current selection size from the store.
 */
export default function DragGhost() {
  const selectedIds = useStore((s) => s.selectedIds);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const onStart = () => setActive(true);
    const onEnd = () => {
      setActive(false);
      setPos(null);
    };
    const onMove = (e: DragEvent) => {
      if (!active) return;
      setPos({ x: e.clientX, y: e.clientY });
    };
    document.addEventListener("dragstart", onStart);
    document.addEventListener("dragend", onEnd);
    document.addEventListener("drop", onEnd);
    document.addEventListener("dragover", onMove);
    return () => {
      document.removeEventListener("dragstart", onStart);
      document.removeEventListener("dragend", onEnd);
      document.removeEventListener("drop", onEnd);
      document.removeEventListener("dragover", onMove);
    };
  }, [active]);

  const visible = active && pos && selectedIds.size > 0;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.6, opacity: 0 }}
          transition={{ type: "spring", stiffness: 400, damping: 28 }}
          className="pointer-events-none fixed z-[60] -translate-x-1/2 -translate-y-1/2"
          style={{ left: pos.x + 18, top: pos.y + 18 }}
        >
          <div className="accent-glow inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white">
            <Layers size={11} />
            {selectedIds.size}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

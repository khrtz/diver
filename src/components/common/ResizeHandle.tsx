import { useEffect, useRef } from "react";

interface Props {
  /** Which edge of the parent the handle sits on. */
  edge: "left" | "right";
  /** Called continuously as the user drags. dx is in CSS pixels. */
  onResize: (dx: number) => void;
  /** Called once when drag begins. */
  onStart?: () => void;
  /** Called once when drag ends. */
  onEnd?: () => void;
}

/** Thin draggable strip used to resize the parent. The parent owns the width
 *  state; the handle is purely a gesture source. */
export default function ResizeHandle({ edge, onResize, onStart, onEnd }: Props) {
  const startX = useRef(0);
  const dragging = useRef(false);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      onResize(e.clientX - startX.current);
      startX.current = e.clientX;
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      onEnd?.();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [onResize, onEnd]);

  return (
    <div
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragging.current = true;
        startX.current = e.clientX;
        document.body.style.cursor = "ew-resize";
        document.body.style.userSelect = "none";
        onStart?.();
      }}
      className={
        "absolute top-0 z-10 h-full w-1.5 cursor-ew-resize transition-colors hover:bg-[var(--accent)]/40 active:bg-[var(--accent)]/60 " +
        (edge === "left" ? "-left-[3px]" : "-right-[3px]")
      }
    />
  );
}

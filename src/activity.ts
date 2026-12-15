import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { create } from "zustand";

export interface LogLine {
  ts: number;
  level: "info" | "warn" | "error";
  message: string;
}

export interface Session {
  id: string;
  label: string;
  status: "running" | "done" | "error";
  current: number;
  total: number | null;
  added: number;
  deduped: number;
  failed: number;
  startedAt: number;
  endedAt: number | null;
  logs: LogLine[];
  error: string | null;
}

interface ActivityStore {
  sessions: Record<string, Session>;
  order: string[];
  bound: boolean;

  bind: () => Promise<void>;
  start: (id: string, label: string) => void;
  remove: (id: string) => void;
  clearFinished: () => void;
}

const MAX_LOGS_PER_SESSION = 200;

export const useActivity = create<ActivityStore>((set, get) => ({
  sessions: {},
  order: [],
  bound: false,

  bind: async () => {
    if (get().bound) return;
    set({ bound: true });

    const unlistens: UnlistenFn[] = [];

    unlistens.push(
      await listen<{ sessionId: string; level: string; message: string }>(
        "import:log",
        (e) => {
          const { sessionId, level, message } = e.payload;
          set((s) => {
            const sess = s.sessions[sessionId];
            if (!sess) return {};
            const logs = [
              ...sess.logs,
              { ts: Date.now(), level: level as LogLine["level"], message },
            ].slice(-MAX_LOGS_PER_SESSION);
            return { sessions: { ...s.sessions, [sessionId]: { ...sess, logs } } };
          });
        },
      ),
    );

    unlistens.push(
      await listen<{ sessionId: string; current: number; total: number | null }>(
        "import:progress",
        (e) => {
          const { sessionId, current, total } = e.payload;
          set((s) => {
            const sess = s.sessions[sessionId];
            if (!sess) return {};
            return {
              sessions: {
                ...s.sessions,
                [sessionId]: {
                  ...sess,
                  current,
                  total: total ?? sess.total,
                },
              },
            };
          });
        },
      ),
    );

    unlistens.push(
      await listen<{
        sessionId: string;
        status: "start" | "done" | "error";
        added: number;
        deduped: number;
        failed: number;
        message: string | null;
      }>("import:session", (e) => {
        const { sessionId, status, added, deduped, failed, message } = e.payload;
        set((s) => {
          const sess = s.sessions[sessionId];
          if (!sess) return {};
          if (status === "start") {
            return {
              sessions: {
                ...s.sessions,
                [sessionId]: { ...sess, status: "running", label: message ?? sess.label },
              },
            };
          }
          if (status === "done") {
            return {
              sessions: {
                ...s.sessions,
                [sessionId]: {
                  ...sess,
                  status: "done",
                  added,
                  deduped,
                  failed,
                  endedAt: Date.now(),
                },
              },
            };
          }
          return {
            sessions: {
              ...s.sessions,
              [sessionId]: {
                ...sess,
                status: "error",
                added,
                deduped,
                failed,
                error: message,
                endedAt: Date.now(),
              },
            },
          };
        });
      }),
    );

    // Cleanup not strictly needed — bind once for session lifetime.
    void unlistens;
  },

  start: (id, label) => {
    set((s) => ({
      sessions: {
        ...s.sessions,
        [id]: {
          id,
          label,
          status: "running",
          current: 0,
          total: null,
          added: 0,
          deduped: 0,
          failed: 0,
          startedAt: Date.now(),
          endedAt: null,
          logs: [],
          error: null,
        },
      },
      order: [id, ...s.order.filter((x) => x !== id)],
    }));
  },

  remove: (id) =>
    set((s) => {
      const ns = { ...s.sessions };
      delete ns[id];
      return { sessions: ns, order: s.order.filter((x) => x !== id) };
    }),

  clearFinished: () =>
    set((s) => {
      const ns: Record<string, Session> = {};
      const order: string[] = [];
      for (const id of s.order) {
        const sess = s.sessions[id];
        if (sess && sess.status === "running") {
          ns[id] = sess;
          order.push(id);
        }
      }
      return { sessions: ns, order };
    }),
}));

export function newSessionId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function runImport<T>(
  label: string,
  fn: (sessionId: string) => Promise<T>,
): Promise<T> {
  const id = newSessionId();
  useActivity.getState().start(id, label);
  try {
    return await fn(id);
  } catch (e) {
    // Reporter on the Rust side will have already emitted error.
    // If invocation itself failed before any event, mark as error here.
    const sess = useActivity.getState().sessions[id];
    if (sess && sess.status === "running") {
      useActivity.setState((s) => ({
        sessions: {
          ...s.sessions,
          [id]: {
            ...sess,
            status: "error",
            error: String((e as any)?.message ?? e),
            endedAt: Date.now(),
          },
        },
      }));
    }
    throw e;
  }
}

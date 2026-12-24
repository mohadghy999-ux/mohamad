"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Mic, MicOff, OctagonAlert, RefreshCw, Send, Settings, Zap } from "lucide-react";

type ActionItem =
  | { type: "click"; x: number; y: number; button: "left" | "right" | "double" }
  | { type: "move"; x: number; y: number }
  | { type: "draw_strokes"; strokes: Array<Array<[number, number]>> }
  | { type: "type_text"; text: string }
  | { type: "press_key"; key: string }
  | { type: "wait"; ms: number }
  | { type: "done"; summary: string };

interface LogLine {
  id: number;
  time: string;
  text: string;
  kind: "info" | "action" | "error" | "done";
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DEFAULT_BRIDGE_URL = "ws://localhost:8765";

export default function FloatingHudPage() {
  const [command, setCommand] = useState("");
  const [turbo, setTurbo] = useState(true);
  const [maxLoops, setMaxLoops] = useState(8);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [running, setRunning] = useState(false);
  const [listening, setListening] = useState(false);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const stopRef = useRef(false);
  const pendingCaptureRef = useRef<((img: string) => void) | null>(null);
  const pendingExecRef = useRef<(() => void) | null>(null);
  const logIdRef = useRef(1);

  const addLog = useCallback((text: string, kind: LogLine["kind"] = "info") => {
    const time = new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setLogs((prev) => [{ id: logIdRef.current++, time, text, kind }, ...prev].slice(0, 14));
  }, []);

  const connectBridge = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    try {
      const ws = new WebSocket(DEFAULT_BRIDGE_URL);
      ws.onopen = () => {
        setConnected(true);
        addLog("تم الاتصال بجسر ويندوز بنجاح (ws://localhost:8765).", "info");
      };
      ws.onclose = () => {
        setConnected(false);
        pendingCaptureRef.current = null;
        pendingExecRef.current = null;
      };
      ws.onerror = () => setConnected(false);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.event === "screenshot" && pendingCaptureRef.current) {
            const cb = pendingCaptureRef.current;
            pendingCaptureRef.current = null;
            cb(msg.image);
          } else if (msg.event === "executed" && pendingExecRef.current) {
            const cb = pendingExecRef.current;
            pendingExecRef.current = null;
            cb();
          } else if (msg.event === "emergency_stop") {
            stopRef.current = true;
            setRunning(false);
            addLog("تم تفعيل الإيقاف الطارئ من ويندوز (F12).", "error");
          } else if (msg.event === "status" && msg.message) {
            addLog("جسر ويندوز جاهز للتنفيذ الفوري (F12 للإيقاف).", "action");
          } else if (msg.event === "error" && msg.message) {
            addLog(`خطأ من الجسر: ${String(msg.message)}`, "error");
          }
        } catch {
          // تجاهل الرسائل غير الصالحة
        }
      };
      wsRef.current = ws;
    } catch {
      setConnected(false);
    }
  }, [addLog]);

  useEffect(() => {
    connectBridge();
    setIsInstalled(window.matchMedia("(display-mode: standalone)").matches);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    });
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      wsRef.current?.close();
    };
  }, [connectBridge]);

  const stopAll = useCallback(
    (source: string) => {
      stopRef.current = true;
      setRunning(false);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ cmd: "stop" }));
      }
      addLog(`تم إيقاف كل العمليات فوراً (${source}).`, "error");
    },
    [addLog],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F12" || e.key === "Escape") {
        e.preventDefault();
        stopAll(e.key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stopAll]);

  function requestScreenshot(): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        reject(new Error("جسر ويندوز غير متصل. شغّل start_bridge.bat على جهازك أولاً."));
        return;
      }
      const timer = setTimeout(() => {
        pendingCaptureRef.current = null;
        reject(new Error("انتهت مهلة التقاط الشاشة."));
      }, 8000);
      pendingCaptureRef.current = (img) => {
        clearTimeout(timer);
        resolve(img);
      };
      wsRef.current.send(JSON.stringify({ cmd: "capture" }));
    });
  }

  function sendActions(actions: ActionItem[]): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        reject(new Error("جسر ويندوز غير متصل."));
        return;
      }
      const timer = setTimeout(() => {
        pendingExecRef.current = null;
        resolve();
      }, 18000);
      pendingExecRef.current = () => {
        clearTimeout(timer);
        resolve();
      };
      wsRef.current.send(JSON.stringify({ cmd: "execute", actions }));
    });
  }

  async function runAutonomousLoop() {
    const goal = command.trim();
    if (!goal || running) return;
    if (!connected) {
      addLog("شغّل ملف start_bridge.bat على ويندوز أولاً.", "error");
      return;
    }

    stopRef.current = false;
    setRunning(true);
    const history: string[] = [];
    addLog(`بدأ تنفيذ الأمر: «${goal}»`, "info");

    try {
      for (let step = 1; step <= maxLoops; step++) {
        if (stopRef.current) break;
        const screenshot = await requestScreenshot();
        if (stopRef.current) break;

        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command: goal, screenshot, history, language: "ar-EG", turbo }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "فشل طلب الذكاء الاصطناعي");

        const statusText = String(data.status_text || "");
        const actions: ActionItem[] = Array.isArray(data.actions) ? data.actions : [];
        if (statusText) addLog(statusText, "action");

        const done = actions.find((a) => a.type === "done") as Extract<ActionItem, { type: "done" }> | undefined;
        const execList = actions.filter((a) => a.type !== "done");

        if (execList.length > 0 && !stopRef.current) {
          await sendActions(execList);
          history.push(`خطوة ${step}: ${statusText} (${execList.map((a) => a.type).join(", ")})`);
        }
        if (done) {
          addLog(done.summary, "done");
          break;
        }
        if (execList.length === 0) break;
        await new Promise((r) => setTimeout(r, turbo ? 120 : 400));
      }
    } catch (err) {
      addLog(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setRunning(false);
    }
  }

  function toggleVoice() {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      addLog("التعرف الصوتي يحتاج متصفح كروم أو إيدج.", "error");
      return;
    }
    const rec = new Rec();
    rec.lang = "ar-EG";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e) => {
      const text = e.results?.[0]?.[0]?.transcript || "";
      if (text) setCommand(text);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }

  return (
    <main dir="rtl" className="flex min-h-screen flex-col items-center justify-center p-4">
      <div className="w-full max-w-[540px] rounded-2xl border border-slate-700/70 bg-[#0B1120]/85 p-4 shadow-2xl shadow-black/50 backdrop-blur-xl">
        {/* شريط حالة الاتصال */}
        <div className="mb-3 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                connected
                  ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                  : "bg-red-400"
              }`}
            />
            <span className="truncate text-[11px] text-slate-300">
              {connected ? "الجسر: متصل (ws://localhost:8765)" : "الجسر: غير متصل"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={connectBridge}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className="h-3 w-3" />
              إعادة اتصال
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className={`rounded-md border p-1.5 transition-colors ${
                settingsOpen ? "border-blue-500 bg-blue-600/20 text-white" : "border-slate-700 text-slate-300 hover:bg-slate-800"
              }`}
              aria-label="الإعدادات"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
            {!isInstalled && installPrompt && (
              <button
                type="button"
                onClick={() => installPrompt.prompt()}
                className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 whitespace-nowrap"
              >
                <Download className="h-3 w-3" />
                تثبيت
              </button>
            )}
          </div>
        </div>

        {/* الإعدادات السريعة */}
        {settingsOpen && (
          <div className="mb-3 space-y-2.5 rounded-xl border border-slate-800 bg-[#070B14]/95 p-3 text-xs text-slate-300">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                الوضع الفائق السرعة (تنفيذ دفعة واحدة)
              </span>
              <input
                type="checkbox"
                checked={turbo}
                onChange={(e) => setTurbo(e.target.checked)}
                className="h-4 w-4 accent-blue-600"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>أقصى عدد خطوات للأمر</span>
              <input
                type="number"
                min={1}
                max={20}
                value={maxLoops}
                onChange={(e) => setMaxLoops(Math.max(1, Math.min(20, Number(e.target.value) || 8)))}
                className="w-16 rounded-md border border-slate-700 bg-[#0B1120] px-2 py-1 text-center font-mono text-white"
              />
            </div>
            <p className="border-t border-slate-800 pt-2 text-[11px] text-slate-400">
              يقرأ الخادم مفتاح Gemini تلقائياً من متغير البيئة{" "}
              <span className="font-mono text-slate-200">GEMINI_API_KEY</span>.
            </p>
          </div>
        )}

        {/* حقل الأوامر */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runAutonomousLoop();
          }}
          className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-[#070B14]/90 p-1.5 focus-within:border-blue-500"
        >
          <button
            type="button"
            onClick={toggleVoice}
            className={`rounded-lg p-2.5 transition-colors ${
              listening ? "bg-violet-600 text-white" : "text-slate-300 hover:bg-slate-800"
            }`}
            aria-label="تحدث بالمايكروفون"
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <input
            type="text"
            dir="rtl"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="قول لـ نوفا يعمل إيه (مثال: ارسم قطة في الرسام)..."
            className="flex-1 bg-transparent px-1 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />

          {running ? (
            <button
              type="button"
              onClick={() => stopAll("زر الإيقاف")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500 whitespace-nowrap"
            >
              <OctagonAlert className="h-4 w-4" />
              إيقاف
            </button>
          ) : (
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              نفّذ
            </button>
          )}
        </form>

        {/* سجل التنفيذ */}
        {logs.length > 0 && (
          <div className="mt-3 max-h-44 space-y-1.5 overflow-y-auto border-t border-slate-800/80 pt-3 text-xs">
            {logs.map((line) => (
              <div key={line.id} className="flex items-start gap-2">
                <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">{line.time}</span>
                <span
                  className={
                    line.kind === "error"
                      ? "text-red-300"
                      : line.kind === "done"
                        ? "text-emerald-300"
                        : line.kind === "action"
                          ? "text-blue-200"
                          : "text-slate-300"
                  }
                >
                  {line.text}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between text-[10px] text-slate-500">
          <span>نوفا الذكي · {turbo ? "الوضع السريع" : "خطوة بخطوة"}</span>
          <span>اضغط F12 أو Esc للإيقاف الفوري</span>
        </div>
      </div>
    </main>
  );
}

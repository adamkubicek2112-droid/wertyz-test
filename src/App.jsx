import React, { useEffect, useMemo, useRef, useState } from "react";

// --- Types ---
type Stop = { id: string; name: string; x: number; y: number };
type Route = { id: string; name: string; color: string; stops: Stop[] };

type Config = { routes: Route[] };

// --- Demo data (you can replace via JSON import in the UI) ---
const demo: Config = {
  routes: [
    {
      id: "R1",
      name: "Linka 1 — Sever ↔ Jih",
      color: "#2563eb",
      stops: [
        { id: "S1", name: "Severní nádraží", x: 60, y: 60 },
        { id: "S2", name: "Polní", x: 180, y: 80 },
        { id: "S3", name: "Radnice", x: 320, y: 120 },
        { id: "S4", name: "Most přes Labe", x: 460, y: 200 },
        { id: "S5", name: "Jižní", x: 640, y: 340 }
      ]
    },
    {
      id: "R2",
      name: "Linka 2 — Západ ↔ Východ",
      color: "#16a34a",
      stops: [
        { id: "T1", name: "Západní sídliště", x: 120, y: 380 },
        { id: "T2", name: "Park", x: 240, y: 300 },
        { id: "T3", name: "Radnice", x: 320, y: 120 },
        { id: "T4", name: "Nábřeží", x: 520, y: 120 },
        { id: "T5", name: "Východní brána", x: 700, y: 80 }
      ]
    }
  ]
};

// --- Helpers ---
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

function polylineLength(points: { x: number; y: number }[]) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += dist(points[i - 1], points[i]);
  return d;
}

function interpolateAlong(points: { x: number; y: number }[], t: number) {
  // t in [0,1] along the full polyline
  const L = polylineLength(points);
  let target = t * L;
  for (let i = 1; i < points.length; i++) {
    const seg = dist(points[i - 1], points[i]);
    if (target <= seg) {
      const r = target / seg;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * r,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * r,
        segIndex: i - 1,
        segT: r
      };
    }
    target -= seg;
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y, segIndex: points.length - 2, segT: 1 };
}

function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "cs-CZ";
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

// --- Main component ---
export default function App() {
  const [config, setConfig] = useState<Config>(demo);
  const [routeId, setRouteId] = useState(config.routes[0]?.id ?? "");
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(50); // px per second along polyline
  const [t, setT] = useState(0); // position 0..1 along route
  const [announce, setAnnounce] = useState(true);
  const lastStopIdRef = useRef<string | null>(null);

  const route = useMemo(
    () => config.routes.find(r => r.id === routeId) ?? config.routes[0],
    [config, routeId]
  );

  // reset when route changes
  useEffect(() => {
    setT(0);
    lastStopIdRef.current = null;
  }, [routeId]);

  // Animation loop
  useEffect(() => {
    if (!running || !route) return;
    let raf = 0;
    let last = performance.now();
    const pts = route.stops.map(s => ({ x: s.x, y: s.y }));
    const length = polylineLength(pts);
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const delta = (speed * dt) / length; // convert px/s to t
      setT(prev => {
        let nt = prev + delta;
        if (nt >= 1) nt = 1;
        return nt;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [running, route, speed]);

  // Determine next/this stop & trigger announcements
  const info = useMemo(() => {
    if (!route) return null;
    const pts = route.stops.map(s => ({ x: s.x, y: s.y }));
    const p = interpolateAlong(pts, t);
    // Find nearest segment end (next stop)
    const segEndIndex = Math.min(route.stops.length - 1, (p.segIndex ?? 0) + 1);
    const currentStopIndex = p.segT < 0.1 ? p.segIndex : undefined;
    const nextStop = route.stops[segEndIndex];
    const currentStop =
      currentStopIndex !== undefined && currentStopIndex >= 0
        ? route.stops[currentStopIndex]
        : null;
    return { p, nextStop, currentStop };
  }, [route, t]);

  useEffect(() => {
    if (!announce || !route || !info) return;
    const { nextStop, currentStop } = info;

    // Arrival announcement near a stop
    if (currentStop && lastStopIdRef.current !== currentStop.id) {
      lastStopIdRef.current = currentStop.id;
      speak(`Zastávka ${currentStop.name}.`);
    }

    // "Next stop" announcement when entering a new segment
    if (nextStop && lastStopIdRef.current !== nextStop.id && info.p.segT < 0.15) {
      // Only speak next-stop once per segment
      speak(`Příští zastávka ${nextStop.name}.`);
    }
  }, [announce, info, route]);

  // JSON import/export
  const [jsonText, setJsonText] = useState("");
  const tryImport = () => {
    try {
      const parsed = JSON.parse(jsonText) as Config;
      if (!parsed.routes?.length) throw new Error("No routes");
      setConfig(parsed);
      setRouteId(parsed.routes[0].id);
      setT(0);
    } catch (e: any) {
      alert("Neplatné JSON: " + e.message);
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sim_routes.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  // UI
  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-900 p-6">
      <div className="max-w-6xl mx-auto grid gap-6">
        <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-3">
          <h1 className="text-2xl md:text-3xl font-bold">WERTYZ‑like Sim · Web UI</h1>
          <div className="flex flex-wrap gap-2 items-center">
            <select
              className="border rounded-xl px-3 py-2 bg-white"
              value={route?.id}
              onChange={(e) => setRouteId(e.target.value)}
            >
              {config.routes.map(r => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <button
              className={`px-4 py-2 rounded-xl shadow ${running ? "bg-red-600 text-white" : "bg-emerald-600 text-white"}`}
              onClick={() => setRunning(v => !v)}
            >
              {running ? "Pauza" : "Start"}
            </button>
            <button
              className="px-4 py-2 rounded-xl shadow bg-slate-800 text-white"
              onClick={() => { setT(0); lastStopIdRef.current = null; }}
            >
              Reset
            </button>
            <label className="flex items-center gap-2 text-sm ml-2">
              <input type="checkbox" checked={announce} onChange={e=> setAnnounce(e.target.checked)} />
              Hlášení (TTS)
            </label>
          </div>
        </header>

        <div className="grid md:grid-cols-3 gap-6">
          {/* Map pane */}
          <div className="md:col-span-2 bg-white rounded-2xl shadow p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm">Rychlost: {speed} px/s</div>
              <input type="range" min={10} max={200} value={speed} onChange={(e)=> setSpeed(parseInt(e.target.value))} />
            </div>
            <div className="relative w-full h-[520px] rounded-xl border overflow-hidden">
              {/* Grid background */}
              <svg viewBox="0 0 800 500" className="w-full h-full">
                <defs>
                  <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
                    <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e2e8f0" strokeWidth="1"/>
                  </pattern>
                </defs>
                <rect width="800" height="500" fill="url(#grid)" />

                {config.routes.map((r, idx) => (
                  <g key={r.id} opacity={r.id === route?.id ? 1 : 0.25}>
                    {/* Polyline */}
                    <polyline
                      fill="none"
                      stroke={r.color}
                      strokeWidth={r.id === route?.id ? 6 : 4}
                      points={r.stops.map(s => `${s.x},${s.y}`).join(" ")}
                    />
                    {/* Stops */}
                    {r.stops.map((s, i) => (
                      <g key={s.id}>
                        <circle cx={s.x} cy={s.y} r={8} fill="#fff" stroke={r.color} strokeWidth={3} />
                        {r.id === route?.id && (
                          <text x={s.x + 12} y={s.y - 12} fontSize={12} fill="#0f172a">{s.name}</text>
                        )}
                      </g>
                    ))}
                  </g>
                ))}

                {/* Vehicle */}
                {route && (() => {
                  const pts = route.stops.map(s => ({ x: s.x, y: s.y }));
                  const p = interpolateAlong(pts, t);
                  return (
                    <g>
                      <circle cx={p.x} cy={p.y} r={10} fill="#111827" />
                      <circle cx={p.x} cy={p.y} r={6} fill="#ffffff" />
                    </g>
                  );
                })()}
              </svg>
            </div>
            <div className="mt-3 text-sm text-slate-600 flex items-center gap-3">
              <div>Postup trasy:</div>
              <input type="range" min={0} max={1000} value={Math.round(t*1000)} onChange={(e)=> setT(parseInt(e.target.value)/1000)} className="flex-1" />
              <div>{Math.round(t*100)}%</div>
            </div>
          </div>

          {/* Info / next stops */}
          <div className="bg-white rounded-2xl shadow p-4 space-y-3">
            <h2 className="font-semibold text-lg">Informace o jízdě</h2>
            {route && info && (
              <div className="text-sm space-y-2">
                <div><span className="text-slate-500">Linka:</span> {route.name}</div>
                <div><span className="text-slate-500">Pozice:</span> seg. {(info.p.segIndex ?? 0) + 1} / {route.stops.length - 1}</div>
                <div className="p-2 bg-slate-50 rounded-lg border">
                  <div className="text-xs uppercase tracking-wide text-slate-500">Příští zastávka</div>
                  <div className="text-base">{info.nextStop?.name ?? "—"}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded-lg border">
                  <div className="text-xs uppercase tracking-wide text-slate-500">Aktuální</div>
                  <div className="text-base">{info.currentStop?.name ?? "(mezi zastávkami)"}</div>
                </div>
              </div>
            )}

            <div className="pt-2">
              <h3 className="font-medium mb-1">Zastávky linky</h3>
              <ol className="text-sm list-decimal list-inside space-y-1">
                {route?.stops.map(s => (
                  <li key={s.id}>{s.name}</li>
                ))}
              </ol>
            </div>

            <div className="pt-2">
              <h3 className="font-medium mb-1">Import / Export JSON</h3>
              <textarea
                className="w-full h-28 border rounded-xl p-2 text-sm font-mono"
                placeholder="Sem vlož JSON s trasami… { routes: [...] }"
                value={jsonText}
                onChange={e => setJsonText(e.target.value)}
              />
              <div className="flex gap-2 mt-2">
                <button className="px-3 py-2 rounded-xl bg-slate-900 text-white" onClick={tryImport}>Načíst JSON</button>
                <button className="px-3 py-2 rounded-xl bg-slate-200" onClick={exportJson}>Stáhnout JSON</button>
              </div>
            </div>
          </div>
        </div>

        <footer className="text-xs text-slate-500 mt-4">
          Tip: zapni „Hlášení (TTS)“ a sleduj, jak simulátor automaticky ohlašuje příští zastávku.
        </footer>
      </div>
    </div>
  );
}
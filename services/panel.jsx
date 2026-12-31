import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
function Dashboard() {
  const [stats, set] = useState(null);
  useEffect(() => {
    async function refresh() {
      try {
        const r = await fetch("/stats");
        if (!r.ok) throw Error();
        set(await r.json());
      } catch {
        set(null);
      }
    }
    refresh();
    const id = setInterval(refresh, 1000);
    return () => clearInterval(id);
  }, []);
  if (!stats) return <p>Connecting to the analytics service…</p>;
  const entries = Object.entries(stats.classes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  return (
    <>
      <article>
        <b>● Kafka · All sessions</b>
        <span>{stats.frames} frames processed</span>
        <span>{stats.hits} exact cache hits</span>
      </article>
      <article>
        {entries.length
          ? entries.map(([name, count]) => (
              <div style={{ flex: 1, minWidth: 90 }} key={name}>
                {name} · {count}
                <div style={{ marginTop: 8, background: "#34474c" }}>
                  <div
                    style={{
                      background: "#7cf6cc",
                      height: 5,
                      width: (100 * count) / entries[0][1] + "%",
                    }}
                  />
                </div>
              </div>
            ))
          : "Open a video to see class totals."}
      </article>
    </>
  );
}
createRoot(document.querySelector("#panel")).render(<Dashboard />);

function PhoneIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <path d="M10 18.5h4" />
    </svg>
  );
}
function Phones() {
  const box = React.useRef(null);
  const [state, setState] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [fallback, setFallback] = useState(false);
  const request = React.useRef(0);
  async function load(action = "status") {
    const index = ++request.current;
    const passive = action === "status";
    if (!passive) {
      setBusy(true);
      setNotice("");
      setFallback(false);
    }
    try {
      const response = await fetch("/phone/" + action, {
        method: passive ? "GET" : "POST",
        headers: { "X-Flow-Host": "1" },
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (index === request.current) setState(data);
    } catch {
      if (index === request.current)
        setState({
          error: "Cannot reach Flow. Open http://localhost:8090 on the laptop.",
        });
    } finally {
      if (!passive) setBusy(false);
    }
  }
  useEffect(() => {
    if (!busy) load();
    const id = setInterval(
      () => {
        if (!busy && !document.hidden) load();
      },
      box.current?.open ? 1200 : 4500,
    );
    return () => clearInterval(id);
  }, [busy, state.status]);
  const starting = state.status === "starting";
  const active = state.status === "active";
  const paired = state.paired || 0;
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(state.link);
      setNotice("Copied. Send only to your device.");
    } catch {
      setFallback(true);
    }
  }
  return (
    <>
      <button
        className="invite"
        onClick={() => {
          box.current.showModal();
          load();
        }}
      >
        <PhoneIcon />
        {active
          ? "Mobile access · " + paired + " paired"
          : starting
            ? "Connecting…"
            : "Connect phone"}
      </button>
      <dialog ref={box} aria-labelledby="connect-title">
        <header>
          <h2 id="connect-title">
            {state.link
              ? "Scan to pair"
              : paired
                ? "Mobile access"
                : "Connect phone"}
          </h2>
          <button
            aria-label="Close"
            className="close"
            onClick={() => box.current.close()}
          >
            ×
          </button>
        </header>
        {state.error && (
          <p role="alert" style={{ color: "#ffadac" }}>
            {state.error}
          </p>
        )}
        {starting ? (
          <p>Connecting to Cloudflare… This can take up to a minute.</p>
        ) : !active ? (
          <>
            <p>
              Scan a QR code with your phone. Your rear camera supplies the
              video and this laptop detects objects. Keep Docker running and the
              laptop awake.
            </p>
            <div className="state">
              <PhoneIcon />
              {state.privateProxy
                ? "Private HTTPS proxy"
                : "Temporary HTTPS link via Cloudflare"}
            </div>
            <p>
              {state.privateProxy
                ? "Camera frames travel through your configured proxy."
                : "Cloudflare relays camera frames and terminates HTTPS. Use only with footage you can share. The dashboard stays local."}{" "}
              Pairing links work once for five minutes. Access lasts up to eight
              hours.
            </p>
          </>
        ) : (
          <>
            {state.link && (
              <>
                <img
                  src={state.qr}
                  alt="Scan with your phone camera to connect"
                />
                <div className="qrtime">
                  One use · Valid for{" "}
                  {Math.max(1, Math.ceil((state.expires - Date.now()) / 60000))}{" "}
                  min
                </div>
                <p>
                  Open the link in Chrome or Safari, tap <b>Start camera</b> and
                  allow camera access.
                </p>
                {fallback && (
                  <input
                    readOnly
                    value={state.link}
                    onClick={(e) => e.target.select()}
                    aria-label="Pairing link"
                  />
                )}
                {notice && <p role="status">{notice}</p>}
              </>
            )}
            {paired > 0 && (
              <>
                <div className="state">
                  <PhoneIcon />
                  {paired} device{paired === 1 ? "" : "s"} paired
                </div>
                <p>
                  Detections update the totals below. Closing this window keeps
                  sharing active.
                </p>
              </>
            )}
          </>
        )}
        <div className="actions">
          {state.link && (
            <button className="file" onClick={copyLink}>
              Copy link
            </button>
          )}
          {!starting && paired < 8 && (
            <button
              className={state.link ? "" : "file"}
              disabled={busy}
              onClick={() => load("start")}
            >
              {state.link
                ? "Replace QR"
                : paired
                  ? "Pair another"
                  : "Create QR"}
            </button>
          )}
          {(starting || active) && (
            <button
              disabled={busy}
              className="revoke"
              onClick={() => load("stop")}
            >
              {starting ? "Cancel" : "Stop sharing"}
            </button>
          )}
        </div>
        <details>
          <summary>Use a USB camera or Android cable</summary>
          <p>
            Open{" "}
            <a href="/scan" target="_blank" rel="noreferrer">
              Scanner view
            </a>{" "}
            on this laptop to select a connected webcam. For Android over USB,
            follow MOBILE.md. Neither requires a tunnel.
          </p>
        </details>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("phones")).render(<Phones />);

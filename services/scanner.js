"use strict";
const $ = (id) => document.getElementById(id);
const video = $("preview"),
  photo = $("photoView"),
  overlay = $("overlay");
const local = location.pathname === "/scan";
let paired = false,
  active = null,
  lastFrame = null,
  lastMode = "environment",
  cameraName = "",
  photoFile = null;
const colors = ["#73ffd3", "#ffd776", "#8ed5ff", "#f6b8ec"];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const set = (id, text) => {
  $(id).textContent = text;
};
function error(text = "") {
  $("error").hidden = !text;
  set("error", text);
}
function controls() {
  $("toggle").disabled = !paired;
  $("file").disabled = !paired;
  $("flip").disabled = !paired || (!!active && active.type !== "camera");
  $("toggle").classList.toggle("stop", !!active);
  set(
    "action",
    active
      ? active.type === "photo"
        ? "Close photo"
        : "Stop"
      : "Start camera",
  );
  $("toggle").querySelector("svg").style.display = active ? "none" : "";
  $("leave").hidden = local || !paired;
}
function prompt(title, hint) {
  set("headline", title);
  set("hint", hint);
}
function release(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}
function stop() {
  const run = active;
  active = null;
  if (run) {
    run.controller.abort();
    if (run.url) URL.revokeObjectURL(run.url);
  }
  release(video.srcObject);
  video.srcObject = null;
  video.pause();
  video.removeAttribute("src");
  video.load();
  photo.removeAttribute("src");
  $("viewport").hidden = $("live").hidden = true;
  $("idle").hidden = false;
  set("fps", "");
  photoFile = null;
  lastFrame = null;
  overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
  $("snapshot").disabled = true;
  for (const id of ["round", "ms", "count"]) set(id, "—");
  set("results", "");
  const p = document.createElement("p");
  p.textContent = "Detected objects will appear here.";
  $("results").append(p);
  prompt(
    "Ready to scan",
    "Point your camera at an object or choose a photo or video.",
  );
  controls();
}
function disconnected(reason) {
  paired = false;
  stop();
  $("paired").classList.remove("on");
  set("paired", "Offline");
  prompt("Pair your device", reason);
}
async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  const abort = () => controller.abort();
  const signal = options.signal;
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort);
  try {
    return await fetch(path, {
      ...options,
      signal: controller.signal,
      cache: "no-store",
      credentials: "same-origin",
    });
  } finally {
    signal?.removeEventListener("abort", abort);
    clearTimeout(timeout);
  }
}
async function pair() {
  controls();
  const key = new URLSearchParams(location.hash.slice(1)).get("join");
  if (location.hash) history.replaceState(null, "", location.pathname);
  if (!local) {
    try {
      if (key) {
        const joined = await request("/pair", {
          method: "POST",
          headers: { "X-Flow-Invite": key },
        });
        if (!joined.ok)
          return disconnected(
            "This QR code has expired or was used. Create a fresh code on your laptop.",
          );
      }
      if ((await request("/session")).status !== 204)
        return disconnected(
          "Open Connect phone on your laptop and scan a new QR code.",
        );
    } catch {
      return disconnected(
        "Cannot reach your laptop. Check the connection and scan a fresh QR code.",
      );
    }
  }
  paired = true;
  $("paired").classList.add("on");
  set("paired", local ? "Local" : "Paired");
  set(
    "privacy",
    local
      ? "Frames go to this laptop. Audio stays off."
      : "Images travel through the HTTPS relay to the host laptop. Audio stays off. Stop before you leave the scanner.",
  );
  stop();
}
async function listCameras() {
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
    (device) => device.kind === "videoinput" && device.deviceId,
  );
  const selected = $("lens").value;
  const list = $("lens");
  list.length = 2;
  inputs.forEach((d, n) =>
    list.add(new Option(d.label || "Camera " + (n + 1), d.deviceId)),
  );
  if ([...list.options].some((opt) => opt.value === selected))
    list.value = selected;
}
async function start(file) {
  if (!paired) return;
  stop();
  error();
  const type = !file
    ? "camera"
    : file.type.startsWith("image/")
      ? "photo"
      : "video";
  const run = { type, controller: new AbortController() };
  active = run;
  controls();
  prompt(
    type === "camera" ? "Opening camera…" : "Loading…",
    type === "camera"
      ? "Allow camera access when prompted."
      : "Preparing this file.",
  );
  try {
    photo.hidden = type !== "photo";
    video.hidden = type === "photo";
    if (file) {
      run.url = URL.createObjectURL(file);
      if (type === "photo") {
        photoFile = file;
        photo.src = run.url;
        await photo.decode();
      } else video.src = run.url;
      set("source", type === "photo" ? "Photo" : "Video");
    } else {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
        throw Error(
          "Open the HTTPS link directly in Safari or Chrome. You can also choose a photo.",
        );
      const lens = $("lens").value;
      const facing = lens === "environment" || lens === "user";
      const constraints = facing
        ? { facingMode: { ideal: lens } }
        : { deviceId: { exact: lens } };
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...constraints,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      if (active !== run) {
        release(stream);
        return;
      }
      video.srcObject = stream;
      const track = stream.getVideoTracks()[0];
      track.addEventListener("ended", () => {
        if (active === run) {
          stop();
          error(
            "Camera disconnected. Select another input or tap Start camera.",
          );
        }
      });
      cameraName = track.getSettings().facingMode;
      lastMode = cameraName || (facing ? lens : "environment");
      set(
        "source",
        cameraName === "environment"
          ? "Rear camera"
          : cameraName === "user"
            ? "Front camera"
            : "Camera",
      );
      listCameras().catch(() => {});
    }
    if (active !== run) return;
    $("idle").hidden = true;
    $("viewport").hidden = $("live").hidden = false;
    if (type !== "photo") {
      video.muted = true;
      await video.play();
    }
    if (active !== run) return;
    await analyze(run);
  } catch (e) {
    if (active !== run) return;
    stop();
    error(
      {
        NotAllowedError:
          "Allow camera permission in browser settings. Open this page in Chrome or Safari, then try again.",
        NotFoundError:
          "Camera unavailable. Connect a camera or choose a photo.",
        NotReadableError: "Close other apps using the camera, then try again.",
        OverconstrainedError:
          "Camera unavailable. Select a different input in Scan settings.",
        NotSupportedError:
          "This media format is unsupported. Try a JPEG or MP4.",
        EncodingError: "Unable to open this photo. Try a JPEG.",
      }[e.name] ||
        e.message ||
        "Could not start scanning.",
    );
  }
}
async function analyze(run) {
  const image = run.type === "photo";
  const source = image ? photo : video;
  const frame = document.createElement("canvas");
  const ctx = frame.getContext("2d");
  let previous = 0,
    failures = 0;
  while (active === run) {
    const started = performance.now();
    const w = image ? photo.naturalWidth : video.videoWidth,
      h = image ? photo.naturalHeight : video.videoHeight;
    if (!w || !h) {
      await sleep(80);
      continue;
    }
    const saver = $("saver").checked;
    const ratio = Math.min(
      1,
      (saver ? 512 : Math.max(720, Number($("size").value))) / Math.max(w, h),
    );
    const width = Math.max(1, Math.round(w * ratio)),
      height = Math.max(1, Math.round(h * ratio));
    if (frame.width !== width || frame.height !== height) {
      frame.width = width;
      frame.height = height;
    }
    ctx.drawImage(source, 0, 0, width, height);
    const blob = await new Promise((resolve) =>
      frame.toBlob(resolve, "image/jpeg", saver ? 0.57 : 0.75),
    );
    if (active !== run) return;
    if (!blob) throw Error("Could not read this camera frame.");
    const query = new URLSearchParams({
      model: $("model").value,
      size: $("size").value,
      threshold: $("threshold").value / 100,
    });
    let results;
    try {
      const response = await request("/detect?" + query, {
        method: "POST",
        body: blob,
        signal: run.controller.signal,
      });
      if (active !== run) return;
      if ([401, 403].includes(response.status))
        return disconnected(
          "Session ended. Request a new QR code on the laptop.",
        );
      if (!response.ok) throw Error();
      results = await response.json();
    } catch {
      if (active !== run) return;
      if (++failures > 2)
        throw Error(
          "Laptop unreachable. Check Docker and your network, then try again.",
        );
      error("Reconnecting to the laptop…");
      await sleep(700 * failures);
      continue;
    }
    if (active !== run) return;
    failures = 0;
    error();
    const now = performance.now();
    if (!image && previous)
      set("fps", (1000 / (now - previous)).toFixed(1) + " fps");
    previous = now;
    set("round", Math.round(now - started) + " ms");
    set("ms", results.hit ? "Cache" : Math.round(results.ms) + " ms");
    const all = results.objects.sort((a, b) => b.score - a.score);
    render(frame, all);
    if (image) return;
    if (video.ended) {
      set("source", "Finished");
      set("fps", "");
      set("action", "Close video");
      return;
    }
    await sleep(
      Math.max(0, (saver ? 500 : 125) - (performance.now() - started)),
    );
  }
}
function render(frame, objects) {
  const { width: w, height: h } = frame;
  // Keep the exact analyzed pixels for Save image, even as the preview keeps moving.
  lastFrame ||= document.createElement("canvas");
  if (overlay.width !== w || overlay.height !== h) {
    overlay.width = w;
    overlay.height = h;
  }
  lastFrame.width = w;
  lastFrame.height = h;
  const saved = lastFrame.getContext("2d");
  saved.drawImage(frame, 0, 0);
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, w, h);
  const font = Math.max(13, Math.round(Math.min(w, h) * 0.036));
  ctx.font = "bold " + font + "px system-ui";
  ctx.lineWidth = Math.max(2, font / 6);
  set("count", objects.length);
  $("results").replaceChildren();
  if (!objects.length) {
    const p = document.createElement("p");
    p.textContent = "No objects above the confidence threshold.";
    $("results").append(p);
  }
  objects.forEach((o, i) => {
    const [x, y, r, b] = o.box;
    const color = colors[i % colors.length];
    const pct = Math.round(o.score * 100) + "%";
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.strokeRect(x * w, y * h, (r - x) * w, (b - y) * h);
    const name = o.label + " " + pct;
    const width = ctx.measureText(name).width + 12;
    const a = Math.max(0, Math.min(w - width, x * w)),
      top = Math.max(0, y * h - font - 10);
    ctx.fillRect(a, top, width, font + 10);
    ctx.fillStyle = "#0b1518";
    ctx.fillText(name, a + 6, top + font + 2);
    const row = document.createElement("div");
    const dot = document.createElement("i");
    dot.style.background = color;
    const percent = document.createElement("span");
    percent.textContent = pct;
    row.append(dot, o.label, percent);
    $("results").append(row);
  });
  saved.drawImage(overlay, 0, 0);
  $("snapshot").disabled = false;
}
$("toggle").onclick = () => (active ? stop() : start());
$("flip").onclick = () => {
  const preferred = active ? lastMode : $("lens").value;
  $("lens").value = preferred === "environment" ? "user" : "environment";
  start();
};
$("lens").onchange = () => {
  if (active?.type === "camera") start();
};
$("threshold").oninput = () => set("score", $("threshold").value + "%");
for (const id of ["threshold", "saver", "model", "size"])
  $(id).onchange = () => {
    if (photoFile) start(photoFile);
  };
$("file").onclick = () => $("pick").click();
$("pick").onchange = () => {
  const f = $("pick").files[0];
  if (f) start(f);
  $("pick").value = "";
};
$("snapshot").onclick = () => {
  if (!lastFrame) return;
  const link = document.createElement("a");
  link.href = lastFrame.toDataURL("image/jpeg", 0.94);
  link.download = "flow-" + Date.now() + ".jpg";
  link.click();
};
$("leave").onclick = async () => {
  disconnected("This device has been disconnected.");
  try {
    await request("/leave", { method: "POST" });
  } catch {
    error("Could not reach the host. Use Stop sharing on your laptop.");
  }
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && active?.type === "camera") stop();
});
window.addEventListener("pagehide", stop);
setInterval(async () => {
  if (!local && paired && !active && !document.hidden) {
    try {
      const r = await request("/session");
      if ([401, 403].includes(r.status))
        disconnected("Session ended. Request a new QR code on the laptop.");
    } catch {}
  }
}, 15000);
pair();

// Only the scanner listener is forwarded. The dashboard owns all invitation controls.
const express = require("express");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { createInterface } = require("node:readline");
const QR = require("qrcode");

const SECRET = () => randomBytes(32).toString("base64url");
const MINUTE = 60000;
const COOKIE = "__Host-flow";
const COOKIE_FLAGS = {
  secure: true,
  httpOnly: true,
  sameSite: "strict",
  path: "/",
};
const TUNNEL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i;

class PhoneAccess {
  constructor(fixedOrigin = process.env.FLOW_SCANNER_ORIGIN) {
    if (fixedOrigin) {
      const url = new URL(fixedOrigin);
      if (url.protocol !== "https:" || url.origin !== fixedOrigin)
        throw Error(
          "FLOW_SCANNER_ORIGIN must be an HTTPS origin without a trailing slash",
        );
    }
    this.fixed = fixedOrigin;
    this.sessions = new Map();
    this.stop();
    setInterval(() => this.prune(), 5000).unref();
  }
  stop(error = "") {
    const child = this.child;
    this.child = null;
    clearTimeout(this.timer);
    this.invite = null;
    this.origin = "";
    this.sessions.clear();
    this.error = error;
    if (child) child.kill("SIGTERM");
  }
  prune() {
    const now = Date.now();
    for (const [id, session] of this.sessions)
      if (session.expiry <= now) this.sessions.delete(id);
    if (this.invite?.expires <= now) this.invite = null;
    if (this.origin && !this.invite && !this.sessions.size) this.stop();
  }
  issue() {
    this.invite = { key: SECRET(), expires: Date.now() + 5 * MINUTE };
  }
  open() {
    this.prune();
    this.error = "";
    if (this.origin || this.fixed) {
      this.origin ||= this.fixed;
      this.issue();
      return;
    }
    if (this.child) return;
    const child = spawn(
      "cloudflared",
      [
        "tunnel",
        "--no-autoupdate",
        "--metrics",
        "127.0.0.1:20241",
        "--url",
        "http://127.0.0.1:3002",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    this.child = child;
    const fail = () => {
      if (this.child === child)
        this.stop(
          "Tunnel unavailable. Check internet access, then try again or use the USB option in the guide.",
        );
    };
    this.timer = setTimeout(fail, 60000);
    child.once("error", fail);
    child.once("exit", fail);
    let origin,
      connected = false;
    const parse = (line) => {
      if (this.child !== child || this.origin) return;
      origin ||= line.match(TUNNEL)?.[0];
      if (line.includes("Registered tunnel connection")) connected = true;
      if (origin && connected) {
        clearTimeout(this.timer);
        this.origin = origin;
        this.issue();
      }
    };
    for (const input of [child.stdout, child.stderr])
      createInterface({ input }).on("line", parse);
  }
  async info() {
    this.prune();
    const state = {
      status: this.origin ? "active" : this.child ? "starting" : "off",
      paired: this.sessions.size,
      error: this.error,
      privateProxy: !!this.fixed,
    };
    if (this.invite) {
      state.expires = this.invite.expires;
      state.link = this.origin + "/#join=" + this.invite.key;
      state.qr = await QR.toDataURL(state.link, {
        width: 320,
        margin: 4,
        errorCorrectionLevel: "M",
      });
    }
    return state;
  }
  redeem(key) {
    this.prune();
    if (!this.invite || key !== this.invite.key || this.sessions.size >= 8)
      return null;
    this.invite = null;
    const id = SECRET();
    this.sessions.set(id, {
      expiry: Date.now() + 8 * 60 * MINUTE,
      busy: false,
    });
    return id;
  }
}

function attachPhones(app, detect) {
  const phones = new PhoneAccess();
  const file = (name) => (_req, res) => res.sendFile(__dirname + "/" + name);
  // This middleware runs on the loopback-only dashboard listener.
  app.use((req, res, next) => {
    if (
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || "")
    )
      return res.sendStatus(403);
    res.set({ "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
    next();
  });
  app.get("/favicon.ico", (_req, res) => res.sendStatus(204));
  app.get("/scan", file("scanner.html"));
  app.get("/scanner.js", file("scanner.js"));
  app.get("/scanner.css", file("scanner.css"));
  const admin = express.Router();
  app.use("/phone", admin);
  admin.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.get("X-Flow-Host") !== "1" ||
      (req.method === "POST" &&
        req.get("Origin") !== "http://" + req.headers.host)
    )
      return res.sendStatus(403);
    next();
  });
  admin.get("/status", async (req, res) => res.json(await phones.info()));
  admin.post("/start", async (req, res) => {
    phones.open();
    res.json(await phones.info());
  });
  admin.post("/stop", async (req, res) => {
    phones.stop();
    res.json(await phones.info());
  });

  // The second listener has no route to the host controls, analytics, or files on disk.
  const remote = express();
  remote.disable("x-powered-by");
  remote.use((req, res, next) => {
    phones.prune();
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; media-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'",
      "Permissions-Policy": "camera=(self),microphone=(),geolocation=()",
    });
    if (!phones.origin)
      return res
        .status(403)
        .send("Sharing is off. Request a new QR code on the laptop.");
    if (req.method === "POST" && req.get("origin") !== phones.origin)
      return res.sendStatus(403);
    next();
  });
  remote.get("/", file("scanner.html"));
  remote.get("/scanner.js", file("scanner.js"));
  remote.get("/scanner.css", file("scanner.css"));
  remote.post("/pair", (req, res) => {
    const id = phones.redeem(req.get("X-Flow-Invite"));
    if (!id) return res.sendStatus(403);
    res
      .cookie(COOKIE, id, { ...COOKIE_FLAGS, maxAge: 8 * 60 * MINUTE })
      .sendStatus(204);
  });
  remote.use((req, res, next) => {
    const id = req.headers.cookie?.match(
      /(?:^|;\s*)__Host-flow=([\w-]{43})(?:;|$)/,
    )?.[1];
    const session = phones.sessions.get(id);
    if (!session) return res.sendStatus(401);
    req.device = { id, session };
    next();
  });
  remote.get("/session", (req, res) => res.sendStatus(204));
  remote.post("/leave", (req, res) => {
    phones.sessions.delete(req.device.id);
    res.clearCookie(COOKIE, COOKIE_FLAGS).sendStatus(204);
  });
  remote.post(
    "/detect",
    (req, res, next) => {
      const { session } = req.device;
      if (session.busy) return res.sendStatus(429);
      session.busy = true;
      res.once("close", () => {
        session.busy = false;
      });
      next();
    },
    express.raw({ type: "image/jpeg", limit: 2000000, inflate: false }),
    detect,
  );
  remote.use((err, req, res, next) => res.sendStatus(err.status || 502));
  remote.listen(3002, "0.0.0.0");
}
module.exports = { PhoneAccess, attachPhones };

const { kafka, topic, connect, Partitioners } = require("./common");
const { Controller, Get, Post, Module, Req, Res } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const { createHash } = require("crypto");
const express = require("express");
const { attachPhones } = require("./mobile");
const engine = process.env.ENGINE;
const producer = kafka.producer({
  createPartitioner: Partitioners.DefaultPartitioner,
});
const cache = new Map();
class Gateway {
  async home(req, res) {
    res
      .type("html")
      .send(
        (await (await fetch(engine)).text()).replace("</body>", "") +
          '<script src="/panel.js"></script>',
      );
  }
  panel(req, res) {
    res.sendFile(__dirname + "/panel.js");
  }
  async stats(req, res) {
    res.json(
      await (
        await fetch("http://analytics:3001/stats", {
          signal: AbortSignal.timeout(2000),
        })
      ).json(),
    );
  }
  async detect(req, res) {
    if (!Buffer.isBuffer(req.body)) return res.sendStatus(400);
    const { model = "base", size = "416", threshold = "0.35" } = req.query;
    if (
      !["base", "custom"].includes(model) ||
      !["416", "640"].includes(size) ||
      typeof threshold !== "string" ||
      !(Number(threshold) >= 0.1 && Number(threshold) <= 0.95)
    )
      return res.sendStatus(400);
    const path =
      "/detect?" +
      new URLSearchParams({
        model,
        size,
        threshold: String(Number(threshold)),
      });
    const key = createHash("sha256")
      .update(path)
      .update(req.body)
      .digest("hex");
    let data = cache.get(key);
    const hit = !!data;
    if (!hit) {
      const response = await fetch(engine + path, {
        method: "POST",
        body: req.body,
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return res.sendStatus(response.status);
      data = await response.json();
    }
    cache.delete(key);
    cache.set(key, data);
    if (cache.size > 128) cache.delete(cache.keys().next().value);
    const labels = data.objects.map((x) => x.label);
    await producer.send({
      topic,
      messages: [{ value: JSON.stringify({ labels, hit }) }],
    });
    res.json({ ...data, ms: hit ? 0 : data.ms, hit });
  }
}
Controller()(Gateway);
for (const name of ["home", "panel", "stats", "detect"]) {
  Req()(Gateway.prototype, name, 0);
  Res()(Gateway.prototype, name, 1);
  const route =
    name === "detect"
      ? Post("detect")
      : Get({ home: "", panel: "panel.js", stats: "stats" }[name]);
  route(
    Gateway.prototype,
    name,
    Object.getOwnPropertyDescriptor(Gateway.prototype, name),
  );
}
class App {}
Module({ controllers: [Gateway] })(App);
async function start() {
  await connect();
  await producer.connect();
  const app = await NestFactory.create(App);
  attachPhones(app.getHttpAdapter().getInstance(), new Gateway().detect);
  app.use(express.raw({ type: "image/jpeg", limit: 4000000 }));
  await app.listen(3000, "0.0.0.0");
}
start().catch((e) => {
  console.error(e);
  process.exit(1);
});

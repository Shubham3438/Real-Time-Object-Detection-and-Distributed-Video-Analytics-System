const { kafka, topic, connect } = require("./common");
const { Controller, Get, Module } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const totals = { frames: 0, hits: 0, classes: {} };
class Analytics {
  stats() {
    return totals;
  }
}
Controller()(Analytics);
Get("stats")(
  Analytics.prototype,
  "stats",
  Object.getOwnPropertyDescriptor(Analytics.prototype, "stats"),
);
class App {}
Module({ controllers: [Analytics] })(App);
async function start() {
  await connect();
  const consumer = kafka.consumer({ groupId: "flow-summary" });
  await consumer.connect();
  await consumer.subscribe({ topic });
  await consumer.run({
    eachMessage: async ({ message }) => {
      const { labels, hit } = JSON.parse(message.value);
      totals.frames++;
      if (hit) totals.hits++;
      for (const label of labels)
        totals.classes[label] = (totals.classes[label] || 0) + 1;
    },
  });
  const app = await NestFactory.create(App);
  await app.listen(3001, "0.0.0.0");
}
start().catch((e) => {
  console.error(e);
  process.exit(1);
});

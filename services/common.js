require("reflect-metadata");
const { Kafka, Partitioners } = require("kafkajs");
const kafka = new Kafka({
  clientId: "flow",
  brokers: [process.env.BROKER || "localhost:9092"],
});
const topic = "flow.frames";
async function connect() {
  const admin = kafka.admin();
  await admin.connect();
  if (!(await admin.listTopics()).includes(topic))
    await admin.createTopics({
      topics: [
        {
          topic,
          numPartitions: 2,
          replicationFactor: 1,
          configEntries: [{ name: "retention.ms", value: "86400000" }],
        },
      ],
    });
  await admin.disconnect();
}
module.exports = { kafka, topic, connect, Partitioners };

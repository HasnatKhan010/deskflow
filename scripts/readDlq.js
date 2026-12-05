// Prints the messages currently stored in the dead-letter topic ticket.events.dlq.
import { createKafka, TOPIC_DLQ } from '../src/config/kafka.js';

const consumer = createKafka('dlq-reader').consumer({ groupId: `dlq-reader-${Date.now()}` });
await consumer.connect();
await consumer.subscribe({ topic: TOPIC_DLQ, fromBeginning: true });
let count = 0;
await consumer.run({
  eachMessage: async ({ partition, message }) => {
    count += 1;
    const headers = Object.fromEntries(Object.entries(message.headers).map(([k, v]) => [k, v.toString()]));
    console.log(`\n${TOPIC_DLQ} partition=${partition} offset=${message.offset}`);
    console.log(`key: ${message.key}`);
    console.log(`headers: ${JSON.stringify(headers, null, 2)}`);
    console.log(`value: ${JSON.stringify(JSON.parse(message.value.toString()), null, 2)}`);
  },
});
setTimeout(async () => {
  console.log(`\n${count} message(s) in ${TOPIC_DLQ}`);
  await consumer.disconnect();
  process.exit(count ? 0 : 1);
}, 10000);

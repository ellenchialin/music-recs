import { Queue } from "bullmq";
import { MAINTENANCE_QUEUE } from "../src/maintenance/maintenance.module";
import { MUSICBRAINZ_QUEUE } from "../src/musicbrainz/musicbrainz.module";

// Removes every job and schedule from the test Redis (database 1), so no test sees another's work
export async function emptyQueues() {
  for (const name of [MUSICBRAINZ_QUEUE, MAINTENANCE_QUEUE]) {
    const queue = new Queue(name, { connection: { url: process.env.REDIS_URL } });
    await queue.obliterate({ force: true });
    await queue.close();
  }
}

import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { createMusicbrainzClient } from "../../../server/musicbrainz/client";
import { MUSICBRAINZ, MUSICBRAINZ_QUEUE, MusicbrainzJobs, MusicbrainzProcessor } from "./musicbrainz.queue";

export { MUSICBRAINZ, MUSICBRAINZ_QUEUE, MusicbrainzJobs } from "./musicbrainz.queue";

@Module({
  imports: [BullModule.registerQueue({ name: MUSICBRAINZ_QUEUE })],
  // The Nuxt app's client, without the visitor budgets: the worker has its own IP and the queue
  // keeps it at one request a second
  providers: [{ provide: MUSICBRAINZ, useFactory: () => createMusicbrainzClient() }, MusicbrainzJobs, MusicbrainzProcessor],
  exports: [MusicbrainzJobs],
})
export class MusicbrainzModule {}

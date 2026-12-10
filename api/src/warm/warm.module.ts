import { Module } from "@nestjs/common";
import { createMusicbrainzClient } from "../../../server/musicbrainz/client";
import { MUSICBRAINZ, WarmQueue } from "./warm-queue";

@Module({
  // The Nuxt app's client, without the visitor budgets: the worker has its own IP and the queue
  // keeps it at one request a second
  providers: [{ provide: MUSICBRAINZ, useFactory: () => createMusicbrainzClient() }, WarmQueue],
  exports: [WarmQueue],
})
export class WarmModule {}

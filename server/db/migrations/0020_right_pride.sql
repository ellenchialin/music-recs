DROP INDEX "collection_items_added_at";--> statement-breakpoint
CREATE INDEX "collection_items_song_added_at" ON "collection_items" USING btree ("itunes_id","added_at");
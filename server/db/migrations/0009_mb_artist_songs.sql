CREATE TABLE "mb_artist_songs" (
	"artist_mbid" uuid PRIMARY KEY NOT NULL,
	"itunes_artist_id" bigint,
	"title" text,
	"itunes_id" bigint,
	"preview_url" text,
	"artwork_url" text,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mb_artist_songs" ADD CONSTRAINT "mb_artist_songs_artist_mbid_mb_artists_mbid_fk" FOREIGN KEY ("artist_mbid") REFERENCES "public"."mb_artists"("mbid") ON DELETE cascade ON UPDATE no action;
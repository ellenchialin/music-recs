CREATE TABLE "mb_artist_similar" (
	"artist_mbid" uuid NOT NULL,
	"similar_mbid" uuid NOT NULL,
	"match" real NOT NULL,
	CONSTRAINT "mb_artist_similar_artist_mbid_similar_mbid_pk" PRIMARY KEY("artist_mbid","similar_mbid"),
	CONSTRAINT "mb_artist_similar_match_range" CHECK ("mb_artist_similar"."match" between 0 and 1)
);
--> statement-breakpoint
CREATE TABLE "mb_artists" (
	"mbid" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"disambiguation" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"info_fetched_at" timestamp with time zone,
	"listeners" integer,
	"listeners_fetched_at" timestamp with time zone,
	"similar_fetched_at" timestamp with time zone,
	CONSTRAINT "mb_artists_listeners_non_negative" CHECK ("mb_artists"."listeners" >= 0)
);
--> statement-breakpoint
ALTER TABLE "mb_artist_similar" ADD CONSTRAINT "mb_artist_similar_artist_mbid_mb_artists_mbid_fk" FOREIGN KEY ("artist_mbid") REFERENCES "public"."mb_artists"("mbid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mb_artist_similar" ADD CONSTRAINT "mb_artist_similar_similar_mbid_mb_artists_mbid_fk" FOREIGN KEY ("similar_mbid") REFERENCES "public"."mb_artists"("mbid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mb_artists_name_norm" ON "mb_artists" USING btree ("name_norm");
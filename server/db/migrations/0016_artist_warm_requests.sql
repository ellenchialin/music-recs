CREATE TABLE "artist_warm_requests" (
	"mbid" uuid PRIMARY KEY NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artist_warm_requests" ADD CONSTRAINT "artist_warm_requests_mbid_mb_artists_mbid_fk" FOREIGN KEY ("mbid") REFERENCES "public"."mb_artists"("mbid") ON DELETE cascade ON UPDATE no action;
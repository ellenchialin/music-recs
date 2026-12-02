CREATE TABLE "mb_tag_charts" (
	"tag_key" text PRIMARY KEY NOT NULL,
	"artist_mbids" uuid[] NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL
);

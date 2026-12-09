CREATE TABLE "collection_items" (
	"collection_id" uuid NOT NULL,
	"itunes_id" bigint NOT NULL,
	"artist_mbid" uuid NOT NULL,
	"artist" text NOT NULL,
	"title" text NOT NULL,
	"preview_url" text,
	"artwork_url" text,
	"position" integer NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_items_collection_id_itunes_id_pk" PRIMARY KEY("collection_id","itunes_id"),
	CONSTRAINT "collection_items_position" UNIQUE("collection_id","position"),
	CONSTRAINT "collection_items_position_non_negative" CHECK ("collection_items"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visitor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collections_name_length" CHECK (char_length("collections"."name") between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_visitor_id_visitors_id_fk" FOREIGN KEY ("visitor_id") REFERENCES "public"."visitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collections_visitor_name" ON "collections" USING btree ("visitor_id",lower("name"));
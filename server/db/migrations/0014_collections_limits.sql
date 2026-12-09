ALTER TABLE "collection_items" DROP CONSTRAINT "collection_items_position_non_negative";--> statement-breakpoint
DROP INDEX "collections_visitor_name";--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_visitor" UNIQUE("visitor_id");--> statement-breakpoint
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_position_range" CHECK ("collection_items"."position" between 0 and 19);
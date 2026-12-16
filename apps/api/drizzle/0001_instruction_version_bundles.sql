CREATE TABLE "instruction_version_bundles" (
	"version_id" uuid PRIMARY KEY NOT NULL,
	"storage_key" text NOT NULL,
	"size" integer NOT NULL,
	"manifest" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "instruction_version_bundles" ADD CONSTRAINT "instruction_version_bundles_version_id_instruction_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."instruction_versions"("id") ON DELETE cascade ON UPDATE no action;
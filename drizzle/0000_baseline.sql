CREATE TABLE IF NOT EXISTS "artifacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid,
	"kind" text NOT NULL,
	"provider" text NOT NULL,
	"target" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"reference" text NOT NULL,
	"url" text,
	"mode" text DEFAULT 'simulated' NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "communication_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel" text NOT NULL,
	"customer_name" text NOT NULL,
	"subject" text NOT NULL,
	"content" text NOT NULL,
	"response_time_seconds" integer NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dispatch_audits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid,
	"audit_date" timestamp with time zone DEFAULT now() NOT NULL,
	"tone_score" numeric(3, 1) NOT NULL,
	"response_time_grade" text NOT NULL,
	"overall_score" numeric(3, 1) NOT NULL,
	"kpis" jsonb NOT NULL,
	"anomalies" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"narrative" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_id" text NOT NULL,
	"invoice_number" text NOT NULL,
	"corporate_name" text NOT NULL,
	"billing_contact_email" text NOT NULL,
	"balance_due" numeric(10, 2) NOT NULL,
	"days_past_due" integer NOT NULL,
	"due_date" timestamp with time zone,
	"status" text DEFAULT 'tracked' NOT NULL,
	"last_event_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "knowledge_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"xml_content" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pricing_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_class" text NOT NULL,
	"display_name" text NOT NULL,
	"flat_airport_rate" numeric(10, 2) NOT NULL,
	"hourly_minimum" numeric(10, 2) NOT NULL,
	"hourly_rate" numeric(10, 2) NOT NULL,
	"per_mile_rate" numeric(10, 2) NOT NULL,
	"airport_fee" numeric(10, 2) NOT NULL,
	"fuel_surcharge" numeric(10, 2) NOT NULL,
	"gratuity_pct" numeric(5, 2) NOT NULL,
	"passenger_capacity" integer NOT NULL,
	"baggage_capacity" integer NOT NULL,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_id" text,
	"event_id" text NOT NULL,
	"passenger_name" text NOT NULL,
	"passenger_email" text,
	"passenger_phone" text,
	"pickup_datetime" timestamp with time zone NOT NULL,
	"pickup_location" text NOT NULL,
	"dropoff_location" text NOT NULL,
	"vehicle_type_requested" text NOT NULL,
	"corporate_account_id" text,
	"corporate_name" text,
	"quoted_fare" numeric(10, 2) NOT NULL,
	"calculated_fare" numeric(10, 2) NOT NULL,
	"quote_breakdown" jsonb NOT NULL,
	"passengers" integer DEFAULT 1 NOT NULL,
	"flight_number" text,
	"trip_type" text DEFAULT 'transfer' NOT NULL,
	"status" text DEFAULT 'quoted' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_id" text NOT NULL,
	"driver_id" text NOT NULL,
	"driver_name" text,
	"trips_completed" integer NOT NULL,
	"total_revenue" numeric(10, 2) NOT NULL,
	"incident_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"completed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"source" text DEFAULT 'limo-anywhere' NOT NULL,
	"transport" text DEFAULT 'native' NOT NULL,
	"signature_status" text DEFAULT 'unverified' NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"routing" text DEFAULT 'none' NOT NULL,
	"payload" jsonb NOT NULL,
	"normalized" jsonb,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workflow_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"module" text NOT NULL,
	"trigger" text NOT NULL,
	"event_id" text,
	"status" text DEFAULT 'running' NOT NULL,
	"mode" text DEFAULT 'simulated' NOT NULL,
	"model" text,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"retries" integer DEFAULT 0 NOT NULL,
	"summary" text,
	"error" text,
	"output" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "artifacts_created_at_idx" ON "artifacts" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_external_id_idx" ON "invoices" USING btree ("external_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "knowledge_documents_slug_idx" ON "knowledge_documents" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pricing_rules_vehicle_class_idx" ON "pricing_rules" USING btree ("vehicle_class");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reservations_created_at_idx" ON "reservations" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "shifts_external_id_idx" ON "shifts" USING btree ("external_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "webhook_events_source_event_id_idx" ON "webhook_events" USING btree ("source","event_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "webhook_events_received_at_idx" ON "webhook_events" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "webhook_events_type_idx" ON "webhook_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_runs_started_at_idx" ON "workflow_runs" USING btree ("started_at");
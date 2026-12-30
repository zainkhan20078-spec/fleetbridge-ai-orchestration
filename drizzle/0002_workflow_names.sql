-- Workflows were stored as A, B and C. Rewrite existing rows to their names.
UPDATE "workflow_runs" SET "module" = CASE "module"
	WHEN 'A' THEN 'booking-letter'
	WHEN 'B' THEN 'invoice-reminder'
	WHEN 'C' THEN 'daily-audit'
END WHERE "module" IN ('A', 'B', 'C');--> statement-breakpoint
UPDATE "webhook_events" SET "routing" = CASE "routing"
	WHEN 'module-a' THEN 'booking-letter'
	WHEN 'module-b' THEN 'invoice-reminder'
END WHERE "routing" IN ('module-a', 'module-b');--> statement-breakpoint
UPDATE "artifacts" SET "metadata" = jsonb_set("metadata", '{module}', CASE "metadata"->>'module'
	WHEN 'A' THEN '"booking-letter"'::jsonb
	WHEN 'B' THEN '"invoice-reminder"'::jsonb
	WHEN 'C' THEN '"daily-audit"'::jsonb
END) WHERE "metadata"->>'module' IN ('A', 'B', 'C');

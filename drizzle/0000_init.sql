CREATE TABLE IF NOT EXISTS "users" (
  "id" text PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "full_name" text NOT NULL,
  "role" text NOT NULL,
  "phone" text DEFAULT '' NOT NULL,
  "function_title" text DEFAULT '' NOT NULL,
  "province_scope" text DEFAULT '' NOT NULL,
  "avatar_url" text,
  "password_hash" text NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "is_demo_data" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_uidx" ON "users" ("email");
CREATE INDEX IF NOT EXISTS "users_role_idx" ON "users" ("role");
CREATE INDEX IF NOT EXISTS "users_demo_idx" ON "users" ("is_demo_data");

CREATE TABLE IF NOT EXISTS "sessions" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "token_hash" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "sessions_token_hash_uidx" ON "sessions" ("token_hash");
CREATE INDEX IF NOT EXISTS "sessions_user_idx" ON "sessions" ("user_id");
CREATE INDEX IF NOT EXISTS "sessions_expires_idx" ON "sessions" ("expires_at");

CREATE TABLE IF NOT EXISTS "projects" (
  "id" text PRIMARY KEY NOT NULL,
  "matrix_number" text NOT NULL,
  "contractor" text NOT NULL,
  "province" text NOT NULL,
  "territory" text NOT NULL,
  "infrastructure_type" text NOT NULL,
  "project_name" text NOT NULL,
  "sector_chiefdom" text NOT NULL,
  "locality" text DEFAULT '' NOT NULL,
  "contract_status" text NOT NULL,
  "start_date" text NOT NULL,
  "definitive_reception_deadline" text NOT NULL,
  "reference_lat" real DEFAULT 0 NOT NULL,
  "reference_lng" real DEFAULT 0 NOT NULL,
  "baseline_date" text DEFAULT '' NOT NULL,
  "baseline_status" text NOT NULL,
  "baseline_tep" numeric(6, 2) DEFAULT '0' NOT NULL,
  "baseline_tef" numeric(6, 2) DEFAULT '0' NOT NULL,
  "current_status" text NOT NULL,
  "latest_period_realization" text DEFAULT '' NOT NULL,
  "latest_execution_stages" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "current_tep" numeric(6, 2) DEFAULT '0' NOT NULL,
  "current_tef" numeric(6, 2) DEFAULT '0' NOT NULL,
  "current_gap" numeric(6, 2) DEFAULT '0' NOT NULL,
  "latest_constraints_summary" text DEFAULT '' NOT NULL,
  "latest_constraint_categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "has_unresolved_constraints" boolean DEFAULT false NOT NULL,
  "has_critical_constraint" boolean DEFAULT false NOT NULL,
  "latest_impacts_summary" text DEFAULT '' NOT NULL,
  "receptions" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "latest_observation" text DEFAULT '' NOT NULL,
  "assigned_agent_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "last_validated_report_id" text,
  "last_validated_at" timestamp with time zone,
  "is_demo_data" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "projects_matrix_uidx" ON "projects" ("matrix_number");
CREATE INDEX IF NOT EXISTS "projects_province_idx" ON "projects" ("province");
CREATE INDEX IF NOT EXISTS "projects_demo_idx" ON "projects" ("is_demo_data");

CREATE TABLE IF NOT EXISTS "assignments" (
  "id" text PRIMARY KEY NOT NULL,
  "agent_id" text NOT NULL REFERENCES "users"("id"),
  "agent_name" text NOT NULL,
  "project_id" text NOT NULL REFERENCES "projects"("id"),
  "project_matrix_number" text NOT NULL,
  "project_name" text NOT NULL,
  "start_date" text NOT NULL,
  "end_date" text,
  "status" text NOT NULL,
  "assigned_by" text NOT NULL,
  "assigned_by_name" text NOT NULL,
  "notes" text DEFAULT '' NOT NULL,
  "reassigned_to_agent_id" text,
  "is_demo_data" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "assignments_agent_status_idx" ON "assignments" ("agent_id", "status");
CREATE INDEX IF NOT EXISTS "assignments_project_idx" ON "assignments" ("project_id");

CREATE TABLE IF NOT EXISTS "field_reports" (
  "id" text PRIMARY KEY NOT NULL,
  "project_id" text NOT NULL REFERENCES "projects"("id"),
  "matrix_number" text NOT NULL,
  "agent_id" text NOT NULL REFERENCES "users"("id"),
  "agent_name" text NOT NULL,
  "assignment_id" text NOT NULL,
  "status" text NOT NULL,
  "sync_status" text NOT NULL,
  "sync_conflict_reason" text,
  "client_submission_id" text,
  "potential_duplicate_of" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "period_key" text NOT NULL,
  "periodicity" text NOT NULL,
  "collection_date" text NOT NULL,
  "current_tep" numeric(6, 2) DEFAULT '0' NOT NULL,
  "current_tef" numeric(6, 2) DEFAULT '0' NOT NULL,
  "identification" jsonb NOT NULL,
  "progress" jsonb NOT NULL,
  "constraints" jsonb NOT NULL,
  "receptions" jsonb NOT NULL,
  "signature" jsonb NOT NULL,
  "reviews" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "version_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "submitted_at" timestamp with time zone,
  "validated_at" timestamp with time zone,
  "last_synced_at" timestamp with time zone,
  "is_demo_data" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "field_reports_agent_status_idx" ON "field_reports" ("agent_id", "status");
CREATE INDEX IF NOT EXISTS "field_reports_project_idx" ON "field_reports" ("project_id");
CREATE INDEX IF NOT EXISTS "field_reports_period_idx" ON "field_reports" ("period_key");
CREATE UNIQUE INDEX IF NOT EXISTS "field_reports_client_submission_uidx" ON "field_reports" ("client_submission_id");

CREATE TABLE IF NOT EXISTS "photos" (
  "id" text PRIMARY KEY NOT NULL,
  "report_id" text,
  "project_id" text REFERENCES "projects"("id"),
  "agent_id" text NOT NULL REFERENCES "users"("id"),
  "file_name" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" integer DEFAULT 0 NOT NULL,
  "checksum" text,
  "blob_url" text NOT NULL,
  "caption" text DEFAULT '' NOT NULL,
  "captured_at" text,
  "uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
  "is_demo_data" boolean DEFAULT false NOT NULL
);
CREATE INDEX IF NOT EXISTS "photos_report_idx" ON "photos" ("report_id");
CREATE INDEX IF NOT EXISTS "photos_agent_idx" ON "photos" ("agent_id");
CREATE INDEX IF NOT EXISTS "photos_project_idx" ON "photos" ("project_id");

CREATE TABLE IF NOT EXISTS "generated_reports" (
  "id" text PRIMARY KEY NOT NULL,
  "title" text NOT NULL,
  "periodicity" text NOT NULL,
  "period_label" text NOT NULL,
  "format" text NOT NULL,
  "data_scope" text NOT NULL,
  "filters_summary" text DEFAULT '' NOT NULL,
  "generated_by" text NOT NULL,
  "generated_by_name" text NOT NULL,
  "project_count" integer DEFAULT 0 NOT NULL,
  "report_count" integer DEFAULT 0 NOT NULL,
  "average_tep" numeric(6, 2) DEFAULT '0' NOT NULL,
  "average_tef" numeric(6, 2) DEFAULT '0' NOT NULL,
  "recipe" jsonb,
  "blob_url" text,
  "is_demo_data" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "sync_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id"),
  "synced_count" integer DEFAULT 0 NOT NULL,
  "failed_count" integer DEFAULT 0 NOT NULL,
  "conflict_count" integer DEFAULT 0 NOT NULL,
  "summary" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "sync_logs_user_idx" ON "sync_logs" ("user_id");

CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "actor_id" text NOT NULL,
  "actor_name" text NOT NULL,
  "actor_role" text NOT NULL,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text NOT NULL,
  "details" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "audit_logs_created_idx" ON "audit_logs" ("created_at");

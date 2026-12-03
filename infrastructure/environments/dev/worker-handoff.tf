# Non-secret contract only. Wrangler owns version uploads, routes, schedules and runtime bindings.
# Do not copy this output to Wrangler until the deployment prerequisites in the runbook pass.
output "worker_deployment_contract" {
  value = {
    name          = "endless-codex-dev"
    routes        = [{ pattern = "dev.endless-codex.com", custom_domain = true }]
    workers_dev   = false
    preview_urls  = false
    d1_databases  = [{ binding = "DB", database_name = cloudflare_d1_database.app.name, database_id = cloudflare_d1_database.app.id, migrations_dir = "migrations" }]
    kv_namespaces = [{ binding = "KV", id = cloudflare_workers_kv_namespace.app.id }]
    r2_buckets = concat(
      [{ binding = "MEDIA", bucket_name = cloudflare_r2_bucket.media.name }],
      module.phase4.handoff.backup_bucket == null ? [] : [{ binding = "BACKUP", bucket_name = module.phase4.handoff.backup_bucket }]
    )
    queues = {
      producers = concat(
        [{ binding = "OTLP_QUEUE", queue = cloudflare_queue.otlp.queue_name }],
        module.phase4.handoff.jobs_queue == null ? [] : [{ binding = "JOBS_QUEUE", queue = module.phase4.handoff.jobs_queue }]
      )
      # Consumer batch/retry tuning for new jobs remains an implementation decision.
      telemetry_dead_letter_queue = cloudflare_queue.otlp_dlq.queue_name
      jobs_dead_letter_queue      = module.phase4.handoff.jobs_dlq
    }
    cron_triggers = [] # Intentionally empty until scheduled handlers and UTC cadence are approved.
    ai_gateway    = module.phase4.handoff.ai_gateway
    # Rate-limit bindings are defined by Wrangler, not separately provisioned Cloudflare resources.
    # Verify account-wide uniqueness before selecting development namespace IDs.
  }
}

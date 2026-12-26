output "handoff" {
  value = {
    worker_name   = local.prefix
    custom_domain = local.hostname
    jobs_queue    = try(cloudflare_queue.jobs[0].queue_name, null)
    jobs_dlq      = try(cloudflare_queue.jobs_dlq[0].queue_name, null)
    backup_bucket = try(cloudflare_r2_bucket.backup[0].name, null)
    ai_gateway    = try(cloudflare_ai_gateway.app[0].id, null)
  }
}

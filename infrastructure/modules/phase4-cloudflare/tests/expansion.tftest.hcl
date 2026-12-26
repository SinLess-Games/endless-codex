mock_provider "cloudflare" {}

variables {
  account_id  = "00000000000000000000000000000000"
  environment = "dev"
}

run "defaults_do_not_create_resources" {
  command = plan
  assert {
    condition     = length(cloudflare_queue.jobs) == 0 && length(cloudflare_r2_bucket.backup) == 0 && length(cloudflare_zero_trust_access_application.dev) == 0 && length(cloudflare_ai_gateway.app) == 0 && length(cloudflare_dns_record.integration) == 0 && length(cloudflare_ruleset.custom) == 0 && length(cloudflare_ruleset.edge_rate) == 0
    error_message = "Existing imports must not provision new resources."
  }
}
run "dev_expansion" {
  command = plan
  variables {
    settings = {
      jobs                     = true
      backup                   = true
      backup_retention         = true
      access                   = true
      access_group_ids         = ["11111111-1111-1111-1111-111111111111"]
      access_service_token_ids = ["22222222-2222-2222-2222-222222222222"]
      ai_gateway               = true
    }
  }
  assert {
    condition     = cloudflare_queue.jobs[0].queue_name == "endless-codex-dev-jobs" && cloudflare_queue.jobs_dlq[0].queue_name == "endless-codex-dev-jobs-dlq" && cloudflare_r2_bucket.backup[0].name == "endless-codex-backup-dev"
    error_message = "Development resources must be distinct."
  }
  assert {
    condition     = length(cloudflare_zero_trust_access_application.dev[0].policies) == 2 && cloudflare_ai_gateway.app[0].authentication && !cloudflare_ai_gateway.app[0].collect_logs
    error_message = "Development access and AI privacy defaults are incorrect."
  }
}
run "production_zone_owner" {
  command = plan
  variables {
    environment = "prod"
    settings = {
      jobs            = true
      backup          = true
      zone_id         = "00000000000000000000000000000000"
      dns             = { test = { name = "mail.endless-codex.com", type = "TXT", content = "synthetic" } }
      edge_rate_limit = true
      edge_rate_rules = [{ action = "block", expression = "false", description = "Synthetic rate limit", ref = "synthetic_rate", ratelimit = { characteristics = ["ip.src", "cf.colo.id"], period = 10, requests_per_period = 100, mitigation_timeout = 10 } }]
      waf             = true
      waf_rules       = [{ action = "block", expression = "false", description = "Synthetic test", ref = "synthetic_test" }]
    }
  }
  assert {
    condition     = cloudflare_queue.jobs[0].queue_name == "endless-codex-jobs" && length(cloudflare_zero_trust_access_application.dev) == 0 && length(cloudflare_dns_record.integration) == 1 && length(cloudflare_ruleset.custom) == 1 && length(cloudflare_ruleset.edge_rate) == 1
    error_message = "Production ownership and names are incorrect."
  }
}
run "access_requires_group" {
  command = plan
  variables { settings = { access = true } }
  expect_failures = [var.settings]
}

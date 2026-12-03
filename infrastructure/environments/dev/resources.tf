resource "cloudflare_d1_database" "app" {
  account_id = local.account_id
  name       = "endless-codex-dev"

  read_replication = { mode = "disabled" }

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_workers_kv_namespace" "app" {
  account_id = local.account_id
  title      = "endless-codex-kv-dev"

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_queue" "otlp" {
  account_id = local.account_id
  queue_name = "endless-codex-otlp-dev"
  settings = {
    delivery_delay           = 0
    message_retention_period = 86400
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_queue" "otlp_dlq" {
  account_id = local.account_id
  queue_name = "endless-codex-otlp-dev-dlq"
  settings = {
    delivery_delay           = 0
    message_retention_period = 86400
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_r2_bucket" "media" {
  account_id   = local.account_id
  name         = "endless-codex-assets-dev"
  jurisdiction = "default"

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_r2_bucket" "state" {
  account_id   = local.account_id
  name         = "endless-codex-tfstate-dev"
  jurisdiction = "default"

  lifecycle {
    prevent_destroy = true
  }
}

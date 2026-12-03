# Existing resources only. Review an import-only plan before any state import.
import {
  to = cloudflare_d1_database.app
  id = "9517bf561f1f713ab87d1523193c7cc5/6e61d5e3-a4b6-44da-8db0-e3bc963ee595"
}

import {
  to = cloudflare_workers_kv_namespace.app
  id = "9517bf561f1f713ab87d1523193c7cc5/1a8c0aa853cf497191b826587b704113"
}

import {
  to = cloudflare_queue.otlp
  id = "9517bf561f1f713ab87d1523193c7cc5/0c3392b035294145855e4f33a37bba23"
}

import {
  to = cloudflare_queue.otlp_dlq
  id = "9517bf561f1f713ab87d1523193c7cc5/9dbc2348c3ea459987eec5fc0c155fc1"
}

import {
  to = cloudflare_r2_bucket.media
  id = "9517bf561f1f713ab87d1523193c7cc5/endless-codex-assets-dev/default"
}

import {
  to = cloudflare_r2_bucket.state
  id = "9517bf561f1f713ab87d1523193c7cc5/endless-codex-tfstate-dev/default"
}

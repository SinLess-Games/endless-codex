# Existing resources only. Review an import-only plan before any state import.
import {
  to = cloudflare_d1_database.app
  id = "9517bf561f1f713ab87d1523193c7cc5/5aff6aca-1fd1-4697-bd02-fce806e6bd10"
}

import {
  to = cloudflare_workers_kv_namespace.app
  id = "9517bf561f1f713ab87d1523193c7cc5/96793619c5bc405aaed064809a928735"
}

import {
  to = cloudflare_queue.otlp
  id = "9517bf561f1f713ab87d1523193c7cc5/838092f75025430aab955adfd3ff33c1"
}

import {
  to = cloudflare_queue.otlp_dlq
  id = "9517bf561f1f713ab87d1523193c7cc5/a6a059c7ef434ed88cd5fbfb05b8a8a7"
}

import {
  to = cloudflare_r2_bucket.media
  id = "9517bf561f1f713ab87d1523193c7cc5/endless-codex-assets-prod/default"
}

import {
  to = cloudflare_r2_bucket.state
  id = "9517bf561f1f713ab87d1523193c7cc5/endless-codex-tfstate-prod/default"
}

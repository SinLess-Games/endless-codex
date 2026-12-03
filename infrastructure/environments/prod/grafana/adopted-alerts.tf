resource "grafana_rule_group" "production_launch" {
  disable_provenance = true
  lifecycle { prevent_destroy = true }
  org_id           = 1
  name             = "production-launch"
  folder_uid       = "endless-codex"
  interval_seconds = 60

  rule {
    name      = "Endless Codex | sustained high observed API duration"
    condition = "C"

    data {
      ref_id = "A"

      relative_time_range {
        from = 600
        to   = 0
      }

      datasource_uid = "grafanacloud-prom"
      model          = "{\"datasource\":{\"type\":\"prometheus\",\"uid\":\"grafanacloud-prom\"},\"expr\":\"max(max_over_time(endless_codex_http_request_duration_seconds{service_name=\\\"endless-codex\\\",deployment_environment_name=\\\"production\\\"}[5m]))\",\"instant\":true,\"intervalMs\":1000,\"maxDataPoints\":43200,\"range\":false,\"refId\":\"A\"}"
    }
    data {
      ref_id = "B"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"A\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"reducer\":\"last\",\"refId\":\"B\",\"type\":\"reduce\"}"
    }
    data {
      ref_id = "C"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"conditions\":[{\"evaluator\":{\"params\":[1],\"type\":\"gt\"},\"operator\":{\"type\":\"and\"},\"query\":{\"params\":[\"C\"]},\"reducer\":{\"params\":[],\"type\":\"last\"},\"type\":\"query\"}],\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"B\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"refId\":\"C\",\"type\":\"threshold\"}"
    }

    no_data_state  = "NoData"
    exec_err_state = "Error"
    for            = "5m"
    annotations = {
      __dashboardUid__ = "endless-codex-production"
      __panelId__      = "4"
      description      = "Scalar gauge, not p95 or full request coverage. Verify production ingestion before unpausing."
      summary          = "Observed API duration exceeds 1 second"
    }
    labels = {
      environment = "production"
      service     = "endless-codex"
      severity    = "warning"
    }
    is_paused = true
  }
  rule {
    name      = "Endless Codex | observed 5xx events"
    condition = "C"

    data {
      ref_id     = "A"
      query_type = "instant"

      relative_time_range {
        from = 1800
        to   = 0
      }

      datasource_uid = "grafanacloud-logs"
      model          = "{\"datasource\":{\"type\":\"loki\",\"uid\":\"grafanacloud-logs\"},\"expr\":\"sum(count_over_time({service_name=\\\"endless-codex\\\",deployment_environment_name=\\\"production\\\"} |~ \\\"^http\\\\\\\\.request\\\\\\\\.(completed|failed)$\\\" | http_response_status_code >= 500 | __error__=\\\"\\\" [5m]))\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"queryType\":\"instant\",\"refId\":\"A\"}"
    }
    data {
      ref_id = "B"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"A\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"reducer\":\"last\",\"refId\":\"B\",\"type\":\"reduce\"}"
    }
    data {
      ref_id = "C"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"conditions\":[{\"evaluator\":{\"params\":[4],\"type\":\"gt\"},\"operator\":{\"type\":\"and\"},\"query\":{\"params\":[\"C\"]},\"reducer\":{\"params\":[],\"type\":\"last\"},\"type\":\"query\"}],\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"B\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"refId\":\"C\",\"type\":\"threshold\"}"
    }

    no_data_state  = "NoData"
    exec_err_state = "Error"
    for            = "5m"
    annotations = {
      __dashboardUid__ = "endless-codex-production"
      __panelId__      = "3"
      description      = "At least five observed 5xx events in rolling five minutes; incomplete status coverage and retries can affect counts."
      summary          = "Endless Codex | observed 5xx events"
    }
    labels = {
      environment = "production"
      service     = "endless-codex"
      severity    = "critical"
    }
    is_paused = true
  }
  rule {
    name      = "Endless Codex | slow browser FCP"
    condition = "C"

    data {
      ref_id     = "A"
      query_type = "instant"

      relative_time_range {
        from = 1800
        to   = 0
      }

      datasource_uid = "grafanacloud-logs"
      model          = "{\"datasource\":{\"type\":\"loki\",\"uid\":\"grafanacloud-logs\"},\"expr\":\"quantile_over_time(0.75, {app_id=\\\"6654\\\",kind=\\\"measurement\\\",deployment_environment_name=\\\"production\\\"} | logfmt | unwrap value_fcp | __error__=\\\"\\\" [15m]) by (app_id)\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"queryType\":\"instant\",\"refId\":\"A\"}"
    }
    data {
      ref_id = "B"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"A\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"reducer\":\"last\",\"refId\":\"B\",\"type\":\"reduce\"}"
    }
    data {
      ref_id = "C"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"conditions\":[{\"evaluator\":{\"params\":[3000],\"type\":\"gt\"},\"operator\":{\"type\":\"and\"},\"query\":{\"params\":[\"C\"]},\"reducer\":{\"params\":[],\"type\":\"last\"},\"type\":\"query\"}],\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"B\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"refId\":\"C\",\"type\":\"threshold\"}"
    }

    no_data_state  = "NoData"
    exec_err_state = "Error"
    for            = "10m"
    annotations = {
      __dashboardUid__ = "endless-codex-production"
      __panelId__      = "13"
      description      = "Opt-in FCP p75 above 3000 ms; evaluate sample volume before acting."
      summary          = "Endless Codex | slow browser FCP"
    }
    labels = {
      environment = "production"
      service     = "endless-codex"
      severity    = "warning"
    }
    is_paused = true
  }
  rule {
    name      = "Endless Codex | slow browser TTFB"
    condition = "C"

    data {
      ref_id     = "A"
      query_type = "instant"

      relative_time_range {
        from = 1800
        to   = 0
      }

      datasource_uid = "grafanacloud-logs"
      model          = "{\"datasource\":{\"type\":\"loki\",\"uid\":\"grafanacloud-logs\"},\"expr\":\"quantile_over_time(0.75, {app_id=\\\"6654\\\",kind=\\\"measurement\\\",deployment_environment_name=\\\"production\\\"} | logfmt | unwrap value_ttfb | __error__=\\\"\\\" [15m]) by (app_id)\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"queryType\":\"instant\",\"refId\":\"A\"}"
    }
    data {
      ref_id = "B"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"A\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"reducer\":\"last\",\"refId\":\"B\",\"type\":\"reduce\"}"
    }
    data {
      ref_id = "C"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"conditions\":[{\"evaluator\":{\"params\":[1800],\"type\":\"gt\"},\"operator\":{\"type\":\"and\"},\"query\":{\"params\":[\"C\"]},\"reducer\":{\"params\":[],\"type\":\"last\"},\"type\":\"query\"}],\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"B\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"refId\":\"C\",\"type\":\"threshold\"}"
    }

    no_data_state  = "NoData"
    exec_err_state = "Error"
    for            = "10m"
    annotations = {
      __dashboardUid__ = "endless-codex-production"
      __panelId__      = "14"
      description      = "Opt-in TTFB p75 above 1800 ms; evaluate sample volume before acting."
      summary          = "Endless Codex | slow browser TTFB"
    }
    labels = {
      environment = "production"
      service     = "endless-codex"
      severity    = "warning"
    }
    is_paused = true
  }
  rule {
    name      = "Endless Codex | HTTPS probe failure"
    condition = "C"

    data {
      ref_id = "A"

      relative_time_range {
        from = 1800
        to   = 0
      }

      datasource_uid = "grafanacloud-prom"
      model          = "{\"datasource\":{\"type\":\"prometheus\",\"uid\":\"grafanacloud-prom\"},\"expr\":\"min(probe_success{job=\\\"endless-codex-production-health\\\"})\",\"instant\":true,\"intervalMs\":1000,\"maxDataPoints\":43200,\"range\":false,\"refId\":\"A\"}"
    }
    data {
      ref_id = "B"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"A\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"reducer\":\"last\",\"refId\":\"B\",\"type\":\"reduce\"}"
    }
    data {
      ref_id = "C"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"conditions\":[{\"evaluator\":{\"params\":[1],\"type\":\"lt\"},\"operator\":{\"type\":\"and\"},\"query\":{\"params\":[\"C\"]},\"reducer\":{\"params\":[],\"type\":\"last\"},\"type\":\"query\"}],\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"B\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"refId\":\"C\",\"type\":\"threshold\"}"
    }

    no_data_state  = "NoData"
    exec_err_state = "Error"
    for            = "5m"
    annotations = {
      description = "Requires synthetic check job endless-codex-production-health. A single probe failing for five minutes triggers this; verify actual probe series before unpausing."
      summary     = "Endless Codex | HTTPS probe failure"
    }
    labels = {
      environment = "production"
      service     = "endless-codex"
      severity    = "critical"
    }
    is_paused = true
  }
  rule {
    name      = "Endless Codex | TLS expiry within 14 days"
    condition = "C"

    data {
      ref_id = "A"

      relative_time_range {
        from = 1800
        to   = 0
      }

      datasource_uid = "grafanacloud-prom"
      model          = "{\"datasource\":{\"type\":\"prometheus\",\"uid\":\"grafanacloud-prom\"},\"expr\":\"min(probe_ssl_earliest_cert_expiry{job=\\\"endless-codex-production-health\\\"} - time()) / 86400\",\"instant\":true,\"intervalMs\":1000,\"maxDataPoints\":43200,\"range\":false,\"refId\":\"A\"}"
    }
    data {
      ref_id = "B"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"A\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"reducer\":\"last\",\"refId\":\"B\",\"type\":\"reduce\"}"
    }
    data {
      ref_id = "C"

      relative_time_range {
        from = 0
        to   = 0
      }

      datasource_uid = "__expr__"
      model          = "{\"conditions\":[{\"evaluator\":{\"params\":[14],\"type\":\"lt\"},\"operator\":{\"type\":\"and\"},\"query\":{\"params\":[\"C\"]},\"reducer\":{\"params\":[],\"type\":\"last\"},\"type\":\"query\"}],\"datasource\":{\"type\":\"__expr__\",\"uid\":\"__expr__\"},\"expression\":\"B\",\"intervalMs\":1000,\"maxDataPoints\":43200,\"refId\":\"C\",\"type\":\"threshold\"}"
    }

    no_data_state  = "NoData"
    exec_err_state = "Error"
    for            = "10m"
    annotations = {
      description = "Requires synthetic HTTPS check and verified certificate metric."
      summary     = "Endless Codex | TLS expiry within 14 days"
    }
    labels = {
      environment = "production"
      service     = "endless-codex"
      severity    = "warning"
    }
    is_paused = true
  }
}

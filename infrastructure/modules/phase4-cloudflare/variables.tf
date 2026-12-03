variable "account_id" { type = string }
variable "environment" {
  type = string
  validation {
    condition     = contains(["dev", "prod"], var.environment)
    error_message = "Use dev or prod."
  }
}
variable "settings" {
  type = object({
    jobs                     = optional(bool, false)
    backup                   = optional(bool, false)
    backup_retention         = optional(bool, false)
    access                   = optional(bool, false)
    access_group_ids         = optional(set(string), [])
    access_service_token_ids = optional(set(string), [])
    ai_gateway               = optional(bool, false)
    zone_id                  = optional(string, "")
    dns = optional(map(object({
      name     = string
      type     = string
      content  = string
      priority = optional(number)
      ttl      = optional(number, 300)
    })), {})
    edge_rate_limit = optional(bool, false)
    edge_rate_rules = optional(list(object({
      action      = string
      expression  = string
      description = string
      ref         = string
      enabled     = optional(bool, true)
      ratelimit = object({
        characteristics     = list(string)
        period              = number
        requests_per_period = number
        mitigation_timeout  = optional(number)
        counting_expression = optional(string)
      })
    })), [])
    waf = optional(bool, false)
    waf_rules = optional(list(object({
      action      = string
      expression  = string
      description = string
      enabled     = optional(bool, true)
      ref         = string
    })), [])
  })
  default = {}
  validation {
    condition     = !var.settings.backup_retention || var.settings.backup
    error_message = "Backup retention requires a dedicated backup bucket."
  }
  validation {
    condition     = !var.settings.access || length(var.settings.access_group_ids) > 0
    error_message = "Access requires at least one reviewed developer group."
  }
  validation {
    condition     = (!var.settings.waf && !var.settings.edge_rate_limit && length(var.settings.dns) == 0) || can(regex("^[0-9a-f]{32}$", var.settings.zone_id))
    error_message = "Zone-wide changes require the verified zone ID."
  }
  validation {
    condition     = !var.settings.edge_rate_limit || length(var.settings.edge_rate_rules) > 0
    error_message = "Supply the entire reviewed rate-limit entrypoint; import any existing entrypoint first."
  }
  validation {
    condition     = !var.settings.waf || length(var.settings.waf_rules) > 0
    error_message = "Supply the complete, reviewed zone custom ruleset; import an existing entrypoint first."
  }
  validation {
    condition     = alltrue([for r in values(var.settings.dns) : (lower(trimsuffix(r.name, ".")) == "endless-codex.com" || endswith(lower(trimsuffix(r.name, ".")), ".endless-codex.com")) && (contains(["TXT", "MX"], r.type) || (r.type == "CNAME" && !contains(["endless-codex.com", "dev.endless-codex.com", "www.endless-codex.com"], lower(trimsuffix(r.name, ".")))))])
    error_message = "Do not manage app routing records here; use Wrangler custom domains. Supply only TXT, MX or non-app CNAME records."
  }
}

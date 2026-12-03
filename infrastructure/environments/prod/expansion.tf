# Initial imports remain isolated: every new resource is disabled by default.
variable "phase4" {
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
    condition     = !var.phase4.access && length(var.phase4.access_group_ids) == 0 && length(var.phase4.access_service_token_ids) == 0
    error_message = "Development Access belongs to development Terraform only."
  }
}
module "phase4" {
  source      = "../../modules/phase4-cloudflare"
  account_id  = local.account_id
  environment = "prod"
  settings    = var.phase4
}
output "phase4_handoff" { value = module.phase4.handoff }

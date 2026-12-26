terraform {
  required_version = "= 1.16.4"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "= 5.29.0"
    }
  }
}

provider "cloudflare" {}

locals {
  account_id = "9517bf561f1f713ab87d1523193c7cc5"
}

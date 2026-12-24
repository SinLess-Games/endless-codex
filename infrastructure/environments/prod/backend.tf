# Credentials are injected by the infrastructure launcher, never stored here.
# Do not initialize until bucket isolation, existing state ownership and lock behavior are verified.
terraform {
  backend "s3" {
    bucket                      = "sinless-industries"
    key                         = "endless-codex/terraform/prod/cloudflare/terraform.tfstate"
    region                      = "auto"
    endpoints                   = { s3 = "https://9517bf561f1f713ab87d1523193c7cc5.r2.cloudflarestorage.com" }
    use_path_style              = true
    use_lockfile                = true
    skip_credentials_validation = true
    skip_metadata_api_check     = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_s3_checksum            = true
  }
}

terraform {
  required_version = ">= 1.9.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 4.45"
    }
  }
}

resource "cloudflare_zone_settings_override" "hardened" {
  zone_id = var.zone_id

  settings {
    ssl                      = "strict"
    always_use_https         = "on"
    min_tls_version          = "1.3"
    automatic_https_rewrites = "on"
    brotli                   = "on"
    security_level           = "high"
    waf                      = "on"
  }
}

resource "cloudflare_ruleset" "waf_custom" {
  zone_id     = var.zone_id
  name        = "${var.name_prefix}-waf-custom"
  description = "Custom WAF and API abuse protection for Genyxo"
  kind        = "zone"
  phase       = "http_request_firewall_custom"

  rules {
    action      = "block"
    expression  = "(http.request.uri.path contains \"/admin\" and not ip.src in {${join(" ", var.admin_allowed_cidrs)}})"
    description = "Restrict /admin paths to corporate VPN/bastion CIDRs"
    enabled     = true
  }

  rules {
    action      = "managed_challenge"
    expression  = "(cf.threat_score gt 25)"
    description = "Challenge high threat score clients"
    enabled     = true
  }
}

resource "cloudflare_ruleset" "rate_limit" {
  zone_id     = var.zone_id
  name        = "${var.name_prefix}-api-rate-limit"
  description = "Edge rate limiting for Auth and AI API endpoints"
  kind        = "zone"
  phase       = "http_ratelimit"

  rules {
    action      = "block"
    expression  = "(starts_with(http.request.uri.path, \"/api/auth\") or starts_with(http.request.uri.path, \"/auth\"))"
    description = "Protect auth endpoints from credential stuffing"
    enabled     = true
    ratelimit {
      characteristics     = ["cf.colo.id", "ip.src"]
      period              = 60
      requests_per_period = var.auth_rate_limit_rpm
      mitigation_timeout  = 300
    }
  }

  rules {
    action      = "block"
    expression  = "(starts_with(http.request.uri.path, \"/api/chat\"))"
    description = "Limit AI requests per visitor"
    enabled     = true
    ratelimit {
      characteristics     = ["cf.colo.id", "ip.src"]
      period              = 60
      requests_per_period = var.chat_rate_limit_rpm
      mitigation_timeout  = 60
    }
  }
}

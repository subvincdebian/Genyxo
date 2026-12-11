output "waf_ruleset_id" {
  value       = cloudflare_ruleset.waf_custom.id
  description = "Cloudflare custom WAF ruleset ID."
}

output "rate_limit_ruleset_id" {
  value       = cloudflare_ruleset.rate_limit.id
  description = "Cloudflare API rate-limiting ruleset ID."
}

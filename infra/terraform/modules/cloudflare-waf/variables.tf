variable "name_prefix" {
  type        = string
  description = "Resource naming prefix."
}

variable "zone_id" {
  type        = string
  description = "Cloudflare Zone ID for genyxo.com."
}

variable "admin_allowed_cidrs" {
  type        = list(string)
  description = "CIDRs permitted to access /admin endpoints."
  default     = ["10.0.0.0/8"]
}

variable "auth_rate_limit_rpm" {
  type        = number
  description = "Requests per minute allowed per IP on the sign-in paths."
  default     = 30
}

variable "chat_rate_limit_rpm" {
  type        = number
  description = "Requests per minute allowed per IP on the chat API."
  default     = 300
}

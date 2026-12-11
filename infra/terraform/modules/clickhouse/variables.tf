variable "name_prefix" {
  type        = string
  description = "Resource naming prefix."
}

variable "cloud_provider" {
  type        = string
  description = "Cloud provider hosting the ClickHouse service (aws or gcp)."
  default     = "aws"
}

variable "region" {
  type        = string
  description = "Cloud region for ClickHouse service."
}

variable "tier" {
  type        = string
  description = "ClickHouse Cloud tier (production or development)."
  default     = "production"
}

variable "min_total_memory_gb" {
  type        = number
  description = "Minimum total RAM across ClickHouse replicas in GB."
  default     = 24
}

variable "max_total_memory_gb" {
  type        = number
  description = "Maximum autoscaled RAM across ClickHouse replicas in GB."
  default     = 96
}

variable "allowed_cidrs" {
  type = list(object({
    cidr        = string
    description = string
  }))
  description = "PrivateLink / NAT egress CIDR allowlist for ClickHouse."
}

variable "password_hash" {
  type        = string
  description = "SHA-256 hex password hash for the default ClickHouse user."
  sensitive   = true
  default     = ""
}

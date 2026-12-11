variable "name_prefix" {
  type        = string
  description = "Resource naming prefix (e.g. genyxo-prod)."
}

variable "region" {
  type        = string
  description = "AWS region for service-level KMS permissions."
}

variable "deletion_window_in_days" {
  type        = number
  description = "Waiting period before scheduled KMS key deletion."
  default     = 30
}

variable "multi_region" {
  type        = bool
  description = "Enable AWS KMS multi-region primary key for cross-region DR."
  default     = true
}

variable "tags" {
  type        = map(string)
  description = "Common tags applied to KMS resources."
  default     = {}
}

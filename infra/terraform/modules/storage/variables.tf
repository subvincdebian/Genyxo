variable "name_prefix" {
  type        = string
  description = "Resource naming prefix."
}

variable "bucket_suffix" {
  type        = string
  description = "Unique bucket suffix (e.g. media-assets or dr-backups)."
}

variable "kms_key_arn" {
  type        = string
  description = "KMS key ARN for S3 SSE-KMS encryption."
}

variable "access_log_bucket_id" {
  type        = string
  description = "Optional target S3 bucket ID for server access logs."
  default     = ""
}

variable "tags" {
  type        = map(string)
  description = "Common tags applied to storage resources."
  default     = {}
}

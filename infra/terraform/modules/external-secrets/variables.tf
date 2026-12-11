variable "name_prefix" {
  type        = string
  description = "Resource naming prefix."
}

variable "namespace" {
  type        = string
  description = "Kubernetes namespace for External Secrets Operator."
  default     = "external-secrets"
}

variable "chart_version" {
  type        = string
  description = "Pinned External Secrets Operator Helm chart version."
  default     = "0.10.5"
}

variable "oidc_provider_arn" {
  type        = string
  description = "EKS OIDC provider ARN for IRSA."
}

variable "oidc_issuer_host" {
  type        = string
  description = "EKS OIDC issuer host path without https://."
}

variable "allowed_secret_arns" {
  type        = list(string)
  description = "Least-privilege list of AWS Secrets Manager ARNs readable by ESO."
}

variable "kms_key_arn" {
  type        = string
  description = "KMS key ARN used to decrypt Secrets Manager payloads."
}

variable "tags" {
  type        = map(string)
  description = "Common tags applied to ESO IAM resources."
  default     = {}
}

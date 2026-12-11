output "key_arn" {
  value       = aws_kms_key.platform.arn
  description = "ARN of the platform KMS customer-managed key."
}

output "key_id" {
  value       = aws_kms_key.platform.key_id
  description = "ID of the platform KMS customer-managed key."
}

output "alias_arn" {
  value       = aws_kms_alias.platform.arn
  description = "ARN of the KMS key alias."
}

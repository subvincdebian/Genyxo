output "irsa_role_arn" {
  value       = aws_iam_role.eso.arn
  description = "IAM Role ARN bound to External Secrets Operator via IRSA."
}

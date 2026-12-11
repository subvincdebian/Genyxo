output "bucket_id" {
  value       = aws_s3_bucket.artifacts.id
  description = "S3 bucket name/ID."
}

output "bucket_arn" {
  value       = aws_s3_bucket.artifacts.arn
  description = "S3 bucket ARN."
}

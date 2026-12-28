terraform {
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}

data "aws_caller_identity" "current" {}

resource "aws_kms_key" "platform" {
  description             = "${var.name_prefix} multi-region platform encryption key"
  deletion_window_in_days = var.deletion_window_in_days
  enable_key_rotation     = true
  multi_region            = var.multi_region
  policy                  = data.aws_iam_policy_document.kms_policy.json

  tags = merge(var.tags, {
    Name = "${var.name_prefix}-kms"
  })
}

resource "aws_kms_alias" "platform" {
  name          = "alias/${var.name_prefix}-platform"
  target_key_id = aws_kms_key.platform.key_id
}

data "aws_iam_policy_document" "kms_policy" {
  #checkov:skip=CKV_AWS_109:In a key policy the resource "*" means only the key that carries the policy
  #checkov:skip=CKV_AWS_111:In a key policy the resource "*" means only the key that carries the policy
  #checkov:skip=CKV_AWS_356:In a key policy the resource "*" means only the key that carries the policy
  statement {
    sid    = "EnableRootAccountPermissions"
    effect = "Allow"
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"]
    }
    actions   = ["kms:*"]
    resources = ["*"]
  }

  statement {
    sid    = "AllowCloudWatchLogsAndEKS"
    effect = "Allow"
    principals {
      type = "Service"
      identifiers = [
        "logs.${var.region}.amazonaws.com",
        "rds.amazonaws.com",
        "s3.amazonaws.com"
      ]
    }
    actions = [
      "kms:Encrypt",
      "kms:Decrypt",
      "kms:ReEncrypt*",
      "kms:GenerateDataKey*",
      "kms:DescribeKey"
    ]
    resources = ["*"]
  }
}

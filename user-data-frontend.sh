#!/bin/bash
set -euxo pipefail
exec > >(tee /var/log/user-data.log) 2>&1

REGION="us-east-1"
BUCKET=$(aws ssm get-parameter --name /bonzi/bucket --query Parameter.Value --output text --region "$REGION")
BACK_ALB_DNS=$(aws ssm get-parameter --name /bonzi/back-alb-dns --query Parameter.Value --output text --region "$REGION")

dnf install -y nginx

aws s3 sync "s3://${BUCKET}/frontend/site/" /usr/share/nginx/html/ --region "$REGION" --delete
aws s3 cp "s3://${BUCKET}/frontend/nginx.conf.template" /tmp/nginx.conf.template --region "$REGION"
sed "s|__UPSTREAM__|${BACK_ALB_DNS}|" /tmp/nginx.conf.template > /etc/nginx/nginx.conf

nginx -t
systemctl enable nginx
systemctl restart nginx
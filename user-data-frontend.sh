#!/bin/bash
set -euxo pipefail
exec > >(tee /var/log/user-data.log) 2>&1

REGION="us-east-1"
BUCKET=$(aws ssm get-parameter --name /bonzi/bucket --query Parameter.Value --output text --region "$REGION")
BACK_ALB_DNS=$(aws ssm get-parameter --name /bonzi/back-alb-dns --query Parameter.Value --output text --region "$REGION")

dnf install -y nginx amazon-cloudwatch-agent

rm -rf /usr/share/nginx/html/*
aws s3 sync "s3://${BUCKET}/frontend/site/" /usr/share/nginx/html/ --region "$REGION"

aws s3 cp "s3://${BUCKET}/frontend/nginx.conf.template" /tmp/nginx.conf.template --region "$REGION"

sed "s|__UPSTREAM__|${BACK_ALB_DNS}|" /tmp/nginx.conf.template > /etc/nginx/nginx.conf

nginx -t
systemctl enable nginx
systemctl restart nginx

#monitoramento detalhado
TOKEN=$(curl -sS -X PUT \
  "http://169.254.169.254/latest/api/token" \
  -H "X-aws-ec2-metadata-token-ttl-seconds: 21600")

INSTANCE_ID=$(curl -sS \
  -H "X-aws-ec2-metadata-token: $TOKEN" \
  http://169.254.169.254/latest/meta-data/instance-id)

aws ec2 monitor-instances \
  --instance-ids "$INSTANCE_ID" \
  --region "$REGION" || true
  
#config cloudwatch agent
cat > /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json <<'CWCONFIG'
{
  "agent": {
    "metrics_collection_interval": 60,
    "run_as_user": "root"
  },
  "metrics": {
    "namespace": "CWAgent",
    "append_dimensions": {
      "InstanceId": "${aws:InstanceId}",
      "AutoScalingGroupName": "${aws:AutoScalingGroupName}"      
    },

    "aggregation_dimensions": [
      ["AutoScalingGroupName"],
      ["InstanceId"]
    ],

    "metrics_collected": {
      "cpu": {
        "measurement": [
          "cpu_usage_active",
          "cpu_usage_user",
          "cpu_usage_system",
          "cpu_usage_idle",
          "cpu_usage_iowait",
          "cpu_usage_steal"
        ],
        "totalcpu": true,
        "metrics_collection_interval": 60
      },
      "mem": {
        "measurement": [
          "mem_used_percent",
          "mem_available",
          "mem_total"
        ],
        "metrics_collection_interval": 60
      },
      "disk": {
        "measurement": [
          "used_percent"
        ],
        "resources": [
          "/"
        ],
        "metrics_collection_interval": 60
      },
      "diskio": {
        "measurement": [
          "reads",
          "writes",
          "read_bytes",
          "write_bytes"
        ],
        "resources": [
          "*"
        ],
        "metrics_collection_interval": 60
      }
    }
  },
  "logs": {
    "logs_collected": {
      "files": {
        "collect_list": [
          {
            "file_path": "/var/log/nginx/access.log",
            "log_group_name": "/bonzilab/nginx/access",
            "log_stream_name": "{instance_id}"
          },
          {
            "file_path": "/var/log/nginx/error.log",
            "log_group_name": "/bonzilab/nginx/error",
            "log_stream_name": "{instance_id}"
          }
        ]
      }
    }
  }
}
CWCONFIG

#inicia cloudwatch agent
/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
  -a fetch-config \
  -m ec2 \
  -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json \
  -s

systemctl enable amazon-cloudwatch-agent
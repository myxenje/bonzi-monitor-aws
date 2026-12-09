#!/bin/bash
set -euxo pipefail
exec > >(tee /var/log/user-data.log) 2>&1

REGION="us-east-1"
BUCKET=$(aws ssm get-parameter --name /bonzi/bucket --query Parameter.Value --output text --region "$REGION")
SECRET_ID="bonzi/backend"

dnf install -y python3-pip jq amazon-cloudwatch-agent

id bonzi &>/dev/null || useradd --system --home /opt/bonzi --shell /sbin/nologin bonzi

mkdir -p /opt/bonzi/backend /opt/bonzi/database /etc/bonzi /var/log/bonzi

aws s3 sync "s3://${BUCKET}/backend/" /opt/bonzi/backend/ --region "$REGION" --delete
aws s3 sync "s3://${BUCKET}/database/" /opt/bonzi/database/ --region "$REGION" --delete

python3 -m venv /opt/bonzi/venv

/opt/bonzi/venv/bin/pip install --no-cache-dir -r /opt/bonzi/backend/requirements.txt

aws secretsmanager get-secret-value --secret-id "$SECRET_ID" --region "$REGION" \
  --query SecretString --output text \
  | jq -r 'to_entries[] | "\(.key)=\(.value)"' > /etc/bonzi/backend.env

cat >> /etc/bonzi/backend.env <<ENV
DB_PORT=3306
DB_POOL_MAX=5
LOG_FILE=/var/log/bonzi/app.log
ENV

chmod 600 /etc/bonzi/backend.env

#cria arq de log
touch /var/log/bonzi/app.log

chown -R bonzi:bonzi /opt/bonzi /var/log/bonzi
chown root:root /etc/bonzi/backend.env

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
          "used_percent",
          "inodes_free"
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
          "write_bytes",
          "io_time"
        ],
        "resources": [
          "*"
        ],
        "metrics_collection_interval": 60
      },
      "netstat": {
        "measurement": [
          "tcp_established",
          "tcp_time_wait"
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
            "file_path": "/var/log/bonzi/app.log",
            "log_group_name": "/bonzilab/application",
            "log_stream_name": "{instance_id}",
            "timezone": "Local"
          },
          {
            "file_path": "/var/log/messages",
            "log_group_name": "/bonzilab/system",
            "log_stream_name": "{instance_id}",
            "timezone": "Local"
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

#backend service
cat > /etc/systemd/system/bonzi-backend.service <<'UNIT'
[Unit]
Description=Bonzi Monitor backend (gunicorn)
After=network-online.target
Wants=network-online.target

[Service]
User=bonzi
WorkingDirectory=/opt/bonzi/backend
EnvironmentFile=/etc/bonzi/backend.env
ExecStart=/opt/bonzi/venv/bin/gunicorn --bind 0.0.0.0:5000 --workers 1 --threads 4 --access-logfile - --error-logfile - app:app
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now bonzi-backend
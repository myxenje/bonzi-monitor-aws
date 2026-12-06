#!/bin/bash
set -euxo pipefail
exec > >(tee /var/log/user-data.log) 2>&1

BUCKET=$(aws ssm get-parameter --name /bonzi/bucket --query Parameter.Value --output text --region "$REGION")
SECRET_ID="bonzi/backend"
REGION="us-east-1"

dnf install -y python3-pip jq

id bonzi &>/dev/null || useradd --system --home /opt/bonzi --shell /sbin/nologin bonzi
mkdir -p /opt/bonzi/backend /etc/bonzi /var/log/bonzi

aws s3 sync "s3://${BUCKET}/backend/" /opt/bonzi/backend/ --region "$REGION" --delete
aws s3 sync "s3://${BUCKET}/database/" /opt/bonzi/database/ --region "$REGION" --delete

python3 -m venv /opt/bonzi/venv
/opt/bonzi/venv/bin/pip install --no-cache-dir -r /opt/bonzi/backend/requirements.txt

aws secretsmanager get-secret-value --secret-id "$SECRET_ID" --region "$REGION" \
  --query SecretString --output text \
  | jq -r 'to_entries[] | "\(.key)=\(.value)"' > /etc/bonzi/backend.env
cat >> /etc/bonzi/backend.env <<ENV
DB_PORT=3306
DB_POOL_MAX=10
LOG_FILE=/var/log/bonzi/app.log
ENV
chmod 600 /etc/bonzi/backend.env
chown -R bonzi:bonzi /opt/bonzi /var/log/bonzi
chown root:root /etc/bonzi/backend.env

cat > /etc/systemd/system/bonzi-backend.service <<'UNIT'
[Unit]
Description=Bonzi Monitor backend (gunicorn)
After=network-online.target
Wants=network-online.target

[Service]
User=bonzi
WorkingDirectory=/opt/bonzi/backend
EnvironmentFile=/etc/bonzi/backend.env
ExecStart=/opt/bonzi/venv/bin/gunicorn --bind 0.0.0.0:5000 --workers 2 --threads 4 --access-logfile - --error-logfile - app:app
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now bonzi-backend
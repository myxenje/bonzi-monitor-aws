#!/usr/bin/env python3
"""
Inicializa o RDS (rodar UMA vez, de dentro de uma EC2 do backend via SSM):
Uso: /opt/bonzi/venv/bin/python db_init.py <bucket> <secret-id> [usuario-master]
A senha do master e pedida no terminal (Secrets Manager > rds!db-... > Retrieve).
"""

import getpass, json, re, subprocess, sys
import pymysql
from pymysql.constants import CLIENT

bucket, secret_id = sys.argv[1], sys.argv[2]
master_user = sys.argv[3] if len(sys.argv) > 3 else "admin"
REGION = "us-east-1"


def aws(*args):
    return subprocess.check_output(["aws", *args, "--region", REGION], text=True)


def s3_text(key):
    return subprocess.check_output(["aws", "s3", "cp", f"s3://{bucket}/{key}", "-"], text=True)


cfg = json.loads(aws("secretsmanager", "get-secret-value", "--secret-id", secret_id,
                     "--query", "SecretString", "--output", "text"))
app_user, app_pass, db_name = cfg["DB_USER"], cfg["DB_PASSWORD"], cfg["DB_NAME"]
if not re.fullmatch(r"[A-Za-z0-9_]+", app_user) or db_name != "bonzi":
    sys.exit("DB_USER deve ser alfanumerico e DB_NAME deve ser 'bonzi' (o schema.sql fixa esse nome).")

conn = pymysql.connect(host=cfg["DB_HOST"], port=3306, user=master_user,
                       password=getpass.getpass("Senha do master do RDS: "),
                       charset="utf8mb4", client_flag=CLIENT.MULTI_STATEMENTS, autocommit=True)


def run_script(sql):
    with conn.cursor() as cur:
        cur.execute(sql)
        while cur.nextset():
            pass


run_script(s3_text("database/schema.sql"))
print("schema OK")

with conn.cursor() as cur:
    cur.execute(f"CREATE USER IF NOT EXISTS '{app_user}'@'%%' IDENTIFIED BY %s", (app_pass,))
    cur.execute(f"ALTER USER '{app_user}'@'%%' IDENTIFIED BY %s", (app_pass,))
    cur.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON `{db_name}`.* TO '{app_user}'@'%'")
    cur.execute(f"SELECT COUNT(*) FROM `{db_name}`.bonzi_phrases")
    empty = cur.fetchone()[0] == 0
print("usuario da aplicacao OK")

if empty:
    run_script(s3_text("database/seed.sql"))
    print("seed carregado")
else:
    print("seed ignorado (tabela ja tem dados)")
conn.close()
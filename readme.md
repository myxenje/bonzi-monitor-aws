# 🐒 Bonzi Monitor AWS

## 📖 Sobre o projeto

Aplicação web desenvolvida para **teste de stress em instâncias EC2 e RDS**, criada como **laboratório de monitoramento avançado com CloudWatch na AWS**. O "Bonzi Buddy" faz testes de stress, enche a tela de Bonzis enquanto consome **CPU e RAM** do backend, fazendo o **Auto Scaling** reagir e os **alarmes e dashboards do CloudWatch** se moverem em tempo real.

O **objetivo** do projeto é montar uma arquitetura AWS com **mais controle sobre a infraestrutura subjacente** (EC2 + ALB + Auto Scaling + RDS, em vez de serviços totalmente gerenciados), com **alto nível de monitoramento e observabilidade**, para **treinar, melhorar e testar habilidades de monitoramento**. Toda a infraestrutura é descrita como código (**CloudFormation** com *nested stacks*) e implantada por um pipeline de **CI/CD com GitHub Actions** autenticado via **OIDC**.

![AWS](https://img.shields.io/badge/AWS-232F3E?style=for-the-badge&logo=amazonwebservices&logoColor=white)
![EC2](https://img.shields.io/badge/EC2-FF9900?style=for-the-badge&logo=amazonec2&logoColor=white)
![RDS](https://img.shields.io/badge/RDS_MySQL-527FFF?style=for-the-badge&logo=amazonrds&logoColor=white)
![ELB](https://img.shields.io/badge/ALB-8C4FFF?style=for-the-badge&logo=awselasticloadbalancing&logoColor=white)
![CloudWatch](https://img.shields.io/badge/CloudWatch-FF4F8B?style=for-the-badge&logo=amazoncloudwatch&logoColor=white)
![CloudFormation](https://img.shields.io/badge/CloudFormation-E7157B?style=for-the-badge&logo=awscloudformation&logoColor=white)
![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-000000?style=for-the-badge&logo=flask&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-4479A1?style=for-the-badge&logo=mysql&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-009639?style=for-the-badge&logo=nginx&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)

---

## 📋 Visão geral

| Item | Detalhe |
|---|---|
| **Aplicação** | Chat com o Bonzi, piadas, ranking de bananas, painel de status e **teste de stress de CPU e RAM** |
| **Frontend** | HTML, CSS e JavaScript puros servidos pelo **Nginx** (que também faz *proxy* de `/api/` para o backend) |
| **Backend** | **Python / Flask** com pool de conexões MySQL (`PyMySQL` + `DBUtils`), logs em JSON |
| **Banco de dados** | **Amazon RDS MySQL** (`db.t4g.micro`, Single-AZ, criptografado) |
| **Computação** | **EC2** em subnets privadas: front `t3.micro` e back `t3.small`, 2 instâncias por camada (1 por AZ) |
| **Balanceamento** | 2 **Application Load Balancers**: `bonzi-alb-front` (público) e `bonzi-alb-back` (interno) |
| **Escalabilidade** | **Auto Scaling Groups** (`ASG-FRONT` e `ASG-BACK`) com *step scaling*: mínimo 2, desejado 2, máximo 4 |
| **Observabilidade** | **CloudWatch Agent** (CPU, RAM, disco, logs), monitoramento detalhado (1 min), alarmes e dashboard |
| **Segurança** | Security Groups encadeados, IAM com menor privilégio, **Secrets Manager**, **Parameter Store** e **OIDC** |
| **IaC** | AWS CloudFormation com *nested stacks* |
| **CI/CD** | GitHub Actions: deploy a cada `push` na branch `cicd-aws` |
| **Ambiente local** | Docker Compose (MySQL + backend + frontend) |
| **Região** | `us-east-1` (N. Virginia) |

---

## 🏗 Arquitetura

![Arquitetura do Bonzi Monitor](docs/images/arq-bonzi-monitor-aws.png)

O diagrama em draw.io está em [`docs/images/arq-bonzi-monitor-aws.drawio`](docs/images/arq-bonzi-monitor-aws.drawio) e pode ser aberto em [app.diagrams.net](https://app.diagrams.net).

### 🔄 Caminho de uma requisição

1. O usuário acessa o DNS do **`bonzi-alb-front`** (internet-facing, listener `80`) pelo **Internet Gateway**.
2. O ALB encaminha para as instâncias **EC2 front** (subnets privadas, uma por AZ) na porta `80`, com *health check* em `/healthz`.
3. O **Nginx** entrega o site estático e, nas chamadas para `/api/`, faz *proxy* para o DNS do **`bonzi-alb-back`** (interno).
4. O ALB interno encaminha para as instâncias **EC2 back** na porta `5000`, com *health check* em `/api/health` (que também valida a conexão com o banco).
5. A API **Flask** consulta e grava no **RDS MySQL** (porta `3306`).
6. As instâncias saem para a internet (instalação de pacotes) pelo **NAT Gateway** e acessam o **S3** pelo **Gateway Endpoint**, sem passar pela internet.

### 🌐 Rede (VPC)

| Recurso | Detalhe |
|---|---|
| **VPC** | `bonzi-vpc` · `10.0.0.0/16` |
| **Availability Zones** | `us-east-1a` e `us-east-1b` |
| **Subnets públicas** | `bonzi-public-a` · `10.0.1.0/24` (AZ A) e `bonzi-public-b` · `10.0.11.0/24` (AZ B) |
| **Subnets privadas** | `bonzi-private-a` · `10.0.2.0/24` (AZ A) e `bonzi-private-b` · `10.0.22.0/24` (AZ B) |
| **Internet Gateway** | `bonzi-igw` |
| **NAT Gateway** | `bonzi-nat-gateway` (com Elastic IP), na subnet pública A |
| **VPC Endpoint** | Gateway Endpoint do **S3** |
| **Route tables** | `bonzi-public-rtb` (`0.0.0.0/0` > IGW) e `bonzi-private-rt` (`0.0.0.0/0` > NAT + endpoint S3) |

> As instâncias EC2 e o RDS ficam **somente em subnets privadas**. A única porta de entrada da internet é o ALB front.

### 🔒 Security Groups (encadeados)

Cada Security Group só aceita tráfego vindo do grupo anterior da cadeia:

| Security Group | Porta de entrada | Origem permitida |
|---|---|---|
| `bonzi-sg-alb-front` | `80` | `0.0.0.0/0` |
| `bonzi-sg-ec2-front` | `80` | `bonzi-sg-alb-front` |
| `bonzi-sg-alb-back` | `80` | `bonzi-sg-ec2-front` |
| `bonzi-sg-ec2-back` | `5000` | `bonzi-sg-alb-back` |
| `bonzi-sg-rds` | `3306` | `bonzi-sg-ec2-back` |

As regras de saída (*egress*) também são restritas: por exemplo, o `bonzi-sg-rds` não tem saída liberada, e o `bonzi-sg-ec2-back` só sai para o RDS (`3306`) e para `80/443` (pacotes e APIs da AWS).

### ⚖️ Application Load Balancers

| ALB | Esquema | Listener | Target Group | Health check |
|---|---|---|---|---|
| `bonzi-alb-front` | Internet-facing | `80` | porta `80` | `/healthz` |
| `bonzi-alb-back` | Interno | `80` | porta `5000` | `/api/health` |

Os dois usam intervalo de 30 s, *timeout* de 5 s, 2 checagens para ficar saudável e 3 para ficar *unhealthy*.

### 📈 Auto Scaling

| Item | `ASG-FRONT` | `ASG-BACK` |
|---|---|---|
| **Subnets** | Privadas A e B | Privadas A e B |
| **Instância** | `t3.micro` | `t3.small` |
| **Mínimo / Desejado / Máximo** | 2 / 2 / 4 | 2 / 2 / 4 |
| **Health check** | ELB (grace period de 600 s) | ELB (grace period de 600 s) |
| **Política** | *Step scaling*: **+1 instância** | *Step scaling*: **+1 instância** |
| **Warm-up** | 300 s | 300 s |

A política dispara quando o alarme do CloudWatch usa uma **métrica composta** (*metric math*) que combina CPU e RAM:

```text
IF(cpu > 30, IF(mem > 30, 1, 0), 0)  >= 1   por 2 períodos consecutivos de 60 s
```

Ou seja, só escala quando **CPU e RAM estão acima de 30% ao mesmo tempo**, evitando escalar por um único recurso.

### 🗄 Banco de dados

| Item | Detalhe |
|---|---|
| **Engine** | MySQL (RDS) |
| **Classe** | `db.t4g.micro` |
| **Implantação** | **Single-AZ**, com *DB Subnet Group* nas 2 subnets privadas |
| **Storage** | 20 GB `gp3`, criptografado |
| **Acesso** | Privado (`PubliclyAccessible: false`), somente pelo `bonzi-sg-ec2-back` |
| **Senha** | Resolvida pelo **Secrets Manager** (`bonzi/backend`) no CloudFormation |
| **Exclusão** | `DeletionPolicy: Snapshot` (gera snapshot ao excluir a stack) |

Tabelas (`database/schema.sql`): `bonzi_phrases`, `bonzi_messages` e `bonzi_bananas`.

---

## 🧪 Teste de stress

O endpoint `POST /api/stress` consome **CPU e RAM** do backend de forma controlada, para gerar carga real nas métricas do CloudWatch. No site, o botão de stress também faz aparecer vários Bonzis na tela (um por requisição, em intensidade crescente).

| Característica | Detalhe |
|---|---|
| **Ativação** | Variável `STRESS_TEST_ENABLED=true` (desligado por padrão) |
| **Autenticação** | Header `X-Stress-Token`, comparado com `STRESS_TEST_TOKEN` (`secrets.compare_digest`) |
| **Intensidade** | `level` de **1 a 10** |
| **CPU** | *Busy loop* de `0,05 s × level` por requisição |
| **RAM** | Aloca `640 KB × level` por requisição, limitado a **32 MB** por *worker* |
| **Limpeza** | A memória é liberada automaticamente **6 s** após a última requisição, ou ao enviar `{"action": "stop"}` |
| **Proteção** | Apenas uma carga por vez por *worker* (`429` se ocupado) |

```bash
# Exemplo (via ALB front, que repassa /api/ ao backend)
curl -X POST "http://<DNS_DO_ALB_FRONT>/api/stress" \
  -H "Content-Type: application/json" \
  -H "X-Stress-Token: <SEU_TOKEN>" \
  -d '{"action": "load", "level": 5}'

# Parar
curl -X POST "http://<DNS_DO_ALB_FRONT>/api/stress" \
  -H "Content-Type: application/json" \
  -H "X-Stress-Token: <SEU_TOKEN>" \
  -d '{"action": "stop"}'
```

> ⚠️ O teste de stress serve **apenas para o laboratório**. Mantenha `STRESS_TEST_ENABLED=false` fora dos testes e nunca versione o token.

### 🔌 Endpoints da API

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/health` | Health check (valida o banco). `503` se o banco estiver indisponível |
| `GET` | `/api/joke` | Piada aleatória do Bonzi |
| `POST` | `/api/chat` | Envia uma mensagem e recebe a resposta do Bonzi |
| `GET` | `/api/messages` | Histórico do chat |
| `POST` | `/api/banana` | Dá uma banana ao usuário |
| `GET` | `/api/ranking` | Ranking de bananas |
| `GET` | `/api/stats` | Estatísticas exibidas no painel de monitoramento |
| `POST` | `/api/stress` | Teste de stress (protegido por token) |

---

## 🔭 Monitoramento e observabilidade

| Camada | O que é coletado |
|---|---|
| **EC2 (CloudWatch Agent)** | `cpu_usage_active/user/system/idle/iowait/steal`, `mem_used_percent`, `mem_available`, `mem_total`, `disk used_percent` e `diskio`, a cada 60 s, no namespace `CWAgent` (dimensões `InstanceId` e `AutoScalingGroupName`) |
| **EC2 (monitoramento detalhado)** | Métricas nativas em intervalos de 1 minuto (`aws ec2 monitor-instances` e `Monitoring: Enabled` no Launch Template) |
| **Logs (Nginx)** | `/bonzilab/nginx/access` e `/bonzilab/nginx/error`, um *stream* por instância |
| **Logs (API)** | Log em JSON (`/var/log/bonzi/app.log`), com latência do banco em cada requisição |
| **ALB** | `RequestCount`, `TargetResponseTime`, `HealthyHostCount` por AZ |
| **Auto Scaling** | `GroupDesiredCapacity`, `GroupInServiceInstances`, `GroupPendingInstances`, `GroupTerminatingInstances` |
| **RDS** | `CPUUtilization`, `FreeableMemory`, `FreeStorageSpace`, `ReadThroughput` |
| **Alarmes** | `bonzi-front-cpu-memory-high` e `bonzi-back-cpu-memory-high` (acionam o *step scaling*) |

O dashboard **`bonzi-monitor`** reúne tudo em uma tela: CPU e RAM por instância (front e back), ALBs, ASGs, RDS e o estado dos alarmes.

---

## 🛡 Segurança e IAM

- **Menor privilégio:** as EC2 usam o *Instance Profile* `ec2-bonzi`, com acesso apenas ao que precisam (S3 de artefatos, Parameter Store, Secrets Manager e CloudWatch).
- **Sem segredos no repositório:** senhas e token de stress ficam no **Secrets Manager** (`bonzi/backend`) e os endereços/nomes no **Parameter Store** (`/bonzi/*`). O `.env` local está no `.gitignore`.
- **IMDSv2 obrigatório** nos Launch Templates (`HttpTokens: required`).
- **OIDC no GitHub Actions:** o pipeline assume uma IAM Role temporária, **sem access keys** armazenadas.
- **Service role do CloudFormation:** o deploy usa uma role dedicada (`--role-arn`).
- **Rede privada:** EC2 e RDS sem IP público, e Security Groups encadeados.

---

## 🛠 Ferramentas e tecnologias

| Categoria | Ferramentas |
|---|---|
| **Backend** | Python 3.12, Flask, Gunicorn, PyMySQL, DBUtils |
| **Frontend** | HTML, CSS, JavaScript, Nginx |
| **Banco** | MySQL 8 (RDS e local) |
| **Contêineres (local)** | Docker e Docker Compose |
| **AWS** | EC2, VPC, ALB, Auto Scaling, RDS, CloudWatch, S3, IAM, Secrets Manager, Systems Manager (Parameter Store), CloudFormation |
| **IaC** | CloudFormation (*nested stacks*) e `cfn-lint` |
| **CI/CD** | GitHub Actions |

---

## 📁 Estrutura do projeto

```text
bonzi-monitor-aws/
├── .github/
│   └── workflows/
│       └── deploy.yml              # Pipeline CI/CD (validação, empacotamento e deploy)
├── backend/
│   ├── app.py                      # API Flask (chat, ranking, health e stress)
│   ├── Dockerfile
│   └── requirements.txt
├── database/
│   ├── db_init.py                  # Inicializa o RDS (rodar uma vez, de dentro de uma EC2 back)
│   ├── schema.sql                  # Tabelas
│   └── seed.sql                    # Frases do Bonzi
├── docs/
│   └── images/                     # Diagrama de arquitetura e evidências
├── frontend/
│   ├── Dockerfile
│   ├── nginx.conf.template         # Nginx na AWS (upstream = ALB back)
│   ├── nginx.local.conf            # Nginx no Docker Compose
│   └── site/
│       ├── index.html
│       ├── app.js
│       ├── style.css
│       └── images/                 # Bonzis
├── infrastructure/
│   ├── main.yaml                   # Stack principal (orquestra as nested stacks)
│   ├── packaged.yaml               # Gerado pelo pipeline (aws cloudformation package)
│   └── templates/
│       ├── network.yaml            # VPC, subnets, IGW, NAT e Endpoint S3
│       ├── security-groups.yaml    # Security Groups encadeados
│       ├── load-balancers.yaml     # ALBs, Target Groups, Listeners e parâmetros SSM
│       ├── database.yaml           # RDS MySQL e DB Subnet Group
│       ├── launch-templates.yaml   # Launch Templates front e back (user-data)
│       ├── auto-scaling.yaml       # ASG-FRONT e ASG-BACK
│       └── scaling-cloudwatch.yaml # Políticas de scaling e alarmes
├── .env.example                    # Modelo de variáveis de ambiente
├── .gitignore
├── docker-compose.yml              # Ambiente local (MySQL + backend + frontend)
├── user-data-backend.sh            # Bootstrap das EC2 back
├── user-data-frontend.sh           # Bootstrap das EC2 front
└── README.md
```

---

## 🧱 Infraestrutura como código (CloudFormation)

Toda a infraestrutura é descrita em YAML e dividida em **nested stacks**, orquestradas pelo `main.yaml` (stack `bonzi-monitor`):

| Stack | Template | Recursos |
|---|---|---|
| `NetworkStack` | `templates/network.yaml` | VPC, 4 subnets, IGW, NAT Gateway, route tables e Endpoint S3 |
| `SecurityGroupsStack` | `templates/security-groups.yaml` | 5 Security Groups encadeados |
| `LoadBalancersStack` | `templates/load-balancers.yaml` | 2 ALBs, Target Groups, Listeners e parâmetros no SSM |
| `DatabaseStack` | `templates/database.yaml` | RDS MySQL e DB Subnet Group |
| `LaunchTemplatesStack` | `templates/launch-templates.yaml` | Launch Templates front (`t3.micro`) e back (`t3.small`) |
| `AutoScalingStack` | `templates/auto-scaling.yaml` | `ASG-FRONT` e `ASG-BACK` |
| `ScalingCloudWatchStack` | `templates/scaling-cloudwatch.yaml` | Políticas *step scaling* e alarmes do CloudWatch |

**Saídas da stack principal:** `FrontLoadBalancerDNS`, `BackLoadBalancerDNS`, `DatabaseEndpoint`, `FrontASG` e `BackASG`.

---

## ⚙️ CI/CD com GitHub Actions

O workflow [`deploy.yml`](.github/workflows/deploy.yml) (**BonziMonitor - CI/CD**) roda a cada `push` na branch **`cicd-aws`** (ignorando `readme.md` e `docs/**`), em *pull requests* para essa branch e também manualmente (`workflow_dispatch`). O deploy na AWS só acontece em `push` na `cicd-aws`.

```mermaid
flowchart LR
    A[push na cicd-aws] --> B["Validar app e infra<br/>(cfn-lint, compileall, docker build)"]
    B --> C["Testar autenticação<br/>AWS OIDC"]
    C --> D["Empacotar e validar<br/>CloudFormation"]
    D --> E["Publicar aplicação<br/>no S3"]
    E --> F["Deploy da<br/>infraestrutura AWS"]
```

| Job | O que faz |
|---|---|
| **Validar app e infra** | `cfn-lint` nos templates, validação de sintaxe Python e *build* das imagens Docker de backend e frontend |
| **Testar autenticação AWS OIDC** | Assume a IAM Role via OIDC e valida a identidade (`aws sts get-caller-identity`) |
| **Empacotar e validar CloudFormation** | `aws cloudformation package` envia as *nested stacks* ao S3, gera o `packaged.yaml` e o valida com `cfn-lint` |
| **Publicar aplicação no S3** | `aws s3 sync` do `backend/`, `database/`, `frontend/site/` e do `nginx.conf.template` |
| **Deploy da infraestrutura AWS** | `aws cloudformation deploy` da stack `bonzi-monitor`, usando a *service role* do CloudFormation |

### 🔐 Variáveis necessárias (Settings > Secrets and variables > Actions > **Variables**)

| Variável | Descrição |
|---|---|
| `AWS_ROLE_ARN` | Role assumida pelo GitHub Actions via OIDC |
| `BONZI_ARTIFACTS_BUCKET` | Bucket S3 que recebe o código da aplicação |
| `CLOUDFORMATION_ROLE_ARN` | Role que o CloudFormation usa para criar os recursos |

### ✅ Pré-requisitos para o primeiro deploy

Estes recursos **não são criados pelo pipeline** e precisam existir antes:

1. **Bucket S3** `bonzi-monitor-artifacts` (usado para os templates empacotados e para o código da aplicação).
2. **Identity Provider OIDC** do GitHub na conta e a role referenciada em `AWS_ROLE_ARN`.
3. **Service role** do CloudFormation (`CLOUDFORMATION_ROLE_ARN`) com permissão para criar os recursos da stack.
4. **IAM Instance Profile** `ec2-bonzi`, com as permissões mínimas das EC2.
5. **Secret** `bonzi/backend` no Secrets Manager, com as chaves `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `STRESS_TEST_ENABLED` e `STRESS_TEST_TOKEN`.
6. **Parâmetro** `/bonzi/bucket` no Parameter Store, com o nome do bucket de artefatos.
7. As **3 variáveis** acima cadastradas no repositório.

Depois que a stack for criada, atualize `DB_HOST` no secret com o **endpoint do RDS** (output `DatabaseEndpoint`) e rode o `database/db_init.py` **uma vez**, de dentro de uma EC2 back (via Session Manager), para criar as tabelas e o usuário da aplicação:

```bash
/opt/bonzi/venv/bin/python /opt/bonzi/database/db_init.py <bucket> bonzi/backend
```

---

## 💻 Desenvolvimento local

O ambiente local sobe **MySQL**, **backend** e **frontend** com Docker Compose, sem precisar da AWS.

**Requisitos:** Docker e Docker Compose.

```bash
# 1. Clonar o repositório
git clone https://github.com/myxenje/bonzi-monitor-aws.git
cd bonzi-monitor-aws

# 2. Configurar as variáveis de ambiente
cp .env.example .env             # Windows: copy .env.example .env
# edite o .env com suas senhas (DB_HOST deve ser "mysql")

# 3. Subir os serviços
docker compose up -d --build
```

Acesse **http://localhost:8080**.

| Serviço | Porta |
|---|---|
| Frontend (Nginx) | `8080` |
| MySQL (somente `127.0.0.1`) | `3307` |
| Backend | `5000` (interno à rede do Compose) |

**Variáveis do `.env`:**

| Variável | Descrição |
|---|---|
| `MYSQL_ROOT_PASSWORD` | Senha root do MySQL local |
| `MYSQL_DATABASE` | Nome do banco (`bonzi`) |
| `MYSQL_USER` / `DB_USER` | Usuário da aplicação |
| `DB_PASSWORD` | Senha da aplicação |
| `DB_HOST` | Host do banco (`mysql` no Compose) |
| `STRESS_TEST_ENABLED` | `true` para habilitar o teste de stress |
| `STRESS_TEST_TOKEN` | Token exigido no header `X-Stress-Token` |

---

## 🚀 Usando na AWS

Depois do deploy, obtenha o DNS do ALB front:

```bash
aws cloudformation describe-stacks \
  --stack-name bonzi-monitor \
  --region us-east-1 \
  --query "Stacks[0].Outputs[?OutputKey=='FrontLoadBalancerDNS'].OutputValue" \
  --output text
```

Abra `http://<DNS_DO_ALB_FRONT>` no navegador. No painel de status, a API e o banco devem aparecer como **Online** e **Conectado**.

> ⚠️ Os ALBs usam **HTTP (porta 80)**. O navegador mostrará "Não seguro". Para HTTPS, veja os próximos passos.

### Roteiro de laboratório sugerido

1. Abra o dashboard **`bonzi-monitor`** no CloudWatch.
2. No site, ative o **teste de stress** (informe o token).
3. Acompanhe a **CPU e a RAM** das instâncias subirem acima de 30%.
4. Após 2 períodos de 60 s, o alarme entra em `ALARM` e o **ASG** adiciona uma instância (observe `GroupPendingInstances` e `GroupInServiceInstances`).
5. Veja os **ALBs** (`RequestCount`, `TargetResponseTime`, `HealthyHostCount`) e o **RDS** reagindo.
6. Pare o stress e observe as métricas voltarem ao normal.

---

## 📸 Evidências do projeto em execução

### Teste de stress
Site do Bonzi Monitor com o teste de stress ativo e o painel de status (API online, banco conectado, latência).

![Teste de stress](docs/images/stress-test-bonzi.png)

### Dashboard do CloudWatch
CPU e RAM por instância (front e back), com o dashboard `bonzi-monitor`.

![CloudWatch 1](docs/images/cloudwatch-1.png)

ALBs, ASGs, RDS e alarmes do Auto Scaling.

![CloudWatch 2](docs/images/cloudwatch-2.png)

### Auto Scaling
`ASG-FRONT` e `ASG-BACK` com 2 instâncias saudáveis e as políticas de *step scaling* (CPU e RAM acima de 30%).

![Auto Scaling](docs/images/autoscaling.png)

### Load Balancers
`bonzi-alb-front` (internet-facing) e `bonzi-alb-back` (interno), distribuídos nas duas AZs.

![Load Balancers](docs/images/load-balancers.png)

### VPC
Resource map com subnets públicas e privadas, route tables, IGW, NAT Gateway e Endpoint S3.

![VPC](docs/images/vpc.png)

### Security Groups
Os 5 Security Groups do projeto, mais o `default`.

![Security Groups](docs/images/security-groups.png)

### CloudFormation
Stack principal e as *nested stacks* implantadas (`CREATE_COMPLETE`).

![CloudFormation](docs/images/stacks-cloudformation.png)

### GitHub Actions
Pipeline executado com sucesso: validação, OIDC, empacotamento, publicação no S3 e deploy.

![GitHub Actions](docs/images/github-actions.png)

---

## 🧹 Remover e recriar o ambiente

Para evitar custos, **exclua a stack** quando terminar o laboratório. As nested stacks, ALBs, ASGs, instâncias e o NAT Gateway são removidos juntos.

```bash
aws cloudformation delete-stack --stack-name bonzi-monitor --region us-east-1
aws cloudformation wait stack-delete-complete --stack-name bonzi-monitor --region us-east-1
```

> A exclusão também pode ser feita pelo console: **CloudFormation > Stacks > bonzi-monitor > Delete**.

**Atenção a custos:** o **NAT Gateway**, os **ALBs** e o **RDS** cobram enquanto existirem. Como o RDS tem `DeletionPolicy: Snapshot`, um **snapshot final** é criado e continua gerando custo até ser apagado.

**Não fazem parte da stack** e continuam existindo: o bucket S3 de artefatos, o secret, os parâmetros `/bonzi/*` criados manualmente, o Instance Profile `ec2-bonzi` e os recursos de OIDC/IAM.

### Recriando

1. No GitHub, abra **Actions > BonziMonitor - CI/CD**.
2. Clique em **Run workflow** (disparo manual) ou faça um novo `push` na `cicd-aws`.
3. Aguarde o deploy terminar (a stack volta a `CREATE_COMPLETE`, em torno de 14 minutos).
4. Atualize o `DB_HOST` no secret com o novo endpoint do RDS e rode o `db_init.py` de novo.

---

## 👨‍💻 Autor

Michel Cardoso

Projeto desenvolvido para fins de estudo e prática de **monitoramento e observabilidade avançada na AWS**, infraestrutura como código, Auto Scaling e CI/CD.
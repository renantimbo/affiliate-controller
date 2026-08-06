# Affiliate Controller — versão standalone (fora do claude.ai)

App de gerador de anúncios + dashboard financeiro, rodando 100% na sua
máquina: frontend em React e backend em Python (FastAPI) salvando os
dados num arquivo SQLite local (`backend/affiliate_controller.db`), em formato
JSON.

```
affiliate-controller/
  backend/     -> servidor Python (FastAPI + SQLite)
  frontend/    -> app React (idêntico ao usado no claude.ai)
```

## Como os dados são salvos

O frontend nunca grava nada sozinho: toda vez que algo muda (cadastra
produto, lança um mês no dashboard, marca um item do checklist), ele
chama o backend via HTTP. O backend grava num arquivo SQLite local, numa
tabela bem simples (chave + valor em texto JSON) — então é um banco de
dados de verdade, mas guardando os dados como JSON, sem precisar de
tabelas relacionais complexas.

Isso quer dizer: **enquanto o backend não estiver rodando, o frontend
não consegue salvar nada.** Sempre suba os dois.

## 1. Rodar o backend

Pré-requisito: Python 3.9 ou mais novo.

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # no Windows: venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

O servidor sobe em `http://127.0.0.1:8000`. Pra conferir que está no ar:

```bash
curl http://127.0.0.1:8000/api/health
# {"status":"ok"}
```

O arquivo `affiliate_controller.db` é criado automaticamente na primeira vez
que rodar — é ele que guarda tudo. **Faça backup desse arquivo de vez
em quando** (copiar pra uma pasta seguro já resolve).

## 2. Rodar o frontend

Pré-requisito: Node.js 20.19+ (ou 22.12+) — exigido pelo Vite 8.

Em outro terminal (deixe o backend rodando no primeiro):

```bash
cd frontend
npm install
npm run dev
```

Abra `http://localhost:5173` no navegador. Pronto — é o mesmo app que
você já usava no claude.ai, só que salvando no seu computador.

## Rodar em portas diferentes

Se quiser que o backend rode em outra porta, ajuste em duas pontas:

1. `backend/main.py`, na última linha (`uvicorn.run(..., port=8000)`)
2. Crie um arquivo `frontend/.env` com:
   ```
   VITE_API_BASE=http://127.0.0.1:8000
   ```
   (troque a porta pra mesma que usou no backend)

## Gerar uma versão pronta pra produção (opcional)

```bash
cd frontend
npm run build
npm run preview   # serve a versão de produção localmente
```

## Backup

O app já tem um botão **Backup** no cabeçalho que baixa um `.json` com
todos os seus dados, independente do banco SQLite — é uma segunda
camada de segurança, útil pra levar os dados pra outro computador ou
recuperar se o arquivo `.db` for corrompido.

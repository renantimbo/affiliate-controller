"""Entrypoint do backend do Affiliate Controller.

A aplicação é um "banco de chave/valor" simples (FastAPI + SQLite) que imita a
interface get/set/delete/list do storage de artifacts do claude.ai, só que
persistindo localmente. O código está organizado no pacote `app/`:

    app/config.py      -> caminhos, metadados da API e CORS
    app/database.py    -> conexão SQLite e criação da tabela
    app/repository.py  -> acesso a dados do kv_store (sem FastAPI)
    app/schemas.py     -> modelos de entrada/saída (pydantic)
    app/routers/       -> rotas HTTP (health e storage)
    app/__init__.py    -> create_app() + lifespan

Este módulo só expõe `app` para o uvicorn e permite rodar diretamente.

Rodar:
    pip install -r requirements.txt
    python main.py
(ou: uvicorn main:app --reload --port 8000)
"""

from app import create_app

app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)

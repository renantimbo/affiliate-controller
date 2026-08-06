"""Gera um refresh_token OAuth para o Google Ads (modo legado).

Preferível: use o botão "Conectar Google Ads" na aba do app (fluxo OAuth web).

Uso manual (na pasta backend/, com o venv ativo):

  1. Baixe o JSON do OAuth Client (tipo "App para computador") no Google Cloud.
  2. Salve como backend/client_secret.json (não versione — já está no .gitignore).
  3. Rode: python scripts/generate_refresh_token.py
  4. Copie o refresh_token exibido para GOOGLE_ADS_REFRESH_TOKEN no backend/.env
  5. Reinicie o backend (python main.py)

O client_id e client_secret do JSON devem ser os mesmos já presentes no .env.
"""

from pathlib import Path

from google_auth_oauthlib.flow import InstalledAppFlow

SCOPES = ["https://www.googleapis.com/auth/adwords"]
SECRETS = Path(__file__).resolve().parent.parent / "client_secret.json"


def main():
    if not SECRETS.is_file():
        raise SystemExit(
            f"Arquivo não encontrado: {SECRETS}\n"
            "Baixe o JSON do OAuth Client (Desktop) no Google Cloud e salve nesse caminho."
        )

    flow = InstalledAppFlow.from_client_secrets_file(str(SECRETS), scopes=SCOPES)
    creds = flow.run_local_server(port=0, prompt="consent")

    print("\n==== COPIE PARA backend/.env ====")
    print(f"GOOGLE_ADS_REFRESH_TOKEN={creds.refresh_token}")
    print("\nReinicie o backend após salvar.")


if __name__ == "__main__":
    main()

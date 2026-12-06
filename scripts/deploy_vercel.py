"""Déploie un dossier sur Vercel par l'API REST, sans passer par le CLI.

Usage :
    python3 scripts/deploy_vercel.py <dossier> <projet> [framework]

Exemple (depuis la racine du dépôt) :
    python3 scripts/deploy_vercel.py . terra vite

Jeton : variable VERCEL_TOKEN, sinon celui du CLI Vercel (`vercel login`).
Équipe : variable VERCEL_TEAM_ID (facultative, compte personnel sinon).
Les fichiers .env*, node_modules, dist et .git ne sont jamais envoyés ; le build se fait chez Vercel.
"""
import concurrent.futures as cf
import hashlib
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.vercel.com"


# Seul hôte que ce script a le droit d'interroger
HOTES_AUTORISES = {"api.vercel.com"}


def _exiger_https(url: str) -> str:
    """N'ouvre que des adresses https vers un hôte connu : urllib accepte aussi file:// ou ftp://, qu'on refuse ici."""
    adresse = urllib.parse.urlparse(url)
    if adresse.scheme != "https" or adresse.hostname not in HOTES_AUTORISES:
        raise ValueError(f"Adresse refusée (https vers {', '.join(sorted(HOTES_AUTORISES))} attendu) : {url}")
    return url


def _ouvrir_https(req: urllib.request.Request, timeout: float, context=None):
    """Ouvre la requête avec un client limité à https : pas de file://, ftp:// ni http://, même après une redirection."""
    client = urllib.request.OpenerDirector()
    for gestionnaire in (
        urllib.request.HTTPSHandler(context=context),
        urllib.request.HTTPDefaultErrorHandler(),
        urllib.request.HTTPRedirectHandler(),
        urllib.request.HTTPErrorProcessor(),
        urllib.request.UnknownHandler(),
    ):
        client.add_handler(gestionnaire)
    return client.open(req, timeout=timeout)


SKIP_DIRS = {"node_modules", "dist"}  # plus tout dossier caché (.git, .vercel…) ; docs/ part : le code importe sa documentation
SKIP_ROOT_DIRS = {"data"}


def ssl_context() -> ssl.SSLContext:
    for ca in ("/etc/ssl/cert.pem", "/etc/ssl/certs/ca-certificates.crt"):
        if os.path.exists(ca):
            return ssl.create_default_context(cafile=ca)
    return ssl.create_default_context()


def load_token() -> str:
    token = os.environ.get("VERCEL_TOKEN")
    if token:
        return token
    candidates = [
        "~/Library/Application Support/com.vercel.cli/auth.json",
        "~/.local/share/com.vercel.cli/auth.json",
        "~/AppData/Roaming/com.vercel.cli/Data/auth.json",
    ]
    for c in candidates:
        p = os.path.expanduser(c)
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                return json.load(f)["token"]
    sys.exit("Jeton Vercel introuvable : définir VERCEL_TOKEN ou lancer `vercel login`.")


CTX = ssl_context()
TOKEN = load_token()
TEAM = os.environ.get("VERCEL_TEAM_ID", "")


def api(method, path, body=None, headers=None):
    h = {"Authorization": f"Bearer {TOKEN}", **(headers or {})}
    data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
    if isinstance(body, dict):
        h["Content-Type"] = "application/json"
    url = f"{API}{path}"
    if TEAM:
        url += f"{'&' if '?' in path else '?'}teamId={TEAM}"
    req = urllib.request.Request(_exiger_https(url), data=data, method=method, headers=h)
    try:
        with _ouvrir_https(req, 120, context=CTX) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code} {path}: {e.read()[:300]!r}") from None


def collect(root):
    files = []
    for d, dirs, names in os.walk(root):
        top = os.path.relpath(d, root) == "."
        dirs[:] = [x for x in dirs if not x.startswith(".") and x not in SKIP_DIRS and not (top and x in SKIP_ROOT_DIRS)]
        for n in names:
            if n.startswith(".env") and n != ".env.example":
                continue
            if n == ".DS_Store" or n.endswith(".tsbuildinfo"):
                continue
            p = os.path.join(d, n)
            with open(p, "rb") as f:
                b = f.read()
            rel = os.path.relpath(p, root).replace(os.sep, "/")
            # L'API Vercel identifie chaque fichier par son SHA-1, imposé par l'API (en-tête x-vercel-digest de
            # POST /v2/files, champ files[].sha de POST /v13/deployments) : empreinte de contenu, pas de sécurité
            files.append({"file": rel, "sha": hashlib.sha1(b, usedforsecurity=False).hexdigest(), "size": len(b), "_b": b})
    return files


def upload(f):
    for attempt in range(4):
        try:
            return api("POST", "/v2/files", f["_b"], {"x-vercel-digest": f["sha"], "Content-Type": "application/octet-stream"})
        except RuntimeError:
            if attempt == 3:
                raise
            time.sleep(1.5)


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    root, project = sys.argv[1], sys.argv[2]
    framework = sys.argv[3] if len(sys.argv) > 3 else None
    files = collect(root)
    with cf.ThreadPoolExecutor(10) as ex:
        list(ex.map(upload, files))
    body = {
        "name": project,
        "project": project,
        "target": "production",
        "files": [{"file": f["file"], "sha": f["sha"], "size": f["size"]} for f in files],
    }
    if framework:
        body["projectSettings"] = {"framework": framework}
    dep = api("POST", "/v13/deployments?skipAutoDetectionConfirmation=1", body)
    print(f"Déploiement {dep['id']} ({len(files)} fichiers) : https://{dep.get('url')}")
    while True:
        time.sleep(6)
        state = api("GET", f"/v13/deployments/{dep['id']}").get("readyState")
        print("  état :", state)
        if state in ("READY", "ERROR", "CANCELED"):
            sys.exit(0 if state == "READY" else 1)


if __name__ == "__main__":
    main()

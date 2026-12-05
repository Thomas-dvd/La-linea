"""Génère fr/terra/index.html pour helix-agence.fr à partir d'une page existante (en-tête/pied identiques).

Usage : python3 build_terra_page.py <page_modele.html> <sortie.html> <url_outil>
"""
import re
import sys

src, out, tool_url = sys.argv[1], sys.argv[2], sys.argv[3].rstrip("/")
s = open(src, encoding="utf-8").read()

TITLE = "TERRA : quoi semer, combien d'eau, quoi faire, champ par champ | Helix"
DESC = ("TERRA aide les agriculteurs à choisir leurs cultures champ par champ : diagnostic sol, climat et relief, "
        "recommandations fondées sur les références de la FAO, besoins en eau chiffrés et assistant IA. Gratuit.")
URL = "https://www.helix-agence.fr/fr/terra/"

# ---- <head> : titre, description, canonical, OG ; on retire les alternates de langue et le JSON-LD de la page modèle
s = re.sub(r"<title>.*?</title>", f"<title>{TITLE}</title>", s, count=1, flags=re.S)
s = re.sub(r'<meta name="description" content="[^"]*"/>', f'<meta name="description" content="{DESC}"/>', s, count=1)
s = re.sub(r'<meta name="keywords" content="[^"]*"/>',
           '<meta name="keywords" content="assolement,optimisation assolement,cultures associées,RPG,diagnostic sol,agriculture,SoilGrids,IA agricole"/>', s, count=1)
s = re.sub(r'<link rel="canonical" href="[^"]*"/>', f'<link rel="canonical" href="{URL}"/>', s, count=1)
s = re.sub(r'<link rel="alternate" hreflang="[^"]*" href="[^"]*"/>', "", s)
s = re.sub(r'<meta property="og:title" content="[^"]*"/>', f'<meta property="og:title" content="{TITLE}"/>', s)
s = re.sub(r'<meta property="og:description" content="[^"]*"/>', f'<meta property="og:description" content="{DESC}"/>', s)
s = re.sub(r'<meta property="og:url" content="[^"]*"/>', f'<meta property="og:url" content="{URL}"/>', s)
s = re.sub(r'<meta name="twitter:title" content="[^"]*"/>', f'<meta name="twitter:title" content="{TITLE}"/>', s)
s = re.sub(r'<meta name="twitter:description" content="[^"]*"/>', f'<meta name="twitter:description" content="{DESC}"/>', s)
head_end = s.find("</head>")
head = re.sub(r'<script type="application/ld\+json">.*?</script>', "", s[:head_end], flags=re.S)
s = head + s[head_end:]

# ---- sélecteur de langue : la page n'existe qu'en français → liens vers l'accueil de chaque langue
s = re.sub(r'href="/(en|es|de|ar|zh|ja)/helix-ai/"', r'href="/\1/"', s)

# ---- contenu : entre la fin du menu mobile et le <footer>
menu = s.find('<div class="hx-mobile-menu">')
first_section = s.find("<section", menu)
footer = s.find("<footer")
assert 0 < menu < first_section < footer, "structure de page inattendue"

T = tool_url
ARROW = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>'
WRAP = 'class="mx-auto w-full max-w-container px-[var(--container-px-mobile)] md:px-[var(--container-px)]"'

features = [
    ("Tous les champs, PAC ou non", "Photo aérienne IGN, relief en 3D, parcelles déclarées à la PAC et, grâce au RPG complété de l'INRAE, les vignes, vergers et maraîchage hors PAC. Cliquez sur un champ, ou dessinez le vôtre."),
    ("Un diagnostic en quelques secondes", "Sol (pH, texture, réserve en eau), 10 ans de climat réel, pente et exposition, cultures des années passées. Vos analyses de laboratoire remplacent les estimations."),
    ("Des recommandations fondées sur la FAO", "Chaque culture est confrontée aux références de la FAO (EcoCrop, FAO-56, FAO-33) : une note, ce qui la limite, et la rotation avec les années précédentes."),
    ("L'eau chiffrée, mois par mois", "Besoin de la culture, déficit en mm et en m³/ha, mois critique, perte de rendement sans irrigation : on n'arrose que ce qui est utile."),
    ("Des actions concrètes", "Chauler, semer après la dernière gelée, couverts pièges à nitrates entre deux cultures, protéger une pente. Puis un assolement optimisé et chiffré pour toute l'exploitation."),
    ("Un assistant IA qui calcule vraiment", "« Pourquoi pas du maïs ? », « Et si j'irrigue ? » : l'assistant relance les calculs de TERRA et explique simplement, sans jamais inventer un chiffre."),
]
impact = [
    ("Moins d'eau gaspillée", "L'irrigation est calculée au mm près, ou l'on choisit une culture plus sobre."),
    ("Moins d'engrais", "Légumineuses en rotation et couverts pièges à nitrates : des rivières protégées."),
    ("Des sols protégés", "Couverts d'hiver et cultures adaptées à la pente contre l'érosion."),
    ("S'adapter au climat", "10 ans de climat réel par champ pour choisir des cultures qui tiennent."),
]
sources = ["FAO EcoCrop", "FAO-56 et FAO-33", "RPG (ASP / IGN)", "RPG complété (INRAE)", "SoilGrids (ISRIC)", "ERA5 / Copernicus", "NASA POWER", "IGN RGE ALTI"]
steps = [
    ("1", "Trouvez votre champ", "Commune, adresse ou coordonnées GPS, puis un clic sur la parcelle."),
    ("2", "Lisez les recommandations", "Cultures adaptées, eau à prévoir et actions, calculées automatiquement."),
    ("3", "Posez vos questions", "L'assistant relance les calculs pour votre cas et vous explique."),
]


VISUAL = """<svg viewBox="0 0 1600 900" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Aperçu stylisé de TERRA : parcelles agricoles en perspective avec diagnostic">
<defs><linearGradient id="trs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d5a3f"/><stop offset="1" stop-color="#1f3d2b"/></linearGradient></defs>
<rect width="1600" height="900" fill="url(#trs)"/>
<g transform="translate(130 250) skewX(-28) scale(1 0.62)" stroke="#f7f4ea" stroke-opacity=".55" stroke-width="3">
<rect x="0" y="0" width="300" height="380" fill="#d8b84a"/><rect x="310" y="0" width="240" height="190" fill="#7fae5a"/><rect x="310" y="200" width="240" height="180" fill="#e8d27a"/>
<rect x="560" y="0" width="330" height="380" fill="#9cc069"/><rect x="0" y="390" width="420" height="300" fill="#b88a4e"/><rect x="430" y="390" width="460" height="300" fill="#6d9a4f"/>
<g stroke="none"><rect x="580" y="20" width="28" height="340" fill="#4f7d3a"/><rect x="640" y="20" width="28" height="340" fill="#4f7d3a"/><rect x="700" y="20" width="28" height="340" fill="#4f7d3a"/><rect x="760" y="20" width="28" height="340" fill="#4f7d3a"/><rect x="820" y="20" width="28" height="340" fill="#4f7d3a"/></g>
<rect x="560" y="0" width="330" height="380" fill="none" stroke="#c6e55b" stroke-width="9" stroke-opacity="1"/></g>
<g font-family="system-ui,-apple-system,Segoe UI,sans-serif">
<rect x="1060" y="90" width="440" height="560" rx="22" fill="#fffdf7"/>
<text x="1095" y="150" font-size="30" font-weight="700" fill="#1f3d2b">Parcelle 4,08 ha</text>
<text x="1095" y="188" font-size="20" fill="#5d6b61">Limon argileux · pH 7,5 · pente 3,7 %</text>
<text x="1095" y="250" font-size="18" font-weight="600" fill="#5d6b61">RISQUES</text>
<text x="1095" y="288" font-size="19" fill="#18231c">Sécheresse</text><rect x="1270" y="274" width="190" height="12" rx="6" fill="#efeadb"/><rect x="1270" y="274" width="108" height="12" rx="6" fill="#c98a12"/>
<text x="1095" y="326" font-size="19" fill="#18231c">Gel</text><rect x="1270" y="312" width="190" height="12" rx="6" fill="#efeadb"/><rect x="1270" y="312" width="29" height="12" rx="6" fill="#3f7553"/>
<text x="1095" y="364" font-size="19" fill="#18231c">Érosion</text><rect x="1270" y="350" width="190" height="12" rx="6" fill="#efeadb"/><rect x="1270" y="350" width="42" height="12" rx="6" fill="#3f7553"/>
<text x="1095" y="426" font-size="18" font-weight="600" fill="#5d6b61">MEILLEURES OPTIONS</text>
<text x="1095" y="464" font-size="19" fill="#18231c">Blé dur</text><text x="1460" y="464" font-size="19" font-weight="700" fill="#3f7553" text-anchor="end">88</text>
<text x="1095" y="500" font-size="19" fill="#18231c">Pois + orge (LER 1,2)</text><text x="1460" y="500" font-size="19" font-weight="700" fill="#3f7553" text-anchor="end">84</text>
<text x="1095" y="536" font-size="19" fill="#18231c">Tournesol</text><text x="1460" y="536" font-size="19" font-weight="700" fill="#3f7553" text-anchor="end">81</text>
<rect class="trr-open" x="1095" y="572" width="365" height="52" rx="26" fill="#c6e55b"/><text x="1277" y="606" font-size="20" font-weight="700" fill="#1f3d2b" text-anchor="middle">Ouvrir l'outil →</text>
<text x="80" y="830" font-size="20" fill="#f7f4ea" fill-opacity=".7">Illustration · données réelles : IGN, RPG, SoilGrids, ERA5 / NASA POWER</text>
</g></svg>"""

cards = "".join(f'<div class="trr-card"><h3>{t}</h3><p>{d}</p></div>' for t, d in features)
chips = "".join(f'<span class="trr-chip">{x}</span>' for x in sources)
imp = "".join(f'<div class="trr-card"><h3>{t}</h3><p>{d}</p></div>' for t, d in impact)
stp = "".join(f'<div class="trr-step"><span>{n}</span><h3>{t}</h3><p>{d}</p></div>' for n, t, d in steps)

content = f'''<style>
.trr-hero{{padding:150px 0 70px;text-align:center}}
.trr-eyebrow{{display:inline-block;font-size:12.5px;letter-spacing:1.5px;text-transform:uppercase;color:#2f6b45;background:#e4efdf;border-radius:999px;padding:6px 14px;margin-bottom:22px;font-weight:600}}
.trr-hero h1{{font-size:clamp(34px,5.4vw,60px);font-weight:500;line-height:1.05;margin:0 auto 20px;max-width:15ch}}
.trr-lead{{font-size:clamp(16px,1.7vw,19px);color:#5f5a52;max-width:44rem;margin:0 auto 34px;line-height:1.6}}
.trr-cta{{display:inline-flex;align-items:center;gap:9px;background:#2563EB;color:#fff;padding:15px 32px;border-radius:9999px;font-weight:600;text-decoration:none;transition:transform .15s}}
.trr-cta:hover{{transform:translateY(-1px)}}
.trr-cta2{{display:inline-flex;align-items:center;gap:8px;color:#1c1a17;padding:15px 22px;font-weight:600;text-decoration:none}}
.trr-shot{{margin:56px auto 0;max-width:1080px;border-radius:20px;overflow:hidden;border:1px solid #e2dccf;box-shadow:0 30px 80px rgba(28,26,23,.14);background:#1f3d2b;aspect-ratio:16/9}}
.trr-shot{{display:block;position:relative}}.trr-shot iframe{{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent}}.trr-shot svg{{width:100%;height:100%;display:block}}.trr-shot:hover .trr-open{{background:#b3d443}}
.trr-h2{{font-size:clamp(24px,3vw,34px);font-weight:500;text-align:center;margin:0 0 14px}}
.trr-sub{{text-align:center;color:#6b655c;max-width:40rem;margin:0 auto 40px;line-height:1.6}}
.trr-grid{{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}}.trr-grid4{{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}}
.trr-card{{background:#fff;border:1px solid #e7e1d5;border-radius:18px;padding:26px}}
.trr-card h3{{font-size:17px;font-weight:600;margin:0 0 10px;color:#1c1a17}}
.trr-card p,.trr-step p{{font-size:14.5px;line-height:1.6;color:#5f5a52;margin:0}}
.trr-steps{{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}}
.trr-step{{padding:8px 6px}}
.trr-step span{{display:inline-flex;width:36px;height:36px;border-radius:50%;background:#1f3d2b;color:#c6e55b;align-items:center;justify-content:center;font-weight:700;margin-bottom:14px}}
.trr-step h3{{font-size:17px;font-weight:600;margin:0 0 6px}}
.trr-chips{{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}}
.trr-chip{{background:#fff;border:1px solid #e7e1d5;border-radius:999px;padding:8px 16px;font-size:14px;color:#3d3933}}
.trr-band{{background:#1f3d2b;color:#f7f4ea;border-radius:24px;padding:clamp(32px,5vw,56px);text-align:center}}
.trr-band h2{{color:#f7f4ea}}
.trr-band p{{color:rgba(247,244,234,.8);max-width:40rem;margin:0 auto 28px;line-height:1.6}}
.trr-note{{font-size:13.5px;color:#8a847c;max-width:46rem;margin:22px auto 0;line-height:1.6;text-align:center}}
@media(max-width:900px){{.trr-grid,.trr-grid4,.trr-steps{{grid-template-columns:1fr}}.trr-hero{{padding-top:120px}}}}
</style>
<section class="trr-hero"><div {WRAP}>
<span class="trr-eyebrow">Tech for Good · Agriculture</span>
<h1 class="font-display text-foreground text-balance">Le conseiller agronome dans la poche</h1>
<p class="trr-lead">Un clic sur votre champ, et TERRA vous dit quoi semer, combien d'eau prévoir et quoi faire, à partir de votre sol, de votre climat et des références de la FAO. Gratuit, sans installation, chaque chiffre est sourcé.</p>
<a class="trr-cta" href="{T}/" target="_blank" rel="noopener">Ouvrir TERRA {ARROW}</a>
<a class="trr-cta2" href="#fonctionnalites">Découvrir les fonctionnalités</a>
<div class="trr-shot">{VISUAL}<iframe src="{T}/" title="TERRA, l'outil en direct" loading="lazy" allow="geolocation; fullscreen; clipboard-write"></iframe></div>
<p class="trr-note" style="margin-top:14px">Outil en direct ci-dessus. Pour travailler confortablement, <a href="{T}/" target="_blank" rel="noopener">ouvrez TERRA en plein écran</a>.</p>
</div></section>
<section id="fonctionnalites" class="pt-10 pb-16"><div {WRAP}>
<h2 class="trr-h2 font-display text-foreground">Tout ce qu'il faut pour décider, champ par champ</h2>
<p class="trr-sub">TERRA croise les données publiques de référence avec vos propres mesures pour proposer des choix concrets et argumentés.</p>
<div class="trr-grid">{cards}</div>
</div></section>
<section class="pt-6 pb-16"><div {WRAP}>
<h2 class="trr-h2 font-display text-foreground">Un impact environnemental concret</h2>
<p class="trr-sub">Mieux choisir ses cultures, c'est aussi préserver l'eau, les sols et les rivières. Accessible gratuitement aux petites exploitations comme aux grandes.</p>
<div class="trr-grid4">{imp}</div>
</div></section>
<section class="pt-6 pb-16"><div {WRAP}>
<h2 class="trr-h2 font-display text-foreground">Comment ça marche</h2>
<p class="trr-sub">Pas d'installation : un navigateur suffit. Créez un compte pour enregistrer votre exploitation et la retrouver sur tous vos appareils.</p>
<div class="trr-steps">{stp}</div>
</div></section>
<section class="pt-6 pb-16"><div {WRAP}>
<h2 class="trr-h2 font-display text-foreground">Des données ouvertes et vérifiables</h2>
<p class="trr-sub">Chaque indicateur affiche sa source. Les valeurs estimées sont signalées comme telles et peuvent être remplacées par vos analyses.</p>
<div class="trr-chips">{chips}</div>
<p class="trr-note">TERRA est un outil d'aide à la décision : les rendements et les marges sont des estimations fondées sur des références publiques et vos hypothèses. Il ne remplace ni une analyse de sol ni l'avis d'un conseiller agronomique.</p>
</div></section>
<section class="pb-24 md:pb-32"><div {WRAP}>
<div class="trr-band">
<h2 class="trr-h2 font-display">Prêt à essayer TERRA ?</h2>
<p>Recherchez votre commune, cliquez sur un champ : diagnostic et recommandations s'affichent en quelques secondes.</p>
<a class="trr-cta" href="{T}/" target="_blank" rel="noopener">Ouvrir l'outil {ARROW}</a>
</div>
</div></section>
'''

s = s[:first_section] + content + s[footer:]
# script de la page modèle propre au téléchargement Helix AI : inutile ici
s = re.sub(r'<script src="/download\.js[^"]*" defer></script>', "", s)
open(out, "w", encoding="utf-8").write(s)
print("ok", out, len(s))

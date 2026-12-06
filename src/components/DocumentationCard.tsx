/**
 * Page « Documentation » : une section du dossier scientifique (Markdown) mise en forme.
 */
import { Fragment, type ReactNode } from "react";
import { AlertCircle, BookOpen, Info } from "lucide-react";
import type { DocSection } from "../lib/docSections";
import { decouperInline, decouperItalique } from "../lib/markdownInline";

interface DocumentationCardProps {
  section: DocSection;
}

/** Convertit les quelques formules LaTeX chimiques du dossier en Unicode propre. */
function cleanLatexChemistry(text: string): string {
  return text
    .replace(/\$\s*\\text\{CO\}_2\\text\{e\}\s*\$/g, "CO₂e")
    .replace(/\$\s*\\text\{N\}_2\\text\{O\}\s*\$/g, "N₂O")
    .replace(/\$\s*\\text\{N\}_2\s*\$/g, "N₂")
    .replace(/\$\s*\\text\{N\}\s*\$/g, "N")
    .replace(/\$\s*\\text\{P\}\s*\$/g, "P")
    .replace(/\$\s*\\text\{K\}\s*\$/g, "K")
    .replace(/\$\s*\\text\{CH\}_4\s*\$/g, "CH₄")
    .replace(/\$\s*\\text\{NH\}_3\s*\$/g, "NH₃")
    .replace(/\$\s*\\text\{CO\}_2\s*\$/g, "CO₂")
    .replace(/\$\s*\\text\{NO\}_3\^-\s*\$/g, "NO₃⁻")
    .replace(/\$\s*\\text\{Ca\}\^\{2\+\}\s*\$/g, "Ca²⁺")
    .replace(/\$\s*\\text\{Mg\}\^\{2\+\}\s*\$/g, "Mg²⁺")
    .replace(/\$\s*\\text\{K\}\^\+\s*\$/g, "K⁺")
    .replace(/\$\s*\\text\{NH\}_4\^\+\s*\$/g, "NH₄⁺")
    .replace(/\$\s*\\text\{B\}_\{12\}\s*\$/g, "B₁₂");
}

/** Rendu inline léger : liens [texte](url), gras **...**, italique *...* et formules. */
function renderInline(raw: string): ReactNode[] {
  return decouperInline(cleanLatexChemistry(raw)).map((m, key) => {
    if (m.type === "lien") {
      return (
        <a key={key} href={m.url} target="_blank" rel="noopener noreferrer" className="doc-link">
          {renderInlineSimple(m.texte)}
        </a>
      );
    }
    if (m.type === "gras") return <strong key={key}>{renderInlineSimple(m.texte)}</strong>;
    if (m.type === "italique") return <em key={key}>{m.texte}</em>;
    return <Fragment key={key}>{m.texte}</Fragment>;
  });
}

/** Italique *...* seul (texte d'un lien ou d'un passage en gras). */
function renderInlineSimple(text: string): ReactNode[] {
  return decouperItalique(text).map((m, key) => (m.type === "italique" ? <em key={key}>{m.texte}</em> : <Fragment key={key}>{m.texte}</Fragment>));
}

function renderMermaidDiagram(code: string, key: number) {
  if (code.includes("Echelles")) {
    return (
      <div key={key} className="doc-diagram">
        <div className="doc-diagram-title">Échelles spatiales & gradient d'intégration (Martin et al., 2016)</div>
        <div className="doc-diagram-cols">
          <div className="doc-diagram-col">
            <span className="doc-diagram-head">Échelles spatiales</span>
            <div className="doc-diagram-node">
              <strong>Parcelle</strong>
              <small>Couplage spatio-temporel direct</small>
            </div>
            <div className="doc-diagram-node">
              <strong>Exploitation</strong>
              <small>Polyculture-élevage intégrée</small>
            </div>
            <div className="doc-diagram-node">
              <strong>Territoire (ICET)</strong>
              <small>Couplage inter-exploitations</small>
            </div>
          </div>
          <div className="doc-diagram-col">
            <span className="doc-diagram-head">Degrés d'intégration</span>
            <div className="doc-diagram-node">
              <strong>1. Coexistence</strong>
              <small>Ateliers juxtaposés, flux faibles</small>
            </div>
            <div className="doc-diagram-node">
              <strong>2. Complémentarité</strong>
              <small>Échanges fourrages/grains ↔ effluents/paille</small>
            </div>
            <div className="doc-diagram-node is-accent">
              <strong>3. Synergie</strong>
              <small>Reconception des rotations & services écosystémiques</small>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div key={key} className="doc-diagram">
      <div className="doc-diagram-title">Architecture des flux biogéochimiques dans un SICE</div>
      <div className="doc-diagram-flow">
        <div className="doc-diagram-node is-accent">
          <strong>Atelier Végétal</strong>
          <small>Cultures, prairies (N₂ : 100–350+ kg/ha/an), CIPAN/CIVE</small>
        </div>
        <span className="doc-diagram-arrow">→ Autoconsommation & fourrages →</span>
        <div className="doc-diagram-node">
          <strong>Atelier Animal</strong>
          <small>Troupeau & effluents (fumier, compost)</small>
        </div>
        <span className="doc-diagram-arrow">→ Amendements organiques →</span>
        <div className="doc-diagram-node is-accent">
          <strong>Compartiment Sol</strong>
          <small>MOS / CAH, microbiote & mycorhizes, RU en eau & fertilité</small>
        </div>
      </div>
    </div>
  );
}

/** Bloc lu à partir de la ligne `i` : son rendu (`null` si rien à afficher) et la ligne suivante. */
interface BlocLu {
  node: ReactNode;
  suite: number;
}

type LecteurBloc = (lines: string[], i: number, key: number) => BlocLu | null;

/** Retire la numérotation (1.1., 2.3., etc.) d'un titre. */
const sansNumero = (titre: string) => titre.replace(/^\d+(?:\.\d+)*\.\s*/, "");

/** Bloc Mermaid entre ```mermaid et ``` */
const lireMermaid: LecteurBloc = (lines, i, key) => {
  if (!lines[i].trim().startsWith("```mermaid")) return null;
  const codeLines: string[] = [];
  let j = i + 1;
  while (j < lines.length && !lines[j].trim().startsWith("```")) {
    codeLines.push(lines[j]);
    j++;
  }
  return { node: renderMermaidDiagram(codeLines.join("\n"), key), suite: j + 1 };
};

/** Titres ### et #### (sans numérotation) */
const lireTitre: LecteurBloc = (lines, i, key) => {
  const trimmed = lines[i].trim();
  const h3 = /^###\s+(\S.*)$/.exec(trimmed);
  if (h3)
    return {
      node: (
        <h3 key={key} className="doc-h3">
          {renderInline(sansNumero(h3[1]))}
        </h3>
      ),
      suite: i + 1,
    };
  const h4 = /^####\s+(\S.*)$/.exec(trimmed);
  if (h4)
    return {
      node: (
        <h4 key={key} className="doc-h4">
          {renderInline(sansNumero(h4[1]))}
        </h4>
      ),
      suite: i + 1,
    };
  return null;
};

/** Callouts > [!IMPORTANT] ou > [!NOTE] */
const lireCallout: LecteurBloc = (lines, i, key) => {
  if (!lines[i].trim().startsWith(">")) return null;
  const quoteLines: string[] = [];
  let j = i;
  while (j < lines.length && lines[j].trim().startsWith(">")) {
    quoteLines.push(lines[j].trim().replace(/^>\s?/, ""));
    j++;
  }
  const first = quoteLines[0] ?? "";
  const isImportant = first.includes("[!IMPORTANT]");
  const isNote = first.includes("[!NOTE]");
  const bodyLines = isImportant || isNote ? quoteLines.slice(1) : quoteLines;
  return {
    node: (
      <div key={key} className={`doc-callout ${isImportant ? "is-important" : "is-note"}`}>
        {isImportant ? <AlertCircle size={16} /> : <Info size={16} />}
        <div>
          {bodyLines.map((ql, qIdx) => (
            <p key={qIdx}>{renderInline(ql)}</p>
          ))}
        </div>
      </div>
    ),
    suite: j,
  };
};

/** Cellules d'une ligne de tableau, sans les barres de bord. */
const parseRow = (row: string) =>
  row
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

/** Tableau Markdown GFM */
const lireTableau: LecteurBloc = (lines, i, key) => {
  if (!lines[i].trim().startsWith("|") || i + 1 >= lines.length || !lines[i + 1].trim().startsWith("|")) return null;
  const tableLines: string[] = [];
  let j = i;
  while (j < lines.length && lines[j].trim().startsWith("|")) {
    tableLines.push(lines[j].trim());
    j++;
  }
  const headers = parseRow(tableLines[0]);
  const dataRows = tableLines.slice(2).map(parseRow);
  return {
    node: (
      <div key={key} className="doc-table-wrap">
        <table className="doc-table">
          <thead>
            <tr>
              {headers.map((h, hIdx) => (
                <th key={hIdx}>{renderInline(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dataRows.map((row, rIdx) => (
              <tr key={rIdx}>
                {row.map((cell, cIdx) => (
                  <td key={cIdx}>{renderInline(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ),
    suite: j,
  };
};

const PUCE = /^\s*\*\s+/;
const NUMERO = /^\d+\.\s+/;

/** Liste à puces (* ) avec sous-puces éventuelles */
const lirePuces: LecteurBloc = (lines, i, key) => {
  if (!PUCE.test(lines[i])) return null;
  const items: { text: string; sub: string[] }[] = [];
  let j = i;
  while (j < lines.length && PUCE.test(lines[j])) {
    const cur = lines[j];
    const isIndented = /^\s{2,}\*\s+/.test(cur);
    const content = cur.replace(PUCE, "");
    if (isIndented && items.length > 0) {
      items[items.length - 1].sub.push(content);
    } else {
      items.push({ text: content, sub: [] });
    }
    j++;
  }
  return {
    node: (
      <ul key={key} className="doc-list">
        {items.map((it, idx) => (
          <li key={idx}>
            {renderInline(it.text)}
            {it.sub.length > 0 && (
              <ul className="doc-sublist">
                {it.sub.map((s, sIdx) => (
                  <li key={sIdx}>{renderInline(s)}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    ),
    suite: j,
  };
};

/** Liste numérotée (1. ) */
const lireNumerotee: LecteurBloc = (lines, i, key) => {
  if (!NUMERO.test(lines[i].trim())) return null;
  const items: string[] = [];
  let j = i;
  while (j < lines.length && NUMERO.test(lines[j].trim())) {
    items.push(lines[j].trim().replace(NUMERO, ""));
    j++;
  }
  return {
    node: (
      <ol key={key} className="doc-list is-ordered">
        {items.map((it, idx) => (
          <li key={idx}>{renderInline(it)}</li>
        ))}
      </ol>
    ),
    suite: j,
  };
};

/** Vrai si la ligne poursuit un paragraphe (aucun autre type de bloc ne commence). */
function continueParagraphe(line: string): boolean {
  const t = line.trim();
  if (t === "" || t === "---") return false;
  if (["#", ">", "|", "```"].some((debut) => t.startsWith(debut))) return false;
  return !PUCE.test(line) && !NUMERO.test(t);
}

/** Paragraphe standard ; une ligne qui n'en démarre aucun est sautée. */
function lireParagraphe(lines: string[], i: number, key: number): BlocLu {
  const paraLines: string[] = [];
  let j = i;
  while (j < lines.length && continueParagraphe(lines[j])) {
    paraLines.push(lines[j].trim());
    j++;
  }
  if (!paraLines.length) return { node: null, suite: i + 1 };
  return {
    node: (
      <p key={key} className="doc-p">
        {renderInline(paraLines.join(" "))}
      </p>
    ),
    suite: j,
  };
}

const LECTEURS: LecteurBloc[] = [lireMermaid, lireTitre, lireCallout, lireTableau, lirePuces, lireNumerotee];

function renderMarkdownBlocks(markdown: string): ReactNode[] {
  const lines = markdown.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed === "---") {
      i++;
      continue;
    }
    const key = blocks.length;
    let lu: BlocLu | null = null;
    for (const lire of LECTEURS) {
      lu ??= lire(lines, i, key);
    }
    lu ??= lireParagraphe(lines, i, key);
    if (lu.node !== null) blocks.push(lu.node);
    i = lu.suite;
  }

  return blocks;
}

export default function DocumentationCard({ section }: Readonly<DocumentationCardProps>) {
  return (
    <article className="block-card doc-card" aria-label={section.title}>
      <div className="doc-head">
        <div className="doc-kicker">
          <BookOpen size={14} />
          <span>Dossier scientifique · Polyculture-élevage</span>
        </div>
        <h2 className="doc-title">{section.title}</h2>
      </div>
      <div className="doc-body">{renderMarkdownBlocks(section.markdown)}</div>
    </article>
  );
}

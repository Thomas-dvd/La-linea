/**
 * Page « Documentation » : une section du dossier scientifique (Markdown) mise en forme.
 */
import type { ReactNode } from "react";
import { AlertCircle, BookOpen, Info } from "lucide-react";
import type { DocSection } from "../lib/docSections";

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
  const text = cleanLatexChemistry(raw);
  const out: ReactNode[] = [];
  // Les liens d'abord : une étoile mal appariée autour d'un lien ne doit pas l'avaler dans un italique
  const linkRe = /\[([^\]\n]{1,300})\]\((https?:\/\/[^)\s]{1,500})\)/g;
  let lastIdx = 0;
  let key = 0;
  for (const match of text.matchAll(linkRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) out.push(...renderEmphase(text.slice(lastIdx, idx), () => key++));
    out.push(
      <a key={key++} href={match[2]} target="_blank" rel="noopener noreferrer" className="doc-link">
        {renderInlineSimple(match[1])}
      </a>,
    );
    lastIdx = idx + match[0].length;
  }
  if (lastIdx < text.length) out.push(...renderEmphase(text.slice(lastIdx), () => key++));
  return out;
}

/** Gras **...** et italique *...* d'un morceau de texte sans lien. */
function renderEmphase(text: string, cle: () => number): ReactNode[] {
  const out: ReactNode[] = [];
  // Longueurs bornées : une étoile orpheline ne fait plus rescanner toute la ligne à chaque position
  const tokenRe = /\*\*([^*\n]{1,300})\*\*|\*([^*\n]{1,300})\*/g;
  let lastIdx = 0;
  for (const match of text.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) out.push(text.slice(lastIdx, idx));
    if (match[1]) out.push(<strong key={cle()}>{renderInlineSimple(match[1])}</strong>);
    else if (match[2]) out.push(<em key={cle()}>{match[2]}</em>);
    lastIdx = idx + match[0].length;
  }
  if (lastIdx < text.length) out.push(text.slice(lastIdx));
  return out;
}

function renderInlineSimple(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /\*([^*]+)\*/g;
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) parts.push(text.slice(last, idx));
    parts.push(<em key={k++}>{m[1]}</em>);
    last = idx + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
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

function renderMarkdownBlocks(markdown: string): ReactNode[] {
  const lines = markdown.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed || trimmed === "---") {
      i++;
      continue;
    }

    // Bloc Mermaid
    if (trimmed.startsWith("```mermaid")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(renderMermaidDiagram(codeLines.join("\n"), k++));
      continue;
    }

    // Titres ### et #### (sans numérotation 1.1., 2.3., etc.)
    const h3 = trimmed.match(/^###\s+(\S.*)$/);
    if (h3) {
      blocks.push(
        <h3 key={k++} className="doc-h3">
          {renderInline(h3[1].replace(/^\d+(?:\.\d+)*\.\s*/, ""))}
        </h3>,
      );
      i++;
      continue;
    }

    const h4 = trimmed.match(/^####\s+(\S.*)$/);
    if (h4) {
      blocks.push(
        <h4 key={k++} className="doc-h4">
          {renderInline(h4[1].replace(/^\d+(?:\.\d+)*\.\s*/, ""))}
        </h4>,
      );
      i++;
      continue;
    }

    // Callouts > [!IMPORTANT] ou > [!NOTE]
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const first = quoteLines[0] ?? "";
      const isImportant = first.includes("[!IMPORTANT]");
      const isNote = first.includes("[!NOTE]");
      const bodyLines = isImportant || isNote ? quoteLines.slice(1) : quoteLines;
      blocks.push(
        <div key={k++} className={`doc-callout ${isImportant ? "is-important" : "is-note"}`}>
          {isImportant ? <AlertCircle size={16} /> : <Info size={16} />}
          <div>
            {bodyLines.map((ql, qIdx) => (
              <p key={qIdx}>{renderInline(ql)}</p>
            ))}
          </div>
        </div>,
      );
      continue;
    }

    // Tableau Markdown GFM
    if (trimmed.startsWith("|") && i + 1 < lines.length && lines[i + 1].trim().startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const parseRow = (row: string) =>
        row
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseRow(tableLines[0]);
      const dataRows = tableLines.slice(2).map(parseRow);

      blocks.push(
        <div key={k++} className="doc-table-wrap">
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
        </div>,
      );
      continue;
    }

    // Liste à puces (* ) avec sous-puces éventuelles
    if (/^\s*\*\s+/.test(line)) {
      const items: { text: string; sub: string[] }[] = [];
      while (i < lines.length && /^\s*\*\s+/.test(lines[i])) {
        const cur = lines[i];
        const isIndented = /^\s{2,}\*\s+/.test(cur);
        const content = cur.replace(/^\s*\*\s+/, "");
        if (isIndented && items.length > 0) {
          items[items.length - 1].sub.push(content);
        } else {
          items.push({ text: content, sub: [] });
        }
        i++;
      }
      blocks.push(
        <ul key={k++} className="doc-list">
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
        </ul>,
      );
      continue;
    }

    // Liste numérotée (1. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={k++} className="doc-list is-ordered">
          {items.map((it, idx) => (
            <li key={idx}>{renderInline(it)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraphe standard
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      lines[i].trim() !== "---" &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith(">") &&
      !lines[i].trim().startsWith("|") &&
      !lines[i].trim().startsWith("```") &&
      !/^\s*\*\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push(
        <p key={k++} className="doc-p">
          {renderInline(paraLines.join(" "))}
        </p>,
      );
    } else {
      i++;
    }
  }

  return blocks;
}

export default function DocumentationCard({ section }: DocumentationCardProps) {
  return (
    <article className="block-card doc-card" aria-label={section.title}>
      <div className="doc-head">
        <div className="doc-kicker">
          <BookOpen size={14} />
          <span>Dossier scientifique · Agriculture mixte</span>
        </div>
        <h2 className="doc-title">{section.title}</h2>
      </div>
      <div className="doc-body">{renderMarkdownBlocks(section.markdown)}</div>
    </article>
  );
}

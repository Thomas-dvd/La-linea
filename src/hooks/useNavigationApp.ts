/**
 * État des panneaux et de la navigation : page affichée, menu latéral (épinglé, replié, survolé),
 * groupe « Pour aller plus loin », carte (ancrée ou survolée) et section de documentation.
 * Le menu et les titres dépendent de la version (agriculteur, second site ou complète).
 */
import { useState } from "react";
import {
  BookOpen,
  CalendarCheck,
  Droplets,
  FileText,
  Landmark,
  LayoutGrid,
  Repeat,
  Scale,
  Sparkles,
  Sprout,
  ThermometerSun,
  Tractor,
  Wrench,
} from "lucide-react";
import type { NavGroup } from "../components/app/BarreLaterale";
import type { LeftPanel } from "../components/app/contexteApp";
import { useEcranEtroit } from "./useEcranEtroit";

/** Navigation de l'application : sections et pages */

const NAV: NavGroup[] = [
  {
    label: "Ma parcelle",
    items: [
      { id: "fiche", label: "Fiche parcelle", icon: FileText },
      { id: "info", label: "Informations", icon: LayoutGrid },
      { id: "reco", label: "Recommandations", icon: Sprout },
    ],
  },
  {
    label: "Organisation",
    items: [
      { id: "rotation", label: "Rotation", icon: Repeat },
      { id: "itinerary", label: "Itinéraire", icon: Wrench },
      { id: "suivi", label: "Suivi de saison", icon: CalendarCheck },
    ],
  },
  {
    label: "Économie",
    items: [
      { id: "compare", label: "Comparatif", icon: Scale },
      { id: "subsidies", label: "Aides PAC", icon: Landmark },
      { id: "exploitation", label: "Exploitation", icon: Tractor },
    ],
  },
  {
    label: "Climat",
    items: [
      { id: "synthese", label: "Sécheresse", icon: Droplets },
      { id: "climate", label: "Climat 2050", icon: ThermometerSun },
    ],
  },
  { label: "Ressources", items: [{ id: "doc", label: "Documentation", icon: BookOpen }] },
];

/** Version agriculteur : la réponse d'abord, le détail replié */
const NAV_AGRI: NavGroup[] = [
  {
    label: "Mon champ",
    items: [
      { id: "decision", label: "Ma recommandation", icon: Sparkles },
      { id: "subsidies", label: "Mes aides PAC", icon: Landmark },
      { id: "itinerary", label: "Comment semer", icon: Wrench },
      { id: "suivi", label: "Suivi de ma saison", icon: CalendarCheck },
    ],
  },
  {
    label: "Pour aller plus loin",
    collapsible: true,
    items: [
      { id: "reco", label: "Toutes les associations", icon: Sprout },
      { id: "info", label: "Mon sol et mon climat", icon: LayoutGrid },
      { id: "compare", label: "Comparer avec ma culture", icon: Scale },
      { id: "synthese", label: "Année sèche", icon: Droplets },
      { id: "exploitation", label: "Sur toute ma ferme", icon: Tractor },
      { id: "rotation", label: "Rotation", icon: Repeat },
      { id: "climate", label: "Climat 2050", icon: ThermometerSun },
      { id: "doc", label: "Documentation", icon: BookOpen },
    ],
  },
];

/** Menu de la version : agriculteur, second site (avec la fiche) ou complète (sans la fiche) */
function navigation(agri: boolean, ficheMode: boolean): NavGroup[] {
  if (agri) return NAV_AGRI;
  if (ficheMode) return NAV;
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== "fiche") }));
}

const PANEL_META_AGRI: Partial<Record<LeftPanel, { group: string; title: string; sub: string }>> = {
  decision: { group: "Mon champ", title: "Ma recommandation", sub: "" },
  subsidies: { group: "Mon champ", title: "Mes aides PAC", sub: "" },
  itinerary: { group: "Mon champ", title: "Comment semer", sub: "" },
  suivi: { group: "Mon champ", title: "Suivi de ma saison", sub: "" },
  reco: { group: "Pour aller plus loin", title: "Toutes les associations", sub: "" },
  info: { group: "Pour aller plus loin", title: "Mon sol et mon climat", sub: "" },
  compare: { group: "Pour aller plus loin", title: "Comparer avec ma culture", sub: "" },
  synthese: { group: "Pour aller plus loin", title: "Année sèche", sub: "" },
  exploitation: { group: "Pour aller plus loin", title: "Sur toute ma ferme", sub: "" },
  rotation: { group: "Pour aller plus loin", title: "Rotation", sub: "" },
  climate: { group: "Pour aller plus loin", title: "Climat 2050", sub: "" },
  doc: { group: "Pour aller plus loin", title: "Documentation", sub: "Méthodes, données et sources utilisées par TERRA." },
};

const PANEL_META: Record<LeftPanel, { group: string; title: string; sub: string }> = {
  decision: { group: "Mon champ", title: "Ma recommandation", sub: "La meilleure association pour votre champ, en un coup d'œil." },
  fiche: { group: "Ma parcelle", title: "Fiche parcelle", sub: "L'essentiel de votre parcelle, en un coup d'œil." },
  info: { group: "Ma parcelle", title: "Informations", sub: "Données pédoclimatiques et historique de la parcelle" },
  suivi: { group: "Ma parcelle", title: "Suivi de saison", sub: "Quoi faire et quand sur ce champ, toute la saison." },
  reco: { group: "Ma parcelle", title: "Recommandations", sub: "Les associations de cultures adaptées à votre parcelle." },
  rotation: { group: "Ma parcelle", title: "Rotation", sub: "Un enchaînement de cultures sur 3 à 5 ans." },
  itinerary: { group: "Ma parcelle", title: "Itinéraire technique", sub: "Semis, doses et désherbage." },
  compare: { group: "Économie", title: "Comparatif", sub: "Votre culture actuelle face à la culture mixte." },
  subsidies: { group: "Économie", title: "Aides PAC", sub: "Écorégime, aides couplées et dispositifs régionaux." },
  exploitation: { group: "Économie", title: "Exploitation", sub: "L'effet à l'échelle de toute la ferme." },
  synthese: { group: "Climat", title: "Sécheresse", sub: "Comment l'association tient une année sèche." },
  climate: { group: "Climat", title: "Climat 2050", sub: "Projection du climat de la parcelle." },
  doc: { group: "Ressources", title: "Documentation", sub: "Méthodes, données et sources utilisées par TERRA." },
};

/** Page ouverte au départ (et après chaque nouvelle sélection) selon la version */
function pageDepart(agri: boolean, ficheMode: boolean): LeftPanel {
  if (agri) return "decision";
  if (ficheMode) return "fiche";
  return "info";
}

/** Titres de la page : ceux de la version agriculteur quand elle en définit un */
function metaPage(agri: boolean, page: LeftPanel) {
  return (agri ? PANEL_META_AGRI[page] : undefined) ?? PANEL_META[page];
}

export function useNavigationApp({ agri, ficheMode, v1 }: { agri: boolean; ficheMode: boolean; v1: boolean }) {
  const panelDepart = pageDepart(agri, ficheMode);
  const [activePanel, setActivePanel] = useState<LeftPanel>(panelDepart);
  const [moreOpen, setMoreOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(true);
  const [mapPeek, setMapPeek] = useState(false);
  const [navOpen, setNavOpen] = useState(!ficheMode);
  // Sur téléphone, le menu est une barre d'onglets : il n'a pas d'état « réduit » (V1)
  const ecranEtroit = useEcranEtroit();
  const menuReduit = !navOpen && !(v1 && ecranEtroit);
  const [navPeek, setNavPeek] = useState(false);
  // Nul tant qu'aucune section n'est choisie : la première est affichée
  const [activeDocId, setActiveDocId] = useState<string | null>(null);

  return {
    panelDepart,
    activePanel,
    setActivePanel,
    moreOpen,
    setMoreOpen,
    mapOpen,
    setMapOpen,
    mapPeek,
    setMapPeek,
    navOpen,
    setNavOpen,
    navPeek,
    setNavPeek,
    menuReduit,
    activeDocId,
    setActiveDocId,
    nav: navigation(agri, ficheMode),
    meta: metaPage(agri, activePanel),
  };
}

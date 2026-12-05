import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, NavLink, Route, Routes, Link } from "react-router-dom";
import { BarChart3, Cloud, Flower2, HardDrive, Map, Sprout, Tractor, User } from "lucide-react";
import { useStore } from "./lib/store";
import Copilot from "./components/Copilot";

const ExplorePage = lazy(() => import("./pages/ExplorePage"));
const FarmPage = lazy(() => import("./pages/FarmPage"));
const SimulationPage = lazy(() => import("./pages/SimulationPage"));
const AssociationsPage = lazy(() => import("./pages/AssociationsPage"));
const TrackingPage = lazy(() => import("./pages/TrackingPage"));
const AccountPage = lazy(() => import("./pages/AccountPage"));

function Loading() {
  return <div className="page row" style={{ justifyContent: "center" }}><span className="loader" /></div>;
}

export default function App() {
  const { ready, init, repo, session, syncError } = useStore();
  useEffect(() => {
    void init();
  }, [init]);

  return (
    <BrowserRouter>
      <div className="app">
        <header className="topbar">
          <Link to="/" className="brand">
            <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="8" fill="#c6e55b" /><path d="M8 22c4-9 12-12 16-12-1 7-6 13-16 12z" fill="#1f3d2b" /></svg>
            TERRA <small>cultiver mieux</small>
          </Link>
          <nav className="nav">
            <NavLink to="/" end><Map size={16} /> Carte</NavLink>
            <NavLink to="/exploitation"><Tractor size={16} /> Exploitation</NavLink>
            <NavLink to="/simulation"><Sprout size={16} /> Simulation</NavLink>
            <NavLink to="/culture-mixte"><Flower2 size={16} /> Culture mixte</NavLink>
            <NavLink to="/suivi"><BarChart3 size={16} /> Suivi</NavLink>
          </nav>
          <span className="spacer" />
          {syncError && <span className="pill err" title={syncError}>Erreur de synchronisation</span>}
          <NavLink to="/compte" className="pill" style={{ color: "inherit", textDecoration: "none" }}>
            {repo.kind === "cloud" ? <Cloud size={13} /> : <HardDrive size={13} />}
            {session?.user.email ?? "Enregistré sur cet appareil"}
            <User size={13} />
          </NavLink>
        </header>
        <main className="main">
          {!ready ? (
            <Loading />
          ) : (
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route path="/" element={<ExplorePage />} />
                <Route path="/exploitation" element={<FarmPage />} />
                <Route path="/simulation" element={<SimulationPage />} />
                <Route path="/culture-mixte" element={<AssociationsPage />} />
                <Route path="/suivi" element={<TrackingPage />} />
                <Route path="/compte" element={<AccountPage />} />
                <Route path="*" element={<div className="page"><div className="empty">Page introuvable. <Link to="/">Retour à la carte</Link></div></div>} />
              </Routes>
            </Suspense>
          )}
        </main>
        <Copilot />
      </div>
    </BrowserRouter>
  );
}

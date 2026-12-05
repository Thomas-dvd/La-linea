import { useState } from "react";
import { Cloud, HardDrive, LogOut } from "lucide-react";
import { cloudEnabled, supabase } from "../lib/supabase";
import { useStore } from "../lib/store";

export default function AccountPage() {
  const { session, repo, parcels, campaigns, scenarios } = useStore();
  const [mode, setMode] = useState<"login" | "signup" | "magic">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMsg(null);
    try {
      if (mode === "signup") {
        const { error, data } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL + "compte" } });
        if (error) throw error;
        setMsg({ kind: "ok", text: data.session ? "Compte créé, vous êtes connecté." : "Compte créé : confirmez votre adresse via l'e-mail reçu." });
      } else if (mode === "magic") {
        const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL + "compte" } });
        if (error) throw error;
        setMsg({ kind: "ok", text: "Lien de connexion envoyé par e-mail." });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setMsg({ kind: "err", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-narrow stack" style={{ maxWidth: 560 }}>
        <h1>Mon compte</h1>
        <div className="card">
          <div className="row">
            {repo.kind === "cloud" ? <Cloud size={18} /> : <HardDrive size={18} />}
            <b>{repo.kind === "cloud" ? "Données synchronisées dans votre compte" : "Données enregistrées dans ce navigateur"}</b>
          </div>
          <p className="small muted">{parcels.length} parcelle(s), {campaigns.length} campagne(s), {scenarios.length} scénario(s).</p>
          {repo.kind === "local" && <p className="small muted" style={{ marginBottom: 0 }}>Créez un compte pour retrouver votre exploitation sur tous vos appareils et la partager avec votre conseiller. Vos données locales seront transférées automatiquement à la connexion.</p>}
        </div>

        {!cloudEnabled && (
          <div className="alert">Les comptes ne sont pas encore activés sur ce serveur (variables VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY manquantes). La plateforme fonctionne avec un enregistrement local dans le navigateur.</div>
        )}

        {cloudEnabled && session && (
          <div className="card stack">
            <div>Connecté en tant que <b>{session.user.email}</b></div>
            <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => supabase!.auth.signOut()}><LogOut size={15} /> Se déconnecter</button>
          </div>
        )}

        {cloudEnabled && !session && (
          <form className="card stack" onSubmit={submit}>
            <div className="tabs">
              <button type="button" className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Connexion</button>
              <button type="button" className={mode === "signup" ? "active" : ""} onClick={() => setMode("signup")}>Créer un compte</button>
              <button type="button" className={mode === "magic" ? "active" : ""} onClick={() => setMode("magic")}>Lien magique</button>
            </div>
            <div className="field"><label>E-mail</label><input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            {mode !== "magic" && (
              <div className="field"><label>Mot de passe {mode === "signup" && "(8 caractères min.)"}</label><input type="password" required minLength={8} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            )}
            {msg && <div className={`alert ${msg.kind}`}>{msg.text}</div>}
            <button className="btn primary" disabled={busy}>{busy ? "…" : mode === "signup" ? "Créer mon compte" : mode === "magic" ? "Recevoir le lien" : "Se connecter"}</button>
          </form>
        )}

        <div className="card small muted">
          <b>Vos données</b> : elles vous appartiennent et ne sont visibles que par vous (sécurité au niveau des lignes). Les sources publiques utilisées : RPG (ASP/IGN), SoilGrids (ISRIC), Open-Meteo / ERA5 (Copernicus), NASA POWER, RGE ALTI (IGN), Géoplateforme IGN. Les questions posées à l'assistant sont transmises, avec le contexte de l'exploitation, à notre prestataire d'intelligence artificielle, qui ne les utilise pas pour entraîner ses modèles.
        </div>
      </div>
    </div>
  );
}

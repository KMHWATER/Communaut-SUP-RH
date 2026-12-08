'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase";

const communities = [
  { id: "RDC", label: "République démocratique du Congo" },
  { id: "GABON", label: "Gabon" },
  { id: "BENIN", label: "Bénin" },
  { id: "COTE_IVOIRE", label: "Côte d’Ivoire" },
  { id: "MAROC", label: "Maroc" }
];

type Status = "pending" | "approved" | "rejected";
type Profile = {
  user_id: string; full_name: string; email: string | null;
  declared_community_id: string; community_id: string | null;
  verification_status: Status; review_note: string | null; created_at?: string;
};
type ElectionStatus = "draft" | "open" | "closed";
type Election = { id: string; title: string; status: ElectionStatus; opens_at: string | null; closes_at: string | null };
type Candidate = { id: string; election_id: string; community_id: string; display_name: string; manifesto: string | null; photo_url: string | null; active: boolean };
type AdminRole = { role: "super_admin" | "community_admin" };
type Result = { community_id: string; candidate_id: string; candidate_name: string; votes: number };
type Turnout = { community_id: string; approved_voters: number; participations: number };
type Tab = "vote" | "validation" | "management" | "results";
type AuthMode = "login" | "signup" | "forgot";
type Dialog = {
  title: string; message?: string; confirmLabel: string; danger?: boolean;
  input?: { label: string; required: boolean; placeholder?: string };
  resolve: (value: string | null) => void;
};

const initialCandidates = [
  { display_name: "Adébayọ HOUNDETON", community_id: "BENIN", manifesto: "Candidature au poste de Président(e)", photo_url: "/adeyabo-houndeton.jpeg" },
  { display_name: "Laury GANDAHO", community_id: "BENIN", manifesto: "Candidature au poste de Vice-président(e)", photo_url: "/laury-gandaho.jpeg" },
  { display_name: "Abigaëlle CLIFF", community_id: "BENIN", manifesto: "Candidature au poste de Président(e)", photo_url: "/abigaelle-cliff.jpeg" },
  { display_name: "Joseph BISIMWA", community_id: "RDC", manifesto: "Président — « Ramenons le Congo à son prime »", photo_url: "/joseph-bisimwa.jpeg" },
  { display_name: "Gaël LWAMBA MAYANGA", community_id: "RDC", manifesto: "Président — « Écrivons un avenir meilleur ensemble »", photo_url: "/gael-lwamba-mayanga.jpeg" },
  { display_name: "Defi KASONGO", community_id: "RDC", manifesto: "Président — « Une communauté. Une vision. Un avenir. »", photo_url: "/defi-kasongo.jpeg" },
  { display_name: "Ilvert Darryl ABESSOLE NANDA", community_id: "GABON", manifesto: "Président — « L’avenir c’est vous, votre voix compte, pas mon intérêt mais le vôtre. »", photo_url: "/ilvert-darryl-abessole-nanda.jpeg" },
  { display_name: "Bi Gauhid David Emmanuel Junior TRA", community_id: "COTE_IVOIRE", manifesto: "Président — « Rassembler sans imposer, avancer ensemble et donner à chacun sa place. Avec BeeMan, on préside avec classe ! »", photo_url: "/bi-gauhid-david-emmanuel-junior-tra.jpeg" },
  { display_name: "Maroua ICHOUA", community_id: "MAROC", manifesto: "Présidente — « Pas juste une présidente, mais votre voix et votre force. »", photo_url: "/maroua-ichoua.jpeg" }
];

const communityLabel = (id: string | null | undefined) => communities.find(c => c.id === id)?.label ?? id ?? "Non renseignée";
const electionStatusLabel: Record<ElectionStatus, string> = { draft: "Brouillon", open: "Ouverte", closed: "Clôturée" };
const formatDate = (iso: string | null) => iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "";
const errorMessage = (e: unknown, fallback: string) =>
  e instanceof Error ? e.message : (typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : fallback);

function statusLabel(status: Status) {
  if (status === "approved") return "Communauté validée";
  if (status === "rejected") return "Dossier à corriger";
  return "En attente de validation";
}

export default function Home() {
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [configError, setConfigError] = useState("");
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [recovery, setRecovery] = useState(false);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [admin, setAdmin] = useState<AdminRole | null>(null);
  const [adminCommunities, setAdminCommunities] = useState<string[]>([]);
  const [elections, setElections] = useState<Election[]>([]);
  const [ballot, setBallot] = useState<Candidate[]>([]);
  const [hasVoted, setHasVoted] = useState(false);
  const [voterElection, setVoterElectionState] = useState("");
  const [adminElection, setAdminElectionState] = useState("");
  const voterElectionRef = useRef("");
  const adminElectionRef = useRef("");
  const [adminCandidates, setAdminCandidates] = useState<Candidate[]>([]);
  const [pending, setPending] = useState<Profile[]>([]);
  const [results, setResults] = useState<Result[] | null>(null);
  const [turnout, setTurnout] = useState<Turnout[]>([]);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dialogValue, setDialogValue] = useState("");
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [tab, setTab] = useState<Tab>("vote");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [declaredCommunity, setDeclaredCommunity] = useState("RDC");
  const [newElectionTitle, setNewElectionTitle] = useState("");
  const [newCandidateName, setNewCandidateName] = useState("");
  const [newCandidateCommunity, setNewCandidateCommunity] = useState("RDC");
  const [newCandidateManifesto, setNewCandidateManifesto] = useState("");
  const [newCandidatePhoto, setNewCandidatePhoto] = useState("");

  const setVoterElection = (id: string) => { voterElectionRef.current = id; setVoterElectionState(id); };
  const setAdminElection = (id: string) => { adminElectionRef.current = id; setAdminElectionState(id); setResults(null); setTurnout([]); };

  // Le client Supabase n'est créé que dans le navigateur.
  useEffect(() => {
    try { setSupabase(getSupabase()); }
    catch (e) { setConfigError(errorMessage(e, "Configuration Supabase invalide.")); setReady(true); }
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      setSession(next);
    });
    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  const ask = (opts: Omit<Dialog, "resolve">) => new Promise<string | null>(resolve => {
    setDialogValue("");
    setDialog({ ...opts, resolve });
  });

  const loadBallot = useCallback(async (electionId: string, communityId: string | null) => {
    if (!supabase || !electionId || !communityId) { setBallot([]); setHasVoted(false); return; }
    const [c, v] = await Promise.all([
      supabase.from("candidates").select("*").eq("election_id", electionId).eq("community_id", communityId)
        .eq("active", true).order("display_name"),
      supabase.rpc("voter_has_voted", { p_election_id: electionId })
    ]);
    if (c.error) setError(c.error.message);
    setBallot((c.data as Candidate[] | null) ?? []);
    setHasVoted(Boolean(v.data));
  }, [supabase]);

  const loadAdminCandidates = useCallback(async (electionId: string) => {
    if (!supabase || !electionId) { setAdminCandidates([]); return; }
    const { data, error: err } = await supabase.from("candidates").select("*").eq("election_id", electionId)
      .order("community_id").order("display_name");
    if (err) setError(err.message);
    setAdminCandidates((data as Candidate[] | null) ?? []);
  }, [supabase]);

  const loadWorkspace = useCallback(async () => {
    if (!supabase || !session?.user) return;
    const uid = session.user.id;
    const [p, a, ac, e] = await Promise.all([
      supabase.from("voter_profiles").select("*").eq("user_id", uid).maybeSingle(),
      supabase.from("app_admins").select("role").eq("user_id", uid).maybeSingle(),
      supabase.from("admin_communities").select("community_id").eq("admin_user_id", uid),
      supabase.from("elections").select("*").order("created_at", { ascending: false })
    ]);
    const firstError = p.error ?? a.error ?? e.error;
    if (firstError) setError(firstError.message);

    const prof = (p.data as Profile | null) ?? null;
    const adm = (a.data as AdminRole | null) ?? null;
    const rows = (e.data as Election[] | null) ?? [];
    setProfile(prof);
    setAdmin(adm);
    setAdminCommunities(((ac.data as { community_id: string }[] | null) ?? []).map(x => x.community_id));
    setElections(rows);
    if (prof && prof.verification_status !== "approved") {
      setFullName(f => f || prof.full_name);
      setDeclaredCommunity(prof.declared_community_id);
    }

    // Scrutin côté participant : on garde la sélection si elle est toujours ouverte.
    const open = rows.filter(r => r.status === "open");
    const keepVoter = open.find(r => r.id === voterElectionRef.current);
    const voterId = keepVoter?.id ?? open[0]?.id ?? "";
    setVoterElection(voterId);
    if (prof?.verification_status === "approved" && voterId) await loadBallot(voterId, prof.community_id);
    else { setBallot([]); setHasVoted(false); }

    if (adm) {
      // Les responsables de communauté ne voient que les scrutins clôturés (résultats).
      const isSuper = adm.role === "super_admin";
      const pool = isSuper ? rows : rows.filter(r => r.status === "closed");
      const keepAdmin = pool.find(r => r.id === adminElectionRef.current);
      const adminId = keepAdmin?.id ?? (isSuper ? open[0]?.id : undefined) ?? pool[0]?.id ?? "";
      if (adminId !== adminElectionRef.current) setAdminElection(adminId);
      const [voters] = await Promise.all([
        supabase.from("voter_profiles").select("*").eq("verification_status", "pending").order("created_at"),
        isSuper ? loadAdminCandidates(adminId) : Promise.resolve()
      ]);
      if (voters.error) setError(voters.error.message);
      setPending((voters.data as Profile[] | null) ?? []);
    }
  }, [supabase, session?.user, loadBallot, loadAdminCandidates]);

  useEffect(() => {
    if (session?.user) {
      void loadWorkspace();
    } else {
      setProfile(null); setAdmin(null); setAdminCommunities([]); setElections([]); setBallot([]);
      setPending([]); setResults(null); setTurnout([]); setHasVoted(false); setAdminCandidates([]);
      setVoterElection(""); setAdminElection(""); setTab("vote");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  // Un administrateur arrive sur l'onglet Validations.
  const adminLoaded = Boolean(admin);
  useEffect(() => { if (adminLoaded) setTab(t => (t === "vote" ? "validation" : t)); }, [adminLoaded]);

  const manageableCommunities = useMemo(
    () => admin?.role === "super_admin" ? communities : communities.filter(c => adminCommunities.includes(c.id)),
    [admin, adminCommunities]
  );
  useEffect(() => {
    if (manageableCommunities.length && !manageableCommunities.some(c => c.id === newCandidateCommunity)) {
      setNewCandidateCommunity(manageableCommunities[0].id);
    }
  }, [manageableCommunities, newCandidateCommunity]);

  const openElections = elections.filter(e => e.status === "open");
  const adminElectionRow = elections.find(e => e.id === adminElection);
  const voterElectionRow = elections.find(e => e.id === voterElection);

  function reset() { setError(""); setNotice(""); }

  // ---------- Authentification ----------
  async function handleAuth(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); reset();
    try {
      if (authMode === "signup") {
        const { data, error: err } = await supabase.auth.signUp({
          email, password, options: { emailRedirectTo: window.location.origin }
        });
        if (err) throw err;
        setNotice(data.session
          ? "Compte créé. Complétez maintenant votre profil de participant."
          : "Compte créé. Confirmez votre adresse e-mail depuis le message reçu, puis connectez-vous pour compléter votre dossier.");
      } else if (authMode === "forgot") {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
        if (err) throw err;
        setNotice("Si un compte existe pour cette adresse, un lien de réinitialisation vient d’être envoyé.");
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
      }
    } catch (e) { setError(errorMessage(e, "Une erreur est survenue.")); }
    finally { setBusy(false); }
  }

  async function updatePassword(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); reset();
    const { error: err } = await supabase.auth.updateUser({ password: newPassword });
    if (err) setError(err.message);
    else { setRecovery(false); setNewPassword(""); setNotice("Mot de passe mis à jour."); }
    setBusy(false);
  }

  async function logout() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setNotice("Vous êtes déconnecté.");
  }

  // ---------- Participant ----------
  async function submitProfile(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); reset();
    try {
      const { error: err } = await supabase.rpc("submit_voter_profile", {
        p_full_name: fullName, p_declared_community_id: declaredCommunity
      });
      if (err) throw err;
      setNotice("Dossier transmis. Un administrateur doit valider votre communauté avant l’accès au vote.");
      await loadWorkspace();
    } catch (e) { setError(errorMessage(e, "Impossible d'envoyer le dossier.")); }
    finally { setBusy(false); }
  }

  async function chooseVoterElection(id: string) {
    setVoterElection(id);
    await loadBallot(id, profile?.community_id ?? null);
  }

  async function castVote(candidate: Candidate) {
    if (!supabase || !voterElection) return;
    const ok = await ask({
      title: "Confirmer votre vote",
      message: `Vous allez voter pour ${candidate.display_name}. Ce choix est définitif pour cette élection.`,
      confirmLabel: "Je confirme mon vote"
    });
    if (ok === null) return;
    setBusy(true); reset();
    try {
      const { error: err } = await supabase.rpc("cast_vote", { p_election_id: voterElection, p_candidate_id: candidate.id });
      if (err) throw err;
      setHasVoted(true);
      setNotice("Votre vote a été enregistré. Merci pour votre participation.");
    } catch (e) { setError(errorMessage(e, "Le vote n'a pas pu être enregistré.")); }
    finally { setBusy(false); }
  }

  // ---------- Administration ----------
  async function reviewVoter(p: Profile, approved: boolean) {
    if (!supabase) return;
    const note = await ask(approved
      ? { title: "Valider le dossier", message: `${p.full_name} — ${communityLabel(p.declared_community_id)}`, confirmLabel: "Valider",
          input: { label: "Note de validation (facultative)", required: false } }
      : { title: "Rejeter le dossier", message: `Le motif sera affiché à ${p.full_name}, qui pourra corriger et renvoyer son dossier.`,
          confirmLabel: "Rejeter", danger: true, input: { label: "Motif du rejet", required: true, placeholder: "Ex. nom incomplet" } });
    if (note === null) return;
    setBusy(true); reset();
    try {
      const { error: err } = await supabase.rpc("review_voter", { p_user_id: p.user_id, p_approved: approved, p_note: note });
      if (err) throw err;
      setNotice(approved ? "Dossier validé." : "Dossier rejeté.");
      await loadWorkspace();
    } catch (e) { setError(errorMessage(e, "Validation impossible.")); }
    finally { setBusy(false); }
  }

  async function createElection(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); reset();
    try {
      const { data, error: err } = await supabase.from("elections").insert({ title: newElectionTitle.trim(), status: "draft" }).select("id").single();
      if (err) throw err;
      setNewElectionTitle("");
      setAdminElection((data as { id: string }).id);
      setNotice("Élection créée en brouillon. Ajoutez les candidats, puis ouvrez-la.");
      await loadWorkspace();
    } catch (e) { setError(errorMessage(e, "Création impossible.")); }
    finally { setBusy(false); }
  }

  async function setElectionStatus(election: Election, status: "open" | "closed") {
    if (!supabase) return;
    const ok = await ask(status === "open"
      ? { title: "Ouvrir le scrutin", message: `« ${election.title} » sera ouvert au vote. Les candidats ne pourront plus être modifiés.`, confirmLabel: "Ouvrir" }
      : { title: "Clôturer le scrutin", message: `« ${election.title} » sera clôturé définitivement. Il ne pourra pas être rouvert.`, confirmLabel: "Clôturer", danger: true });
    if (ok === null) return;
    setBusy(true); reset();
    const { error: err } = await supabase.from("elections").update({ status }).eq("id", election.id);
    if (err) setError(err.message);
    else { setNotice(status === "open" ? "Scrutin ouvert." : "Scrutin clôturé."); await loadWorkspace(); }
    setBusy(false);
  }

  async function createCandidate(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    if (!adminElection) { setError("Créez d'abord une élection."); return; }
    setBusy(true); reset();
    try {
      const { error: err } = await supabase.from("candidates").insert({
        election_id: adminElection, community_id: newCandidateCommunity,
        display_name: newCandidateName.trim(), manifesto: newCandidateManifesto.trim() || null,
        photo_url: newCandidatePhoto.trim() || null
      });
      if (err) throw err;
      setNewCandidateName(""); setNewCandidateManifesto(""); setNewCandidatePhoto("");
      setNotice("Candidat ajouté.");
      await loadAdminCandidates(adminElection);
    } catch (e) { setError(errorMessage(e, "Ajout impossible.")); }
    finally { setBusy(false); }
  }

  async function removeCandidate(c: Candidate) {
    if (!supabase) return;
    const ok = await ask({ title: "Retirer le candidat", message: `Retirer ${c.display_name} de cette élection ?`, confirmLabel: "Retirer", danger: true });
    if (ok === null) return;
    setBusy(true); reset();
    const { error: err } = await supabase.from("candidates").delete().eq("id", c.id);
    if (err) setError(err.message);
    else { setNotice("Candidat retiré."); await loadAdminCandidates(adminElection); }
    setBusy(false);
  }

  async function importInitialCandidates() {
    if (!supabase) return;
    if (!adminElection) { setError("Sélectionnez d'abord une élection."); return; }
    const prepared = initialCandidates.filter(c => c.community_id === newCandidateCommunity);
    if (!prepared.length) { setError(`Aucune candidature préparée pour ${communityLabel(newCandidateCommunity)}.`); return; }
    const ok = await ask({
      title: "Importer les candidatures",
      message: `Ajouter à « ${adminElectionRow?.title ?? "l’élection sélectionnée"} » les ${prepared.length} candidature(s) préparée(s) pour ${communityLabel(newCandidateCommunity)} : ${prepared.map(c => c.display_name).join(", ")} ? Les noms déjà présents seront ignorés.`,
      confirmLabel: "Importer"
    });
    if (ok === null) return;
    setBusy(true); reset();
    try {
      const { data: existing, error: readError } = await supabase.from("candidates").select("display_name").eq("election_id", adminElection);
      if (readError) throw readError;
      const existingNames = new Set((existing ?? []).map((c: { display_name: string }) => c.display_name.toLocaleLowerCase("fr")));
      const toInsert = prepared
        .filter(c => !existingNames.has(c.display_name.toLocaleLowerCase("fr")))
        .map(c => ({ ...c, election_id: adminElection }));
      if (toInsert.length) {
        const { error: insertError } = await supabase.from("candidates").insert(toInsert);
        if (insertError) throw insertError;
      }
      setNotice(`${toInsert.length} candidature(s) ajoutée(s).${toInsert.length < prepared.length ? " Les candidatures déjà présentes ont été ignorées." : ""}`);
      await loadAdminCandidates(adminElection);
    } catch (e) { setError(errorMessage(e, "Import des candidatures impossible.")); }
    finally { setBusy(false); }
  }

  async function loadResults() {
    if (!supabase || !adminElection) return;
    setBusy(true); reset();
    const [r, t] = await Promise.all([
      supabase.rpc("admin_election_results", { p_election_id: adminElection }),
      supabase.rpc("admin_election_turnout", { p_election_id: adminElection })
    ]);
    if (r.error) { setError(r.error.message); setResults(null); }
    else setResults(((r.data as Result[] | null) ?? []).map(x => ({ ...x, votes: Number(x.votes) })));
    setTurnout(t.error ? [] : ((t.data as Turnout[] | null) ?? []).map(x => ({
      ...x, approved_voters: Number(x.approved_voters), participations: Number(x.participations)
    })));
    setBusy(false);
  }

  // ---------- Rendu ----------
  const banners = <>
    {notice && <div className="notice banner" role="status">{notice}<button aria-label="Fermer" onClick={() => setNotice("")}>×</button></div>}
    {error && <div className="error banner" role="alert">{error}<button aria-label="Fermer" onClick={() => setError("")}>×</button></div>}
  </>;

  const dialogInvalid = Boolean(dialog?.input?.required && dialogValue.trim().length < 3);
  const dialogView = dialog && <div className="modal-backdrop" role="presentation" onClick={() => { dialog.resolve(null); setDialog(null); }}>
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title" onClick={e => e.stopPropagation()}>
      <h2 id="dialog-title">{dialog.title}</h2>
      {dialog.message && <p className="muted">{dialog.message}</p>}
      <form className="stack" onSubmit={e => { e.preventDefault(); if (dialogInvalid) return; dialog.resolve(dialogValue.trim()); setDialog(null); }}>
        {dialog.input && <label>{dialog.input.label}
          <textarea rows={3} autoFocus value={dialogValue} placeholder={dialog.input.placeholder} onChange={e => setDialogValue(e.target.value)} />
          {dialog.input.required && <small className="hint">3 caractères minimum.</small>}
        </label>}
        <div className="modal-actions">
          <button type="button" className="outline" onClick={() => { dialog.resolve(null); setDialog(null); }}>Annuler</button>
          <button type="submit" className={dialog.danger ? "danger-solid" : "primary"} disabled={dialogInvalid} autoFocus={!dialog.input}>{dialog.confirmLabel}</button>
        </div>
      </form>
    </div>
  </div>;

  if (configError) {
    return <main className="center-shell"><section className="panel narrow">
      <img className="login-logo" src="/logo-suprh.png" alt="Logo SUP’RH" />
      <h2>Site en cours de configuration</h2><p className="muted">{configError}</p>
    </section></main>;
  }

  if (!ready) {
    return <main className="center-shell"><p className="muted">Chargement…</p></main>;
  }

  if (recovery && session) {
    return <main className="center-shell"><section className="panel narrow">
      <p className="eyebrow">SÉCURITÉ</p><h2>Choisir un nouveau mot de passe</h2>
      <form onSubmit={updatePassword} className="stack">
        <label>Nouveau mot de passe<input type="password" minLength={8} required autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="8 caractères minimum" /></label>
        <button className="primary" disabled={busy}>{busy ? "Veuillez patienter…" : "Enregistrer"}</button>
      </form>
      {error && <p className="error">{error}</p>}
    </section></main>;
  }

  if (!session) {
    const titles: Record<AuthMode, string> = { login: "Bon retour", signup: "Créer mon compte", forgot: "Mot de passe oublié" };
    const buttons: Record<AuthMode, string> = { login: "Se connecter", signup: "Créer mon compte", forgot: "Recevoir le lien" };
    return <main className="auth-shell">
      <section className="brand-panel">
        <img className="login-logo" src="/logo-suprh.png" alt="Logo SUP’RH — School of Management & Artificial Intelligence" />
        <p className="eyebrow">ÉLECTION ASSOCIATIVE</p>
        <h1>Communautés<br />SUP’RH</h1>
        <p className="brand-copy">Une plateforme commune pour permettre à chaque communauté de participer à une élection claire, encadrée et transparente.</p>
        <div className="community-pills">{communities.map(c => <span key={c.id}>{c.label}</span>)}</div>
      </section>
      <section className="auth-card">
        <p className="eyebrow">ESPACE PARTICIPANT</p>
        <h2>{titles[authMode]}</h2>
        <p className="muted">{authMode === "forgot" ? "Indiquez votre adresse e-mail pour recevoir un lien de réinitialisation." : "Connectez-vous avec votre adresse e-mail."}</p>
        <form onSubmit={handleAuth} className="stack">
          <label>Adresse e-mail<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="vous@exemple.com" /></label>
          {authMode !== "forgot" && <label>Mot de passe<input type="password" minLength={8} required autoComplete={authMode === "signup" ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="8 caractères minimum" /></label>}
          <button className="primary" disabled={busy}>{busy ? "Veuillez patienter…" : buttons[authMode]}</button>
        </form>
        {authMode === "login" && <p className="switch"><button className="text-button" onClick={() => { reset(); setAuthMode("forgot"); }}>Mot de passe oublié ?</button></p>}
        <p className="switch">{authMode === "signup" ? "Vous avez déjà un compte ?" : authMode === "forgot" ? "" : "Pas encore de compte ?"} <button className="text-button" onClick={() => { reset(); setAuthMode(authMode === "login" ? "signup" : "login"); }}>{authMode === "login" ? "Créer un compte" : "Retour à la connexion"}</button></p>
        {notice && <p className="notice" role="status">{notice}</p>}{error && <p className="error" role="alert">{error}</p>}
        <p className="fineprint">La création d’un compte ne donne pas automatiquement accès au vote. Votre communauté doit d’abord être vérifiée par un administrateur.</p>
      </section>
    </main>;
  }

  const profileForm = (resubmit: boolean) => <form onSubmit={submitProfile} className="stack">
    <label>Nom et prénom<input required minLength={2} maxLength={120} autoComplete="name" value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Votre nom complet" /></label>
    <label>Communauté déclarée<select value={declaredCommunity} onChange={e => setDeclaredCommunity(e.target.value)}>{communities.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
    <button className="primary" disabled={busy}>{resubmit ? "Renvoyer mon dossier" : "Envoyer mon dossier"}</button>
  </form>;

  const voterView = <>
    {!profile && <section className="panel narrow">
      <p className="eyebrow">ÉTAPE 1 — VOTRE DOSSIER</p><h2>Compléter mon profil</h2>
      <p className="muted">Déclarez votre communauté. Un responsable vérifiera votre dossier avant de vous autoriser à voter.</p>
      {admin && <p className="hint">En tant qu’administrateur, votre dossier doit être validé par un autre responsable.</p>}
      {profileForm(false)}
    </section>}

    {profile?.verification_status === "pending" && <section className="panel narrow">
      <div className="pending-icon" aria-hidden>⌛</div><h2>Votre dossier est en cours de vérification</h2>
      <p className="muted">Communauté déclarée : <strong>{communityLabel(profile.declared_community_id)}</strong></p>
      <p>Vous pourrez accéder au vote uniquement après validation par un administrateur. Votre communauté sera alors verrouillée.</p>
    </section>}

    {profile?.verification_status === "rejected" && <section className="panel narrow">
      <p className="eyebrow">DOSSIER À CORRIGER</p><h2>Votre dossier nécessite une correction</h2>
      {profile.review_note && <div className="review-note"><small>Motif indiqué par le responsable</small><p>{profile.review_note}</p></div>}
      <p className="muted">Corrigez les informations ci-dessous puis renvoyez votre dossier.</p>
      {profileForm(true)}
    </section>}

    {profile?.verification_status === "approved" && <section className="panel">
      <div className="section-head"><div><p className="eyebrow">VOTRE COMMUNAUTÉ VALIDÉE</p><h2>{communityLabel(profile.community_id)}</h2></div><span className="tag success">Identité communautaire validée</span></div>
      {openElections.length === 0 ? <p className="empty">Aucun scrutin ouvert actuellement. Revenez lorsque l’élection sera ouverte.</p> : <>
        {openElections.length > 1
          ? <label className="compact-label">Élection<select value={voterElection} onChange={e => void chooseVoterElection(e.target.value)}>
              {openElections.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
            </select></label>
          : <h3>{voterElectionRow?.title}</h3>}
        {hasVoted ? <p className="notice">Votre participation est enregistrée pour cette élection. Merci !</p> : <>
          <p className="muted">Choisissez un seul candidat. Votre vote ne pourra pas être modifié après confirmation.</p>
          {ballot.length ? <div className="candidate-grid">{ballot.map(c => <article className="candidate-card" key={c.id}>
            {c.photo_url ? <img className="candidate-photo" src={c.photo_url} alt={`Photo de ${c.display_name}`} loading="lazy" /> : <div className="candidate-avatar">{c.display_name.trim().slice(0, 1).toUpperCase()}</div>}
            <h3>{c.display_name}</h3><p>{c.manifesto || "Candidat de votre communauté."}</p>
            <button className="primary" disabled={busy} onClick={() => void castVote(c)}>Voter pour ce candidat</button>
          </article>)}</div> : <p className="empty">Aucun candidat n’est publié pour votre communauté dans ce scrutin.</p>}
        </>}
      </>}
    </section>}
  </>;

  const resultsByCommunity = (results ?? []).reduce<Record<string, Result[]>>((acc, r) => {
    (acc[r.community_id] ??= []).push(r); return acc;
  }, {});

  const resultElections = admin?.role === "super_admin" ? elections : elections.filter(e => e.status === "closed");

  const roleLabel = admin?.role === "super_admin" ? "Administrateur principal"
    : admin ? `Responsable — ${adminCommunities.map(communityLabel).join(", ") || "aucune communauté"}` : "";

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand-inline"><img className="header-logo" src="/logo-suprh.png" alt="Logo SUP’RH" /><div className="brand-divider" /><div><strong>Communautés SUP’RH</strong><small>Plateforme de vote</small></div></div>
      <div className="user-area"><span>{session.user.email}</span><button className="outline small-btn" onClick={() => void logout()}>Déconnexion</button></div>
    </header>

    <section className="welcome">
      <div><p className="eyebrow">ESPACE SÉCURISÉ</p><h1>Bonjour{profile?.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}.</h1>
        <p className="muted">{admin ? roleLabel : "Votre espace participant Communautés SUP’RH"}</p></div>
      <div className="status-card"><span className="status-dot" /><div><small>Statut du dossier</small><strong>{profile ? statusLabel(profile.verification_status) : "Profil à compléter"}</strong></div></div>
    </section>

    {banners}

    {!admin && voterView}

    {admin && <section className="admin-layout">
      <nav className="tabs" aria-label="Sections d’administration">
        <button className={tab === "validation" ? "selected" : ""} onClick={() => setTab("validation")}>Validations{pending.length ? ` (${pending.length})` : ""}</button>
        {admin.role === "super_admin" && <button className={tab === "management" ? "selected" : ""} onClick={() => setTab("management")}>Élections & candidats</button>}
        <button className={tab === "results" ? "selected" : ""} onClick={() => setTab("results")}>Résultats</button>
        <button className={tab === "vote" ? "selected" : ""} onClick={() => setTab("vote")}>Mon vote</button>
      </nav>

      {tab === "vote" && voterView}

      {tab === "validation" && <section className="panel">
        <div className="section-head"><div><p className="eyebrow">CONTRÔLE DES DOSSIERS</p><h2>Validations des communautés</h2></div><span className="tag">{pending.length} en attente</span></div>
        {pending.length ? <div className="table-wrap"><table><thead><tr><th>Participant</th><th>E-mail</th><th>Communauté déclarée</th><th>Reçu le</th><th>Décision</th></tr></thead><tbody>
          {pending.map(p => <tr key={p.user_id}><td>{p.full_name}</td><td>{p.email}</td><td>{communityLabel(p.declared_community_id)}</td><td>{formatDate(p.created_at ?? null)}</td>
            <td><div className="actions">{p.user_id === session.user.id
              ? <small className="hint">Votre dossier — à valider par un autre responsable</small>
              : <><button className="primary mini" disabled={busy} onClick={() => void reviewVoter(p, true)}>Valider</button><button className="danger mini" disabled={busy} onClick={() => void reviewVoter(p, false)}>Rejeter</button></>}
            </div></td></tr>)}
        </tbody></table></div> : <p className="empty">Aucun dossier en attente de validation.</p>}
      </section>}

      {tab === "management" && admin.role === "super_admin" && <div className="management-grid">
        <section className="panel"><p className="eyebrow">SCRUTINS</p><h2>Élections</h2>
          {admin.role === "super_admin" ? <form className="stack" onSubmit={createElection}>
            <label>Nom de l’élection<input required minLength={3} maxLength={160} value={newElectionTitle} onChange={e => setNewElectionTitle(e.target.value)} placeholder="Ex. Élection du bureau 2027" /></label>
            <button className="primary" disabled={busy}>Créer en brouillon</button>
          </form> : <p className="muted">La création et l’ouverture des scrutins sont réservées à l’administrateur principal.</p>}
          <h3 className="subheading">Élections existantes</h3>
          {elections.length === 0 && <p className="empty">Aucune élection pour l’instant.</p>}
          {elections.map(e => <div className={`election-row${e.id === adminElection ? " current" : ""}`} key={e.id}>
            <button className="row-select" onClick={() => { setAdminElection(e.id); void loadAdminCandidates(e.id); }}>
              <strong>{e.title}</strong>
              <small><span className={`tag ${e.status}`}>{electionStatusLabel[e.status]}</span>{e.opens_at && ` Ouverte le ${formatDate(e.opens_at)}`}{e.status === "closed" && e.closes_at && ` · Clôturée le ${formatDate(e.closes_at)}`}</small>
            </button>
            <div className="actions">
              {admin.role === "super_admin" && e.status === "draft" && <button className="primary mini" disabled={busy} onClick={() => void setElectionStatus(e, "open")}>Ouvrir</button>}
              {admin.role === "super_admin" && e.status === "open" && <button className="outline mini" disabled={busy} onClick={() => void setElectionStatus(e, "closed")}>Clôturer</button>}
            </div>
          </div>)}
        </section>

        <section className="panel"><p className="eyebrow">CANDIDATS</p><h2>{adminElectionRow ? adminElectionRow.title : "Candidats"}</h2>
          {!adminElectionRow && <p className="empty">Sélectionnez ou créez une élection.</p>}
          {adminElectionRow && <>
            <label className="compact-label">Élection<select value={adminElection} onChange={e => { setAdminElection(e.target.value); void loadAdminCandidates(e.target.value); }}>
              {elections.map(e => <option key={e.id} value={e.id}>{e.title} — {electionStatusLabel[e.status]}</option>)}
            </select></label>
            {adminCandidates.length ? <ul className="candidate-list">{adminCandidates.map(c => <li key={c.id}>
              {c.photo_url ? <img src={c.photo_url} alt="" /> : <span className="mini-avatar">{c.display_name.slice(0, 1)}</span>}
              <div><strong>{c.display_name}</strong><small>{communityLabel(c.community_id)}</small></div>
              {adminElectionRow.status === "draft" && <button className="danger mini" disabled={busy} onClick={() => void removeCandidate(c)}>Retirer</button>}
            </li>)}</ul> : <p className="empty">Aucun candidat pour cette élection.</p>}

            {adminElectionRow.status !== "draft"
              ? <p className="hint">Les candidats ne peuvent plus être modifiés : le scrutin est {electionStatusLabel[adminElectionRow.status].toLowerCase()}.</p>
              : <>
                {admin.role === "super_admin" && <div className="import-box"><p>Les candidatures reçues sont préparées avec leur slogan et leur photo. Choisissez la communauté dans le champ « Communauté » ci-dessous, puis importez ses candidats.</p><button type="button" className="outline" disabled={busy || !initialCandidates.some(c => c.community_id === newCandidateCommunity)} onClick={() => void importInitialCandidates()}>Importer les candidatures prévues pour {communityLabel(newCandidateCommunity)} ({initialCandidates.filter(c => c.community_id === newCandidateCommunity).length})</button></div>}
                <h3 className="subheading">Ajouter un candidat</h3>
                {manageableCommunities.length === 0 ? <p className="muted">Aucune communauté ne vous est attribuée.</p> :
                <form className="stack" onSubmit={createCandidate}>
                  <label>Communauté<select value={newCandidateCommunity} onChange={e => setNewCandidateCommunity(e.target.value)}>{manageableCommunities.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
                  <label>Nom du candidat<input required minLength={2} maxLength={120} value={newCandidateName} onChange={e => setNewCandidateName(e.target.value)} placeholder="Nom complet" /></label>
                  <label>Présentation<textarea rows={3} maxLength={2000} value={newCandidateManifesto} onChange={e => setNewCandidateManifesto(e.target.value)} placeholder="Poste visé, slogan ou programme" /></label>
                  <label>Photo (adresse web, facultatif)<input type="url" value={newCandidatePhoto} onChange={e => setNewCandidatePhoto(e.target.value)} placeholder="https://…" /></label>
                  <button className="primary" disabled={busy}>Ajouter le candidat</button>
                </form>}
              </>}
          </>}
        </section>
      </div>}

      {tab === "results" && <section className="panel"><p className="eyebrow">DÉPOUILLEMENT</p><h2>Résultats</h2>
        <p className="muted">{admin.role === "super_admin" ? "Vous pouvez consulter les résultats à tout moment." : "Les résultats de vos communautés sont disponibles après la clôture du scrutin."}</p>
        {resultElections.length === 0 ? <p className="empty">Aucun scrutin clôturé pour l’instant. Les résultats apparaîtront ici à la fin du vote.</p> : <>
        <div className="result-controls">
          <select value={adminElection} onChange={e => setAdminElection(e.target.value)}>{resultElections.map(e => <option key={e.id} value={e.id}>{e.title} — {electionStatusLabel[e.status]}</option>)}</select>
          <button className="primary" disabled={!adminElection || busy} onClick={() => void loadResults()}>Afficher les résultats</button>
        </div>
        {results === null && <p className="empty">Sélectionnez une élection pour consulter les résultats autorisés.</p>}
        </>}
        {results !== null && results.length === 0 && <p className="empty">Aucun candidat dans votre périmètre pour cette élection.</p>}
        {results !== null && Object.entries(resultsByCommunity).map(([cid, rows]) => {
          const total = rows.reduce((s, r) => s + r.votes, 0);
          const t = turnout.find(x => x.community_id === cid);
          const top = Math.max(...rows.map(r => r.votes));
          return <div className="result-block" key={cid}>
            <div className="result-head"><h3>{communityLabel(cid)}</h3>
              <small>{total} vote(s){t ? ` · ${t.participations} participant(s) sur ${t.approved_voters} inscrit(s) validé(s)` : ""}</small></div>
            {rows.map(r => {
              const pct = total ? Math.round((r.votes / total) * 1000) / 10 : 0;
              return <div className={`result-row${r.votes === top && top > 0 ? " leader" : ""}`} key={r.candidate_id}>
                <span className="result-name">{r.candidate_name}</span>
                <span className="result-bar"><span style={{ width: `${pct}%` }} /></span>
                <span className="result-num"><strong>{r.votes}</strong> · {pct.toLocaleString("fr-FR")} %</span>
              </div>;
            })}
          </div>;
        })}
      </section>}
    </section>}

    <footer>Communautés SUP’RH · Accès sécurisé · Un compte, un vote par élection</footer>
    {dialogView}
  </main>;
}

# Communautés SUP’RH — plateforme de vote (v0.3)

Site web Next.js en français, branché sur Supabase (base de données + comptes). Le logo SUP’RH est intégré à l’écran de connexion, à l’en-tête et à l’icône du site.

## Fonctionnalités
- Création de compte, connexion, confirmation d’e-mail, **mot de passe oublié**
- Dépôt du dossier (nom + communauté déclarée), **correction et renvoi après un rejet** (le motif est affiché)
- Validation / rejet des dossiers par les responsables de chaque communauté
- Bulletin limité à la communauté validée, un seul vote par compte et par élection
- Élections : brouillon → ouverte → clôturée (sans retour en arrière)
- Candidats : ajout, retrait, photo, import des candidatures préparées par communauté — réservé à l’administrateur principal, modifiables uniquement en brouillon
- Résultats par communauté avec pourcentages et taux de participation
- Les administrateurs peuvent aussi voter (onglet « Mon vote »), leur dossier étant validé par un autre responsable

## Règles appliquées par la base de données
Toutes les règles sont vérifiées côté serveur (Supabase), pas seulement dans l’interface :
- un participant ne voit que son propre dossier ; un responsable ne voit que les dossiers de ses communautés ;
- on ne peut voter que pour un candidat de sa communauté validée, dans un scrutin ouvert, une seule fois ;
- le bulletin n’est pas relié à l’électeur : la table `participations` indique qui a voté, la table `ballots` pour qui, sans lien entre les deux et sans horodatage du bulletin ;
- l’administrateur principal voit les résultats à tout moment ; un responsable de communauté seulement après la clôture, et seulement pour ses communautés ;
- personne ne peut valider son propre dossier.

---

## Mise en ligne (≈ 30 minutes)

### 1. Supabase — base de données
1. Créez un projet sur [supabase.com](https://supabase.com) (région Europe conseillée).
2. Dans **SQL Editor**, exécutez dans l’ordre `001_initial_schema.sql`, `002_admin_workflows.sql`, `003_candidates_super_admin_only.sql` puis `004_add_morocco_community.sql` (dossier `supabase/migrations`). Ces fichiers peuvent être relancés sans risque.
3. Dans **Project Settings → API**, notez l’**URL du projet** et la clé **anon public**.

### 2. Supabase — comptes et e-mails
1. **Authentication → Providers → Email** : laissez « Confirm email » activé.
2. **Authentication → URL Configuration** :
   - *Site URL* : l’adresse finale du site (ex. `https://vote-suprh.vercel.app` ou votre domaine) ;
   - *Redirect URLs* : ajoutez la même adresse, et `http://localhost:3000` pour les tests.
3. **Envoi des e-mails** : le service d’e-mail intégré de Supabase est très limité (quelques messages par heure, et il peut n’envoyer qu’aux membres de l’équipe du projet). Pour de vrais participants, configurez un SMTP personnalisé dans les réglages **Authentication** (section *SMTP Settings*) (Brevo, Resend, Mailgun, ou la messagerie de l’école).
4. Facultatif : traduisez les modèles d’e-mail en français dans **Authentication → Email Templates**.

### 3. Hébergement sur Vercel (gratuit pour ce volume)
1. Déposez ce dossier dans un dépôt GitHub (privé de préférence).
2. Sur [vercel.com](https://vercel.com), **Add New → Project**, importez le dépôt (Vercel détecte Next.js automatiquement).
3. Dans **Environment Variables**, ajoutez :
   - `NEXT_PUBLIC_SUPABASE_URL` = URL du projet Supabase
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = clé anon public
4. Cliquez sur **Deploy**. Le site est en ligne en HTTPS à l’adresse fournie par Vercel.
5. Domaine personnalisé (facultatif) : **Settings → Domains** dans Vercel, puis mettez à jour la *Site URL* dans Supabase.

> N’utilisez jamais la clé `service_role` dans ce site : seule la clé `anon` doit y figurer.

### 4. Créer les administrateurs
1. Créez votre compte depuis le site (bouton « Créer un compte ») et confirmez l’e-mail.
2. Récupérez son identifiant dans **Supabase → Authentication → Users** (colonne UID).
3. Dans le SQL Editor :
   ```sql
   insert into public.app_admins(user_id, role)
   values ('UUID_DU_COMPTE', 'super_admin');
   ```
4. Pour un responsable de communauté :
   ```sql
   insert into public.app_admins(user_id, role)
   values ('UUID_DU_COMPTE', 'community_admin');
   insert into public.admin_communities(admin_user_id, community_id)
   values ('UUID_DU_COMPTE', 'GABON');  -- RDC, GABON, BENIN ou COTE_IVOIRE
   ```
5. Activez l’authentification à deux facteurs sur les comptes Supabase et Vercel des organisateurs.

### 5. Préparer le scrutin
1. Connectez-vous avec le compte administrateur principal → **Élections & candidats**.
2. Créez l’élection (elle démarre en brouillon).
3. Choisissez la communauté puis cliquez sur « Importer les candidatures prévues pour … », et/ou ajoutez des candidats.
4. Vérifiez la liste, puis **Ouvrir**. À partir de là, les candidats sont figés.
5. À la fin, **Clôturer** (définitif), puis consultez l’onglet **Résultats**.

Candidatures préparées : Bénin (Adébayọ HOUNDETON, Laury GANDAHO, Abigaëlle CLIFF), RDC (Joseph BISIMWA, Gaël LWAMBA MAYANGA, Defi KASONGO), Gabon (Ilvert Darryl ABESSOLE NANDA), Côte d’Ivoire (Bi Gauhid David Emmanuel Junior TRA), Maroc (Maroua ICHOUA).

---

## Développement local
Prérequis : Node.js 20 ou plus récent.
```bash
cp .env.example .env.local   # puis complétez les deux variables
npm install
npm run dev                  # http://localhost:3000
npm run typecheck            # vérification TypeScript
npm run build                # build de production
```

## Avant un vrai scrutin
- Faire un essai complet avec quelques comptes tests (inscription → validation → vote → clôture → résultats).
- Ce site est un outil associatif, pas un système électoral certifié. L’anonymat n’est pas absolu : l’heure de participation est enregistrée et les journaux techniques de l’hébergeur peuvent permettre des recoupements.
- Publier une courte politique de confidentialité (données collectées : e-mail, nom, communauté déclarée ; durée de conservation ; contact).
- Limiter les comptes multiples : la validation manuelle des dossiers par les responsables est la protection principale.
- Activer les sauvegardes Supabase (plan payant) si les résultats doivent être conservés.

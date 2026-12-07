# A-Genda

Application familiale Next.js avec Firebase Authentication et Cloud Firestore.

## Configuration locale

1. Dans la console Firebase du projet `a-genda-be3d9`, enregistrez une application Web dans les paramètres du projet et récupérez sa configuration SDK.
2. Créez `.env.local` à partir de `.env.example` et renseignez les six variables avec cette configuration Web. Gardez `.env.local` hors de Git et utilisez uniquement la configuration publique du SDK Web.
3. Dans **Authentication > Méthode de connexion**, activez **E-mail/Mot de passe**. Vérifiez le modèle de vérification d’adresse e-mail et les domaines autorisés pour vos environnements.
4. Créez la base Cloud Firestore par défaut en mode production, puis publiez les règles ci-dessous.
5. Lancez `npm ci`, puis `npm run dev`. Sous PowerShell, utilisez `npm.cmd` si nécessaire.

## Déploiement Firestore

Avec la [CLI Firebase](https://firebase.google.com/docs/cli), authentifiez-vous et ciblez explicitement le projet A-Genda.

```sh
firebase login
firebase deploy --only firestore:rules,firestore:indexes --project a-genda-be3d9
```

Cette commande publie les règles et la configuration des index versionnées. Vérifiez d’abord les règles et les index existants du projet si la base est déjà utilisée. Les profils restent privés et les accès aux groupes sont détaillés ci-dessous.

## Déploiement Vercel

Ajoutez les six variables `NEXT_PUBLIC_FIREBASE_*` définies dans `.env.example` aux environnements Vercel concernés, puis redéployez pour qu’elles soient intégrées au build. Les anciennes variables Supabase peuvent être retirées de Vercel. Vérifiez l’inscription, l’e-mail de confirmation, la reconnexion, le document `users/{uid}` et la déconnexion.

## Données de démonstration

L’accueil public affiche un aperçu de démonstration. Agenda, Menus, Courses et Ménage conservent leurs données fictives derrière la connexion avec e-mail vérifié. Les statistiques et préférences affichées dans Profil restent des exemples.

## Groupes familiaux

L’agenda partagé et les profils sans compte utilisent `groups/{groupId}/events` et `groups/{groupId}/familyProfiles`. Firestore autorise la lecture aux membres vérifiés. La route `POST /api/groups/{groupId}/calendar` valide les écritures avec Firebase Admin dans une transaction qui relit le membre et le groupe. Les références aux comptes et profils sont typées séparément. Les attributions historiques restent valides lors de la modification du même événement.

Les horaires s’interprètent en Europe/Paris et sont stockés en timestamps. Les journées entières conservent aussi leurs dates civiles. La fin est exclusive. Une heure inexistante au passage à l’heure d’été est refusée et une heure répétée à l’automne utilise sa première occurrence. Le document conserve le fuseau pour préparer une future configuration par groupe.

L’Agenda charge la semaine ou le mois demandé avec l’index composite `endAt, startAt`. Un événement chevauchant la période est inclus si sa fin dépasse le début de la période et si son début précède la fin de la période. La liste affiche jusqu’à 200 résultats. Les événements et profils, y compris archivés, empêchent la suppression du groupe.

Configurez `NEXT_PUBLIC_APP_ORIGIN` dans Vercel avec l’origine HTTPS de confiance d’A-Genda (par exemple `https://a-genda.example.com`), puis redéployez pour activer la génération des liens. Les liens ne fonctionnent que pour un compte vérifié qui confirme explicitement l’invitation. Le secret placé dans le fragment n’est pas envoyé au serveur lors de l’ouverture du lien. L’onglet conserve le parcours pendant une heure. Si la vérification d’adresse s’ouvre ailleurs, revenez à l’onglet initial ou rouvrez le lien reçu.

Les collections `groupInvitations` et `invitationAttempts` sont réservées au serveur. Les invitations sont identifiées par les empreintes des secrets et expirent après sept jours. La liste affiche le statut expiré d’après la date serveur, sans tâche planifiée. Les invitations restent consultables par les gestionnaires, avec un plafond de 100 historiques par groupe. La suppression d’un groupe éligible efface ses invitations dans la même transaction.

Chaque création écrit le groupe (`groups/{groupId}`), le membre propriétaire (`groups/{groupId}/members/{uid}`) et une entrée privée de découverte (`users/{uid}/memberships/{groupId}`) en une opération atomique. Le groupe actif est mémorisé sous `users/{uid}.activeGroupId`.

Les membres avec une adresse vérifiée peuvent lire leur groupe et ses membres. Les propriétaires et admins peuvent modifier les paramètres autorisés. Les futures collections du groupe (`events`, `meals`, `shoppingItems`, `chores`) sont fermées. Les invitations et les changements de rôle sont réservés aux prochains chantiers.

La route serveur `/api/groups/{groupId}` vérifie le jeton Firebase et les rôles en base pour gérer les membres. Les propriétaires peuvent promouvoir, rétrograder, retirer et transférer la propriété. Les administrateurs peuvent retirer les membres simples. Les administrateurs et membres peuvent quitter le groupe. Un départ, un retrait ou une rétrogradation révoque les invitations en attente du membre qui perd ses droits d’invitation.

La suppression d’un groupe sans données métier exige le nom exact du groupe et efface les membres, les appartenances, les références actives et les invitations en une transaction. Elle est limitée à 133 membres et 100 invitations pour rester sous 500 écritures. Firestore bloque les mutations sensibles depuis le client. Les futures écritures serveur de données métier devront relire le groupe dans leur transaction pour rester synchronisées avec sa suppression.

Sur Vercel, configurez le secret serveur `FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON` avec le JSON d’un compte de service dédié au projet `a-genda-be3d9`, puis redéployez. Ce compte doit pouvoir lire les utilisateurs Firebase Auth (vérification de la révocation) et lire/écrire dans Firestore. Utilisez des identifiants par défaut (ADC) si la plateforme fournit déjà une identité serveur autorisée. Gardez cette configuration hors de Git et des variables `NEXT_PUBLIC_*`.

Le projet fixe Node.js à `24.x` dans `package.json`. Dans les variables d’environnement du projet **A-Genda** sur Vercel, ajoutez `NODE_OPTIONS=--experimental-require-module` pour **Production** et les environnements **Preview** utilisés. Si `NODE_OPTIONS` existe déjà, conservez ses autres options et remplacez tout `--no-experimental-require-module` par `--experimental-require-module`. Redéployez après le changement. [Configuration Node.js de Vercel](https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration#experimental-nodejs-require-of-es-module)

Next.js externalise Firebase Admin sur le serveur. Son module Auth dépend de `jwks-rsa`, qui charge `jose` (ESM) via `require()`. L’option ci-dessus active cette interopérabilité sur Vercel.

Pour tester les règles, lancez la CLI Firebase avec Java 21 et un projet de démonstration isolé.

```sh
firebase emulators:exec --only auth,firestore --project demo-agenda-groups "npm run test:rules"
```

Les anciens comptes Supabase doivent s’inscrire à nouveau. Les migrations SQL historiques se trouvent sous `docs/archive/supabase`.

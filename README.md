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

Cette commande publie les règles et la configuration des index versionnées. Vérifiez d’abord les règles et les index existants du projet si la base est déjà utilisée. Les règles autorisent uniquement la lecture, la création et la modification par leur propriétaire des documents `users/{uid}`. Les autres collections sont fermées.

## Déploiement Vercel

Ajoutez les six variables `NEXT_PUBLIC_FIREBASE_*` définies dans `.env.example` aux environnements Vercel concernés, puis redéployez pour qu’elles soient intégrées au build. Les anciennes variables Supabase peuvent être retirées de Vercel. Vérifiez l’inscription, l’e-mail de confirmation, la reconnexion, le document `users/{uid}` et la déconnexion.

## Données de démonstration

L’accueil public affiche un aperçu de démonstration. Agenda, Menus, Courses, Ménage et Groupes conservent leurs données fictives derrière la connexion avec e-mail vérifié. Les statistiques et préférences affichées dans Profil restent des exemples. Firebase gère l’identité et le document de profil.

Les anciens comptes Supabase doivent s’inscrire à nouveau. Les migrations SQL historiques se trouvent sous `docs/archive/supabase`.

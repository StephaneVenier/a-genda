# Récurrences du calendrier partagé

Les rendez-vous simples gardent leur format. Une série utilise un document maître
dans `groups/{groupId}/events`, enrichi de `series` : dates civiles, règle V1,
bornes de segment, lignée, révision et exceptions. Une exception contient soit
l'événement de remplacement, soit `null` pour une annulation. Aucun rendez-vous
n'est matérialisé à l'avance. L'identifiant affiché est la lignée suivie de la
date civile d'origine : il ne change ni au déplacement d'une exception ni à la
scission d'une série dont le calendrier reste inchangé.

La requête Firestore existante reste inchangée. Sur un maître uniquement,
`startAt` et `endAt` sont des bornes d'index englobant les occurrences natives
et leurs déplacements. Elles peuvent inclure des périodes sans occurrence,
mais ne peuvent pas écarter un déplacement valable. Une fin par nombre est
résolue une fois côté serveur ; le client rejoint directement la période utile.
Les événements simples conservent leurs instants exacts.

Le moteur TypeScript utilise les mêmes conversions que l'agenda existant. La
bibliothèque [rrule](https://github.com/jkbrzt/rrule) a été considérée ; les quatre
fréquences retenues ne justifient pas un second moteur de fuseaux et de comptage.
La règle hebdomadaire est alignée sur le lundi et inclut le jour du début.
Les dates absentes ne sont pas décalées. En Europe/Paris, une occurrence dont
un horaire tombe dans le saut de printemps est ignorée sans consommer le
compteur ; en automne, la première heure est retenue. Les fins sont exclusives,
les fins de répétition par date sont inclusives. Les annulations retirent une
occurrence prévue sans en ajouter une de remplacement en fin de série.

Une modification ciblée ne touche qu'à son exception. « Cet événement et les
suivants » tronque le segment courant et crée le suivant dans une transaction,
avec la limite restante proposée par défaut. « Tous » vise le segment courant
(les segments précédemment séparés restent indépendants). Les changements de
calendrier qui compromettraient des exceptions existantes sont refusés ; les
modifications de contenu préservent les exceptions intégralement. Les
suppressions sont journalisées côté serveur sans le contenu des événements.

Le service vérifie l'appartenance, les personnes et la révision du maître
dans la transaction. L'accès direct en écriture reste interdit. La suppression
de groupe considère déjà la collection `events` comme une donnée métier.
Aucune migration, règle ou index supplémentaire n'est nécessaire.

Limites : intervalle de 1 à 52, jusqu'à 5 000 occurrences pour une fin par
nombre, 31 jours civils par événement récurrent, 32 exceptions par segment,
200 documents et 200 événements affichés (avec avertissement de
troncature). Les débuts de série acceptés vont de 1900 à 9899.

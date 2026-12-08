# Copie des repas et duplication de semaine

L'API repas existante accepte `preview` puis `copy`, avec le même groupe,
la même source et la même destination. L'aperçu est calculé par le serveur
et joint une empreinte des positions et révisions lues. La confirmation
refait toutes les lectures dans une transaction. Si un document lu a changé,
elle renvoie un conflit et ne crée rien : il faut refaire l'aperçu.
Les créneaux occupés à l'aperçu ne sont jamais modifiés.

Une semaine correspond à quatorze positions civiles, du lundi midi au
dimanche soir. Chaque position de destination correspond au même jour de
semaine et au même créneau. Une source vide ne provoque aucune écriture.
Les copies ont leurs propres métadonnées et révisions et ne sont pas
synchronisées avec leurs sources.

La copie repart du document repas, pas du catalogue de recettes. L'identifiant,
le nom, le type, les portions et la révision historiques sont conservés sans
réassociation. Une recette archivée ou renommée ne change pas cette copie.
Aucune génération de courses n'utilise cette référence.

La transaction revalide l'appartenance au groupe et actualise son document
lors d'une création, comme pour les repas ordinaires. Aucune nouvelle
collection, règle ou index n'est nécessaire.

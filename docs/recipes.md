# Bibliothèque de plats et recettes

Chaque fiche est un document `groups/{groupId}/recipes/{id}` à identifiant
généré. Les plats simples n'ont pas besoin d'ingrédients. Une recette peut
contenir jusqu'à 40 ingrédients saisis dans l'ordre, avec des quantités
facultatives de 0,001 à 100 000 et des unités normalisées. Les quantités ne
sont ni arrondies ni ajustées. Limites : nom 120 caractères, description
1 200, notes 1 000, instructions 5 000 et charge utile validée 64 Kio.

Les membres vérifiés lisent le catalogue et écrivent via l'API authentifiée.
La transaction vérifie le membre et la révision, préserve les métadonnées de
création et coordonne toute création avec la suppression du groupe. Les
fiches, même archivées, bloquent la suppression du groupe. Les écritures
directes ne sont pas autorisées. Le catalogue est limité aux 200 premières
fiches, avec avertissement à partir de la 201e ; le tri sur le nom ne
requiert pas d'index composite.

Un repas conserve une référence et un instantané minimal (nom, type,
portions de référence, révision de fiche). Son nombre de personnes reste
indépendant. Renommer ou archiver une fiche ne réécrit pas les repas :
ils affichent l'ancien nom et permettent de consulter séparément la fiche
actuelle. Modifier librement l'intitulé détache la fiche. Une nouvelle
association est vérifiée dans la transaction du repas ; une fiche absente,
archivée ou d'un autre groupe est refusée. Les anciens repas libres ne
nécessitent aucune migration. Aucune liste de courses n'est générée ; une
future génération devra vérifier la révision de la fiche avant de l'utiliser.

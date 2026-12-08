# Génération des courses depuis les menus

L'API Courses lit les 14 emplacements de la semaine civile demandée.
Elle ignore les repas libres et les plats sans ingrédients. Une fiche absente
ou invalide est signalée et exclue. Si sa révision diffère de l'instantané du
repas, ou si elle est archivée, l'utilisateur doit accepter explicitement les
ingrédients actuels. Aucun repas ni aucune fiche n'est réécrit.

La quantité est calculée en double précision, sans arrondi de stockage :
quantité de référence multipliée par le nombre de personnes et divisée par
les portions de référence actuelles. Si l'une des deux valeurs manque,
l'utilisateur doit accepter la quantité de référence. Une quantité absente
reste vide ; une valeur hors des limites Courses doit être corrigée. Les
unités sont mappées sans conversion. La catégorie initiale est Autre.
Un nom identique après normalisation est signalé, avec les quantités,
unités et statuts connus. Les articles déjà présents ne sont jamais modifiés.

Le regroupement facultatif porte uniquement sur les contributions sélectionnées
ayant le même nom normalisé (casse et accents ignorés, espaces répétés réduits)
et la même
catégorie. Les quantités inconnues et les unités absentes ou « Autre » restent
séparées. Les unités identiques peuvent s'additionner ; les seules conversions
sont g/kg et ml/L (l'unité la plus grande est utilisée quand elle est présente).
La somme est calculée en décimal exact à partir des nombres confirmés ; si elle
sort des limites ou ne peut pas être stockée sans arrondi, l'import est refusé.
La capacité est calculée sur le nombre d'articles après regroupement.

L'aperçu inclut une empreinte liée à l'utilisateur, au groupe, à la semaine et
aux versions des documents. La confirmation relit les mêmes sources dans
une transaction, contrôle les choix et la capacité restante (200 articles),
et refuse le lot entier si les sources ont changé. Les écritures créent
des articles non achetés avec `source: menu` et une provenance minimale :
semaine, repas, fiche, révision, intitulé historique et quantité confirmée.
Un article regroupé conserve la semaine, le total et un tableau des contributions
(repas, fiche, révision, intitulé, index, quantité et unité). Au plus 560
contributions par aperçu (14 repas de 40 ingrédients), et 256 Kio de provenance
JSON par article. Les anciens formats de provenance restent compatibles.
Les modifications ultérieures des articles ne réécrivent pas cette provenance.

Un reçu serveur `shoppingImportReceipts` est enregistré dans la même
transaction. Sa clé dérive du groupe (et de sa date de création), du membre et
de l'identifiant de l'aperçu. Il ne contient que l'empreinte de l'opération et
le nombre ajouté. Une confirmation identique renvoie ce nombre sans écrire de
nouveau ; une sélection différente avec le même aperçu est refusée. Le reçu
reste après suppression de la liste ou du groupe, sans nom ni identifiant
lisible ; aucune règle client ne donne accès à cette collection. Un nouvel
aperçu constitue une nouvelle opération volontaire. La transaction actualise
aussi le groupe pour se coordonner avec sa suppression.

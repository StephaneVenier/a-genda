# Liste de courses partagée

Chaque article est un document de `groups/{groupId}/shoppingItems/{itemId}`
à identifiant généré. La liste est permanente. Les champs facultatifs sont
indépendants ; pas de déduplication, conversion ou génération de courses.
La source est `manual` pour ce patch. Limites : 200 articles par groupe,
nom de 120 caractères, note de 1 000, quantité de 0,001 à 100 000.

L'abonnement porte sur le groupe actif et ignore le cache non confirmé.
Le tri utilise la date de création, conservée quand on coche. Le lecteur
demande un résultat de plus pour signaler une éventuelle liste incomplète,
auquel cas les suppressions collectives sont désactivées côté interface.

Le serveur vérifie le jeton, l'e-mail vérifié, le groupe et le rôle de
membre. Les règles permettent la lecture ciblée mais aucune écriture directe.
Deux demandes du même statut sont idempotentes. La révision globale protège
les suppressions, et une révision réservée aux détails permet à l'édition
et au changement d'état de coexister sans écraser leurs champs respectifs.

Les suppressions collectives utilisent un aperçu calculé côté serveur,
puis une transaction bornée à 200 suppressions. Si un article concerné ou
ses données changent (notamment si on le décoche), la confirmation est
refusée entièrement. Les créations mettent à jour le document du groupe
dans la même transaction : un groupe avec articles ne peut pas être supprimé
et une création concurrente ne laisse pas d'article orphelin.

# Planning partagé des repas

`groups/{groupId}/meals/{YYYY-MM-DD}_{lunch|dinner}` contient un menu par
créneau. La date est civile ; seule la détermination d'« aujourd'hui » utilise
le fuseau Europe/Paris. L'abonnement lit du lundi inclus au lundi suivant exclu
sur le seul champ `date`, sans index composite. Il prend uniquement des
instantanés confirmés par le serveur. Le changement de groupe ou de semaine
désactive l'ancien abonnement.

L'API des repas vérifie le jeton Firebase, l'adresse vérifiée et le
document du membre. Les règles permettent la lecture aux membres vérifiés et
n'autorisent aucune écriture directe. Les métadonnées sont maintenues par le
serveur. Les créations utilisent le même identifiant déterministe pour un
créneau et la seconde écriture concurrente reçoit un conflit, non un
écrasement. Une révision opaque empêche aussi une modification ou suppression
obsolète, même après suppression puis recréation du créneau. La création met
à jour le groupe dans la même transaction pour se coordonner avec sa
suppression ; un groupe contenant un repas est considéré non vide.

L'intitulé reste libre (120 caractères), les notes (1 000 caractères) et le
nombre entier de personnes (1 à 99) sont facultatifs. Modifier un créneau ne
le déplace pas : la date et le créneau font partie de son identité. Le nombre
de personnes pourra servir au calcul des portions ; une version ultérieure
pourra ajouter des références optionnelles à des plats ou recettes sans
changer cette identité. Les intitulés ne sont pas analysés, et aucune liste de
courses n'est générée.

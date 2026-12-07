# Catégories et filtres de l'agenda

Les huit identifiants natifs ne changent pas. Une catégorie personnalisée est
un document `groups/{groupId}/calendarCategories/{id}` avec un nom, une couleur
de la palette, un statut archivé et les métadonnées de création et de
modification. Une référence dans un événement est de la forme `custom:{id}`.
Le nom et la couleur sont copiés à l'affectation sur l'événement, le maître
ou l'exception. Une modification qui conserve la référence rejoue cet
instantané ; renommer, recolorer ou archiver une catégorie ne réécrit donc
aucun événement. La restauration rend la catégorie à nouveau sélectionnable.
Il n'y a pas de suppression définitive dans cette version.

Tous les membres vérifiés lisent le catalogue. Le serveur valide les
références, l'appartenance et le rôle dans la transaction ; seuls les
propriétaires et administrateurs écrivent le catalogue via l'API calendrier.
Les règles Firestore ne permettent pas les écritures client. Le catalogue
compte comme une donnée métier et bloque la suppression du groupe.

Les filtres sont locaux au navigateur, par compte et par groupe. Les
catégories sélectionnées sont combinées entre elles par OU, les personnes
également, et les deux filtres sont combinés par ET. Les événements collectifs
passent toujours le filtre de personnes, mais pas un filtre de catégorie qui
les exclut. « Mes événements » inclut uniquement le collectif et le compte
connecté. Les références historiques restent filtrables lorsqu'elles
apparaissent dans la période chargée.

Les filtres s'appliquent après le chargement : la limite de 200 résultats
et l'avertissement de résultats incomplets restent valables. La requête et le
moteur de récurrence ne sont pas recalculés à chaque filtre. Aucun nouvel
index composite ni migration de données n'est requis.

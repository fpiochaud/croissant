# Documentation — Croissants du lundi

## Sommaire

1. [Vue d'ensemble](#1-vue-densemble)
2. [Authentification et rôles](#2-authentification-et-rôles)
3. [Rotation](#3-rotation)
4. [Absences et remplacements](#4-absences-et-remplacements)
5. [Notifications push](#5-notifications-push)
6. [Historique](#6-historique)
7. [Réglages](#7-réglages)
8. [Rôle administrateur — détail complet](#8-rôle-administrateur--détail-complet)
9. [Synchronisation temps réel](#9-synchronisation-temps-réel)
10. [Modèle de données Firestore](#10-modèle-de-données-firestore)

---

## 1. Vue d'ensemble

L'application gère le planning hebdomadaire des croissants dans une équipe. Chaque semaine, un membre apporte les croissants selon un ordre de rotation défini. L'app affiche qui est le prochain, quand c'est son tour, et permet de déclarer des absences avec remplacement automatique ou manuel.

L'état est partagé en temps réel entre tous les membres via Firestore. Chaque membre s'authentifie avec son adresse e-mail et reçoit des notifications push le dimanche soir et le lundi matin pour être rappelé.

---

## 2. Authentification et rôles

### Connexion

L'app utilise Firebase Authentication (email + mot de passe). À l'ouverture, l'app affiche un écran de chargement pendant la vérification de la session. L'image change selon le mois en cours (`public/<mois>.webp` : `janvier`, `fevrier`, …, `aout`, …, `decembre`, sans accents) ; si l'image du mois manque, `croissantsgirl.webp` est affichée à la place. L'app redirige ensuite vers :

- L'écran de **connexion** si l'utilisateur n'est pas authentifié
- L'**application** si la session est valide

### Rôles

Il existe deux rôles :

| Rôle | Description |
|---|---|
| **Membre** | Peut voir la rotation, déclarer sa propre absence, gérer ses notifications, modifier sa propre fiche |
| **Administrateur** | Accès complet : gestion de tous les membres, suppression, décalage de session, règles de remplacement |

Le rôle est stocké dans le champ `role` du document `users/{uid}` (`member` ou `admin`). Un utilisateur dont le compte est en cours de suppression (présent dans `pendingDeletions`, voir §8) voit son accès bloqué avec un message explicatif.

La collection `users` (donc le rôle de chacun) est lisible par tout membre authentifié — un badge **Admin** apparaît ainsi à côté du nom des administrateurs aussi bien dans l'onglet Liste (Rotation) que dans l'onglet Admin. Seule l'écriture de son propre document `users/{uid}` reste autorisée (pas de modification du rôle d'autrui côté client).

---

## 3. Rotation

### Principe

La liste des membres est ordonnée par rang (`rank`). Le membre en **position 0** est le prochain à apporter les croissants. Après son tour, il passe en fin de liste — c'est la **rotation**.

### Calcul du prochain lundi

La fonction `getNextCroissantDay(offset)` calcule la date du prochain jour de croissants :

- Par défaut : prochain **lundi** (ou aujourd'hui si aujourd'hui est lundi)
- Avec un offset : prochain lundi **+ offset jours** (ex. offset=1 → mardi)

### Déclenchement de la rotation

Au chargement de l'app, `checkAndRotate()` est appelé automatiquement. Il compare la date de la dernière rotation (`lastRotationDate` dans Firestore) avec la date du lundi le plus récent passé. Si aucune rotation n'a eu lieu depuis ce lundi, la rotation s'effectue.

La rotation consiste à :
1. Déplacer le membre en position 0 à la fin de la liste (mise à jour des `rank` de tous les membres)
2. Traiter l'historique de chaque membre absent (`status === 'absent'` → passe en `status === 'catch'`)
3. Mettre à jour `lastRotationDate` dans Firestore
4. Remettre `sessionOffset` à 0
5. Purger l'historique au-delà de 6 mois

### Resynchronisation périodique (`orderBase`)

En plus du `rank` (position d'affichage, qui bouge à chaque rotation/remplacement/
réordonnancement manuel), chaque membre a un `orderBase` stable (0..N-1). L'app
compte les membres distincts qui ont effectivement porté les croissants
(en tenant compte des remplacements — le remplaçant compte, pas l'absent
remplacé) depuis la dernière resynchronisation. Dès que **tous les membres
actuels** sont passés au moins une fois, l'ordre courant est réaligné sur
`orderBase` — ce qui corrige la dérive accumulée par les absences,
remplacements et réordonnancements manuels — et le compteur repart à zéro.

Si la personne de référence (`orderBase = 0`) est absente au moment où le
cycle se complète, la resynchronisation est reportée d'une semaine (le
compteur n'est pas remis à zéro) plutôt que de la placer en tête alors
qu'elle ne peut pas prendre son tour.

### Affichage des dates dans la liste

Chaque membre de la liste affiche sa date de passage prévue. Le calcul tient compte de :

- **L'offset de session** : s'applique uniquement au premier membre (la session de la semaine courante peut être décalée au mardi ou mercredi)
- **Les absences** : le membre qui suit un absent affiche la date de l'absent (car il le remplace ce jour-là), et non sa propre date habituelle

### Passer en premier

Un membre peut se déplacer en tête de liste (bouton ⬆️ sur sa propre fiche). Cette action est bloquée le jour même des croissants. Une popup de confirmation s'affiche avant l'action.

---

## 4. Absences et remplacements

### Déclarer une absence

L'onglet **Remplacer** permet de déclarer qu'un membre sera absent. La sélection du membre déclenche un aperçu du remplacement proposé.

### Remplacement automatique

Si la règle **Remplacement automatique** est activée (admin), le suivant dans la liste (en ignorant les membres déjà absents) est automatiquement proposé comme remplaçant.

Le suivant proposé privilégie un membre qui n'a pas encore porté les croissants depuis la dernière resynchronisation `orderBase` (voir §3) : ceci garantit qu'un tour correspond à chaque membre passant une seule fois, même quand des remplacements se succèdent. Si tous les membres disponibles ont déjà porté ce cycle (ex. presque tout le monde absent), le premier disponible est proposé quand même.

Le flux affiché : `Absent → Remplaçant`

### Remplacement manuel

En cliquant **Choisir manuellement**, un menu déroulant permet de sélectionner n'importe quel membre disponible comme remplaçant.

### Rattrapage

Si la règle **Rattrapage automatique** est activée (admin), le membre absent doit rattraper son tour la semaine suivante (sa date de rattrapage = date d'absence + 7 jours). Cette information est stockée dans `catchupDate` et affichée dans la liste.

Lors de la rotation suivante, le statut `absent` passe à `catch` et le membre apparaît avec la mention `🗓 Rattrapage le [date]`.

### Champs stockés pour une absence

| Champ | Valeur |
|---|---|
| `status` | `'absent'` |
| `absentDate` | Date formatée du jour d'absence |
| `replacedBy` | Nom du remplaçant |
| `catchupDate` | Date du rattrapage (absent + 7 jours) si règle activée |

---

## 5. Notifications push

### Activation par l'utilisateur

Chaque membre active les notifications depuis l'onglet **Rappels**. L'app demande la permission du navigateur, puis enregistre le token FCM dans la sous-collection `teams/{teamId}/tokens` de Firestore avec l'e-mail de l'utilisateur. Les préférences (veille / matin) sont stockées séparément sur le document `users/{uid}` (`notifPrefs.eve` / `notifPrefs.morning`).

Les notifications sont **par appareil** : un membre qui utilise l'app sur téléphone et ordinateur aura deux tokens distincts.

### Envoi automatique (GitHub Actions)

Deux workflows GitHub Actions envoient les notifications chaque semaine :

| Workflow | Horaire (Noumea UTC+11) | Type |
|---|---|---|
| `reminder-eve` | Dimanche 18h00 | Rappel la veille |
| `reminder-morning` | Lundi 06h25 | Rappel le matin |

Le script `send-reminders.js` :
1. Récupère le membre en position 0 (prochain à apporter)
2. Lit tous les tokens FCM dans `teams/{teamId}/tokens`, filtrés selon les préférences de chaque utilisateur
3. Déduplique par e-mail (conserve le token le plus récent)
4. Envoie un message FCM data-only (sans payload `notification`) — le Service Worker intercepte l'événement `push` et affiche la notification
5. Nettoie les tokens invalides (appareils désenregistrés)
6. Écrit un document dans `teams/{teamId}/remindersSent/{type}-{date}` pour éviter les doublons en cas de déclenchement multiple

### Désactivation

Un membre peut désactiver les notifications depuis l'onglet **Rappels**. Son token est supprimé de Firestore.

---

## 6. Historique

L'onglet **Historique** affiche la liste des événements passés dans l'ordre chronologique inverse. Chaque événement contient :

- La **date**
- Le **type** d'action (rotation, absence, remplacement, promotion…)
- Les **détails** (noms des personnes concernées)

L'historique est automatiquement purgé lors de chaque rotation : seuls les 6 derniers mois sont conservés.

---

## 7. Réglages

L'onglet **Réglages** affiche :

- **Statut Firestore** : connecté / synchronisation / hors ligne
- **Token FCM** : indique si les notifications sont enregistrées sur cet appareil
- **Jour des croissants** *(admin uniquement)* : permet de décaler la session de la semaine
- **Installer l'application** : instructions PWA pour Android (Chrome) et iOS (Safari)

---

## 8. Rôle administrateur — détail complet

Les fonctionnalités suivantes sont **exclusivement réservées aux administrateurs**. Elles sont visuellement identifiées par une **bordure orange** sur les éléments concernés.

### Gestion des membres

| Action | Détail |
|---|---|
| **Créer un utilisateur** | Bouton "➕ Créer un utilisateur" dans l'onglet Admin. Saisie du nom, des initiales (pré-remplies depuis le nom), de l'e-mail et de la couleur. Voir « Création d'un compte utilisateur » ci-dessous |
| **Ajouter un membre** | Bouton "+" dans l'onglet Rotation. Saisie du nom, des initiales, de l'e-mail (optionnel) et choix d'une couleur parmi 16 |
| **Modifier n'importe quel membre** | Le bouton ✏️ avec bordure orange permet d'éditer la fiche de n'importe quel membre (pas seulement la sienne) |
| **Réinitialiser le mot de passe** | Bouton 🔑 dans la modal d'édition d'un membre (à côté de 🗑, visible seulement si le membre a un e-mail) : envoie l'e-mail Firebase de réinitialisation du mot de passe. Une confirmation s'affiche dans la modal |
| **Supprimer un membre** | Bouton 🗑️ disponible sur chaque fiche. Une popup de confirmation s'affiche avant la suppression définitive. L'action est irréversible |

> Un membre non-admin peut uniquement modifier **sa propre fiche** (bouton ✏️ sans bordure orange).

### Création d'un compte utilisateur

Depuis l'onglet Admin, la création d'un utilisateur :

1. crée le compte **Firebase Authentication** (mot de passe aléatoire jamais communiqué) ;
2. crée le profil `users/{uid}` avec `status: 'pending'` et les nom / initiales / couleur saisis ;
3. envoie à l'utilisateur l'**e-mail de réinitialisation de mot de passe** Firebase, qui lui permet de définir son mot de passe.

Tant qu'il ne s'est pas connecté, l'utilisateur **n'apparaît que dans l'onglet Admin**, dans la section « En attente de première connexion » (pas de fiche dans `persons`, donc absent de la rotation, des remplacements et des rappels). Depuis cette section l'admin peut :

- 📧 **renvoyer l'e-mail** de définition du mot de passe ;
- 🗑️ **annuler la création** : une entrée `pendingDeletions` est créée et le compte est supprimé par `delete-users.js` le dimanche suivant (comme pour un membre supprimé).

À sa **première connexion**, `status` passe à `active` et l'utilisateur est ajouté **en fin de liste de rotation** avec le nom, les initiales et la couleur saisis par l'admin.

> Le compte est créé côté client via une instance Firebase secondaire, pour ne pas déconnecter l'admin (`createUserWithEmailAndPassword` connecte automatiquement le compte créé). Aucune Cloud Function n'est nécessaire.

### Statut d'un membre (édition)

Depuis la modal d'édition, seul un admin (ou le membre lui-même) peut modifier le **statut** :

- **Disponible** (`ok`) : passage normal dans la rotation
- **Absent** (`absent`) : le membre est absent, affiché avec ⛔ dans la liste

### Règles de remplacement *(onglet Remplacer)*

Section visible uniquement par les admins (bordure orange) :

| Règle | Description |
|---|---|
| **Remplacement automatique** | Propose automatiquement le suivant dans la liste comme remplaçant lors d'une absence |
| **Rattrapage automatique** | L'absent doit rattraper son tour la semaine suivante (`catchupDate = absentDate + 7 jours`) |

### Décalage de session *(onglet Réglages)*

Permet de décaler le jour des croissants de la semaine en cours (section avec bordure orange) :

| Valeur | Jour |
|---|---|
| `+0` | Lundi (par défaut) |
| `+1` | Mardi |
| `+2` | Mercredi |

Ce décalage s'affiche dans le header sous forme d'un avertissement orange : `⚠️ Férié ou chômé — décalé le [date]`. Il est automatiquement remis à 0 après la rotation.

### Suppression de comptes utilisateurs

Lorsqu'un membre quitte l'équipe (suppression depuis l'app), un document est créé dans `pendingDeletions/{emailEncodé}`. Le workflow `reminder-eve` exécute chaque dimanche le script `delete-users.js` qui supprime effectivement le compte Firebase Auth correspondant, son profil `users/{uid}`, puis l'entrée `pendingDeletions`.

---

## 9. Synchronisation temps réel

L'application utilise des **listeners Firestore** (`onSnapshot`) pour maintenir l'état synchronisé en temps réel entre tous les appareils connectés. La barre de synchronisation en haut de l'app indique l'état :

| Indicateur | Signification |
|---|---|
| 🟢 Vert | Connecté et à jour |
| 🟠 Orange (clignotant) | Synchronisation en cours |
| 🔴 Rouge | Hors ligne |

---

## 10. Modèle de données Firestore

### Collection `teams/{teamId}`

Document principal de l'équipe.

| Champ | Type | Description |
|---|---|---|
| `teamName` | string | Nom de l'équipe |
| `lastRotationDate` | string | Date ISO de la dernière rotation |
| `sessionOffset` | number | Décalage du jour (0, 1 ou 2) |
| `rules.auto` | boolean | Remplacement automatique activé |
| `rules.catch` | boolean | Rattrapage automatique activé |
| `passedSinceSync` | array&lt;string&gt; | Ids des membres passés depuis la dernière resynchronisation `orderBase` |

### Sous-collection `teams/{teamId}/persons/{personId}`

Un document par membre.

| Champ | Type | Description |
|---|---|---|
| `name` | string | Nom complet |
| `initials` | string | Initiales (2 caractères) |
| `color` | string | Classe CSS de couleur (`c1`…`c16`) |
| `email` | string | E-mail (lié au compte Firebase Auth) |
| `rank` | number | Position dans la rotation (0 = prochain) |
| `orderBase` | number | Référence d'ordre stable (0..N-1), utilisée pour la resynchronisation périodique (voir §3) |
| `status` | string | `ok` / `absent` / `catch` |
| `absentDate` | string | Date d'absence formatée |
| `replacedBy` | string | Nom du remplaçant |
| `catchupDate` | string | Date du rattrapage |

### Sous-collection `teams/{teamId}/history/{eventId}`

Un document par événement.

| Champ | Type | Description |
|---|---|---|
| `date` | string | Date ISO de l'événement |
| `type` | string | Type d'action |
| `details` | object | Données de l'événement |

### Sous-collection `teams/{teamId}/tokens/{tokenId}`

Un document par token FCM enregistré (id = 40 premiers caractères du token).

| Champ | Type | Description |
|---|---|---|
| `token` | string | Token FCM de l'appareil |
| `email` | string \| null | E-mail de l'utilisateur |
| `updatedAt` | timestamp | Date d'enregistrement |

### Sous-collection `teams/{teamId}/remindersSent/{type}-{date}`

Anti-doublon pour les rappels. Un document est créé après chaque envoi pour éviter de renvoyer le même rappel deux fois dans la journée.

### Collection `users/{uid}`

Un document par utilisateur authentifié (clé = uid Firebase Auth).

| Champ | Type | Description |
|---|---|---|
| `email` | string | E-mail de l'utilisateur |
| `role` | string | `member` ou `admin` |
| `status` | string | `pending` (créé par un admin, jamais connecté) ou `active` (optionnel — absent sur les comptes créés par auto-inscription) |
| `name` / `initials` / `color` | string | Fiche saisie par l'admin à la création, reprise dans `persons` à la première connexion (optionnel) |
| `createdBy` | string | E-mail de l'admin qui a créé le compte (optionnel) |
| `firstLoginAt` | timestamp | Date de première connexion d'un compte créé par un admin (optionnel) |
| `notifPrefs.eve` | boolean | Préférence rappel veille |
| `notifPrefs.morning` | boolean | Préférence rappel matin |
| `darkMode` | boolean | Préférence mode sombre (optionnel) |
| `lastLogin` | timestamp | Dernière connexion |
| `appVersion` | string | Version de l'app chargée à la dernière connexion |
| `createdAt` | timestamp | Date de création du compte |

### Collection `pendingDeletions/{encodedEmail}`

Un document par suppression de membre en attente (voir §8). L'e-mail est encodé (`@` → `_at_`, `.` → `_dot_`).

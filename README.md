# BEN&FIT · Analyse des reps (v4)

Une app web (installable sur le téléphone) qui analyse tes mouvements :
squelette suivi image par image, trajet et vitesse de la barre, score par rep, hauteur de saut.
Tout tourne **dans le téléphone** : aucun serveur, aucune clé API, la vidéo n'est envoyée nulle part.

## Deux modes
- **● Live** : tu filmes dans l'app. Squelette en direct, compteur de reps / sauts, bip à chaque rep,
  et le rapport s'affiche dès que tu arrêtes.
- **📁 Importer** : une vidéo déjà tournée (ou envoyée par un athlète). La vidéo est lue d'une traite ;
  la vitesse de lecture s'adapte toute seule à la puissance du téléphone.

## Mouvements
- **Muscu** : push press, soulevé de terre, back squat
- **Haltéro** : arraché, épaulé, jeté. Au début, tu touches le **centre puis le bord du disque** :
  il est suivi tout le mouvement et sert de règle (45 cm). Mesures : trajectoire de barre
  (passage des genoux, boucle, réception par rapport au départ), vitesse max, hauteur max,
  chute sous la barre, temps de passage sous la barre, verrouillage des bras.
- **Sauts** : counter jump (CMJ). Hauteur par le temps de vol, profondeur du contre-mouvement,
  temps jusqu'au décollage, RSI modifié, précision estimée.

Les critères et leurs seuils sont dans `js/movements.js` (cible `ok`, zone `warn` = limite, au-delà = à corriger).

## Nouveautés v8
- **Couper la vidéo** (début / fin) sur le même écran que le choix de l'athlète : seule la partie gardée est analysée et exportée.

## Nouveautés v7
- **Choisir l'athlète** : on le touche sur la 1re image (ou avec 👤 en Live) ; l'app ne suit que lui, même s'il y a du monde.
- **Profil charge-vitesse** : avec le nom de l'athlète et la charge, chaque série alimente son profil → 1RM estimé
  sans test max, charges par zone de vitesse. Les vitesses au 1RM par mouvement sont dans `js/vbt.js` (MVT).
- **Alerte en Live** : STOP (bip + vibration) quand la vitesse chute du pourcentage choisi (20 % par défaut).
- **Suivi des athlètes** : fiche par athlète (vitesse à charge égale, 1RM estimé, score, sauts) + sauvegarde / restauration.
  Les données restent dans le téléphone (aucun serveur).

## Nouveautés v6
- **Plus besoin de filmer de profil** : l'angle de la caméra est détecté tout seul (ou choisi sur l'accueil).
  De face ou de dos, l'app mesure ce qu'on ne voit que de face : barre de niveau, ouverture des coudes,
  avant-bras verticaux, symétrie des bras, genoux qui rentrent, bassin décalé, largeur de prise.
- Vue de face : bandeau en haut (courbe, vitesse, angles en direct) pour laisser le corps visible.
- **Point mort** : repéré sur chaque rep (hauteur et vitesse), affiché sur la vidéo.
- Rapport : « N/M contrôles validés ».

## Nouveautés v5
- **Liste déroulante** des mouvements, rangés par famille.
- Nouveaux mouvements : front squat, zercher squat, RDL, développé incliné, power clean, épaulé suspendu,
  hang power clean, power snatch, hang power snatch, **broad jump** (distance, temps de vol, angle d'envol).
- Pour le broad jump, la **taille de l'athlète** sert de règle : indique-la sur l'accueil.

## Nouveautés v4
- **Exercices de salle** : développé couché, développé militaire, traction, rowing, pompe, curl biceps
  (en plus du squat, soulevé de terre, push press, haltéro et CMJ), chacun avec ses critères et ses exercices correctifs.
- **Phases de chaque rep** (ex. montée / serrage / descente) : tableau du tempo et barres de tempo.
- **Courbes** : position colorée par phase, vitesse (vers le haut / vers le bas), et vitesse de chaque rep superposée
  pour voir la fatigue. Aussi dans la vidéo (panneau) et dans le PDF.
- **Vidéo** : puces de phase, tuiles de score par rep, repères numérotés 1-4 sur le corps et angles « en direct ».
- **Échelle** : la conversion taille → pixels → cm est affichée dans le rapport.

## Nouveautés v3
- **Les chiffres de chaque rep** : course de la barre, vitesse max et vitesse moyenne de montée, durée de la montée
  et de la rep, angles genou / coude / buste en bas et en haut, perte de vitesse sur la série.
- **Taille de l'athlète** (accueil) : sert d'échelle quand le disque n'est pas suivi.
- **Squelette vert / orange / rouge** dans la vidéo : chaque segment change de couleur au moment où son critère est jugé,
  avec un conseil court en bas de l'image.
- **📄 Rapport PDF d'une page** (écran résultat) : nom de l'athlète, score, 3 images clés annotées, tableau des reps,
  graphique de vitesse, 2 points forts, la correction n°1 et 3 exercices dosés pour la semaine.
  Les dosages sont dans `js/movements.js` (`DOSE` et `DEFAULT_DRILLS`).

## Fiabilité (ordre de grandeur)
- Comptage des reps, tempo : très fiable.
- Angles de hanche / genou de profil : bon (quelques degrés).
- Vitesse de barre : bonne avec le disque, tendance seulement avec les poignets.
- Hauteur de saut : environ ±3 à 5 cm à 30 i/s, ±1 à 2 cm à 60 i/s, < ±1 cm en ralenti 120–240 i/s.
  Pour les sauts, importe une vidéo en ralenti et indique le ralenti (×4 = 120 i/s, ×8 = 240 i/s).

## Mise en ligne / mise à jour
1. Mets **le contenu** de ce dossier à la racine du repo GitHub (`index.html` à la racine),
   en remplaçant les anciens fichiers.
2. Vercel redéploie tout seul à chaque mise à jour du repo.
3. Sur le téléphone : ouvre l'adresse, puis Partager → « Sur l'écran d'accueil » (iPhone)
   ou ⋮ → « Installer l'application » (Android). Autorise la caméra au premier Live.

## Fichiers
- `index.html`, `css/style.css` : l'interface
- `js/app.js` : écrans, Live, import, rapports
- `js/tracker.js` : suivi du squelette (MediaPipe Pose), lecture des vidéos, caméra
- `js/plate.js` : suivi du disque
- `js/analysis.js` : reps, vitesses, sauts, scores, verdicts
- `js/movements.js` : critères par mouvement
- `js/render.js` : vidéo annotée et export
- `js/pdf.js` : rapport PDF d'une page
- `js/store.js` : historique (stocké dans le téléphone)
- `vendor/mediapipe/` : moteur MediaPipe Pose (Google, licence Apache 2.0)
- `vendor/jspdf.umd.min.js` : création du PDF (jsPDF, licence MIT)

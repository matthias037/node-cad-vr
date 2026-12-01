# NØDE CAD VR

**La pièce ouverte dans NØDE CAD, devant vous, dans un casque Meta Quest.**

NØDE CAD VR montre en réalité mixte la pièce ouverte dans
[NØDE CAD](https://github.com/matthias037/node-cad), le logiciel de CAO libre.
Vous gardez la vraie pièce autour de vous. La pièce de CAO flotte devant vous.
Elle change dès que la conception change dans NØDE CAD.

On la prend à la main. On la tourne. On la passe à sa taille réelle. On la pose sur la vraie
table. On la mesure avec la mesure de NØDE CAD. On la modifie avec les vraies fonctions de
NØDE CAD (perçage, congé, extrusion…). On parle à l'assistant de NØDE CAD. Tout se commande par
un seul menu, posé dans la paume de la main.

Deux morceaux :

- **le pont** (`src/`, Node.js et TypeScript), sur l'ordinateur où tourne NØDE CAD. Il suit
  NØDE CAD, envoie la pièce au casque et sert la page du casque ;
- **la page** (`page/`, three.js et WebXR), ouverte dans le navigateur du casque.

![Le palier d'exemple dans le Quest simulé, avec le menu de la paume ouvert](docs/captures/03-menu-de-la-paume.png)

---

## Sommaire

1. [Ce que ça fait](#ce-que-ça-fait)
2. [Captures](#captures)
3. [Le matériel](#le-matériel)
4. [Installation pas à pas](#installation-pas-à-pas)
5. [Relier le casque](#relier-le-casque)
6. [Essayer sans casque : l'émulateur](#essayer-sans-casque--lémulateur)
7. [Dans le casque : les gestes](#dans-le-casque--les-gestes)
8. [Le menu de la paume](#le-menu-de-la-paume)
9. [Les outils](#les-outils)
10. [Les vraies fonctions de NØDE CAD et leur fiche](#les-vraies-fonctions-de-nøde-cad-et-leur-fiche)
11. [Entrer dans la pièce, changer le décor](#entrer-dans-la-pièce-changer-le-décor)
12. [Commander à la voix](#commander-à-la-voix)
13. [Dans votre salle : la table, le sol, la pièce fabriquée](#dans-votre-salle--la-table-le-sol-la-pièce-fabriquée)
14. [Les vraies fenêtres de NØDE CAD dans le casque](#les-vraies-fenêtres-de-nøde-cad-dans-le-casque)
15. [L'assistant de NØDE CAD](#lassistant-de-nøde-cad)
16. [Sur un salon : mode salon et écran du stand](#sur-un-salon--mode-salon-et-écran-du-stand)
17. [Les grandes maquettes](#les-grandes-maquettes)
18. [Options du pont](#options-du-pont)
19. [Réglages à la fin de l'adresse](#réglages-à-la-fin-de-ladresse)
20. [Comment ça marche](#comment-ça-marche)
21. [Le protocole](#le-protocole)
22. [Sécurité](#sécurité)
23. [Les fichiers](#les-fichiers)
24. [Les tests](#les-tests)
25. [Limites connues](#limites-connues)
26. [Dépannage](#dépannage)
27. [Licence](#licence)
28. [Auteur](#auteur)

---

## Ce que ça fait

- **La pièce de NØDE CAD dans le casque.** Le pont exporte la pièce en maillage à chaque
  changement. Seuls les corps changés repartent. Les corps nouveaux ou changés brillent un
  instant en rouge carmin : on voit ce qui vient de changer.
- **À taille réelle.** Un bouton passe la pièce à l'échelle 1:1. En l'agrandissant à deux mains,
  elle s'arrête d'elle-même à 1:1, avec un petit « toc ».
- **Prise à la main.** On pince la pièce entière (pouce contre index). On serre le poing sur une
  pièce d'un assemblage : elle sort et reste dans la main.
- **Un seul menu, dans la paume.** On ouvre une main, paume vers soi : le menu apparaît. Rien ne
  suit la tête.
- **Des mesures exactes.** C'est la mesure de NØDE CAD qui répond (diamètres, entre-axes,
  distances, angles, aires). Les valeurs ne sont pas lues sur le maillage.
- **Les vraies fonctions de NØDE CAD.** Tirer une face, esquisser et extruder, percer, faire un
  congé ou un chanfrein, régler les cotes, parcourir l'arbre de construction, Annuler. Chaque
  geste devient une étape normale de NØDE CAD, avec ses vrais réglages.
- **Couper, éclater, cacher des corps.** Plan de coupe aux faces pleines, vue éclatée, pièces
  sorties à la main et remises à leur place.
- **Posée sur la vraie table.** La pièce se pose sur la table de votre salle. Une machine prend
  sa place au sol, en vraie taille, avec ses distances aux murs. La pièce de CAO se superpose à
  la pièce fabriquée pour les comparer à l'œil.
- **Entrer dans la pièce.** La pièce devient une salle de 6 mètres. On s'y déplace à la main.
- **Un atelier virtuel.** La vraie pièce peut s'assombrir ou laisser place à un atelier.
- **Les vraies fenêtres de NØDE CAD.** Le ruban, l'arbre, l'historique flottent autour de la
  pièce. On clique dedans avec le rayon ou le doigt.
- **L'assistant de NØDE CAD.** On lui écrit ou on lui dicte un message depuis le casque.
- **La voix.** « mesure », « éclate », « annule », « taille réelle »… La parole est reconnue sur
  le Mac lui-même. Rien ne part ailleurs.
- **Mode salon et écran du stand.** Pour présenter à des visiteurs : la pièce tourne seule, tout
  repart de zéro entre deux visiteurs, et un écran montre au public ce que voit le visiteur.
- **Un émulateur sans casque.** Un Quest 3 simulé dans Chrome, avec une salle simulée, pour
  essayer sur un ordinateur.

---

## Captures

Toutes ces images viennent de l'**émulateur** (un Quest 3 simulé dans le navigateur, sur un Mac).
Ce ne sont pas des vues du vrai casque. Le cadre de la page (titre, boutons) se voit en fond :
c'est normal dans l'émulateur.

| | |
|---|---|
| ![Vue 3D ordinaire](docs/captures/01-vue-ordinaire-palier.png) | ![Quest simulé](docs/captures/02-emulateur-palier.png) |
| Sans casque : la page montre la pièce dans une vue 3D ordinaire (`npm run exemple`). | Le même palier dans le Quest 3 simulé, en réalité mixte, avec les manettes. |
| ![Menu de la paume](docs/captures/03-menu-de-la-paume.png) | ![Posée sur la table](docs/captures/04-posee-sur-la-table.png) |
| Le menu de la paume, page « Outils ». | La pièce posée sur la table d'une salle simulée (`?emulateur&salle`). |
| ![Machine au sol](docs/captures/05-machine-au-sol.png) | ![Comparer](docs/captures/06-comparer.png) |
| Une machine à sa place au sol, en vraie taille, avec ses distances aux murs. | Comparer : la pièce transparente, posée sur la table, et ses petits pas. |
| ![Fenêtres de NØDE CAD](docs/captures/07-fenetres-de-node-cad.png) | ![Assistant](docs/captures/08-assistant.png) |
| Un moteur 4 temps avec les vraies fenêtres de NØDE CAD autour (ruban, historique). | La vitre de l'assistant de NØDE CAD et de quoi lui écrire. |
| ![NØDE CAD en entier](docs/captures/09-node-cad-en-entier.png) | |
| Toute la fenêtre de NØDE CAD, en grand, derrière la pièce. | |

---

## Le matériel

| Quoi | Détail |
|---|---|
| Un casque | **Meta Quest 3 ou Quest 3S**. Le Quest 3S a servi aux essais réels. |
| Son navigateur | Le navigateur du Quest. Le clavier du casque dans la page demande la version 26.1 ou plus. |
| Un ordinateur | Un **Mac** avec NØDE CAD. macOS 14 ou plus pour la capture rapide des fenêtres. |
| NØDE CAD | [github.com/matthias037/node-cad](https://github.com/matthias037/node-cad). Développé et essayé avec NØDE CAD 0.40. |
| Node.js | **22.18 ou plus récent**. Node lit alors les fichiers TypeScript directement, sans étape de compilation. |
| Un câble (conseillé) | Un câble USB-C **qui transporte les données** (pas seulement la charge). |
| Ou un Wi-Fi | Le casque et l'ordinateur sur le **même réseau**. |

Outils en plus, selon l'usage :

- **adb** (Android SDK Platform-Tools, de Google), pour le câble :
  `brew install --cask android-platform-tools`.
- **Les outils en ligne de commande d'Apple** (`swiftc`), pour la capture des fenêtres et la
  voix : `xcode-select --install`. Ils sont souvent déjà là.
- **openssl**, pour le mode réseau. macOS l'a déjà.

Sur Windows ou Linux, la pièce, les outils et la mesure devraient marcher. La voix et la capture
rapide des fenêtres sont propres à macOS. Ce n'est pas essayé.

---

## Installation pas à pas

### 1. Récupérer le pont

```bash
git clone https://github.com/matthias037/node-cad-vr.git
cd node-cad-vr
node --version   # doit dire v22.18 ou plus
npm ci
```

`npm ci` installe les bibliothèques aux versions exactes du fichier `package-lock.json`.

### 2. Préparer NØDE CAD

1. Installez NØDE CAD et ouvrez-le.
2. Laissez son **port de contrôle** ouvert : Réglages → Assistant → « Autoriser la connexion des
   agents IA ». NØDE CAD écoute alors sur `127.0.0.1`, port **27878** d'habitude.
3. Ouvrez une pièce. Des pièces sont prêtes dans `exemple/pieces/` : `boitier.nodecad`,
   `bride.nodecad`, `piston.nodecad`, `moteur-4-temps.nodecad` (38 corps) et
   `helicoptere.nodecad` (896 corps, 15 m de long, voir [Les grandes maquettes](#les-grandes-maquettes)).

Conseil : ouvrez NØDE CAD comme une appli installée (par exemple
`/Applications/NØDE CAD.app`), pas à la main dans un terminal. macOS laisse alors le pont
remettre sa fenêtre devant quand elle est cachée.

### 3. Lancer le pont

```bash
npm start
```

Le pont trouve NØDE CAD tout seul (la dernière appli ouverte). Il écrit ce qu'il fait, par
exemple :

```text
Pont VR de NØDE CAD
  Sur ce Mac             : http://localhost:8686
  Écran du stand         : http://localhost:8686/?stand
  Casque relié en USB    : outils/brancher-casque.sh, puis http://localhost:8686 dans le casque

[18:48:29] Relié à NØDE CAD sur le port 27878 (jeton : …)
```

Comment il trouve NØDE CAD : il lit le **jeton** que NØDE CAD écrit à chaque lancement, dans un
fichier `<port>.token` lisible seulement par vous :

| Système | Dossier des jetons |
|---|---|
| macOS | `~/Library/Application Support/NODE CAD*/control/` (tous les dossiers qui commencent par « NODE CAD ») |
| Windows | `%LOCALAPPDATA%\NODE CAD\control\` |
| Linux | `$XDG_DATA_HOME/solidcraft/control/` (sinon `~/.local/share/solidcraft/control/`) |

Si NØDE CAD a été lancé avec la variable `SOLIDCRAFT_CONTROL_DIR`, ce dossier est lu d'abord.
Sinon, donnez-le avec `--dossier-controle`, ou donnez le jeton lui-même (voir
[Options du pont](#options-du-pont)).

### 4. Les autorisations de macOS (une fois)

- **Enregistrement de l'écran** : Réglages Système → Confidentialité et sécurité →
  Enregistrement de l'écran (et audio système) → autorisez l'appli qui lance le pont (Terminal,
  par exemple). Puis relancez le pont. Sans elle, les fenêtres de NØDE CAD arrivent quand même
  dans le casque, mais lentement (environ 3 images par seconde).
- **Reconnaissance vocale** : à la première commande à la voix, macOS demande « dictee souhaite
  accéder à la reconnaissance vocale ». Répondez « Autoriser ». (Si vous avez refusé :
  Réglages Système → Confidentialité et sécurité → Reconnaissance vocale.)

Le pont compile lui-même ses deux petits programmes macOS la première fois
(`outils/capture-fenetre.swift` et `outils/dictee.swift`, rangés dans `.bin/`). Cela prend une à
deux minutes.

---

## Relier le casque

Le navigateur du casque n'ouvre la réalité mixte que sur une page « sûre » : une adresse en
`https://`, ou bien `localhost` (la machine elle-même). D'où trois façons de faire.

### A. Par le câble USB-C (la voie conseillée)

Une seule fois :

1. Installez `adb` : `brew install --cask android-platform-tools`.
2. Activez le **mode développeur** du casque : appli Meta Horizon sur le téléphone →
   Appareils → le casque → Réglages du casque → Mode développeur. Meta demande un compte
   développeur (gratuit) la première fois.

À chaque fois :

1. `npm start` dans un premier terminal.
2. Branchez le casque à l'ordinateur. La première fois, acceptez « Autoriser le débogage USB »
   dans le casque (cochez « Toujours »).
3. Dans un second terminal :

   ```bash
   npm run casque
   ```

   Le script fait `adb reverse` : le casque croit que le pont tourne chez lui. La page s'ouvre
   dans le navigateur du casque. Sinon, tapez `http://localhost:8686` dans le navigateur du
   casque.
4. Dans le casque : **Entrer en réalité mixte**.

Avantages : pas de certificat, pas d'alerte, pas besoin de Wi-Fi, le débit le plus rapide.

Sans `zsh` (Windows par exemple), la même chose à la main : `adb reverse tcp:8686 tcp:8686`.
Si plusieurs appareils sont branchés, la variable `ANDROID_SERIAL` choisit le casque.

### B. Par adb en Wi-Fi (après un premier branchement)

```bash
npm run casque -- --sans-fil
```

adb passe par le Wi-Fi. Vous pouvez débrancher le câble. Le casque et l'ordinateur doivent être
sur le même réseau. À refaire après un redémarrage du casque.

### C. Le mode réseau, sans adb (HTTPS et code secret)

```bash
npm start -- --reseau
```

- Le pont fabrique un **certificat local** (avec openssl, signé par lui-même), rangé dans
  `.certificat/`. Ce dossier contient une clé privée : il est exclu de Git (`.gitignore`).
- Le terminal donne l'adresse à taper dans le casque, sous la forme
  `https://<adresse-de-l-ordinateur>:8687/?code=XXXXXXXX`.
- La première fois, le casque affiche « connexion non privée » : Avancé → Continuer.
- Le **code secret** de 8 signes reste le même d'un lancement à l'autre (fichier
  `.certificat/code`). L'adresse mise en favori dans le casque marche donc toujours.
  `--nouveau-code` en tire un autre.
- Après 5 codes faux différents, l'appareil qui essaie est bloqué une minute.

| | Câble (`adb reverse`) | Réseau (`--reseau`) |
|---|---|---|
| Alerte de sécurité | non | oui, la première fois |
| Besoin du Wi-Fi | non (sauf `--sans-fil`) | oui, même réseau |
| Mise en place | mode développeur et adb, une fois | rien à installer |
| Débit | le plus rapide | dépend du Wi-Fi |

Conseil pour un salon : le câble, ou un petit routeur Wi-Fi à vous (5 GHz).

---

## Essayer sans casque : l'émulateur

- **Quest 3 simulé** : dans Chrome, sur l'ordinateur, ouvrez `http://localhost:8686/?emulateur`.
  Un Quest 3 simulé (la bibliothèque iwer, de Meta) remplace le casque. Le bouton *Entrer en
  réalité mixte* marche.
- **Avec une salle** : `http://localhost:8686/?emulateur&salle`. Une salle simulée remplace le
  scan du casque : un sol, quatre murs, un plafond, une table de 1,4 m à 50 cm devant soi.
- **Vue 3D ordinaire** : sans `?emulateur`, la page montre la pièce dans une vue 3D classique
  (souris : tourner ; molette : zoom).
- **Sans NØDE CAD** :

  ```bash
  npm run exemple                          # le palier d'exemple (exemple/palier.obj)
  npm start -- --fichier une-piece.obj     # n'importe quel OBJ, suivi s'il change
  ```

  Sans NØDE CAD, la pièce, les mesures de point à point, les pièces à sortir et l'étiquette des
  corps marchent. Tirer, Percer, Annuler et l'assistant disent qu'ils ne sont pas disponibles.
  Le palier se refait avec l'outil en ligne de commande de NØDE CAD :
  `node-cad-cli run exemple/palier.json --out exemple/palier.obj`.

---

## Dans le casque : les gestes

### Avec les mains (la voie conseillée)

Quatre gestes suffisent. Une bulle au-dessus de la pièce dit à chaque fois quoi faire.

1. **Pincer** (pouce contre index) : prendre la pièce entière, poser un point, commencer le geste
   d'un outil.
2. **Ouvrir une main, paume vers vous** (gauche ou droite) : le menu apparaît à côté de la main,
   du côté de l'autre main. Il se referme quand vous baissez la main.
3. **Toucher du bout de l'index de l'autre main**, comme un écran de téléphone. Une bille blanche
   au bout du doigt et un anneau sur le bouton montrent où il va toucher. Un petit clic sonne.
4. **Serrer le poing** sur une pièce d'un assemblage : elle sort et reste dans la main.

Prendre, tourner, agrandir :

- La pièce se tient **là où on pince**. La main dans la pièce : elle suit la main comme un objet
  réel. De loin, avec le rayon : elle suit la main et tourne sur elle-même.
- **À deux mains** : écarter ou rapprocher les mains change la taille ; tourner les mains tourne
  la pièce.
- **La pièce brille un peu** quand la main peut la prendre.
- **Une flèche carmin** montre où est la pièce quand elle sort de la vue.

Ce qui rend les mains précises :

- Le pincement compte ce que visait la main **juste avant** (90 ms) : le geste de pincer fait
  bouger le rayon, on garde la visée d'avant.
- Le bout du doigt, le pincement, le poignet et le rayon sont **lissés** (filtre « un euro ») :
  les petits tremblements disparaissent, les grands gestes passent sans retard.
- Un appui ne compte que s'il arrive **par l'avant** du bouton. Il faut reculer le doigt de
  1,6 cm pour le relâcher : pas de double appui.
- Le rayon ne s'affiche que s'il vise quelque chose.

### Le poing : prendre une pièce de l'assemblage

Avec n'importe quel outil, ou mains nues :

- **De près** : mettez la main sur une pièce et serrez le poing. Elle sort de l'assemblage et
  suit la main.
- **De loin** : visez la pièce avec le rayon et serrez le poing. Elle **vient dans la main** en un
  tiers de seconde.
- **Ouvrez la main** : la pièce reste là. Près de sa place (son fantôme s'allume en carmin), elle
  s'y remet toute seule.
- **Rassembler** (en bas du menu de la paume) remet toutes les pièces sorties à leur place.
- Sur une pièce d'un seul corps, le poing prend la pièce entière.

Le casque reconnaît le poing quand les quatre doigts sont repliés dans la paume, le pouce posé
par-dessus. Si le pouce touche le bout de l'index, c'est un pincement. Un poing qu'on ne regarde
pas (la main le long du corps) ne prend rien. Les seuils se règlent en haut de `page/doigts.js`
(`POING_SERRE`, `POING_POUCE`, `POING_OUVERT`).

### Avec les manettes

- **Gâchette** sur la pièce : elle suit la main et tourne comme la main.
- **Bouton de poignée** : prend la pièce d'où qu'on vise.
- **Les deux manettes** : écarter, rapprocher, tourner.
- **Joystick** : gauche-droite tourne la pièce, haut-bas change sa taille.
- **Bouton A ou X** : remet à zéro.
- **Le pupitre** (sous la pièce) : Zéro, Taille 1:1 / Ajustée, Écran, Agent, Décor, Annuler,
  Quitter.
- **L'établi** : un plateau de dix outils en relief, seulement avec les manettes (elles n'ont pas
  de paume). Gâchette sur un outil pour le prendre, encore une fois pour le reposer.

### Debout ou assis

Rien à régler. À chaque « Zéro » et à l'entrée, la pièce se pose à 60 cm devant vos yeux, un peu
plus bas. Le menu de la paume vient là où est votre main.

---

## Le menu de la paume

Deux pages : **Outils** et **Affichage**. Des boutons de 5 cm. Le menu fait environ 22 × 25 cm.

- Il ne tremble pas avec la main : il ne la rejoint que si elle s'est déplacée de plus de 3 cm.
- Il ne bouge plus du tout quand le doigt s'en approche.
- Un poing, ou une main qui pince, ne l'ouvre pas.
- Les boutons **−** et **+** en haut à droite changent sa taille (de 70 % à 150 %). La taille est
  gardée d'une séance à l'autre, dans le navigateur du casque.

### Page « Outils »

Dix outils, puis Annuler et Rétablir. L'outil pris reste allumé en carmin. **Le toucher encore le
repose** : vous retrouvez vos mains nues. Avec un outil en main, la rangée du bas a aussi
**Poser l'outil**. Dès qu'une pièce a été sortie de l'assemblage, le menu montre **Rassembler**
(avec le nombre de pièces sorties).

| Outil | Ce qu'il fait | Réglages en bas du menu |
|---|---|---|
| Mesurer | poser le rayon sur un trou, une arête, une face : sa mesure s'affiche. Pincer la garde. Un second élément donne la distance, l'entre-axes ou l'angle. | Effacer, Accroche aux arêtes oui/non |
| Couper | un plan de coupe ; pincer son cadre rouge pour le bouger à la main | X, Y, Z, Inverser, Arrêt |
| Éclater | pincer une pièce la sort de l'assemblage ; ramenée près de sa place, elle s'y remet | Rassembler, À moitié, Éclater |
| Corps | pincer un corps le cache ; le rayon dessus donne son nom, ses dimensions, son volume, sa masse | Tout montrer, Liste |
| Cotes | ouvre le panneau des curseurs : paramètres et cotes des fonctions | Montrer / cacher le panneau, Rétablir |
| Tirer | pincer une face plane et la tirer ou la pousser : NØDE CAD ajoute ou enlève la matière | Pas (auto, 0,5, 1, 5, 10 mm) |
| Esquisser | pincer sur une face plane et glisser : un rectangle ou un cercle ; puis tirer (ajouter) ou pousser (enlever) | Rectangle, Cercle, Pas |
| Percer | pincer sur une face : un trou ; pincer et écarter la main : le diamètre grandit | Débouchant, Borgne, Pas |
| Congé | pincer une arête et écarter la main : NØDE CAD arrondit ou casse l'arête | Congé, Chanfrein, Pas |
| Arbre | l'arbre de construction : ouvrir une étape, régler ses cotes, revenir juste après elle, la masquer, la supprimer | Revenir à la fin |
| Annuler, Rétablir | défait ou refait la dernière modification dans NØDE CAD ; un geste qui a pris plusieurs étapes se défait d'un coup | |

### Page « Affichage »

| Bouton | Ce qu'il fait |
|---|---|
| Zéro | la pièce revient devant vous, à sa taille de départ |
| Taille réelle | la pièce à 1:1 ; toucher encore : taille ajustée (35 cm) |
| Visiter | entrer dans la pièce, agrandie en géant ; toucher encore : Sortir |
| Décor | pièce réelle → pénombre → atelier virtuel |
| Fenêtres | les vraies fenêtres de NØDE CAD autour de la pièce, puis sa fenêtre entière, puis rien |
| Agent | la vitre de l'assistant de NØDE CAD, avec de quoi lui écrire ou lui dicter |
| Panneau | montre ou cache le panneau de l'outil en main |
| Voix | allume ou éteint la commande à la voix |
| Sur la table, Au sol, Comparer | la pièce dans votre salle |
| Quitter | sortir de la réalité mixte (toucher deux fois ; absent en mode salon) |

### Changer la taille des fenêtres

- **Une fenêtre** (une vitre de NØDE CAD, l'assistant, le panneau de l'outil, le pavé) : tenez-la
  par sa barre d'une main. Pincez de l'autre main, n'importe où, et écartez ou rapprochez les
  mains. Elle va de 40 % à 350 %. La bulle donne sa taille (« Taille 146 % »).
- Avec les manettes : en tenant une fenêtre, le joystick haut-bas change sa taille.
- Chaque taille est gardée d'une séance à l'autre.

---

## Les outils

Le **panneau de l'outil** donne les réglages et les listes de l'outil pris. Avec les mains, il
s'ouvre par le menu de la paume (bouton Panneau), et tout seul pour Cotes et Arbre. Une croix le
referme.

### Mesurer

C'est la mesure de NØDE CAD elle-même (`inspect.measure`) qui répond. Les valeurs sont exactes.

- **Poser le rayon, sans pincer** : au bout d'un instant, une étiquette dit ce qu'il y a dessous.
  - un trou ou un cylindre : `Ø 12,000 mm`, avec son cercle et son diamètre tracés ;
  - une arête : sa longueur ;
  - un cercle : son diamètre et son périmètre ;
  - un arc : son rayon et son angle ;
  - une face : son aire.
- **Pincer** : la mesure reste en l'air. Un trait pointillé suit le rayon, avec la cote en direct.
- **Pincer un second élément** : la cote entre les deux.
  - deux trous ou cylindres : la distance **entre axes** et la distance mini ;
  - deux faces parallèles : la distance ;
  - deux faces qui se coupent : leur angle ;
  - deux coins : la distance et ΔX ΔY ΔZ.
- Le rayon s'accroche aux coins et aux arêtes (anneau carmin). « Accroche » le coupe.
- En mode **Corps**, le rayon sur un corps donne son nom, ses dimensions, son volume et sa masse.

### Couper

Un plan de coupe le long de X, Y ou Z (ceux de NØDE CAD), réglé au curseur, avec « Inverser ».
Les faces coupées sont pleines, de la couleur du corps. Pincer le cadre du plan le libère : il
suit la main.

### Éclater et démonter à la main

- Un curseur écarte les corps du centre de la pièce, de 0 à 100 %.
- Pincer une pièce (de près, ou de loin avec le rayon) la sort. Une pièce dans chaque main, c'est
  permis.
- Pendant qu'on la tient, un **fantôme** montre sa place. Ramenée tout près, le fantôme s'allume
  en carmin : lâchée là, elle s'y remet, avec un « toc ».
- La même pièce prise à deux mains : écarter les mains écarte tout l'assemblage.

### Corps

La liste des corps (couleur, nom) : cacher, isoler, tout remontrer. Le corps survolé dans la liste
brille.

### Cotes

Un curseur et des boutons − / + par paramètre de la conception (comme `L = 120 mm`) **et par cote
de fonction** (« Cylinder1 · Rayon », « Extrude1 · Distance »…). Les 40 dernières fonctions de
l'historique sont proposées. Chaque réglage part dans NØDE CAD, qui reconstruit la pièce : on la
voit changer devant soi. Une cote liée à un paramètre se règle par ce paramètre.

### Tirer

Le rayon sur une face plane l'allume. Pincer, puis bouger la main le long de la face. Un volume
fantôme montre ce qui sera ajouté ou enlevé. La cote avance par pas ronds. Au lâcher, NØDE CAD
fait un « Appuyer / Tirer » (`solid.press_pull`). Les faces courbes ne se tirent pas d'ici.

### Esquisser

- Le rayon sur une face plane montre une petite croix, là où la forme commencera (sur une grille
  de cotes rondes).
- Pincer et glisser : un rectangle (ou un cercle) s'étire, sa cote affichée (« 30 × 20 mm »).
- Lâcher : la forme attend. **La pincer et tirer** : « +8 mm · ajoute de la matière ».
  **Pousser** : « −4 mm · enlève de la matière ».
- Lâcher : NØDE CAD crée une esquisse et une extrusion.
- Un **quadrillage léger autour de la pièce** montre le plan de sa base. Une forme dessinée là et
  tirée fait un **corps neuf**.

### Percer

Le rayon sur une face montre un cercle (le trou) et sa croix, centré sur la grille des cotes.
Pincer et lâcher : un trou du même diamètre que la fois d'avant (6 mm au départ). Pincer et
écarter la main : le diamètre grandit par pas ronds. Les 12 premiers millimètres du geste ne
règlent rien : la main bouge un peu en pinçant.

### Congé et chanfrein

Le rayon près d'une arête l'allume, avec toute sa chaîne (une arête coupée en morceaux, un
contour qui tourne doucement). Pincer et écarter la main : « R 4 mm ». Un trait épais montre la
matière touchée. Lâcher : NØDE CAD arrondit ou casse l'arête.

### Arbre

La liste des étapes (« Boîte », « Perçage », « Congé »…), avec un trait carmin là où la pièce
s'arrête. Toucher une étape l'ouvre :

- ses cotes au curseur ;
- **Revenir juste après elle** (les étapes suivantes attendent) ;
- **Masquer** / **Remettre** ;
- **Supprimer** (toucher deux fois) ;
- **Tous ses réglages ›** : son outil vient en main, avec sa fiche.

« Revenir à la fin » remet tout.

### Ce qui reste dans le casque, ce qui change la conception

- Mesures, coupe, vue éclatée, pièces déplacées et corps cachés **restent dans le casque** :
  NØDE CAD n'en sait rien.
- Cotes, Tirer, Esquisser, Percer, Congé, l'arbre, Annuler et l'assistant **changent la
  conception**. `--lecture-seule` l'interdit.
- Chaque geste devient une étape normale de NØDE CAD : elle reste dans son historique, se règle
  ensuite au curseur, se voit dans l'arbre.
- **Annuler défait le geste entier** (une esquisse, son dessin et son extrusion ensemble).
- Si NØDE CAD prévient qu'un geste ne change rien (creuser dans le vide), le pont le défait et la
  bulle le dit.

---

## Les vraies fonctions de NØDE CAD et leur fiche

Percer, Congé, Chanfrein et l'extrusion d'une esquisse sont les fonctions de NØDE CAD elles-mêmes
(`solid.hole`, `solid.fillet`, `solid.chamfer`, `solid.extrude`). Leur **fiche** s'ouvre dans le
panneau de l'outil dès qu'on prend l'outil : leurs réglages, en gros boutons.

| Fonction | Ses réglages dans le casque |
|---|---|
| Perçage | **Taille** : libre, ou M3, M4, M5, M6, M8, M10, M12 · **Pour** : passage de vis (diamètre de la norme ISO 273) ou taraudé (foret avant taraudage) · **Forme** : simple, lamé (logement d'une tête de vis), fraisé · **Fond** : débouchant ou borgne · diamètre et profondeur par − et + |
| Congé, Chanfrein | **Arêtes** : toute la chaîne, ou cette arête seule · **Angle** du chanfrein : 30°, 45°, 60° · rayon ou distance par − et + |
| Extrusion | **Matière** : ajouter, enlever, corps neuf · **Sens** : vers le dehors, vers le dedans, des deux côtés · **Étendue** : une hauteur, ou à travers tout · **Dépouille** : 0 à 10° · hauteur par − et + |

Comment ça marche :

1. **Avant le geste**, la fiche dit « pour le prochain perçage ». On choisit (M6, lamé), puis on
   pince sur la face. Le trou est fait avec ces réglages.
2. **Juste après**, la fiche dit « Réglages de Hole2 ». Chaque bouton touché **refait l'étape sur
   place dans NØDE CAD** (M6 lamé → M8 taraudé, borgne de 13 mm). On voit la pièce changer.
   « Terminé ✓ » lâche l'étape. Le prochain geste en fait une autre.
3. **Plus tard**, dans l'outil Arbre : ouvrir l'étape, puis « Tous ses réglages › ». Cela marche
   aussi pour un perçage, un congé ou une extrusion faits dans l'appli ou par l'assistant.

Ce qui ne se règle pas d'ici est dit en clair : une cote qui suit un paramètre (« elle se règle
dans Cotes »), un perçage posé sur une esquisse, un congé à rayon variable (« il se règle dans
NØDE CAD » : ses vraies fenêtres sont autour de la pièce).

Pas encore de fiche dans le casque : la coque, le filetage d'un arbre, les répétitions, la
symétrie, la dépouille d'une face, la révolution. Elles se font par les vraies fenêtres de
NØDE CAD ou par l'assistant.

---

## Entrer dans la pièce, changer le décor

### Visiter

Bouton **Visiter**. Un court fondu au noir, comme un clignement d'yeux, et la pièce devient une
salle de 6 mètres. L'endroit que visait une main est juste devant vous. La pièce reste droite.

- **Avancer** : pincer dans le vide et ramener la main. L'espace vient avec (1,6 fois la course de
  la main). Rien ne bouge tout seul.
- **À deux mains** : tourner autour de vous et changer encore la taille.
- **Tous les outils marchent dedans** : mesurer un alésage de l'intérieur, percer, couper.
- **Une petite carte** flotte au-dessus du menu de la paume quand il est ouvert : la boîte de la
  pièce, un point carmin là où vous êtes, un trait vers où vous regardez.
- **Sortir** (même bouton) ou **Zéro** : la pièce revient comme elle était.

### Le décor

Bouton **Décor**. Trois états, en fondu :

- **Pièce réelle** : comme d'habitude.
- **Pénombre** : la vraie pièce reste visible, très assombrie.
- **Atelier** : plus rien de la vraie pièce. Un dôme sombre, un sol quadrillé au niveau du vrai
  sol, un horizon doux, une grande baie de lumière à gauche.

Quand la vraie pièce est cachée, **vos mains sont dessinées**. Par sécurité, dès que vous vous
éloignez de plus de 80 cm de l'endroit où vous avez choisi le décor, la vraie pièce réapparaît
peu à peu. Le choix est gardé pour la fois suivante.

---

## Commander à la voix

Menu de la paume → **Voix**. Le casque demande une fois l'accès au micro. Ensuite, dites
simplement ce que vous voulez :

| Vous dites | Ce qui se passe |
|---|---|
| « mesure », « couper », « corps », « paramètres », « tirer », « esquisse », « perce », « congé », « chanfrein », « arbre », « prendre » | l'outil est pris |
| « éclate », « éclate à moitié », « rassemble » | la vue éclatée s'ouvre, à moitié, se referme |
| « annule », « rétablis » | la dernière modification de NØDE CAD est défaite, refaite |
| « remets à zéro », « taille réelle », « plus grand », « plus petit » | la pièce revient devant vous, passe en 1:1, grandit, rapetisse |
| « visiter », « entre dans la pièce », « sortir » | on entre dans la pièce en géant, on en sort |
| « atelier », « pénombre », « pièce réelle » | le décor change |
| « pose sur la table », « à sa place », « compare », « fin de la comparaison » | la pièce dans votre salle |
| « montre l'écran », « cache l'écran », « ouvre l'assistant », « ferme l'assistant » | la vitre s'ouvre ou se ferme |
| « stop », « arrête d'écouter » | l'écoute s'éteint |

- Un sous-titre montre le micro qui bat avec votre voix, les mots entendus, puis l'ordre compris
  (coche verte) ou « ? ».
- L'ordre part environ une demi-seconde après la fin de la phrase.
- L'écoute s'éteint seule après une minute sans parole.
- **Rien ne sort de l'ordinateur** : le son du micro du casque arrive au pont, et macOS le
  reconnaît sur place (`outils/dictee.swift`, reconnaissance « sur l'appareil »). Aucun service
  payant.
- **La voix ne parle jamais à l'assistant** : « ouvre l'assistant » ouvre seulement sa vitre.
- `npm start -- --sans-voix` : le pont refuse l'écoute (stand bruyant).
- `&voix` à la fin de l'adresse : l'écoute s'allume dès l'entrée (utile avec les manettes).
- Pour que macOS demande l'autorisation au nom de l'outil (et pas du Terminal), l'outil se relance
  une fois en se déclarant responsable de lui-même, par une fonction de macOS non documentée
  (`responsibility_spawnattrs_setdisclaim`). Si une mise à jour de macOS la retirait, la voix
  dirait « indisponible » et le reste marcherait.

---

## Dans votre salle : la table, le sol, la pièce fabriquée

Ici, « la salle » est l'endroit où vous êtes, et « la pièce » est la pièce de CAO.

Le casque connaît la table, le sol, les murs et le plafond **une fois la salle scannée** (réglages
du casque : « Configuration de l'espace », *Space Setup*, une minute). À la première entrée, le
casque peut demander si la page a le droit de lire ce scan : répondez oui. Sans scan, tout marche
quand même, sauf les distances aux murs ; la table se montre alors du doigt.

### Sur la table

- Prenez la pièce et **lâchez-la juste au-dessus de la table** : son contour s'allume, la bulle dit
  « Lâchez : la pièce se pose dessus », et elle se pose à plat. Son ombre tombe sur le plateau.
- Ou le bouton **Sur la table** : la pièce se pose devant vous, sur la table la plus proche.
- **Pas de scan ?** Le bouton demande « Où est votre table ? ». Posez le bout de l'index dessus,
  sans bouger, en le regardant, une seconde.
- Posée, la pièce **ne traverse pas la table**. Soulevée et lâchée en l'air, elle flotte de
  nouveau.
- **Zéro la ramène à sa place sur la table.** Le même bouton une seconde fois (« Reprendre ») :
  elle revient flotter devant vous.

### À sa place, au sol (pour une machine)

Bouton **Au sol**, ou « à sa place » :

- elle passe à sa **vraie taille**, debout sur le **vrai sol**, à un pas devant vous ;
- **pincez-la et glissez** : elle glisse au sol, sans se soulever ni basculer. **À deux mains** :
  elle tourne. Sa taille ne change pas ;
- la **distance aux trois murs les plus proches** s'affiche (« 64 cm »), et la place qui reste
  sous le plafond. Si elle dépasse un mur, c'est écrit en ambre (« dépasse de 40 cm ») ;
- lâchée **près d'un mur et presque droite** (12° au plus), elle s'aligne ; si elle le touche,
  elle s'y appuie ;
- le panneau donne ses dimensions au sol, **Tourner d'un quart**, **Scanner la salle** et
  **Quitter**.

### Comparer avec la pièce fabriquée

Bouton **Comparer**, ou « compare » :

- la pièce passe à sa **vraie taille**, **transparente**, ses arêtes en carmin. Au choix :
  Transparente, **Arêtes seules** (le mieux pour voir un perçage décalé), Pleine ;
- amenez-la sur la pièce fabriquée, à la main. Puis affinez : **Prise fine** (la pièce bouge cinq
  fois moins que la main), et huit touches de **petits pas** (gauche, droite, loin, près, haut,
  bas, tourner dans un sens ou dans l'autre). Le pas vaut 1 mm, 0,2 mm ou 5 mm (et autant de
  degrés pour tourner) ;
- **Sur la table : oui** : la pièce reste posée sur la table et y glisse à plat ;
- **Verrouiller** : elle ne bouge plus. On tourne autour, on prend l'outil Mesurer.

À savoir : le casque se repère à quelques millimètres près. La comparaison montre un écart
visible à l'œil. **Ce n'est pas un contrôle dimensionnel.** Rien n'est gardé d'une séance à
l'autre (la place sur la table, la machine au sol).

---

## Les vraies fenêtres de NØDE CAD dans le casque

**Dès l'entrée, les vraies fenêtres de NØDE CAD sont autour de la pièce.** Ce sont les fenêtres du
logiciel lui-même, en direct : tous ses outils y sont, et on clique dedans. Le bouton **Fenêtres**
(ou **Écran** sur le pupitre) passe d'un état à l'autre :

1. **Fenêtres** (au départ) : le ruban, le navigateur, l'historique, chacun dans sa vitre ;
2. **Entier** : toute la fenêtre de NØDE CAD, en grand écran derrière la pièce ;
3. rien : seulement la pièce et les outils du casque.

| Vitre | Où au départ | Contenu |
|---|---|---|
| Ruban | au-dessus de la pièce | la barre du haut, les onglets des conceptions ouvertes et tous les outils |
| Navigateur | à gauche | l'arbre de la conception |
| Historique | sous la pièce | la barre d'historique |
| Commande | à droite | la boîte de la commande en cours (apparaît et disparaît avec elle) |
| Pavé numérique | près de la main droite | chiffres, signe, virgule, effacer, Tab, Échap, OK, et **Clavier · dicter** |
| NØDE CAD (état « Entier ») | derrière la pièce, 2 m de large | la fenêtre entière |
| Assistant (bouton **Agent**) | à droite du regard | le panneau de l'assistant de NØDE CAD |

Les gestes sur une vitre :

- **Viser** : le pointeur de NØDE CAD suit le rayon (les survols s'allument).
- **Pincer ou gâchette** : un clic. Deux fois vite : un double-clic. Pincer, bouger, lâcher : un
  glisser (envoyé au relâcher).
- **Joystick haut-bas** : défiler. **Bouton B ou Y** : clic droit.
- **La barre sous une vitre** : on prend la vitre et on la pose où on veut. Elle se tourne vers
  vous.
- **Changer de pièce** : un clic sur l'onglet d'une autre conception, en haut du ruban. La pièce
  du casque change.
- La touche **Clavier · dicter** du pavé ouvre le clavier du casque. Ce qu'on tape ou dicte part,
  à la fermeture du clavier, dans le champ actif de NØDE CAD.

`&fenetres=non` à la fin de l'adresse : les fenêtres ne s'ouvrent pas toutes seules à l'entrée.

### L'ordinateur doit rester allumé et déverrouillé

NØDE CAD ne redessine pas sa fenêtre quand l'écran est éteint. macOS ne laisse rien capter quand
la session est verrouillée. Le pont s'en occupe :

- pendant une séance dans le casque (et dix minutes après), il empêche l'écran de s'éteindre et
  de se verrouiller tout seul (`caffeinate`, fourni avec macOS) ;
- si la fenêtre de NØDE CAD est réduite, sur un autre bureau ou recouverte, il la remet devant
  (pour une appli installée ; macOS le refuse pour un programme lancé à la main) ;
- quand la capture ne donne rien, NØDE CAD donne lui-même ses images, plus lentement
  (« image au ralenti ») ;
- si la session est verrouillée à la main, le casque dit « fenêtres figées : le Mac est
  verrouillé, déverrouillez-le ».

### Débit

Les images ne partent que quand un casque montre l'écran, et seulement ce qui change. Au repos :
rien. Un bouton survolé : un morceau de 2 à 5 ko (au lieu d'une image entière de 280 ko). La vue
3D qui tourne : jusqu'à 15 images entières par seconde. Réglages : `--ecran-echelle`,
`--ecran-ips`, `--ecran-qualite`. `--sans-ecran` coupe l'écran et les clics.

---

## L'assistant de NØDE CAD

Le bouton **Agent** ouvre le panneau de l'assistant de NØDE CAD (le pont l'ouvre dans l'appli s'il
est fermé). Il le pose à droite de là où vous regardez. Dessous, de quoi lui parler :

- **Écrire ou dicter** : le clavier du casque s'ouvre (celui de Meta). Sa touche **micro** dicte.
  Le message apparaît au fil des mots sous la vitre.
- **Envoyer** : le message part dans le champ de l'assistant, qui se met au travail. On le voit
  répondre dans la vitre, et la pièce changer devant soi.
- **Effacer** : vide le message.

La vitre se pilote comme les autres : choisir l'agent, cocher « Confidentiel », approuver une
action. Chaque message envoyé à l'assistant coûte comme dans NØDE CAD. La langue de la dictée se
règle dans le casque (Réglages → Clavier → Dictée).

---

## Sur un salon : mode salon et écran du stand

### Le présentoir et la découverte

- La pièce est posée sur un **plateau de lumière** : un anneau, une plaque de verre à peine
  visible, et l'ombre douce de la pièce. Devant, une étiquette comme dans un musée : le nom, les
  dimensions, l'échelle.
- **La découverte** : la bulle guide le visiteur, un geste à la fois, avec un petit son à chaque
  étape réussie : pincer la pièce ; la prendre à deux mains ; ouvrir une main, paume vers soi ;
  toucher un outil du menu ; serrer le poing sur une pièce de l'assemblage.
- Un point entre le pouce et l'index se resserre quand les doigts se rapprochent, et devient
  carmin quand ils se touchent : on voit que le pincement est pris.

### Le mode salon

```bash
npm start -- --reseau --salon
```

- Quand personne n'y touche depuis 10 secondes, la pièce tourne doucement sur son présentoir.
- Tout repart de zéro pour le visiteur suivant : quand le casque est posé puis remis (plus de
  6 secondes), après 75 secondes sans geste, ou par le bouton **Visiteur suivant** de l'écran du
  stand.
- Ce que le visiteur a modifié dans NØDE CAD depuis le casque est défait. Si la conception a
  changé ailleurs entre-temps, rien n'est défait (le pont le dit dans le terminal). Ce que fait
  l'assistant n'est jamais défait.
- Le bouton « Quitter » disparaît du menu de la paume.
- Pour que les visiteurs ne parlent pas à l'assistant (chaque message coûte), ajoutez
  `--sans-ecran`.

### L'écran du stand

Sur l'ordinateur (ou une télé branchée dessus), ouvrez dans un navigateur :

```text
http://localhost:8686/?stand
```

Le public voit la pièce exactement comme le visiteur la manipule : tournée, agrandie, éclatée,
coupée, les corps cachés ou sortis, et ses deux mains en fils de lumière. Le bandeau dit l'outil
choisi et l'échelle. Sans casque, la pièce tourne doucement. Le bouton **Visiteur suivant**
remet tout à zéro dans le casque.

### Une image plus fine et plus fluide

La page demande au casque une image 1,25 fois plus fine que son réglage d'usine, et 90 images par
seconde. Si le casque ne suit pas pendant six secondes, elle redescend seule à 72.

Conseils pour le jour J : un routeur Wi-Fi à vous (5 GHz) ; l'ordinateur sur secteur ; l'adresse
du casque en favori ; un essai complet la veille avec `--salon`.

---

## Les grandes maquettes

Une grande maquette peut peser plus d'un gigaoctet à l'export et des millions de triangles. Le
casque ne peut pas tout dessiner. Le pont :

- lit le fichier **par morceaux** (plus d'un gigaoctet passe) ;
- donne à chaque corps une part d'un **budget de triangles**, selon sa taille ;
- **simplifie** les corps qui dépassent (bibliothèque meshoptimizer), en gardant leurs normales
  et en retraçant leurs arêtes vives. **Aucun corps n'est retiré** ;
- en dernier recours seulement (plus de 1,15 fois le budget après simplification), laisse de côté
  les plus petits corps.

Le budget par défaut est de **600 000 triangles** (`--triangles-max`, `0` pour tout envoyer tel
quel).

L'exemple `exemple/pieces/helicoptere.nodecad` (896 corps visibles, 15 m de long) en est un bon
essai : son export fait 16,6 millions de triangles ; le pont en envoie 600 000, et la maquette
reste la même à l'œil. Ouvrir cette maquette prend de 30 s à 3 min dans NØDE CAD, puis environ une
minute pour l'export et l'allègement. Chaque modification refait ce travail.

Quand NØDE CAD est en arrière-plan, macOS le ralentit beaucoup (un export peut passer de
40 secondes à 4 minutes). Le pont attend la fin de la commande, sans la relancer. Mettez la
fenêtre de NØDE CAD devant pour aller plus vite.

Les fichiers `.nodecad` d'exemple gardent un cache du modèle calculé par NØDE CAD 0.40. Une autre
version de NØDE CAD peut tout recalculer à l'ouverture : c'est plus long, pas faux.

---

## Options du pont

`npm start -- --aide` les donne toutes. Avec `npm start`, mettez `--` avant les options.

| Option | Rôle | Par défaut |
|---|---|---|
| `--port-nodecad N` | le port de contrôle de NØDE CAD, si plusieurs sont ouverts | trouvé seul (27878 d'habitude) |
| `--dossier-controle DIR` | le dossier des jetons, si NØDE CAD a été lancé avec `SOLIDCRAFT_CONTROL_DIR` | dossiers habituels de NØDE CAD |
| `--jeton T` | le jeton de NØDE CAD, donné à la main (avec `--port-nodecad`) | lu dans le fichier `<port>.token` |
| `--qualite Q` | finesse du maillage : `standard`, `fine`, `finest` | `standard` |
| `--triangles-max N` | au-delà, les corps trop finement maillés sont simplifiés ; `0` : tout part tel quel | 600000 |
| `--fichier piece.obj` | montre ce fichier OBJ (et sa `.mtl`) au lieu de NØDE CAD, et le suit s'il change | — |
| `--port-page N` | port de la page sur l'ordinateur (`http://localhost:N`) ; alors `npm run casque -- N` | 8686 |
| `--reseau` | ouvre aussi la page sur le réseau, en HTTPS, avec un code secret | non |
| `--port-reseau N` | port HTTPS du mode réseau | 8687 |
| `--nouveau-code` | tire un nouveau code secret | non |
| `--ecran-echelle E` | finesse de l'image des fenêtres (1 = taille de la fenêtre en points) | 1.25 |
| `--ecran-ips N` | images entières par seconde au plus (les petits changements passent deux fois plus vite) | 15 |
| `--ecran-qualite Q` | qualité JPEG, de 0.3 à 1 | 0.75 |
| `--sans-ecran` | ni fenêtres de NØDE CAD ni clics : le casque ne fait que regarder la pièce | non |
| `--lecture-seule` | le casque ne change rien dans NØDE CAD (la mesure exacte reste permise) | non |
| `--salon` | mode salon | non |
| `--sans-voix` | le pont n'écoute pas le micro du casque | non |
| `--aide`, `-h` | affiche l'aide | — |

### Variables d'environnement

| Variable | Rôle |
|---|---|
| `SOLIDCRAFT_CONTROL_DIR` | le dossier des jetons de NØDE CAD (lu en premier) |
| `SOLIDCRAFT_CONTROL_TOKEN` | le jeton de NØDE CAD, donné à la main (avec `--port-nodecad`) |
| `ANDROID_SERIAL` | le casque à utiliser quand adb voit plusieurs appareils (`npm run casque`) |
| `NODECAD_VR_DICTEE` | pour les essais : un autre programme à la place de la dictée de macOS |

### Scripts npm

| Commande | Rôle |
|---|---|
| `npm start` | lance le pont (suit NØDE CAD) |
| `npm run exemple` | lance le pont sur le palier d'exemple, sans NØDE CAD |
| `npm run casque` | relie le casque par adb (`outils/brancher-casque.sh`) ; `-- --sans-fil` pour le Wi-Fi ; `-- 8690` pour un autre port |
| `npm test` | lance les essais |
| `npm run verifier` | vérifie les types TypeScript |

---

## Réglages à la fin de l'adresse

À ajouter à l'adresse de la page (`?` pour le premier, `&` pour les suivants, par exemple
`http://localhost:8686/?emulateur&salle`).

| Réglage | Effet |
|---|---|
| `emulateur` | un Quest 3 simulé remplace le casque (sur un ordinateur, dans Chrome) |
| `salle` | avec `emulateur` : une salle simulée (sol, murs, plafond, table) |
| `salle=non` | la page ne demande pas le scan de la salle au casque |
| `salle=voir` | toutes les surfaces du scan sont dessinées, pour vérifier ce que le casque a compris |
| `stand` | l'écran du stand |
| `voix` | la voix s'allume dès l'entrée |
| `fenetres=non` | les fenêtres de NØDE CAD ne s'ouvrent pas toutes seules à l'entrée |
| `nettete=1` | finesse d'usine de l'image (de 0,7 à 1,6 ; 1,25 par défaut) |
| `hz=72` | 72 images par seconde (90 par défaut, 120 possible) |
| `profondeur` | **à essayer** : les vraies mains passent devant la pièce (capteur de profondeur du casque) |
| `groupe=0` | ancien dessin, un corps à la fois (dépannage) |
| `code=XXXXXXXX` | le code secret du mode réseau |

---

## Comment ça marche

```text
┌─────────────────────┐   port de contrôle      ┌───────────────────────────┐   HTTP + WebSocket /flux   ┌──────────────────────────┐
│      NØDE CAD       │  127.0.0.1:27878        │        le pont            │  localhost:8686 (câble)    │  la page, dans le casque │
│  (la CAO, sur le    │ ◄─────────────────────► │  src/pont.ts (Node.js)    │ ◄────────────────────────► │  page/ (three.js, WebXR) │
│   même ordinateur)  │  une ligne JSON par     │                           │  ou HTTPS :8687 + code     │                          │
└─────────────────────┘  requête, avec jeton    │  capture-fenetre (Swift)  │                            └──────────────────────────┘
                                                │  dictee (Swift)           │
                                                └───────────────────────────┘
```

1. **Le pont suit NØDE CAD.** Il s'abonne aux changements (`control.subscribe`). À chaque
   changement de la conception, il fait exporter la pièce en OBJ (`file.export_obj`, avec la
   couleur de chaque corps), dans un dossier temporaire effacé aussitôt.
2. **Il lit l'OBJ** (`src/obj.ts`) : un objet par corps, sa couleur, des sommets soudés, une
   normale par coin de triangle, les arêtes vives à tracer en noir. Il simplifie les corps trop
   fins (voir [Les grandes maquettes](#les-grandes-maquettes)).
3. **Il envoie la pièce au casque** dans un paquet binaire (`src/paquet.ts`). Chaque corps a une
   clé (l'empreinte de sa forme et de sa couleur). Un corps que le casque a déjà part sans ses
   données : seuls les corps changés voyagent.
4. **La page dessine la pièce** (`page/rendu.js`) : tous les corps opaques en un seul appel de
   dessin, les transparents en un appel par opacité, toutes les arêtes en un seul trait. Le casque
   perd beaucoup de temps à chaque appel de dessin : une machine de 400 corps passe de 1 470
   appels par image à 8. Chaque corps garde son maillage pour viser, mesurer et couper.
5. **Les gestes du casque reviennent au pont**, qui les relit (`src/fonctions.ts`) et écrit
   lui-même les commandes de NØDE CAD.
6. **Les fenêtres de NØDE CAD** sont captées par `outils/capture-fenetre.swift` (ScreenCaptureKit
   d'Apple), en JPEG : une image entière d'abord, puis seulement les rectangles qui changent. Le
   pont lit la place des éléments de l'interface (`ui.handles`) deux fois par seconde pour
   découper le ruban, le navigateur, l'historique et la boîte de commande en vitres.
7. **La voix** : le micro du casque envoie du son (16 kHz, mono) au pont. `outils/dictee.swift`
   le fait reconnaître par macOS, sur place. Le pont en tire un ordre (`src/voix.ts`) et le
   renvoie au casque, qui fait ce que ferait le bouton du même nom.

La page est servie compressée (brotli ou gzip). Le pont répond « inchangé » quand le casque l'a
déjà. La première fois, le casque charge environ 0,6 Mo (three.js compressé).

---

## Le protocole

### Entre le pont et NØDE CAD

Le canal de contrôle de NØDE CAD (décrit dans `docs/control-protocol.md` des sources de NØDE CAD) :

- NØDE CAD écoute sur `127.0.0.1` (port 27878 par défaut). Une ligne JSON par requête :
  `{"id": 1, "method": "…", "params": {…}}`. Réponse : `{"id": 1, "ok": true, "result": …}`.
- La première requête d'une connexion porte le jeton du lancement (`token`).
- Après `control.subscribe`, NØDE CAD envoie une ligne `{"event": "design.changed", …}` dès que la
  conception change.
- Une commande longue répond « encore en cours » ; le pont attend sa fin (`control.pending`).

Ce que le pont **lit** :

| Méthode | Pour quoi |
|---|---|
| `control.subscribe` | être prévenu à chaque changement |
| `document.inspect` | le nom de la pièce et les corps cachés |
| `file.export_obj` (par `engine.script`) | la pièce en maillage ; `engine.script` ne bouge pas la vue de NØDE CAD |
| `parameters.list`, `timeline.inspect` | les paramètres et les cotes des fonctions, pour les curseurs et les fiches |
| `inspect.measure` | la mesure exacte d'un élément, de deux éléments ou d'un corps |
| `ui.handles`, `ui.screenshot` | la place des éléments de l'interface ; une image de secours |

Ce que le pont **écrit**, seulement quand le casque le demande (jamais avec `--lecture-seule`) :

| Méthode | Pour quoi |
|---|---|
| `parameters.change` | un paramètre ou une cote de fonction (un envoi à la fois, le dernier réglage gagne) |
| `solid.press_pull` | l'outil Tirer |
| `sketch.create`, `sketch.rectangle.two_point`, `sketch.circle.center`, `sketch.finish`, `solid.extrude` | l'outil Esquisser |
| `solid.hole` | l'outil Percer (avec `clearance`, `thread`, `type`, `depth`) |
| `solid.fillet`, `solid.chamfer` | l'outil Congé (avec `tangent_chain`, `angle`) |
| `timeline.redefine`, `timeline.edit` | un réglage de la fiche refait l'étape sur place |
| `timeline.rollback`, `timeline.suppress`, `timeline.delete` | l'arbre de construction |
| `edit.undo`, `edit.redo` | Annuler, Rétablir (autant de fois qu'un geste a pris d'étapes) |
| `ui.move`, `ui.click`, `ui.drag`, `ui.scroll`, `ui.text`, `ui.key` | les gestes sur les vraies fenêtres de NØDE CAD |

### Entre le pont et la page

- **HTTP** : `/` sert `page/` ; `/vendor/three/`, `/vendor/iwer/`, `/vendor/three-mesh-bvh/`
  servent les bibliothèques de `node_modules/` ; `/etat` donne l'état du pont en JSON (pour
  diagnostiquer).
- **WebSocket** sur `/flux` (avec `?code=` en mode réseau).
- **Du pont vers la page** :
  - messages texte JSON, par `type` : `etat` (la liaison et la pièce), `stands` (écrans du stand
    reliés), `disposition` (le découpage de la fenêtre de NØDE CAD), `ecran-etat` (l'état de la
    capture), `mesure-resultat`, `parametre-resultat`, `action-resultat` (les réponses de
    NØDE CAD), `salon-action` (visiteur suivant), `voix` (l'écoute et l'ordre compris) ;
  - paquets binaires `NVR1` (la pièce) et `NVRE` (une image ou un morceau d'image de la fenêtre).
- **De la page vers le pont** :
  - messages texte JSON, par `type` : `ecran`, `saisie`, `parametre`, `mesure`, `tirer`,
    `histoire`, `fonction`, `agent`, `voix`, `stand`, `seance`, `miroir`, `salon` ;
  - en binaire : le son du micro (PCM 16 kHz, mono, entiers 16 bits).

Le paquet `NVR1` :

```text
octets 0-3   « NVR1 »
octets 4-7   longueur L de l'en-tête (entier 32 bits, petit-boutiste, multiple de 4)
L octets     en-tête JSON (UTF-8, complété par des espaces)
puis         les données ; chaque bloc aligné sur 4 octets ; l'en-tête donne [début, longueur]
             de chaque tableau (positions, normales, indices, arêtes), depuis le début des données
```

---

## Sécurité

- La page locale n'écoute que sur `127.0.0.1`. Le casque la joint par `adb reverse`.
- Le mode réseau écoute sur toutes les interfaces, en HTTPS, et demande un **code secret** de
  8 signes. Après 5 codes faux différents, l'appareil est bloqué une minute.
- Le flux n'accepte que **la page du pont** (en-tête `Origin` vérifié), pas un autre site ouvert
  dans le navigateur.
- **Rien d'autre ne part vers NØDE CAD** que les commandes listées plus haut. Chaque demande du
  casque est relue : un corps qui existe, des nombres finis, des cotes entre 0,05 mm et 100 m. Le
  pont écrit lui-même les commandes. Un lot refusé au milieu est défait.
- Sur les vraies fenêtres, le casque **pilote** NØDE CAD comme une souris et un clavier. Seul un
  casque relié au pont peut le faire : par le câble, ou par le réseau avec le code. `--sans-ecran`
  l'interdit ; `--lecture-seule` interdit tout changement.
- `.certificat/` contient la clé privée du certificat local et le code secret. Ne le partagez
  pas. Il est exclu de Git.

---

## Les fichiers

```text
node-cad-vr/
├── README.md, LICENSE, package.json, package-lock.json, tsconfig.json
├── src/
│   ├── pont.ts          le pont : suit NØDE CAD, sert la page, envoie la pièce et l'écran
│   ├── nodecad.ts       le port de contrôle de NØDE CAD (jeton, abonnement, requêtes)
│   ├── obj.ts           lecture de l'OBJ par morceaux : corps, couleurs, normales, arêtes vives ;
│   │                    simplification des corps trop fins
│   ├── paquet.ts        les paquets binaires envoyés au casque (pièce, image de l'écran)
│   ├── fonctions.ts     les fonctions lancées à la main : demande du casque → commandes de NØDE CAD
│   ├── voix.ts          la voix : lance la dictée de macOS, transforme une phrase en ordre
│   ├── ecran.ts         l'écran : capture, découpage en vitres, gestes vers NØDE CAD
│   └── certificat.ts    le certificat local du mode réseau
├── page/
│   ├── index.html
│   ├── app.js           la scène, le cadrage, l'entrée en réalité mixte
│   ├── saisie.js        mains et manettes : rayons, pincement, poing, prendre, tourner, agrandir
│   ├── doigts.js        le bout des doigts : toucher, pincement, paume, poing, filtre « un euro », sons
│   ├── paume.js         le menu de la paume (outils, affichage, réglages) et la bulle d'aide
│   ├── rendu.js         le dessin des corps, groupé en quelques appels (ou un par corps : ?groupe=0)
│   ├── assemblage.js    les pièces qu'on sort de l'assemblage à la main, et qui s'y remettent
│   ├── outils.js        le panneau de l'outil en main (curseurs, listes, arbre de construction)
│   ├── mesure.js        la mesure : sonde au survol, cercles, cotes entre deux éléments, étiquette des corps
│   ├── coupe.js         le plan de coupe et ses faces pleines
│   ├── tirer.js         l'outil Tirer : la face plane, le volume fantôme, la cote
│   ├── gestes.js        Esquisser, Percer, Congé : viser, régler à la main, envoyer
│   ├── etabli.js        l'établi et ses dix outils en relief (avec les manettes seulement)
│   ├── visite.js        entrer dans la pièce en géant : le clignement, la petite carte
│   ├── atelier.js       le décor : pénombre, atelier virtuel
│   ├── mains.js         les mains dessinées quand la vraie pièce est cachée
│   ├── salle.js         la vraie salle : la table, le sol, les murs scannés par le casque
│   ├── reel.js          la pièce dans la salle : posée sur la table, à sa place au sol, comparée
│   ├── salle-simulee.js une salle simulée pour essayer sans casque (?emulateur&salle)
│   ├── voix.js          la voix dans le casque : le micro, le sous-titre
│   ├── voix-micro.js    le son du micro à 16 kHz
│   ├── texte.js         le clavier du casque (écrire, dicter)
│   ├── tailles.js       la taille de chaque fenêtre et du menu, gardée d'une séance à l'autre
│   ├── presentoir.js    le plateau de lumière sous la pièce, son ombre, son étiquette
│   ├── stand.js         l'écran du stand
│   ├── fleche.js        la flèche qui montre où est la pièce
│   ├── ecran.js         les vitres de NØDE CAD, le pavé numérique, la vitre de l'assistant
│   ├── panneau.js       le pupitre flottant
│   └── reception.js     la liaison avec le pont et la lecture des paquets
├── outils/
│   ├── brancher-casque.sh     adb reverse (câble ou Wi-Fi)
│   ├── capture-fenetre.swift  la capture de la fenêtre de NØDE CAD (compilée dans .bin/)
│   ├── dictee.swift           la reconnaissance vocale de macOS (compilée dans .bin/)
│   └── dictee-Info.plist      la fiche que macOS demande pour la reconnaissance vocale
├── exemple/
│   ├── palier.json, palier.obj, palier.mtl   le palier d'exemple (script NØDE CAD et son export)
│   └── pieces/                               des pièces à ouvrir dans NØDE CAD
├── docs/captures/       les captures de l'émulateur
└── test/                les essais (npm test)
```

Créés au premier usage, et exclus de Git : `node_modules/`, `.bin/` (les deux programmes
compilés), `.certificat/` (le certificat local et le code du mode réseau).

---

## Les tests

```bash
npm test           # les essais (node --test)
npm run verifier   # la vérification des types TypeScript (tsc --noEmit)
```

53 essais : lecture de l'OBJ (y compris la lecture par morceaux, bit pour bit), arêtes vives,
paquets, découpage de l'écran, filtre des gestes, textes des mesures, plages des curseurs,
fonctions lancées à la main et leurs fiches, repère des esquisses, chaînes d'arêtes, reliefs de
l'établi, surfaces de la salle, pose à plat, écart à un mur, ordres de la voix, et l'attente d'une
commande longue avec un faux NØDE CAD. Ils ne demandent ni casque ni NØDE CAD.

---

## Limites connues

- **Le casque ne voit pas tout.** Beaucoup de choses ont été essayées seulement dans l'émulateur.
  Sur le vrai Quest 3S, ont été vus : la réalité mixte à 90 images par seconde, les mains, le scan
  de la salle, le poing, Éclater, Corps, Visiter, Comparer, Au sol, l'atelier, le menu de la paume,
  les fenêtres de NØDE CAD, une cote réglée au curseur. Pas encore vus sur le vrai casque : les
  fiches des fonctions, la taille des fenêtres à deux mains, `&profondeur`, la dictée réelle dans
  un environnement bruyant.
- **La cadence avec une grande maquette.** Avec 600 000 triangles, le Quest 3S est descendu de
  90 à 72 images par seconde. Un moteur de 306 000 triangles tenait 90.
- **L'export se fait dans la fenêtre de NØDE CAD.** Sur une très grosse conception, NØDE CAD
  s'arrête un instant à chaque changement (1,6 s pour 368 000 triangles ; 10 à 70 ms pour le
  palier).
- **Les vraies fenêtres** : le glisser n'est pas suivi en direct (il part au relâcher) ; pas de
  défilement avec les mains seules ; l'ordinateur doit rester allumé et déverrouillé.
- **Tirer et Esquisser** ne marchent que sur des faces planes.
- **La comparaison** n'est pas un contrôle dimensionnel : le casque se repère à quelques
  millimètres près.
- **Rien n'est gardé d'une séance à l'autre** pour la place de la pièce sur la table ou de la
  machine au sol.
- **La voix** comprend des ordres simples, sans nombres (« congé de 3 » ne marche pas encore).
- **Pensé pour macOS.** La capture rapide des fenêtres et la voix demandent macOS. Le reste n'a
  pas été essayé sur Windows ou Linux.
- **Le clavier du casque** dans la page demande un navigateur du Quest assez récent (26.1 ou
  plus).

---

## Dépannage

- **« En attente de NØDE CAD »** : NØDE CAD est fermé, ou son port de contrôle est coupé
  (Réglages → Assistant → « Autoriser la connexion des agents IA »). Le terminal du pont dit ce
  qu'il a cherché.
- **« Pont VR injoignable »** dans le casque : le pont ne tourne pas (`npm start`), ou le câble a
  été débranché (relancez `npm run casque`).
- **Pas de bouton « Entrer en réalité mixte »** : la page n'est pas sûre (ni `localhost`, ni
  `https://`). Repassez par le câble, ou par l'adresse `https://…?code=…` du mode réseau.
- **Le casque reste « unauthorized » dans `adb devices`** : passez par le mode réseau
  (`npm start -- --reseau`), qui n'a pas besoin d'adb. Pour réessayer le câble : couper puis
  remettre le mode développeur, redémarrer le casque, rebrancher.
- **« Il manque le code »** ou **« code refusé »** (mode réseau) : l'adresse doit finir par
  `?code=` suivi du code écrit dans le terminal. Un vieil onglet garde parfois un ancien code :
  fermez-le et rouvrez l'adresse.
- **Le port 8686 est déjà pris** : un autre pont tourne. Fermez-le, ou
  `npm start -- --port-page 8690` puis `npm run casque -- 8690`.
- **« Chargement de la page… » qui dure** : le Wi-Fi est lent. L'erreur éventuelle s'affiche à la
  place.
- **Les fenêtres de NØDE CAD sont noires, figées ou lentes** : regardez l'ordinateur. Session
  verrouillée : déverrouillez-la. Fenêtre de NØDE CAD réduite ou sur un autre bureau :
  montrez-la. Pas d'autorisation « Enregistrement de l'écran » : donnez-la et relancez le pont.
- **L'assistant affiche « Non connecté »** : le NØDE CAD ouvert n'a pas de compte.
- **« Pas de table connue »**, ou la pièce ne se pose pas : scannez la salle (réglages du casque :
  « Configuration de l'espace ») et acceptez que la page lise le scan. Ou montrez la table du
  doigt. `&salle=voir` dessine ce que le casque a compris.
- **La pièce s'affiche mal** (corps manquants, couleurs fausses) : ajoutez `&groupe=0`.
- **L'image saccade** : ajoutez `&nettete=1`, puis `&hz=72` si besoin. Ou baissez
  `--triangles-max`.
- **Une grande maquette met plusieurs minutes à arriver** : mettez la fenêtre de NØDE CAD devant.
- **Le menu de la paume ne vient pas** : la paume bien tournée vers vos yeux, la main ouverte
  (doigts dépliés, sans pincer ni serrer le poing), à moins de 80 cm. Il ne vient pas si cette
  main tient quelque chose.
- **Le poing ne prend rien** : repliez bien les quatre doigts dans la paume, en regardant votre
  main. De loin, visez d'abord la pièce avec le rayon.
- **Je ne peux plus prendre la pièce avec un outil en main** : reposez l'outil (touchez-le encore
  dans le menu, ou « Poser l'outil »).
- **Une pièce déplacée ne revient pas** : touchez « Rassembler ».
- **Dans la pièce (Visiter), je suis perdu** : ouvrez le menu de la paume, la petite carte est
  au-dessus ; « Sortir » ou « Zéro » ramènent la pièce devant vous.
- **Le clavier du casque ne vient pas** : pincez le bouton avec le rayon plutôt que de le toucher
  du doigt. Le bouton est grisé si le navigateur ne sait pas montrer son clavier en réalité mixte.
- **La dictée écrit dans une autre langue** : changez la langue de la dictée dans les réglages du
  casque.
- **Voix : « autorisez la Reconnaissance vocale »** : la fenêtre de macOS attend sur
  l'ordinateur. **« Micro refusé »** : autorisez le micro dans le navigateur du casque.
  **« la reconnaissance n'est pas installée »** : Réglages Système → Clavier → Dictée, activez-la
  et choisissez le français.
- **L'écran du stand reste sur « En attente du casque… »** : le casque n'est pas entré en réalité
  mixte, ou sa page a été chargée avant le pont : rechargez-la.

Pour lire la page du casque depuis l'ordinateur (journal, erreurs), par le câble :
`adb forward tcp:9333 localabstract:chrome_devtools_remote`, puis ouvrez les outils de
développement de Chrome sur ce port.

---

## Licence

NØDE CAD VR est sous **licence MIT**. Voir [LICENSE](LICENSE).

Les bibliothèques utilisées sont sous licence permissive :

| Bibliothèque | Rôle | Licence |
|---|---|---|
| [three.js](https://threejs.org) | le dessin 3D dans la page | MIT |
| [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) | les rayons rapides sur les grosses pièces | MIT |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | la simplification des grandes maquettes | MIT |
| [ws](https://github.com/websockets/ws) | le WebSocket du pont | MIT |
| [iwer](https://github.com/meta-quest/immersive-web-emulation-runtime) (de Meta) | l'émulateur du Quest | MIT |
| gl-matrix, webxr-layers-polyfill (avec iwer) | | MIT, Apache-2.0 |
| TypeScript | seulement pour vérifier le code | Apache-2.0 |

adb (Android SDK Platform-Tools, de Google) s'installe à part. La voix utilise la reconnaissance
vocale fournie avec macOS. La capture utilise ScreenCaptureKit, fourni avec macOS.

NØDE CAD est un projet à part, avec sa propre licence :
[github.com/matthias037/node-cad](https://github.com/matthias037/node-cad).

---

## Auteur

**Matthias Vandewalle**.

- NØDE CAD : [github.com/matthias037/node-cad](https://github.com/matthias037/node-cad)
- NØDE CAD VR : [github.com/matthias037/node-cad-vr](https://github.com/matthias037/node-cad-vr)

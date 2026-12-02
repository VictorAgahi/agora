# Audit du projet Agora

Audit fait par lecture du code (front, backend Go, CI/K8s). Le front n'a **pas pu être compilé ni lancé** pendant cet audit (pas de Node dans l'environnement) : la CI (`tsc -b && vite build`) fera foi.

## 1. Pourquoi les articles étaient mal rangés (corrigé)

| Problème | Détail | Correction |
|---|---|---|
| Premier match gagnant | L'ancien `detectAisleForItem` prenait le **premier rayon du tableau** contenant un mot-clé, pas le plus spécifique. Le résultat dépendait de l'ordre des rayons. | Le terme le plus long gagne (« lait de coco » ≠ « lait »). |
| Mots-clés minuscules | Peu de termes, accents/pluriels gérés à la main (`pâtes`, `pates`, `pâte`…), regex construite sur des mots-clés non échappés. | Dictionnaire de ~1 300 termes normalisés (accents, pluriels, mots vides), tolérance aux fautes de frappe. |
| Rayons manquants | Pas de poissonnerie, de rayon boissons (eau/soda/bière/vin étaient dans « Chips & Apéro »), œufs/lait vagues. | `poisson` et `boissons` ajoutés ; biscuits/chocolat/bonbons → petit-déj. |
| Surgelés | Règle spéciale pour surgelé/glace, mais « sucre glace » aurait fini au congélateur. | Règle explicite, « sucre glace » exclu. |
| Apprentissage à sens unique | Le front **envoyait** les corrections au serveur mais ne relisait **jamais** `/api/aisle-learnings` : ce que Hermes apprenait n'arrivait pas à l'écran. | `syncServerLearnings()` au chargement et sur l'événement SSE `aisle_learned`. |
| Liste classique par catégorie | La vue liste groupait par *catégorie* (8 grandes familles), pas par rayon → ordre sans rapport avec le plan. | Groupée **par rayon, dans l'ordre du parcours** (numéros d'étape). |
| Doute caché | Un article inconnu atterrissait silencieusement en « Épicerie ». | Signalé « Rayon à vérifier » avec bouton *Déplacer*. |

## 2. Le plan

- Il n'y avait **qu'un plan 2D** (aucune 3D dans le code). Il restait 1 295 lignes de SVG dessinées à la main, des coordonnées en dur, un tracé en courbes de Bézier qui **traversait les gondoles**.
- Désormais : la géométrie est une **donnée** (`src/data/store-layout.json`, 26 rayons), le rendu est une boucle générique, et le tracé est calculé par un routage sur grille (`src/data/routing.ts`) qui **suit les allées**. Vérifié hors navigateur : 0 chevauchement, tous les rayons accessibles, 0 collision entre dictionnaire et rayons.
- **Plan de l'Intermarché de Gentilly : introuvable.** Une recherche web ne remonte aucun plan public (seulement adresses et horaires). Le plan fourni est un **magasin type** réaliste (entrée en bas à droite, primeur dès l'entrée, épicerie au centre, frais en fond de magasin, surgelés puis caisses en dernier). Pour coller au vrai magasin : repérer les rayons sur place et modifier `store-layout.json` (x, y, w, h, rang) — aucun code à toucher.

## 3. Ce qui reste à faire (par priorité)

1. **API REST sans authentification.** Seuls `/sse` et `/messages` (MCP) exigent la clé. `GET/POST/DELETE /api/items`, `/api/learn-aisle` sont ouverts à quiconque connaît l'URL : lecture/suppression de la liste, et **pollution de l'apprentissage**. À protéger (token, ou au minimum Traefik BasicAuth/Cloudflare Access).
2. **Deux sources de vérité pour la catégorisation.** `DetectCategory` en Go (`internal/db/db.go`) est un `switch` premier-match avec ~100 mots : « lait de coco » → Produits Frais, « thon » (même en boîte) → Boucherie & Poisson. Recommandation : que le backend lise `dictionary.json` (`//go:embed`, fichier partagé à la racine) ou arrêter de deviner la catégorie côté serveur.
3. **Aucun test.** La CI ne fait que `npm run build`. Ajouter vitest sur `classifyName` (le script de contrôle de cet audit a servi de base : 56/57 cas, le dernier — une faute de frappe — est géré par la tolérance du front).
4. **PWA incomplète.** Un `manifest.json` mais pas de service worker : pas de mode hors-ligne en magasin (réseau souvent mauvais). À ajouter (vite-plugin-pwa).
5. **UX.** Le formulaire d'ajout propose une « catégorie » qui n'intervient que si le dictionnaire ne reconnaît pas l'article ; envisager de la supprimer et d'afficher à la place le rayon détecté sous le champ pendant la saisie. Le champ notes n'est pas exposé.
6. **Hygiène.** `install.cmd` (script d'installation de Claude Code) traîne à la racine, non suivi par git : à supprimer ou ignorer.
7. Les descriptions des outils MCP (`internal/mcp/server.go`) listent des ids de rayons en dur ; elles doivent suivre `store-layout.json` (ids conservés, `poisson` et `boissons` à ajouter).

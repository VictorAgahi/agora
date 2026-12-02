# Données du magasin

| Fichier | Rôle |
|---|---|
| `store-layout.json` | Le plan : dimensions, zone praticable, point de départ, `walls`, `markers` (entrée, porte) et les rayons (nom, emoji, zone, **rang de visite**, `x y w h`, côté d'accès `facing` N/S/E/W) |
| `dictionary.json` | `{ idRayon: [termes…] }` — produits connus par rayon |
| `dictionary.ts` | Normalisation + classifieur (`classifyName`) |
| `routing.ts` | Routage dans les allées (grille 10×10, gondoles = obstacles) |

## Ajouter un produit
Ajouter le terme dans la liste du bon rayon de `dictionary.json`. Accents, majuscules et pluriels n'ont pas d'importance. Règles :
- Un terme à plusieurs mots est plus spécifique qu'un mot seul (`lait de coco` bat `lait`).
- Un même terme ne doit apparaître que dans **un** rayon.
- `surgelé`, `congelé` et `glace` (sauf `sucre glace`) envoient toujours à un congélateur : `surgeles-2` (glaces, desserts, viennoiseries, fruits) ou `surgeles` (le reste).

## Déplacer / ajouter un rayon
Modifier `store-layout.json` : les rayons ne doivent ni se chevaucher ni se toucher (laisser ≥ 20 d'allée, sinon le tracé ne passe pas). `rank` fixe l'ordre du parcours. L'`id` est celui utilisé par la base et par Hermes : ne pas le renommer.

## Copie backend
Le backend Go embarque une copie de `store-layout.json` et `dictionary.json` dans `agora-backend/internal/mcp/data/`. Après toute modification, recopier les deux fichiers (`go test ./internal/mcp` échoue s'ils diffèrent).

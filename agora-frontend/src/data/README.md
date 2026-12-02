# Données du magasin

| Fichier | Rôle |
|---|---|
| `store-layout.json` | Les rayons : nom, emoji, zone, **rang de visite**, position `x y w h` (viewBox 1000×1000), côté d'accès (`facing` N/S/E/W) |
| `dictionary.json` | `{ idRayon: [termes…] }` — produits connus par rayon |
| `dictionary.ts` | Normalisation + classifieur (`classifyName`) |
| `routing.ts` | Routage dans les allées (grille 10×10, gondoles = obstacles) |

## Ajouter un produit
Ajouter le terme dans la liste du bon rayon de `dictionary.json`. Accents, majuscules et pluriels n'ont pas d'importance. Règles :
- Un terme à plusieurs mots est plus spécifique qu'un mot seul (`lait de coco` bat `lait`).
- Un même terme ne doit apparaître que dans **un** rayon.
- `surgelé`, `congelé` et `glace` (sauf `sucre glace`) envoient toujours au rayon Surgelés.

## Déplacer / ajouter un rayon
Modifier `store-layout.json` : les rayons ne doivent ni se chevaucher ni se toucher (laisser ≥ 20 d'allée, sinon le tracé ne passe pas). `rank` fixe l'ordre du parcours. L'`id` est celui utilisé par la base et par Hermes : ne pas le renommer.

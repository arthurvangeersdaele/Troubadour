# La page « What everyone told » : comment elle fonctionne

Page : https://arthurvangeersdaele.github.io/Troubadour/sound-finder/stats.html
Mis à jour le 5 décembre 2026.

## 1. En une phrase

Le Sound finder envoie des compteurs anonymes à GoatCounter. Toutes les heures, GitHub Actions les relit, les range dans des fichiers JSON du dépôt et les publie avec GitHub Pages. La page de statistiques lit un de ces fichiers et se redessine toute seule. Personne n'a besoin de passer par Claude.

## 2. Schéma

```
 Téléphone / navigateur                 GoatCounter (hébergé, open source)
 docs/sound-finder/index.html  ──GET──▶ arthurvangeersdaele.goatcounter.com/count
   gcSend(path, title)                    un « event » par action, sans cookie
                                                     │
                                                     │ API /api/v0/stats/hits (clé secrète)
                                                     ▼
 GitHub Actions                         .github/workflows/sound-counts.yml
   (cron "17 * * * *", chaque mise en ligne
    du site, bouton manuel)    node tools/sound-index/counts.mjs
                                                     │ écrit
                                                     ▼
   tools/sound-index/crowd.json            compteurs par son (gardé, signalé, recherches d'origine)
   tools/sound-index/searches.json         compteurs par mots cherchés
   tools/sound-index/counts-state.json     compteurs par jour
   tools/sound-index/flagged.md            sons signalés « pas libres » ou « illégaux »
   docs/sound-finder/known/<0..3f>.json    champ c : ce que la recherche utilise pour classer
   docs/sound-finder/known/stats.json      le résumé lu par la page de statistiques
   tools/listener-training/marks/community/community_marks.json   Rate by ear de tout le monde
                                                     │ commit sur main si quelque chose a changé
                                                     ▼
 GitHub Pages (pages-build-deployment, environ 1 minute)
                                                     │
                                                     ▼
 docs/sound-finder/stats.html  lit known/stats.json (sans cache), toutes les 5 minutes
                               et à chaque retour sur l'onglet
```

## 3. Ce qui est envoyé (côté page)

Fonction `gcSend(path, title)` dans `docs/sound-finder/index.html` : une requête GET « keepalive » vers `https://arthurvangeersdaele.goatcounter.com/count?p=<path>&t=<title>&e=true`. Pas de cookie, pas de referrer, rien sur la personne. Rien n'est envoyé depuis localhost ni en mode `?indexer`.

Le chemin (`p`) dit ce qui s'est passé. Le titre (`t`) porte les détails, séparés par ` | ` (avant le 5 décembre : des retours à la ligne, que GoatCounter transforme en espaces ; `counts.mjs` lit les deux formes).

| Action | Chemin | Titre | Envoyé par |
|---|---|---|---|
| Son ajouté à un pack, exporté, téléchargé, découpé | `snd-add-<hash>`, `snd-export-…`, `snd-dl-…`, `snd-cut-…` | adresse du son, titre, bibliothèque, mots de la recherche d'où il vient (depuis le 5 déc.) | `tellUse` |
| Son signalé | `rep-<raison>-<hash>` (music, ambience, events, offtopic, title, quality, jumps, voice, unusable, licence, illegal) | adresse, mots de la recherche, titre | menu contextuel « Report » |
| Réponse Rate by ear | `rbe-v<version>-<mélange>-<note>-<raisons>-<hash>` ; mélange = `m40a60e0` (pourcentages musique, ambiance, événement) ou `none` | adresse, durée, titre, tags | `calSend` (et rattrapage des anciennes réponses au chargement) |
| Plantage (depuis le 5 déc.) | `crash-<appareil>-<activité>-<hash>` ; activité = playing, listening, kit, rate-gate, idle | appareil, système, secondes avant l'arrêt, activité, mode léger (1/0), sons notés dans le parcours d'export, sons joués, sons analysés, son en cours, 6 dernières étapes | le bloc de diagnostic, au démarrage suivant une page tuée |
| Recherche (depuis le 5 déc.) | `q-<hash des mots>` | mots tapés (minuscules, 100 lettres max), nombre de sons trouvés, traduction anglaise cherchée | `tellSearch`, une fois la recherche finie ; les mêmes mots dans la minute ne comptent qu'une fois |

`<hash>` est un FNV-1a court de l'adresse (ou des mots) : il rend chaque chemin unique sans être lisible.

## 4. Ce qui est relu (côté GitHub)

`tools/sound-index/counts.mjs` :

1. **Lecture.** Il demande `/api/v0/stats/hits` du 1er novembre 2026 à deux jours après aujourd'hui (le site compte à l'heure de Bruxelles, GitHub en UTC), avec les comptes par jour, 100 chemins par page et 1,2 s entre les pages (limite de débit de GoatCounter). Tout est recompté depuis le début à chaque passage, donc rien ne peut être compté deux fois. Si l'API refuse, il retombe sur l'export CSV (un par heure au maximum).
2. **Tri des chemins.**
   - `q-` : ajoute aux mots cherchés (fois, fois sans résultat, plus petit nombre de sons trouvés, traduction).
   - `snd-` : ajoute au son (gardé) et à la recherche d'où il vient.
   - `rep-` : ajoute au son (signalé), garde la recherche pour « hors sujet », liste licence et illégal dans `flagged.md`.
   - `rbe-` : une réponse Rate by ear, regroupée par son.
   - `crash-` : un plantage, compté par jour, par appareil et par activité.
3. **Écriture des fichiers** listés au schéma, puis `stats.json` seulement si quelque chose a changé : une heure calme ne crée pas de commit.
4. **Commit** par `github-actions[bot]` sur main, puis Pages republie.

Secrets du dépôt : `GOATCOUNTER_CODE` et `GOATCOUNTER_TOKEN` (clé avec les droits « Export » et « Read statistics »). Ils ne sont jamais dans le code ni dans le chat. Sans eux, le script dit « not set up » et ne fait rien.

## 5. Le contenu de `stats.json`

| Champ | Contenu | Bloc de la page |
|---|---|---|
| `updated` | heure du dernier passage qui a trouvé du nouveau | « Last new counts read back… » |
| `totals` | add, export, dl, cut, rep, rbe, q | tuiles du haut |
| `daily` | par jour : les mêmes clés | « Day by day » (30 derniers jours) |
| `crashes` | total, par appareil, par activité, durée médiane avant l'arrêt, combien étaient déjà en mode léger, les 25 derniers | « Stopped by itself » |
| `searches` | total, mots différents, mots sans résultat, top 40 (avec les 3 sons les plus gardés depuis chaque recherche), liste « rien trouvé » | « Searched » |
| `top` | 40 sons les plus gardés | « Kept most » |
| `reported` | 80 sons les plus signalés, avec les recherches « hors sujet » | « Reported » et l'encadré rouge « Maybe not allowed » |
| `rb` | réponses, sons, genres entendus, notes, raisons, accord de la page | « Rate by ear, from everyone » |

## 6. Ce que le Sound finder en fait

Le champ `c` des fichiers `known/<shard>.json` est lu par `known(url)` puis `crowdOf` :

- **Gardé souvent** : jusqu'à presque un mot du titre de plus dans le classement (`crowdBoost`).
- **Signalé mauvais** plus souvent que gardé, et au moins 3 fois : un mot du titre de moins.
- **Hors sujet** deux fois pour la même recherche : un mot de moins, dans cette recherche seulement.
- **Type** : 3 signalements ou plus, dont deux tiers pour un même type, donnent ce type au son.
- **Licence ou illégal** 3 fois ou plus, plus souvent que gardé : le son sort des résultats et des kits (`visLic`).
- **Recherches** (nouveau) : pour l'instant affichées seulement. Elles pourront servir plus tard à ajouter des synonymes pour les mots « rien trouvé », ou à remonter les sons gardés depuis les mêmes mots.

Les réponses Rate by ear vont dans `community_marks.json`. Le build hebdomadaire (`sound-index.yml`, le dimanche) relit d'abord les compteurs, écoute chaque son avec le code de la page et réentraîne le second étage du classifieur (`tools/listener-training/stage2.py`). C'est ce qui remplira « The page agrees ».

## 7. Délais et limites

- **Depuis le 5 décembre à midi, chaque mise en ligne du site relance aussi la relecture** (déclencheur `push` sur `docs/**` et `tools/sound-index/**`). Les commits du robot ne relancent rien, donc pas de boucle.
- **Le cron horaire de GitHub n'est pas garanti.** GitHub retarde ou saute les tâches planifiées quand ses serveurs sont chargés, surtout pour un planning récent. Le 5 décembre, une seule exécution a eu lieu entre 23 h 30 et 8 h 50 (à 4 h 41, avant toute activité). Les 36 réponses Rate by ear du matin n'étaient donc pas relues : la page n'affichait rien pour le 5. Un lancement manuel à 8 h 55 les a fait apparaître.
- **Délai normal** entre une action et la page : de quelques minutes à un peu plus d'une heure (prochain passage du cron, plus environ 1 minute de Pages, plus 5 minutes au maximum avant que la page ouverte relise).
- **Forcer une mise à jour** : GitHub, onglet Actions, « Read back the anonymous counts », bouton « Run workflow ». La case « Only check what the API answers » sert au diagnostic : elle affiche les réponses de l'API sans rien écrire.
- **Bloqueurs de pub** : certains bloquent GoatCounter ; ces actions-là ne sont jamais comptées.
- **Les mots de recherche** sont envoyés tels que tapés. Ils sont anonymes, mais quelqu'un qui tape un nom propre l'envoie aussi. La note en bas du Sound finder le dit.

## 8. Diagnostic rapide

| Symptôme | Cause probable | Que faire |
|---|---|---|
| Un jour manque sur la page | le cron n'a pas tourné depuis | lancer le workflow à la main |
| GoatCounter montre des events, la page rien | idem, ou commit refusé | voir le dernier run dans Actions |
| Run vert mais « Nothing new » | rien de neuf dans GoatCounter | normal |
| `429` dans le log | limite de débit de l'API | relancer plus tard (le script attend déjà entre les pages) |
| `requires '…' permissions` | la clé n'a pas le bon droit | ajouter le droit dans GoatCounter, Settings, API |

## 9. Fichiers

- `docs/sound-finder/index.html` : `gcSend`, `tellUse`, `tellSearch`, `calSend`, `crowdOf`, `crowdBoost`, `visLic`
- `docs/sound-finder/stats.html` : la page
- `tools/sound-index/counts.mjs` : la relecture
- `.github/workflows/sound-counts.yml` : toutes les heures et à la main
- `.github/workflows/sound-index.yml` : le build hebdomadaire, qui relit aussi les compteurs
- `tools/listener-training/stage2.py` : l'apprentissage à partir des réponses de tout le monde

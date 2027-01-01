# Midway souvenirs

Every souvenir in Dota 2's Midway of Madness and which heroes can get it: https://xenside.github.io/midway-souvenirs/

Paste a screenshot of the "Collect every souvenir" achievement tooltip and the page ticks off what you already have. From the second screenshot on, it also shows what was added since last time. The image is read in the browser and never uploaded.

## Updating after a patch

```
python extract.py "C:/Program Files (x86)/Steam/steamapps/common/dota 2 beta"
node test.mjs
```

`extract.py` needs Python 3.12 and Pillow. It rewrites `data.js`, `souvenirs.webp`, `heroes.webp` and `gold.webp` from the installed game.

Fan-made, not affiliated with Valve. Dota 2 names, text and art belong to Valve.

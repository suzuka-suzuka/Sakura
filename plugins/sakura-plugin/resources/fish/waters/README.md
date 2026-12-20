# 海域美术资源

以下 6 组原图都由内置 ImageGen 生成，没有调用外部图像 API 或备用 CLI。图集经 Sharp 按单元格裁切、清理透明边距并缩放，透明素材为 PNG，场景为 WebP。游戏文字、群内进度、鱼名、王冠和数值由代码实时排版。异色和金纹使用本地染色缓存。

文件路径相对于 `plugins/sakura-plugin/resources/fish/`。每组按图集从上到下、从左到右的顺序列出最终文件，并保留实际使用的英文提示词。

## 海域生物图集

- [`img/tide_blossom.png`](../img/tide_blossom.png)
- [`img/tide_salmon.png`](../img/tide_salmon.png)
- [`img/tide_ray.png`](../img/tide_ray.png)
- [`img/tide_sail.png`](../img/tide_sail.png)
- [`img/tide_crab.png`](../img/tide_crab.png)
- [`img/tide_comet.png`](../img/tide_comet.png)
- [`img/tide_guide.png`](../img/tide_guide.png)
- [`img/tide_hare.png`](../img/tide_hare.png)
- [`img/tide_shark.png`](../img/tide_shark.png)
- [`img/tide_whale.png`](../img/tide_whale.png)
- [`img/tide_froglet.png`](../img/tide_froglet.png)
- [`img/tide_moonfrog.png`](../img/tide_moonfrog.png)
- [`img/tide_leviathan.png`](../img/tide_leviathan.png)
- [`img/tide_flame.png`](../img/tide_flame.png)
- [`img/tide_meteor.png`](../img/tide_meteor.png)
- [`img/tide_nebula.png`](../img/tide_nebula.png)

```text
Create ONE square, transparent RGBA pixel-art game sprite atlas, an exact 4-column by 4-row uniform invisible grid with SIXTEEN completely separate fantasy fishing sprites for an original cozy Japanese fishing RPG. Each subject is fully inside its own equally sized square cell, body centered at 12.5%,37.5%,62.5%,87.5% of width and height. VERY important: keep transparent padding ALL around each, at least 10 percent of cell per side, no crossings or edges clipped. The grid is invisible, no lines, no lettering, no panels, no shadows, no sea, no bubbles outside the subjects, no glow aura, no water, no background. Crisp hand-dithered 16-bit pixel art, thick deep ink pixel outlines, high contrast colorful facets, legible small silhouettes, richly shaded details. All looking LEFT, side views with lively poses, one creature per cell, consistent sprite scale. Follow this EXACT order, from top to bottom and left to right.
Row 1: a cherry blossom pink fancy goldfish with a sakura flower tail; a crimson salmon with wave-striped silver belly; a pale mint ghost manta ray with sail like fins; a brilliant metallic gold sailfish with an elegant bill.
Row 2: a midnight cobalt crab carrying a glowing orange anglerfish lure; an azure comet fish with long streaming yellow-white twin tails; a copper lantern-shaped ornate fish whose belly shines orange; a white and purple sea bunny nudibranch with two cute ears.
Row 3: a fearsome spectral black and turquoise armored shark with a cracked porcelain mask; an enormous indigo cosmic humpback whale with a starry open mouth, gold horns and glowing constellations; a tiny emerald blue froglet with a star on its forehead; a regal sapphire adult frog with a golden crescent moon diadem and white spotted limbs.
Row 4: a curled serpentine teal deep sea leviathan with huge fins and golden eyes; a bright vermilion koi with fire fins; a tiny yellow star-shaped meteor fish with a blue trail; a gentle pastel lilac and pink whale with delicate spiral nebula markings and translucent fins.
Remember all 16 subjects, separate equally spaced cells, transparent alpha background, no text, no badges or frames.
```

## 水族馆基础背景

- [`waters/pond.webp`](../waters/pond.webp)
- [`waters/ruins.webp`](../waters/ruins.webp)
- [`waters/stars.webp`](../waters/stars.webp)

```text
An original pixel art environment tilesheet for a cozy fantasy fishing game. ONE square image with exactly THREE equally tall very wide underwater landscapes stacked vertically, no margins or gutters, each a full bleed horizontal panoramic strip with aspect ratio 3:1. The first strip fills 0 to 1/3 of the picture, the second exactly 1/3 to 2/3, the third 2/3 to bottom. Straight horizontal hard cuts between landscapes with no frame or border. All three are underwater inside the water, no glass, NO fish, NO animals, no people, no letters, no logos, no UI. The central 80% of each strip is quiet spacious low-contrast mid-tone open water with soft shafts of light and very few particles, so fish sprites can fill it later. Small delicate foreground details hug the extreme sides and the bottom 15 percent of each strip. High detail premium nostalgic 16-bit pixel art with visible square pixels and dithered gradients, warm storytelling, beautiful cinematic composition and atmospheric depth.
Top strip: luminous clear turquoise koi pond, bright rippling water surface overhead, hanging pink sakura flowers and lily pads from top left corner, pale pebbles, tiny green grasses in bottom corners, drifting pink petals.
Middle strip: deep blue submerged ruins, ultramarine water, sunlight caustic shafts from upper left, an elegant broken stone arch far right and fragment pillars far left, pale aqua crystalline clusters and coral hugging bottom corners.
Bottom strip: galactic lagoon underwater at night, deep indigo and violet water filled with a few tiny sparkling stars, luminous crescent moon reflected at the upper edge, faint lavender rays from surface, small bioluminescent violet anemones and glowing pink crystals at bottom corners. All horizontal panels have vast empty water through center.
```

## 挂件、竿饰与布景图集

- [`waters/petal.png`](../waters/petal.png)
- [`waters/current.png`](../waters/current.png)
- [`waters/lantern.png`](../waters/lantern.png)
- [`waters/greed.png`](../waters/greed.png)
- [`waters/anchor.png`](../waters/anchor.png)
- [`waters/astral.png`](../waters/astral.png)
- [`waters/dawn.png`](../waters/dawn.png)
- [`waters/scale.png`](../waters/scale.png)
- [`img/tide_rod_sakura.png`](../img/tide_rod_sakura.png)
- [`img/tide_rod_cosmos.png`](../img/tide_rod_cosmos.png)
- [`waters/feed.png`](../waters/feed.png)
- [`waters/skiff.png`](../waters/skiff.png)
- [`waters/grass.png`](../waters/grass.png)
- [`waters/coral.png`](../waters/coral.png)
- [`waters/wreck.png`](../waters/wreck.png)
- [`waters/pier.png`](../waters/pier.png)

```text
Create ONE square transparent alpha pixel art sprite sheet for a retro Japanese fantasy fishing RPG, 4 by 4 uniform invisible grid, precisely 16 separate item icons. Exactly four columns and four rows, each item centered in its own cell, all stay fully inside the cell with ample transparent padding around each item. No text, no UI, no tiles, transparent background, no shadows. Crisp 16-bit clustered pixels with thick dark outlines, beautiful jewel tone colors, very readable when small. Objects can be seen in isolation, icons only, no characters. Required order left to right.
Row 1: a dangling pink cherry blossom fishing charm with a red tassel; a curling wave shaped gold and turquoise scale charm; antique bronze and jade fog lantern with cyan flame; an extravagant golden fishing hook with a single large black violet pearl.
Row 2: an elegant silver anchor pendant with white ribbon; an ornamental brass and azure star compass charm; a radiant sun-shaped brooch made of sharp indigo whale scales; one large iridescent violet-blue whale scale marked with one golden star.
Row 3: an elegant long fishing rod with reel, diagonal from bottom left to top right, pink and white decorated with cherry blossoms and a little red lantern; a cosmic deep violet and gold fishing rod with reel, diagonal from bottom left to top right, adorned with a crescent, gold stars and a whale tail at the grip; small glass vial of golden star-shaped fish food; a tiny wooden fishing skiff lit by a warm lantern.
Row 4: a dense tuft of flowing green aquatic grass on a tiny pebble base; a branching bright red coral on a small rock; a charming old sunken broken wooden shipwreck half in the sand with moss, side view; an ancient weathered wooden ferry pier with a stone lantern. These last 4 are aquarium decorations viewed from the side with a flat horizontal base. Fully isolated sprites, soft highlights within each silhouette, no extra ornaments outside the objects, no stray or cropped details.
```

## 风铃夜曲、渡口与远征

- [`waters/concert.webp`](../waters/concert.webp)
- [`waters/ferry.webp`](../waters/ferry.webp)
- [`waters/voyage.webp`](../waters/voyage.webp)

```text
Create original handcrafted Japanese pixel art background environments for a cozy fantasy fishing game. ONE square image with EXACTLY THREE equally tall very wide landscapes stacked vertically, no margins or gutters, each a full bleed horizontal panoramic strip with aspect ratio 3:1. The first strip fills 0 to 1/3 of the picture, the second exactly 1/3 to 2/3, the third 2/3 to bottom. Straight hard horizontal cuts between landscapes, no frames or border. No lettering or text of any kind, nothing written on anything, no user interface, no people, no animals, no fish. High detail premium nostalgic 16-bit Japanese RPG pixel art with visible square pixels and dithered gradients, atmospheric depth and beautiful hand-placed highlights. All three strips have clear generous negative space throughout the CENTER, bright little details hugging the extreme edges.
TOP STRIP: Wind chime underwater nocturne, looking through the water inside a magical lagoon lit by glowing fireflies at night. Deep jade green water, delicate pale mint shafts coming from rippling water surface. Only on the top extreme left and right corners, tiny pastel blown-glass Japanese wind chimes with gold, pink and pale teal threads hanging down near the edges, swaying. Thin grass and little yellow luminous blossoms along the very bottom edges. The entire central 80 percent of this strip is entirely quiet mid-tone green water with a few light specks, so fish sprites can fill it later.
MIDDLE STRIP: an eerie ghost ferry dock at night. Still, misty, very dark teal lake reflects a silver crescent and the faint outline of a wooden pier receding from the right side of the strip, a pale orange lantern casts a little reflection in the water, deep blue mountains and thin pine trees at the horizon, indistinct mysterious cliffs at the far left. Large, calm, open and empty water through the center.
BOTTOM STRIP: a vast ocean under a sky of deep indigo and purple stars, a bright blue glow scattered across the crest of the rolling sea, sweeping turquoise wave breaking into tiny white sea foam on the far right, a small traditional sailboat silhouette with two mast lanterns at the extreme left edge. Clear wide open central ocean and night sky, beautiful peaceful yet epic mood. Three landscapes, three stories, a square of three equally sized strips.
```

## 血月与海域奇遇图集

- [`img/tide_eclipse.png`](../img/tide_eclipse.png)
- [`img/bait_dream.png`](../img/bait_dream.png)
- [`waters/moonscale.png`](../waters/moonscale.png)
- [`waters/starchest.png`](../waters/starchest.png)

```text
Make a single square 2-column, 2-row game sprite sheet with a truly transparent alpha background, FOUR separate new original pixel art sprites for a fishing RPG. Each sprite is isolated, completely inside its own square quadrant of the invisible grid, with generous transparent space all around it. No frames, no type, no lettering, no ground, no cast shadows or extra scenery and no gradients outside the sprites. Render in detailed 16-bit pixel art, clear large blocks of color, deliberate dark navy outlines, jewel-toned highlights, strong readable shapes when viewed small. Center each item at 25 or 75 percent of the canvas horizontally and vertically as appropriate. The four subjects in order:
Upper left: a sinister fantasy nightmare eel creature coiled into an elegant S shape facing left, spiky flared dark midnight blue fins, with a luminous blood red crescent on its forehead, a few tiny white fangs and a ruby-red pearl in its open mouth. A fantastical monster fish, a full body silhouette with all fins and tail visible and no gore.
Upper right: a cute ornate pale violet crescent moon fishing lure with a silver fishhook, tiny sea green glass beads and two floating lavender feather tail pieces, as a small jewelry-like bait inventory icon.
Lower left: a magical, single pearly silver fish scale with iridescent jade highlights and a bright tiny warm golden crescent moon imprinted in its middle. It is fan shaped, grooved, outlined in dark turquoise, ethereal and precious.
Lower right: a small open navy blue and gold treasure chest overflowing with a few large sparkling pastel blue magical crystal shards and a bright golden five-pointed star, old-fashioned ornate brass clasps. One object, compact silhouette.
All four fully visible in the 2 by 2 arrangement. Consistent style, thin dark outlines, gently dithered shading, lively asymmetrical forms, all on transparent background.
```

## 月影星匣

- [`img/chest_ferry.png`](../img/chest_ferry.png)

```text
Create one premium original 16-bit pixel art item sprite for a cozy Japanese fantasy fishing RPG inventory. A SINGLE closed antique moon ferry treasure chest, three-quarter view slightly from above. This little chest is half-round dark petrol-blue lacquered wood with ornate weathered pale bronze straps, beautiful bright gold crescent moon lock at the very center with a faceted mint crystal teardrop in it, a single cherry blossom pink cord tied at the right hinge with one tassel. A sliver of ethereal cyan light shines subtly through the closed lid crack. Faint geometric Japanese ocean wave inlay on the lower wood, starry dots on the lid. Strong crisp navy pixel outline and a few high contrast glints within the silhouette, bold color blocks that remain readable at 64px. Polished restrained 16-bit JRPG pixel art with visible chunky stepped pixels, hand placed clustered shading, gentle dithering. One object centered, fills 82% of the image, generous TRANSPARENT margin. Transparent alpha background. No drop shadow, no surrounding glow, no sparkles outside, no panels, no lettering, no characters, no ground or water. Perfectly isolated on a transparent square canvas.
```

# Text audit

`node tests/ui/text.mjs` opens every web platform (website, La Troupe player and builder, Recueil, Troubadour for
iPhone, Ballade, Map) at phone, tablet and computer sizes, in both letterings, walks the main screens and dialogs,
and checks two rules on each:

1. **No text spills out of its box.** A text may end with an ellipsis, roll (card names) or scroll; it never runs past
   the border or ground it sits on.
2. **No label breaks onto two lines.** Buttons, tags, chips, badges, tabs, segmented controls and keys stay on one
   line. A card-like button (a name and a line about it) may let its line run on.

It writes `report.json` and exits 1 when it finds anything. `ONLY=ios` (or `site`, `play`, `ballade`, `map`,
`recueil`, `builder`) runs one group. Playwright comes from `tests/ballade/node_modules`.

On Android the same rules hold in code: a label is a `T(..., maxLines = 1)` (or a `Text` with `maxLines = 1`,
`softWrap = false`, `overflow = TextOverflow.Ellipsis`); only paragraphs may run on several lines.

# Three directions, built and compared

Three navigable compositions of Home → a cat's portrait → Collection were built on the same data and the same
server, photographed at 390×844 and 1440×900, and measured in the browser. Direction C was kept. The other two
were working prototypes under `/lab/a` and `/lab/b`; their source is archived in
`prototype-source.tar.gz` beside this file and removed from the application.

Judged from rendered screens and browser measurements only. **Human usability unverified**: no person outside
the team has used any of the three.

| | A · Neighbourhood Explorer | B · Field Journal | C · Map & Collect (kept) |
|---|---|---|---|
| Idea | Bright daylight map, white rounded panels, navy type, big photo pins | Paper journal: serif type, taped photo prints, a small fold-out map, ink stamps | Petrol frame, ivory paper, tangerine actions, gold-framed arched cards, the map as the whole screen |
| Home at 390×844 | `a/390x844/guest-home.png` | `b/390x844/guest-home.png` | `c/390x844/guest-home.png` |
| Collection | `a/390x844/ben-collection.png` | `b/390x844/ben-collection.png` | `c/390x844/ben-collection.png` |
| Portrait and stages | `a/390x844/ben-cat-met.png`, `ben-stages.png` | `b/…` same names | `c/…` same names |

## Measured (390×844, demo caretaker unless stated)

| Measure | A | B | C |
|---|---:|---:|---:|
| Map left unobscured, share of the viewport (target at least 60%) | 68.3% | 28.7% | 60.1% |
| The same, as a new guest with the invitation showing | 65.9% | 26.4% | 60.9% |
| Map width, share of the viewport width | 100% | 93.8% | 100% |
| Taps from Home to the "confirm fed" button | 4, with one page load | 4, with one page load | 3, no page load |
| Scan reachable from Home without scrolling (ways) | 1 | 1 | 2 |
| Collection reachable from Home without scrolling (ways) | 2 | 1 | 3 |
| Controls on Home under 48 px (the map licence link, 20 px tall, in all three) | 1 | 1 | 1 |
| Text and background pairs below the contrast they need | 1 | 1 | 2, since fixed |
| Elements in the page (Home) | 995 | 317 | 1,011 |
| Bytes transferred for Home (development build) | 1.16 MB | 1.14 MB | 1.20 MB |

Desktop, 1440×900, Direction C: the map is 92.8% of the viewport width (target at least 70%) and 82.8% of the
viewport is unobscured map. A and B were photographed at 1440×900 but not measured there.

The contrast failures: in A and B the measurement flagged the "© OpenStreetMap" pill, which sits on a
translucent wash over the map, so the figure is the worst case behind it. In C it found white on tangerine at
3.4:1 on a button whose label had been set at weight 600 instead of 700, and on a selected pin's name plate at
16 px. Both were fixed after this measurement: primary buttons are weight 700 at 19 px, and a selected name
plate is petrol on ivory with a tangerine ring. The fix was not measured again with this script.

Bytes and timings come from the development server, which serves unminified code. They compare the three
directions with each other and say nothing about a production build.

## Why C

- It is the direction the owner asked for as the foundation, and the only one that reads as a game on the first
  screen: the bottom tray holds the collectible card itself.
- A's map is the most open (68%), and its large photo pins and compact first-encounter prompt were taken into C:
  C's pins are the same size and shape with gold, red and selected rims, and C's invitation is one row.
- B hides the map behind a fold-out (29% of the screen), which fails the map requirement outright. What it does
  best was taken into C: the query photo beside a reference photo on Scan, and the round ink encounter stamp on
  every card.
- C is the only one where a feed is logged from the map without leaving it.

What C gave up to get there: after the first measurement its Home showed 55 to 57% of the map. The tray was
made more compact (smaller cards on a phone, a one-line invitation) to reach 60%, so the tray cards are smaller
than on the reference board.

## Reproducing

`scripts/capture/directions.ts` drove the three directions and wrote `measurements.json`. It still measures C
(`--only=c`); to measure A and B again, unpack `prototype-source.tar.gz` into the repository root first.

Since this comparison, Direction C was changed again after it was put beside the reference boards
(`../board-comparison.md`): the map draws large blocks and shelters while the town is in view, and the tray's
cards are larger. Measured the same way afterwards: 60.7% open map with the tray and 61.1% with the invitation.
The figures in the table above are the ones taken when the three directions were compared.
